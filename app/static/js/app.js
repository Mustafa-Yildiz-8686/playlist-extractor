/**
 * Playlist Extractor — Frontend Logic
 * Handles API calls, SSE progress streaming, and DOM updates.
 * Supports both Playlist Mode and Video Mode (video/audio/transcript).
 */

// ==========================================
// State
// ==========================================
let playlistData = null;
let selectedIds = new Set();
let currentTab = 'playlist';
let currentVideoData = null;
let currentDownloadMode = 'video';

// ==========================================
// DOM refs — Playlist Mode
// ==========================================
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

// ==========================================
// DOM refs — Video Mode
// ==========================================
const videoUrlInput = document.getElementById('video-url');
const videoLoadBtn = document.getElementById('video-load-btn');
const videoInputHint = document.getElementById('video-input-hint');
const videoErrorBanner = document.getElementById('video-error-banner');
const videoErrorText = document.getElementById('video-error-text');
const videoInfoCard = document.getElementById('video-info-card');
const modeSelectorSection = document.getElementById('mode-selector-section');
const videoProgressSection = document.getElementById('video-progress-section');
const videoProgressList = document.getElementById('video-progress-list');
const videoProgressSummary = document.getElementById('video-progress-summary');
const transcriptResult = document.getElementById('transcript-result');
const videoFilesSection = document.getElementById('video-files-section');
const videoFilesList = document.getElementById('video-files-list');

// Enter key to load
urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') loadPlaylist();
});
videoUrlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') fetchVideoInfo();
});

// ==========================================
// Tab Switching
// ==========================================
function switchTab(tab) {
    currentTab = tab;
    const playlistMode = document.getElementById('playlist-mode');
    const videoMode = document.getElementById('video-mode');
    const tabPlaylist = document.getElementById('tab-playlist');
    const tabVideo = document.getElementById('tab-video');

    if (tab === 'playlist') {
        playlistMode.style.display = 'block';
        videoMode.style.display = 'none';
        tabPlaylist.classList.add('active');
        tabVideo.classList.remove('active');
    } else {
        playlistMode.style.display = 'none';
        videoMode.style.display = 'block';
        tabPlaylist.classList.remove('active');
        tabVideo.classList.add('active');
    }

    // Animate tab indicator
    updateTabIndicator();
}

function updateTabIndicator() {
    const indicator = document.getElementById('tab-indicator');
    const activeBtn = document.querySelector('.tab-btn.active');
    if (indicator && activeBtn) {
        indicator.style.width = `${activeBtn.offsetWidth}px`;
        indicator.style.left = `${activeBtn.offsetLeft}px`;
    }
}

// Initialize tab indicator on load
window.addEventListener('load', updateTabIndicator);
window.addEventListener('resize', updateTabIndicator);

// ==========================================
// Load Playlist (existing)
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
// Render Playlist (existing)
// ==========================================
function renderPlaylist(data) {
    document.getElementById('playlist-title').textContent = data.title;
    document.querySelector('#playlist-channel span').textContent = data.channel;
    document.querySelector('#playlist-count span').textContent = `${data.video_count} videos`;

    renderVideoList(data.videos);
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
// Selection Logic (existing)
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
        allIds.forEach(id => selectedIds.delete(id));
    } else {
        allIds.forEach(id => selectedIds.add(id));
    }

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
// Filter / Search (existing)
// ==========================================
function filterVideos() {
    const query = searchInput.value.toLowerCase().trim();
    document.querySelectorAll('.video-item').forEach(item => {
        const title = item.dataset.title;
        item.style.display = title.includes(query) ? '' : 'none';
    });
}

// ==========================================
// Playlist Download (existing)
// ==========================================
async function downloadSelected() {
    if (selectedIds.size === 0) return;

    const audioFormat = document.getElementById('format-select').value;
    const quality = document.getElementById('quality-select').value;

    const videos = playlistData.videos.filter(v => selectedIds.has(v.id));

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

        showProgressSection(videos);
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
// Progress (SSE) — Playlist Mode (existing)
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
        loadDownloadedFiles();
    });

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
// Downloaded Files (existing)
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
// Export (existing)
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
// VIDEO MODE — Fetch Info
// ==========================================
async function fetchVideoInfo() {
    const url = videoUrlInput.value.trim();
    if (!url) {
        showVideoError('Please enter a YouTube video URL');
        return;
    }

    setVideoLoading(true);
    hideVideoError();
    videoInfoCard.style.display = 'none';
    modeSelectorSection.style.display = 'none';
    videoProgressSection.style.display = 'none';
    transcriptResult.style.display = 'none';
    videoFilesSection.style.display = 'none';

    try {
        const res = await fetch(`/api/video/info?url=${encodeURIComponent(url)}`);
        const data = await res.json();

        if (!res.ok) {
            throw new Error(data.detail || 'Failed to fetch video info');
        }

        currentVideoData = data;
        renderVideoInfo(data);
    } catch (err) {
        showVideoError(err.message || 'Failed to fetch video info. Check the URL and try again.');
    } finally {
        setVideoLoading(false);
    }
}

function renderVideoInfo(data) {
    // Thumbnail
    document.getElementById('video-info-thumb').src = data.thumbnail;
    document.getElementById('video-info-thumb').alt = data.title;

    // Duration badge
    document.getElementById('video-info-duration').textContent = data.duration_str;

    // Title & meta
    document.getElementById('video-info-title').textContent = data.title;
    document.querySelector('#video-info-channel span').textContent = data.channel;

    // Subtitles badge
    const subsBadge = document.getElementById('video-info-subs');
    if (data.has_subtitles) {
        subsBadge.style.display = 'inline-flex';
        subsBadge.querySelector('span').textContent = `Subtitles available${data.language ? ` (${data.language})` : ''}`;
    } else {
        subsBadge.style.display = 'none';
    }

    // Update quality dropdown based on available qualities
    const qualitySelect = document.getElementById('video-quality-select');
    qualitySelect.innerHTML = '';
    const defaultQualities = data.qualities && data.qualities.length > 0
        ? data.qualities
        : [1080, 720, 480, 360];

    defaultQualities.forEach((q, i) => {
        const opt = document.createElement('option');
        opt.value = q;
        opt.textContent = `${q}p${i === 0 ? ' (default)' : ''}`;
        if (i === 0) opt.selected = true;
        qualitySelect.appendChild(opt);
    });

    // Show sections
    videoInfoCard.style.display = 'flex';
    modeSelectorSection.style.display = 'block';

    // Reset mode to video
    setDownloadMode('video');

    // Animate in
    videoInfoCard.style.animation = 'none';
    videoInfoCard.offsetHeight; // trigger reflow
    videoInfoCard.style.animation = 'fade-in-up 0.4s ease-out';
}

// ==========================================
// VIDEO MODE — Download Mode Selector
// ==========================================
function setDownloadMode(mode) {
    currentDownloadMode = mode;

    // Update button states
    document.getElementById('mode-video').classList.toggle('active', mode === 'video');
    document.getElementById('mode-audio').classList.toggle('active', mode === 'audio');
    document.getElementById('mode-transcript').classList.toggle('active', mode === 'transcript');

    // Show/hide options
    document.getElementById('video-options').style.display = mode === 'video' ? 'flex' : 'none';
    document.getElementById('audio-options').style.display = mode === 'audio' ? 'flex' : 'none';
    document.getElementById('transcript-options').style.display = mode === 'transcript' ? 'flex' : 'none';

    // Update download button text
    const btnText = document.getElementById('video-download-btn-text');
    const labels = {
        video: 'Download Video',
        audio: 'Download Audio',
        transcript: 'Get Transcript',
    };
    btnText.textContent = labels[mode] || 'Download';

    // Disable transcript if no subs available
    const transcriptBtn = document.getElementById('mode-transcript');
    if (currentVideoData && !currentVideoData.has_subtitles) {
        transcriptBtn.classList.add('disabled');
        transcriptBtn.title = 'No subtitles available for this video';
    } else {
        transcriptBtn.classList.remove('disabled');
        transcriptBtn.title = '';
    }
}

// ==========================================
// VIDEO MODE — Start Download
// ==========================================
async function startVideoDownload() {
    if (!currentVideoData) return;

    // Prevent transcript if no subs
    if (currentDownloadMode === 'transcript' && !currentVideoData.has_subtitles) {
        showVideoError('No subtitles or captions available for this video.');
        return;
    }

    const body = {
        video_id: currentVideoData.id,
        title: currentVideoData.title,
        mode: currentDownloadMode,
    };

    if (currentDownloadMode === 'video') {
        body.video_quality = document.getElementById('video-quality-select').value;
    } else if (currentDownloadMode === 'audio') {
        body.audio_format = document.getElementById('video-audio-format').value;
        body.audio_quality = document.getElementById('video-audio-quality').value;
    }

    // Hide previous results
    transcriptResult.style.display = 'none';
    videoFilesSection.style.display = 'none';

    try {
        const res = await fetch('/api/video/download', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || 'Failed to start download');

        showVideoProgress(currentVideoData);
        connectVideoSSE(data.job_id);
    } catch (err) {
        showVideoError(err.message);
    }
}

// ==========================================
// VIDEO MODE — Progress (SSE)
// ==========================================
function showVideoProgress(videoData) {
    videoProgressSection.style.display = 'block';
    videoProgressList.innerHTML = '';

    const modeLabels = { video: 'Downloading video', audio: 'Downloading audio', transcript: 'Fetching transcript' };
    document.getElementById('video-progress-title').textContent = modeLabels[currentDownloadMode] || 'Downloading...';
    videoProgressSummary.textContent = '';

    const item = document.createElement('div');
    item.className = 'progress-item';
    item.id = `vprogress-${videoData.id}`;
    item.innerHTML = `
        <div class="progress-icon downloading">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                <polyline points="7 10 12 15 17 10"></polyline>
                <line x1="12" y1="15" x2="12" y2="3"></line>
            </svg>
        </div>
        <div class="progress-item-info">
            <div class="progress-item-title">${escapeHtml(videoData.title)}</div>
            <div class="progress-item-status">Starting...</div>
            <div class="progress-bar-container">
                <div class="progress-bar-fill" style="width: 0%"></div>
            </div>
        </div>
    `;
    videoProgressList.appendChild(item);

    videoProgressSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function connectVideoSSE(jobId) {
    const eventSource = new EventSource(`/api/video/download/progress/${jobId}`);

    eventSource.addEventListener('progress', (e) => {
        const data = JSON.parse(e.data);
        const item = document.getElementById(`vprogress-${data.video_id}`);
        if (!item) return;

        const fill = item.querySelector('.progress-bar-fill');
        const statusEl = item.querySelector('.progress-item-status');
        fill.style.width = `${data.percent}%`;
        statusEl.textContent = data.speed
            ? `${data.percent.toFixed(1)}% — ${data.speed}`
            : `${data.percent.toFixed(1)}%`;
    });

    eventSource.addEventListener('complete', (e) => {
        const data = JSON.parse(e.data);
        const item = document.getElementById(`vprogress-${data.video_id}`);
        if (item) {
            const fill = item.querySelector('.progress-bar-fill');
            const statusEl = item.querySelector('.progress-item-status');
            const icon = item.querySelector('.progress-icon');
            fill.style.width = '100%';
            fill.classList.add('complete');
            statusEl.textContent = `✓ ${data.filename}`;
            icon.className = 'progress-icon done';
            icon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
        }

        videoProgressSummary.textContent = 'Complete';

        // Handle transcript result
        if (data.mode === 'transcript' && data.content) {
            showTranscriptResult(data);
        } else if (data.filename) {
            showVideoFile(data.filename);
        }
    });

    eventSource.addEventListener('error', (e) => {
        if (e.data) {
            const data = JSON.parse(e.data);
            const item = document.getElementById(`vprogress-${data.video_id}`);
            if (item) {
                const statusEl = item.querySelector('.progress-item-status');
                const icon = item.querySelector('.progress-icon');
                statusEl.textContent = `✗ ${data.error}`;
                icon.className = 'progress-icon error';
                icon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>`;
            }
            videoProgressSummary.textContent = 'Failed';
        }
    });

    eventSource.addEventListener('done', () => {
        eventSource.close();
    });

    eventSource.onerror = () => {
        eventSource.close();
        videoProgressSummary.textContent = 'Connection lost';
    };
}

// ==========================================
// VIDEO MODE — Results
// ==========================================
function showTranscriptResult(data) {
    transcriptResult.style.display = 'block';
    document.getElementById('transcript-text').textContent = data.content;
    document.getElementById('transcript-lang').textContent = data.language ? data.language.toUpperCase() : '';

    // Save button
    const saveBtn = document.getElementById('save-transcript-btn');
    saveBtn.href = `/api/download/file/${encodeURIComponent(data.filename)}`;
    saveBtn.download = data.filename;

    transcriptResult.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function copyTranscript() {
    const text = document.getElementById('transcript-text').textContent;
    navigator.clipboard.writeText(text).then(() => {
        const btn = document.getElementById('copy-transcript-btn');
        const originalHTML = btn.innerHTML;
        btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"></polyline></svg> Copied!`;
        setTimeout(() => { btn.innerHTML = originalHTML; }, 2000);
    });
}

function showVideoFile(filename) {
    videoFilesSection.style.display = 'block';
    videoFilesList.innerHTML = '';

    const item = document.createElement('div');
    item.className = 'file-item';

    // Pick icon based on extension
    const ext = filename.split('.').pop().toLowerCase();
    let iconSvg = '';
    if (['mp4', 'webm', 'mkv'].includes(ext)) {
        iconSvg = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><polygon points="23 7 16 12 23 17 23 7"></polygon><rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect></svg>`;
    } else if (['m4a', 'mp3', 'wav', 'aac', 'ogg'].includes(ext)) {
        iconSvg = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>`;
    } else {
        iconSvg = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"></path><polyline points="13 2 13 9 20 9"></polyline></svg>`;
    }

    item.innerHTML = `
        <div class="file-info">
            ${iconSvg}
            <span class="file-name">${escapeHtml(filename)}</span>
        </div>
        <a class="file-download-btn" href="/api/download/file/${encodeURIComponent(filename)}" download>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                <polyline points="7 10 12 15 17 10"></polyline>
                <line x1="12" y1="15" x2="12" y2="3"></line>
            </svg>
            Save
        </a>
    `;
    videoFilesList.appendChild(item);
    videoFilesSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ==========================================
// UI Helpers — Playlist Mode (existing)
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

// ==========================================
// UI Helpers — Video Mode
// ==========================================
function setVideoLoading(loading) {
    videoLoadBtn.disabled = loading;
    videoLoadBtn.querySelector('.btn-text').style.display = loading ? 'none' : '';
    videoLoadBtn.querySelector('.btn-spinner').style.display = loading ? 'flex' : 'none';
    if (loading) {
        videoInputHint.textContent = 'Fetching video info...';
    } else {
        videoInputHint.textContent = 'Paste a YouTube video URL to download its video, audio, or transcript';
    }
}

function showVideoError(message) {
    videoErrorText.textContent = message;
    videoErrorBanner.style.display = 'flex';
}

function hideVideoError() {
    videoErrorBanner.style.display = 'none';
}

// ==========================================
// Shared Helpers
// ==========================================
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}
