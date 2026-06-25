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


# ============================================================
# Single-Video Operations
# ============================================================

def extract_video_info(url: str) -> dict:
    """
    Extract metadata for a single YouTube video (no download).
    Returns title, thumbnail, duration, channel, description,
    available qualities, and whether subtitles are available.
    """
    if not _validate_youtube_url(url):
        raise ValueError("Invalid YouTube URL. Please provide a valid video URL.")

    ydl_opts = {
        "quiet": True,
        "no_warnings": True,
    }

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        info = ydl.extract_info(url, download=False)

    if not info:
        raise ValueError("Could not fetch video info. The URL may be invalid or private.")

    video_id = info.get("id", "")
    duration = info.get("duration") or 0
    minutes, seconds = divmod(int(duration), 60)
    hours, minutes = divmod(minutes, 60)
    duration_str = f"{hours}:{minutes:02d}:{seconds:02d}" if hours else f"{minutes}:{seconds:02d}"

    # Collect available video resolutions
    formats = info.get("formats", [])
    available_heights = set()
    for f in formats:
        h = f.get("height")
        if h and f.get("vcodec", "none") != "none":
            available_heights.add(h)

    # Sort descending and map to standard presets
    preset_heights = [1080, 720, 480, 360]
    qualities = []
    for h in preset_heights:
        if any(ah >= h for ah in available_heights):
            qualities.append(h)
    if not qualities and available_heights:
        qualities = sorted(available_heights, reverse=True)

    # Check subtitle availability
    manual_subs = info.get("subtitles", {})
    auto_subs = info.get("automatic_captions", {})
    has_subtitles = bool(manual_subs) or bool(auto_subs)

    # Determine the primary language of the video
    video_language = info.get("language") or ""

    return {
        "id": video_id,
        "title": info.get("title", "Unknown Title"),
        "channel": info.get("uploader", info.get("channel", "Unknown")),
        "duration": int(duration),
        "duration_str": duration_str,
        "thumbnail": info.get("thumbnail", f"https://i.ytimg.com/vi/{video_id}/maxresdefault.jpg"),
        "description": (info.get("description") or "")[:300],
        "qualities": qualities,
        "has_subtitles": has_subtitles,
        "language": video_language,
        "url": f"https://www.youtube.com/watch?v={video_id}",
    }


def download_video(
    video_id: str,
    quality: str = "1080",
    progress_hook: callable = None,
) -> str:
    """
    Download video as MP4 from a YouTube video.
    quality: target max height (e.g. '1080', '720', '480', '360').
    Returns the path to the downloaded file.
    """
    DOWNLOADS_DIR.mkdir(exist_ok=True)

    height = int(quality)
    # Try to get video at the requested resolution; fallback to best available
    format_str = (
        f"bestvideo[height<={height}][ext=mp4]+bestaudio[ext=m4a]/"
        f"bestvideo[height<={height}]+bestaudio/"
        f"best[height<={height}]/"
        f"bestvideo+bestaudio/best"
    )

    ydl_opts = {
        "format": format_str,
        "merge_output_format": "mp4",
        "outtmpl": str(DOWNLOADS_DIR / "%(title)s.%(ext)s"),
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

    title = info.get("title", video_id)
    expected_file = DOWNLOADS_DIR / f"{yt_dlp.utils.sanitize_filename(title)}.mp4"

    if expected_file.exists():
        return str(expected_file)

    # Fallback: find the most recently created mp4
    matching = sorted(
        DOWNLOADS_DIR.glob("*.mp4"),
        key=lambda f: f.stat().st_mtime,
        reverse=True,
    )
    if matching:
        return str(matching[0])

    raise RuntimeError(f"Download completed but file not found for '{title}'")


def _parse_srt_to_text(srt_content: str) -> str:
    """
    Convert SRT subtitle content to clean plain text.
    Strips sequence numbers, timestamps, and HTML tags.
    Deduplicates consecutive repeated lines.
    """
    lines = srt_content.strip().split("\n")
    text_lines = []
    timestamp_pattern = re.compile(r"^\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->")
    tag_pattern = re.compile(r"<[^>]+>")
    sequence_pattern = re.compile(r"^\d+$")

    for line in lines:
        line = line.strip()
        # Skip empty lines, sequence numbers, timestamps
        if not line:
            continue
        if sequence_pattern.match(line):
            continue
        if timestamp_pattern.match(line):
            continue
        # Strip HTML tags (e.g. <font>, <i>)
        cleaned = tag_pattern.sub("", line).strip()
        if cleaned:
            text_lines.append(cleaned)

    # Deduplicate consecutive lines (auto-subs often repeat)
    deduped = []
    for line in text_lines:
        if not deduped or line != deduped[-1]:
            deduped.append(line)

    return "\n".join(deduped)


def download_transcript(video_id: str) -> dict:
    """
    Download subtitles/transcript for a YouTube video.
    Auto-detects the video's language and fetches matching subtitles.
    Returns clean plain text (no SRT timestamps).
    Returns { "filename": "...", "content": "...", "language": "..." }
    """
    DOWNLOADS_DIR.mkdir(exist_ok=True)

    url = f"https://www.youtube.com/watch?v={video_id}"

    # First pass: extract info to detect language and available subs
    info_opts = {"quiet": True, "no_warnings": True}
    with yt_dlp.YoutubeDL(info_opts) as ydl:
        info = ydl.extract_info(url, download=False)

    if not info:
        raise RuntimeError(f"Could not fetch info for video {video_id}")

    video_lang = info.get("language") or "en"
    manual_subs = info.get("subtitles", {})
    auto_subs = info.get("automatic_captions", {})

    # Determine best subtitle language: prefer the video's own language
    chosen_lang = None
    for lang_code in [video_lang, "en"]:
        if lang_code in manual_subs or lang_code in auto_subs:
            chosen_lang = lang_code
            break

    # If neither the video language nor English is available, pick any available
    if not chosen_lang:
        all_langs = list(manual_subs.keys()) + list(auto_subs.keys())
        if all_langs:
            chosen_lang = all_langs[0]
        else:
            raise RuntimeError("No subtitles or captions available for this video.")

    # Second pass: download the subtitles
    title = info.get("title", video_id)
    safe_title = yt_dlp.utils.sanitize_filename(title)

    sub_opts = {
        "writesubtitles": True,
        "writeautomaticsub": True,
        "subtitleslangs": [chosen_lang],
        "subtitlesformat": "srt",
        "skip_download": True,
        "outtmpl": str(DOWNLOADS_DIR / f"{safe_title}.%(ext)s"),
        "quiet": True,
        "no_warnings": True,
    }

    with yt_dlp.YoutubeDL(sub_opts) as ydl:
        ydl.download([url])

    # Find the downloaded SRT file
    srt_file = None
    for ext in ["srt", "vtt"]:
        candidate = DOWNLOADS_DIR / f"{safe_title}.{chosen_lang}.{ext}"
        if candidate.exists():
            srt_file = candidate
            break

    # Fallback: search for any recently created subtitle file
    if not srt_file:
        for ext in ["srt", "vtt"]:
            matching = sorted(
                DOWNLOADS_DIR.glob(f"*.{chosen_lang}.{ext}"),
                key=lambda f: f.stat().st_mtime,
                reverse=True,
            )
            if matching:
                srt_file = matching[0]
                break

    if not srt_file:
        raise RuntimeError(f"Transcript download completed but file not found for '{title}'")

    # Read and convert to clean text
    srt_content = srt_file.read_text(encoding="utf-8", errors="replace")
    clean_text = _parse_srt_to_text(srt_content)

    # Save clean text file
    txt_filename = f"{safe_title}_transcript.txt"
    txt_path = DOWNLOADS_DIR / txt_filename
    txt_path.write_text(clean_text, encoding="utf-8")

    # Remove the intermediate SRT file
    srt_file.unlink(missing_ok=True)

    return {
        "filename": txt_filename,
        "content": clean_text,
        "language": chosen_lang,
    }


async def download_single_with_progress(
    video_id: str,
    title: str,
    mode: str = "audio",
    audio_format: str = "m4a",
    audio_quality: str = "192",
    video_quality: str = "1080",
) -> AsyncGenerator[dict, None]:
    """
    Async generator that downloads a single video in the requested mode
    (video / audio / transcript) and yields progress updates for SSE.
    """
    progress_data = {"percent": 0.0, "speed": "", "eta": ""}

    def progress_hook(d):
        if d["status"] == "downloading":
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

    loop = asyncio.get_event_loop()

    if mode == "video":
        download_task = loop.run_in_executor(
            None,
            lambda: download_video(video_id, video_quality, progress_hook),
        )
    elif mode == "audio":
        download_task = loop.run_in_executor(
            None,
            lambda: download_audio(video_id, audio_format, audio_quality, progress_hook),
        )
    elif mode == "transcript":
        # Transcript has no streaming progress — it's quick
        download_task = loop.run_in_executor(
            None,
            lambda: download_transcript(video_id),
        )
    else:
        raise ValueError(f"Unknown download mode: {mode}")

    # Poll progress while download runs
    while not download_task.done():
        yield {
            "event": "progress",
            "video_id": video_id,
            "title": title,
            "mode": mode,
            "percent": progress_data["percent"],
            "speed": progress_data["speed"],
            "eta": progress_data["eta"],
        }
        await asyncio.sleep(0.3)

    # Get result
    result = await download_task

    if mode == "transcript":
        # result is a dict with filename, content, language
        yield {
            "event": "complete",
            "video_id": video_id,
            "title": title,
            "mode": mode,
            "filename": result["filename"],
            "content": result["content"],
            "language": result["language"],
            "percent": 100.0,
        }
    else:
        filename = Path(result).name
        yield {
            "event": "complete",
            "video_id": video_id,
            "title": title,
            "mode": mode,
            "filename": filename,
            "percent": 100.0,
        }
