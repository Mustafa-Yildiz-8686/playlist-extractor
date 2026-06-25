"""
Playlist Extractor — FastAPI Application
"""
from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse

from app.routes import playlist, download, video

# Ensure downloads directory exists
DOWNLOADS_DIR = Path(__file__).parent.parent / "downloads"
DOWNLOADS_DIR.mkdir(exist_ok=True)

app = FastAPI(
    title="Playlist Extractor",
    description="Extract and download audio/video from YouTube playlists and individual videos",
    version="2.0.0",
)

# Register API routes
app.include_router(playlist.router, prefix="/api")
app.include_router(download.router, prefix="/api")
app.include_router(video.router, prefix="/api")

# Serve static files (CSS, JS)
STATIC_DIR = Path(__file__).parent / "static"
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/")
async def serve_index():
    """Serve the main single-page app."""
    return FileResponse(str(STATIC_DIR / "index.html"))
