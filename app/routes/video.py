"""
Video routes — Single video info, download (video/audio/transcript) with SSE progress.
"""
import asyncio
import json
import uuid
from pathlib import Path

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import StreamingResponse

from app.services.ytdlp_service import (
    extract_video_info,
    download_single_with_progress,
)

router = APIRouter(tags=["video"])

DOWNLOADS_DIR = Path(__file__).parent.parent.parent / "downloads"

# In-memory store for active single-video download jobs
_video_jobs: dict[str, dict] = {}


@router.get("/video/info")
async def get_video_info(url: str = Query(..., description="YouTube video URL")):
    """
    Fetch single video metadata: title, thumbnail, duration, channel,
    available qualities, and subtitle availability.
    """
    try:
        loop = asyncio.get_event_loop()
        result = await loop.run_in_executor(None, extract_video_info, url)
        return result
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to fetch video info: {str(e)}")


@router.post("/video/download")
async def start_video_download(data: dict):
    """
    Start a single-video download job.
    Body: {
        "video_id": "...",
        "title": "...",
        "mode": "video" | "audio" | "transcript",
        "video_quality": "1080",      (for video mode)
        "audio_format": "m4a",        (for audio mode)
        "audio_quality": "192",       (for audio mode)
    }
    Returns a job_id to track progress via SSE.
    """
    video_id = data.get("video_id")
    title = data.get("title", "Unknown")
    mode = data.get("mode", "audio")

    if not video_id:
        raise HTTPException(status_code=400, detail="No video_id provided")
    if mode not in ("video", "audio", "transcript"):
        raise HTTPException(status_code=400, detail=f"Invalid mode: {mode}")

    job_id = str(uuid.uuid4())[:8]
    _video_jobs[job_id] = {
        "video_id": video_id,
        "title": title,
        "mode": mode,
        "video_quality": data.get("video_quality", "1080"),
        "audio_format": data.get("audio_format", "m4a"),
        "audio_quality": data.get("audio_quality", "192"),
        "status": "pending",
    }

    return {"job_id": job_id}


@router.get("/video/download/progress/{job_id}")
async def video_download_progress(job_id: str, request: Request):
    """
    SSE endpoint — streams real-time download progress for a single-video job.
    """
    job = _video_jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    async def event_stream():
        try:
            async for progress in download_single_with_progress(
                video_id=job["video_id"],
                title=job["title"],
                mode=job["mode"],
                audio_format=job["audio_format"],
                audio_quality=job["audio_quality"],
                video_quality=job["video_quality"],
            ):
                if await request.is_disconnected():
                    return
                event_type = progress.pop("event", "progress")
                data = json.dumps(progress)
                yield f"event: {event_type}\ndata: {data}\n\n"

        except Exception as e:
            error_data = json.dumps({
                "video_id": job["video_id"],
                "title": job["title"],
                "error": str(e),
            })
            yield f"event: error\ndata: {error_data}\n\n"

        # Final done event
        done_data = json.dumps({"status": "finished"})
        yield f"event: done\ndata: {done_data}\n\n"

        # Cleanup
        _video_jobs.pop(job_id, None)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
