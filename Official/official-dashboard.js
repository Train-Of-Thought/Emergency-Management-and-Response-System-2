/* ============================== OFFICIAL ANNOUNCEMENT WORKSPACE ============================== */
const API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
let csrfToken = sessionStorage.getItem('emrs.csrfToken') || '';
const form = document.getElementById('announcementForm');
const message = document.getElementById('announcementMessage');

async function request(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body) headers['Content-Type'] = 'application/json';
    if (options.method && options.method !== 'GET') {
        if (!csrfToken) {
            const tokenResponse = await fetch(`${API_BASE_URL}/api/csrf/token`, { credentials: 'include' });
            const tokenData = await tokenResponse.json();
            if (!tokenResponse.ok) throw new Error(tokenData.message || 'Unable to initialize security token.');
            csrfToken = tokenData.csrfToken;
            sessionStorage.setItem('emrs.csrfToken', csrfToken);
        }
        headers['X-CSRF-Token'] = csrfToken;
    }
    const response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers, credentials: 'include' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'The request could not be completed.');
    return data;
}

function formatDate(value) { return value ? new Date(value).toLocaleString() : 'Not available'; }
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])); }

async function loadProfile() {
    const data = await request('/api/official/profile');
    const p = data.profile;
    const scope = p.scope_type === 'Barangay' ? `Barangay scope: ${p.barangay_name}` : 'Municipality-wide scope';
    document.getElementById('officialIdentity').textContent = `${p.official_type}${p.organization_name ? ` · ${p.organization_name}` : ''}`;
    document.getElementById('officialScope').textContent = `${scope}. All announcements require approval before publication.`;
}

async function loadAnnouncements() {
    const target = document.getElementById('myAnnouncements');
    target.innerHTML = '<p class="muted">Loading…</p>';
    const data = await request('/api/official/announcements');
    if (!data.announcements.length) { target.innerHTML = '<p class="muted">You have not submitted any announcements yet.</p>'; return; }
    target.innerHTML = data.announcements.map(a => `<article class="announcement-card"><h3>${escapeHtml(a.title)}</h3><div class="announcement-meta"><span class="status-pill">${escapeHtml(a.publication_status)}</span><span>${escapeHtml(a.priority)}</span><span>${escapeHtml(a.audience === 'Barangay' ? 'Barangay-scoped' : 'Public / municipality-wide')}</span></div><p>${escapeHtml(a.body).slice(0, 360)}${a.body.length > 360 ? '…' : ''}</p><div class="announcement-meta"><span>Submitted: ${escapeHtml(formatDate(a.created_at))}</span>${a.published_at ? `<span>Published: ${escapeHtml(formatDate(a.published_at))}</span>` : ''}</div></article>`).join('');
}

form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = document.getElementById('submitAnnouncement');
    button.disabled = true; button.textContent = 'Submitting…'; message.textContent = '';
    try {
        const expiry = document.getElementById('announcementExpiry').value;
        const result = await request('/api/official/announcements', { method: 'POST', body: JSON.stringify({
            title: document.getElementById('announcementTitle').value,
            category: document.getElementById('announcementCategory').value,
            priority: document.getElementById('announcementPriority').value,
            body: document.getElementById('announcementBody').value,
            expiresAt: expiry ? new Date(expiry).toISOString() : null
        }) });
        message.textContent = result.message;
        form.reset(); await loadAnnouncements();
    } catch (error) { message.textContent = error.message; }
    finally { button.disabled = false; button.textContent = 'Submit for Approval'; }
});

document.getElementById('refreshAnnouncements').addEventListener('click', () => loadAnnouncements().catch(error => { document.getElementById('myAnnouncements').textContent = error.message; }));
document.getElementById('officialLogout').addEventListener('click', async () => {
    try { await request('/api/session/logout', { method: 'POST' }); } catch (_) { /* Redirect even if the session has already expired. */ }
    sessionStorage.removeItem('emrs.csrfToken'); window.location.href = '../Authentication/Staff/staff-login.html';
});

Promise.all([loadProfile(), loadAnnouncements()]).catch(error => { document.getElementById('officialScope').textContent = error.message; });
