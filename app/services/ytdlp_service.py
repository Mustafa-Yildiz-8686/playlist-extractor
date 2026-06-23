"""
yt-dlp Service — All YouTube interaction logic lives here.
The API routes never call yt-dlp directly; they go through this service.
"""
import asyncio
import re
from pathlib import Path
from typing import AsyncGenerator

import yt_dlp

DOWNLOADS_DIR = Path(__file__).parent.parent.parent / "downloads"


def _validate_youtube_url(url: str) -> bool:
    """Validate that the URL looks like a YouTube playlist or video URL."""
    patterns = [
        r"https?://(www\.)?youtube\.com/playlist\?list=[\w-]+",
        r"https?://(www\.)?youtube\.com/watch\?v=[\w-]+(&list=[\w-]+)?",
        r"https?://youtu\.be/[\w-]+",
    ]
    return any(re.match(p, url) for p in patterns)


def extract_playlist_info(url: str) -> dict:
    """
    Extract playlist metadata without downloading any videos.
    Returns playlist title, channel, and a list of video entries.
    """
    if not _validate_youtube_url(url):
        raise ValueError("Invalid YouTube URL. Please provide a valid playlist or video URL.")

    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
        "extract_flat": True,
    }

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=False)

    if not info:
        raise ValueError("Could not fetch playlist info. The URL may be invalid or private.")

    entries = info.get("entries", [])
    if not entries:
        raise ValueError("No videos found. The playlist may be empty or private.")

    videos = []
    for entry in entries:
        if entry is None:
            continue
        video_id = entry.get("id", "")
        duration = entry.get("duration") or 0
        minutes, seconds = divmod(int(duration), 60)
        hours, minutes = divmod(minutes, 60)

        duration_str = f"{hours}:{minutes:02d}:{seconds:02d}" if hours else f"{minutes}:{seconds:02d}"

        videos.append({
            "id": video_id,
            "title": entry.get("title", "Unknown Title"),
            "duration": int(duration),
            "duration_str": duration_str,
            "thumbnail": f"https://i.ytimg.com/vi/{video_id}/mqdefault.jpg",
            "url": f"https://www.youtube.com/watch?v={video_id}",
        })

    return {
        "title": info.get("title", "Unknown Playlist"),
        "channel": info.get("uploader", info.get("channel", "Unknown")),
        "video_count": len(videos),
        "videos": videos,
    }


def download_audio(
    video_id: str,
    audio_format: str = "m4a",
    quality: str = "192",
    progress_hook: callable = None,
) -> str:
    """
    Download audio from a single YouTube video.
    Returns the path to the downloaded file.
    """
    DOWNLOADS_DIR.mkdir(exist_ok=True)

    ydl_opts = {
        "format": "bestaudio/best",
        "outtmpl": str(DOWNLOADS_DIR / "%(title)s.%(ext)s"),
        "postprocessors": [
            {
                "key": "FFmpegExtractAudio",
                "preferredcodec": audio_format,
                "preferredquality": quality,
            }
        ],
        "quiet": True,
        "no_warnings": True,
    }

    if progress_hook:
        ydl_opts["progress_hooks"] = [progress_hook]

    url = f"https://www.youtube.com/watch?v={video_id}"

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=True)

    if not info:
        raise RuntimeError(f"Failed to download video {video_id}")

    # Find the actual downloaded file
    title = info.get("title", video_id)
    # Sanitize title the same way yt-dlp does
    expected_file = DOWNLOADS_DIR / f"{yt_dlp.utils.sanitize_filename(title)}.{audio_format}"

    if expected_file.exists():
        return str(expected_file)

    # Fallback: find the most recently created file matching the format
    matching = sorted(
        DOWNLOADS_DIR.glob(f"*.{audio_format}"),
        key=lambda f: f.stat().st_mtime,
        reverse=True,
    )
    if matching:
        return str(matching[0])

    raise RuntimeError(f"Download completed but file not found for '{title}'")


async def download_audio_with_progress(
    video_id: str,
    title: str,
    audio_format: str = "m4a",
    quality: str = "192",
) -> AsyncGenerator[dict, None]:
    """
    Async generator that downloads audio and yields progress updates.
    Used by the SSE endpoint.
    """
    progress_data = {"percent": 0.0, "speed": "", "eta": ""}

    def progress_hook(d):
        if d["status"] == "downloading":
            # Extract percentage
            total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            downloaded = d.get("downloaded_bytes", 0)
            if total > 0:
                progress_data["percent"] = round((downloaded / total) * 100, 1)
            speed = d.get("speed")
            if speed:
                if speed > 1_000_000:
                    progress_data["speed"] = f"{speed / 1_000_000:.1f} MB/s"
                else:
                    progress_data["speed"] = f"{speed / 1_000:.0f} KB/s"
            eta = d.get("eta")
            if eta:
                progress_data["eta"] = f"{eta}s"
        elif d["status"] == "finished":
            progress_data["percent"] = 100.0
            progress_data["speed"] = ""
            progress_data["eta"] = ""

    # Run the blocking download in a thread
    loop = asyncio.get_event_loop()

    download_task = loop.run_in_executor(
        None,
        lambda: download_audio(video_id, audio_format, quality, progress_hook),
    )

    # Poll progress while download runs
    while not download_task.done():
        yield {
            "event": "progress",
            "video_id": video_id,
            "title": title,
            "percent": progress_data["percent"],
            "speed": progress_data["speed"],
            "eta": progress_data["eta"],
        }
        await asyncio.sleep(0.3)

    # Get result (may raise exception)
    filepath = await download_task
    filename = Path(filepath).name

    yield {
        "event": "complete",
        "video_id": video_id,
        "title": title,
        "filename": filename,
        "percent": 100.0,
    }


def export_playlist_to_text(videos: list[dict]) -> str:
    """
    Format playlist data as aligned text (like the original script).
    Returns the text content.
    """
    if not videos:
        return ""

    max_url_len = max(len(v["url"]) for v in videos)
    lines = []
    for v in videos:
        lines.append(f"{v['url'].ljust(max_url_len + 4)}{v['title']}")

    return "\n".join(lines)
