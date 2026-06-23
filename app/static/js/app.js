/**
 * Playlist Extractor — Frontend Logic
 * Handles API calls, SSE progress streaming, and DOM updates.
 */

// State
let playlistData = null;
let selectedIds = new Set();

// DOM refs
const urlInput = document.getElementById('playlist-url');
const loadBtn = document.getElementById('load-btn');
const inputHint = document.getElementById('input-hint');
const errorBanner = document.getElementById('error-banner');
const errorText = document.getElementById('error-text');
const resultsSection = document.getElementById('results-section');
const videoList = document.getElementById('video-list');
const selectedCount = document.getElementById('selected-count');
const downloadBtn = document.getElementById('download-btn');
const progressSection = document.getElementById('progress-section');
const progressList = document.getElementById('progress-list');
const progressSummary = document.getElementById('progress-summary');
const filesSection = document.getElementById('files-section');
const filesList = document.getElementById('files-list');
const selectAllBtn = document.getElementById('select-all-btn');
const searchInput = document.getElementById('search-input');

// Enter key to load
urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') loadPlaylist();
});

// ==========================================
// Load Playlist
// ==========================================
async function loadPlaylist() {
    const url = urlInput.value.trim();
    if (!url) {
        showError('Please enter a YouTube playlist URL');
        return;
    }

    setLoading(true);
    hideError();
    resultsSection.style.display = 'none';
    progressSection.style.display = 'none';
    filesSection.style.display = 'none';

    try {
        const res = await fetch(`/api/playlist?url=${encodeURIComponent(url)}`);
        const data = await res.json();

        if (!res.ok) {
            throw new Error(data.detail || 'Failed to load playlist');
        }

        playlistData = data;
        selectedIds.clear();
        renderPlaylist(data);
    } catch (err) {
        showError(err.message || 'Failed to load playlist. Check the URL and try again.');
    } finally {
        setLoading(false);
    }
}

// ==========================================
// Render Playlist
// ==========================================
function renderPlaylist(data) {
    // Playlist header
    document.getElementById('playlist-title').textContent = data.title;
    document.querySelector('#playlist-channel span').textContent = data.channel;
    document.querySelector('#playlist-count span').textContent = `${data.video_count} videos`;

    // Render video list
    renderVideoList(data.videos);

    // Show results
    resultsSection.style.display = 'block';
    updateSelectedCount();
}

function renderVideoList(videos) {
    videoList.innerHTML = '';

    videos.forEach((video, index) => {
        const isSelected = selectedIds.has(video.id);
        const item = document.createElement('div');
        item.className = `video-item${isSelected ? ' selected' : ''}`;
        item.dataset.videoId = video.id;
        item.dataset.title = video.title.toLowerCase();
        item.style.animationDelay = `${Math.min(index * 0.02, 0.3)}s`;

        item.innerHTML = `
            <label class="video-checkbox">
                <input type="checkbox" ${isSelected ? 'checked' : ''} onchange="toggleVideo('${video.id}', this.checked)">
                <span class="checkmark"></span>
            </label>
            <img class="video-thumbnail" 
                 src="${video.thumbnail}" 
                 alt="${escapeHtml(video.title)}"
                 loading="lazy"
                 onerror="this.style.display='none'">
            <div class="video-info">
                <div class="video-title" title="${escapeHtml(video.title)}">${escapeHtml(video.title)}</div>
                <div class="video-duration">${video.duration_str}</div>
            </div>
            <div class="video-actions">
                <button class="btn btn-ghost btn-sm" onclick="event.stopPropagation(); downloadSingle('${video.id}', '${escapeHtml(video.title)}')" title="Download this video">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                        <polyline points="7 10 12 15 17 10"></polyline>
                        <line x1="12" y1="15" x2="12" y2="3"></line>
                    </svg>
                </button>
            </div>
        `;

        // Click on row to toggle checkbox
        item.addEventListener('click', (e) => {
            if (e.target.closest('.video-checkbox') || e.target.closest('.video-actions')) return;
            const checkbox = item.querySelector('input[type="checkbox"]');
            checkbox.checked = !checkbox.checked;
            toggleVideo(video.id, checkbox.checked);
        });

        videoList.appendChild(item);
    });
}

// ==========================================
// Selection Logic
// ==========================================
function toggleVideo(videoId, checked) {
    if (checked) {
        selectedIds.add(videoId);
    } else {
        selectedIds.delete(videoId);
    }
    updateSelectedCount();
    updateVideoItemStyle(videoId, checked);
}

function toggleSelectAll() {
    if (!playlistData) return;

    const allIds = getFilteredVideoIds();
    const allSelected = allIds.every(id => selectedIds.has(id));

    if (allSelected) {
        // Deselect all
        allIds.forEach(id => selectedIds.delete(id));
    } else {
        // Select all
        allIds.forEach(id => selectedIds.add(id));
    }

    // Update UI
    document.querySelectorAll('.video-item').forEach(item => {
        if (item.style.display !== 'none') {
            const id = item.dataset.videoId;
            const checkbox = item.querySelector('input[type="checkbox"]');
            const isSelected = selectedIds.has(id);
            checkbox.checked = isSelected;
            item.classList.toggle('selected', isSelected);
        }
    });

    updateSelectedCount();
}

function updateSelectedCount() {
    const count = selectedIds.size;
    selectedCount.textContent = `${count} selected`;
    downloadBtn.disabled = count === 0;
}

function updateVideoItemStyle(videoId, selected) {
    const item = document.querySelector(`.video-item[data-video-id="${videoId}"]`);
    if (item) {
        item.classList.toggle('selected', selected);
    }
}

function getFilteredVideoIds() {
    const items = document.querySelectorAll('.video-item');
    const ids = [];
    items.forEach(item => {
        if (item.style.display !== 'none') {
            ids.push(item.dataset.videoId);
        }
    });
    return ids;
}

// ==========================================
// Filter / Search
// ==========================================
function filterVideos() {
    const query = searchInput.value.toLowerCase().trim();
    document.querySelectorAll('.video-item').forEach(item => {
        const title = item.dataset.title;
        item.style.display = title.includes(query) ? '' : 'none';
    });
}

// ==========================================
// Download
// ==========================================
async function downloadSelected() {
    if (selectedIds.size === 0) return;

    const audioFormat = document.getElementById('format-select').value;
    const quality = document.getElementById('quality-select').value;

    const videos = playlistData.videos.filter(v => selectedIds.has(v.id));

    // Start download job
    try {
        const res = await fetch('/api/download', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                video_ids: Array.from(selectedIds),
                videos: videos,
                format: audioFormat,
                quality: quality,
            }),
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || 'Failed to start download');

        // Show progress section
        showProgressSection(videos);

        // Connect to SSE
        connectSSE(data.job_id, videos.length);
    } catch (err) {
        showError(err.message);
    }
}

async function downloadSingle(videoId, title) {
    const audioFormat = document.getElementById('format-select').value;
    const quality = document.getElementById('quality-select').value;

    const video = playlistData.videos.find(v => v.id === videoId);
    if (!video) return;

    try {
        const res = await fetch('/api/download', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                video_ids: [videoId],
                videos: [video],
                format: audioFormat,
                quality: quality,
            }),
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || 'Failed to start download');

        showProgressSection([video]);
        connectSSE(data.job_id, 1);
    } catch (err) {
        showError(err.message);
    }
}

// ==========================================
// Progress (SSE)
// ==========================================
function showProgressSection(videos) {
    progressSection.style.display = 'block';
    progressList.innerHTML = '';
    progressSummary.textContent = `0 / ${videos.length}`;

    videos.forEach(video => {
        const item = document.createElement('div');
        item.className = 'progress-item';
        item.id = `progress-${video.id}`;
        item.innerHTML = `
            <div class="progress-icon downloading">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                    <polyline points="7 10 12 15 17 10"></polyline>
                    <line x1="12" y1="15" x2="12" y2="3"></line>
                </svg>
            </div>
            <div class="progress-item-info">
                <div class="progress-item-title">${escapeHtml(video.title)}</div>
                <div class="progress-item-status">Waiting...</div>
                <div class="progress-bar-container">
                    <div class="progress-bar-fill" style="width: 0%"></div>
                </div>
            </div>
        `;
        progressList.appendChild(item);
    });

    // Scroll to progress
    progressSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function connectSSE(jobId, totalCount) {
    const eventSource = new EventSource(`/api/download/progress/${jobId}`);
    let completed = 0;

    eventSource.addEventListener('progress', (e) => {
        const data = JSON.parse(e.data);
        updateProgressItem(data.video_id, {
            percent: data.percent,
            status: data.speed ? `${data.percent.toFixed(1)}% — ${data.speed}` : `${data.percent.toFixed(1)}%`,
            downloading: true,
        });
    });

    eventSource.addEventListener('complete', (e) => {
        const data = JSON.parse(e.data);
        completed++;
        updateProgressItem(data.video_id, {
            percent: 100,
            status: `✓ ${data.filename}`,
            done: true,
        });
        progressSummary.textContent = `${completed} / ${totalCount}`;
    });

    eventSource.addEventListener('error', (e) => {
        if (e.data) {
            const data = JSON.parse(e.data);
            updateProgressItem(data.video_id, {
                percent: 0,
                status: `✗ ${data.error}`,
                error: true,
            });
            completed++;
            progressSummary.textContent = `${completed} / ${totalCount}`;
        }
    });

    eventSource.addEventListener('done', (e) => {
        const data = JSON.parse(e.data);
        eventSource.close();

        progressSummary.textContent = `Done — ${data.completed} downloaded, ${data.failed} failed`;

        // Show downloaded files
        loadDownloadedFiles();
    });

    // Handle connection errors
    eventSource.onerror = () => {
        eventSource.close();
        progressSummary.textContent = 'Connection lost';
    };
}

function updateProgressItem(videoId, { percent, status, downloading, done, error }) {
    const item = document.getElementById(`progress-${videoId}`);
    if (!item) return;

    const fill = item.querySelector('.progress-bar-fill');
    const statusEl = item.querySelector('.progress-item-status');
    const icon = item.querySelector('.progress-icon');

    fill.style.width = `${percent}%`;
    statusEl.textContent = status;

    if (done) {
        fill.classList.add('complete');
        icon.className = 'progress-icon done';
        icon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
    } else if (error) {
        icon.className = 'progress-icon error';
        icon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>`;
    }
}

// ==========================================
// Downloaded Files
// ==========================================
async function loadDownloadedFiles() {
    try {
        const res = await fetch('/api/download/files');
        const data = await res.json();

        if (data.files && data.files.length > 0) {
            filesSection.style.display = 'block';
            filesList.innerHTML = '';

            data.files.forEach(file => {
                const item = document.createElement('div');
                item.className = 'file-item';
                item.innerHTML = `
                    <div class="file-info">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle>
                        </svg>
                        <span class="file-name">${escapeHtml(file.name)}</span>
                        <span class="file-size">${file.size}</span>
                    </div>
                    <a class="file-download-btn" href="/api/download/file/${encodeURIComponent(file.name)}" download>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                            <polyline points="7 10 12 15 17 10"></polyline>
                            <line x1="12" y1="15" x2="12" y2="3"></line>
                        </svg>
                        Save
                    </a>
                `;
                filesList.appendChild(item);
            });

            filesSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    } catch (err) {
        console.error('Failed to load files:', err);
    }
}

// ==========================================
// Export
// ==========================================
async function exportPlaylist() {
    if (!playlistData) return;

    try {
        const res = await fetch('/api/export', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ videos: playlistData.videos }),
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || 'Export failed');

        // Create and download text file
        const blob = new Blob([data.content], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = data.filename || 'playlist_links.txt';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    } catch (err) {
        showError(err.message);
    }
}

// ==========================================
// UI Helpers
// ==========================================
function setLoading(loading) {
    loadBtn.disabled = loading;
    loadBtn.querySelector('.btn-text').style.display = loading ? 'none' : '';
    loadBtn.querySelector('.btn-spinner').style.display = loading ? 'flex' : 'none';
    if (loading) {
        inputHint.textContent = 'Fetching playlist info...';
    } else {
        inputHint.textContent = 'Supports YouTube playlist URLs and individual video links';
    }
}

function showError(message) {
    errorText.textContent = message;
    errorBanner.style.display = 'flex';
}

function hideError() {
    errorBanner.style.display = 'none';
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}
