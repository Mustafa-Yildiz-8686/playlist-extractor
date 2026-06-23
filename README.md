# 🎵 Playlist Extractor

A sleek web app to **explore and download audio** from YouTube playlists. Paste a playlist URL, browse the videos with thumbnails, cherry-pick the ones you want, and download them as audio files — all from your browser.

Built with **FastAPI** + **yt-dlp** + vanilla HTML/CSS/JS.

![Python](https://img.shields.io/badge/Python-3.12-blue?style=flat-square)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-green?style=flat-square)
![License](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)

---

## ✨ Features

- **Playlist Explorer** — Paste a YouTube playlist URL and see all videos with titles, thumbnails, and durations
- **Audio Download** — Download audio from individual videos or the entire playlist
- **Cherry-Pick** — Select specific videos with checkboxes instead of downloading everything
- **Format & Quality** — Choose between M4A (default), MP3, or WAV at 128/192/320 kbps
- **Real-Time Progress** — Live progress bars during downloads via Server-Sent Events
- **Export List** — Save playlist contents to a text file
- **Search & Filter** — Filter videos by title within a loaded playlist
- **Dark Mode UI** — Premium glassmorphism design with smooth animations

## 🚀 Quick Start

### Prerequisites

- Python 3.10+
- [ffmpeg](https://ffmpeg.org/) installed and in your PATH

### Installation

```bash
git clone https://github.com/Mustafa-Yildiz-8686/playlist-extractor.git
cd playlist-extractor

python3 -m venv .venv
source .venv/bin/activate     # Linux/macOS
# .venv\Scripts\activate      # Windows

pip install -r requirements.txt
```

### Run

```bash
python run.py
```

Open **http://localhost:8000** in your browser. That's it!

## 📖 Usage

1. **Paste** a YouTube playlist URL in the input field
2. **Browse** the loaded playlist — see all videos with thumbnails
3. **Select** the videos you want (or click "Select All")
4. **Choose** your preferred format (M4A/MP3/WAV) and quality (128/192/320 kbps)
5. **Download** — watch the real-time progress bars as files download
6. Downloaded files are saved to the `downloads/` folder

## 🏗️ Project Structure

```
playlist-extractor/
├── app/
│   ├── main.py              # FastAPI app setup
│   ├── routes/
│   │   ├── playlist.py      # Playlist fetch & export endpoints
│   │   └── download.py      # Audio download + SSE progress
│   ├── services/
│   │   └── ytdlp_service.py # yt-dlp logic (extraction, download, export)
│   └── static/
│       ├── index.html        # Single-page app
│       ├── css/style.css     # Dark glassmorphism theme
│       └── js/app.js         # Frontend logic
├── downloads/                # Downloaded audio files (gitignored)
├── requirements.txt          # Python dependencies
├── run.py                    # Entry point
└── LICENSE                   # MIT License
```

## 🔧 API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/playlist?url=...` | Fetch playlist metadata |
| `POST` | `/api/download` | Start audio download job |
| `GET` | `/api/download/progress/{job_id}` | SSE progress stream |
| `GET` | `/api/download/files` | List downloaded files |
| `GET` | `/api/download/file/{filename}` | Download a specific file |
| `POST` | `/api/export` | Export playlist as text |

## 📦 Tech Stack

- **[FastAPI](https://fastapi.tiangolo.com/)** — Modern Python web framework with async support
- **[yt-dlp](https://github.com/yt-dlp/yt-dlp)** — YouTube video/audio extraction
- **[uvicorn](https://www.uvicorn.org/)** — ASGI server
- **Vanilla HTML/CSS/JS** — No frontend framework needed

## 📄 License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.
