"""
Playlist routes — Fetch and explore YouTube playlists.
"""
import asyncio

from fastapi import APIRouter, HTTPException, Query

from app.services.ytdlp_service import extract_playlist_info, export_playlist_to_text

router = APIRouter(tags=["playlist"])


@router.get("/playlist")
async def get_playlist(url: str = Query(..., description="YouTube playlist URL")):
    """
    Fetch playlist metadata: titles, thumbnails, durations.
    Does NOT download any videos.
    """
    try:
        loop = asyncio.get_event_loop()
        result = await loop.run_in_executor(None, extract_playlist_info, url)
        return result
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to fetch playlist: {str(e)}")


@router.post("/export")
async def export_playlist(data: dict):
    """
    Export playlist video list as formatted text.
    Expects { "videos": [...] } in the request body.
    """
    videos = data.get("videos", [])
    if not videos:
        raise HTTPException(status_code=400, detail="No videos provided")

    text = export_playlist_to_text(videos)
    return {"content": text, "filename": "playlist_links.txt"}
