"""
Download routes — Audio download with real-time SSE progress.
"""
import asyncio
import json
import uuid
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse

from app.services.ytdlp_service import download_audio_with_progress

router = APIRouter(tags=["download"])

DOWNLOADS_DIR = Path(__file__).parent.parent.parent / "downloads"

# In-memory store for active download jobs
_active_jobs: dict[str, dict] = {}


@router.post("/download")
async def start_download(data: dict):
    """
    Start downloading audio for selected videos.
    Returns a job_id to track progress via SSE.
    """
    video_ids = data.get("video_ids", [])
    videos = data.get("videos", [])
    audio_format = data.get("format", "m4a")
    quality = data.get("quality", "192")

    if not video_ids:
        raise HTTPException(status_code=400, detail="No videos selected")

    job_id = str(uuid.uuid4())[:8]
    _active_jobs[job_id] = {
        "video_ids": video_ids,
        "videos": {v["id"]: v["title"] for v in videos if v["id"] in video_ids},
        "format": audio_format,
        "quality": quality,
        "status": "pending",
    }

    return {"job_id": job_id}


@router.get("/download/progress/{job_id}")
async def download_progress(job_id: str, request: Request):
    """
    SSE endpoint — streams real-time download progress for a job.
    """
    job = _active_jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")

    async def event_stream():
        video_ids = job["video_ids"]
        videos = job["videos"]
        audio_format = job["format"]
        quality = job["quality"]
        total = len(video_ids)
        completed = 0
        failed = 0

        for video_id in video_ids:
            # Check if client disconnected
            if await request.is_disconnected():
                break

            title = videos.get(video_id, video_id)

            try:
                async for progress in download_audio_with_progress(
                    video_id, title, audio_format, quality
                ):
                    if await request.is_disconnected():
                        return
                    event_type = progress.pop("event", "progress")
                    data = json.dumps(progress)
                    yield f"event: {event_type}\ndata: {data}\n\n"

                completed += 1
            except Exception as e:
                failed += 1
                error_data = json.dumps({
                    "video_id": video_id,
                    "title": title,
                    "error": str(e),
                })
                yield f"event: error\ndata: {error_data}\n\n"

        # Final summary event
        done_data = json.dumps({
            "total": total,
            "completed": completed,
            "failed": failed,
        })
        yield f"event: done\ndata: {done_data}\n\n"

        # Cleanup
        _active_jobs.pop(job_id, None)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/download/files")
async def list_downloaded_files():
    """List all files in the downloads directory."""
    DOWNLOADS_DIR.mkdir(exist_ok=True)
    files = []
    for f in sorted(DOWNLOADS_DIR.iterdir()):
        if f.is_file() and not f.name.startswith("."):
            size = f.stat().st_size
            if size > 1_000_000:
                size_str = f"{size / 1_000_000:.1f} MB"
            else:
                size_str = f"{size / 1_000:.0f} KB"
            files.append({
                "name": f.name,
                "size": size_str,
            })
    return {"files": files}


@router.get("/download/file/{filename}")
async def serve_file(filename: str):
    """Serve a downloaded file for browser download."""
    filepath = DOWNLOADS_DIR / filename
    if not filepath.exists() or not filepath.is_file():
        raise HTTPException(status_code=404, detail="File not found")

    # Security: ensure the file is inside downloads dir
    if not filepath.resolve().is_relative_to(DOWNLOADS_DIR.resolve()):
        raise HTTPException(status_code=403, detail="Access denied")

    return FileResponse(
        str(filepath),
        filename=filename,
        media_type="application/octet-stream",
    )
