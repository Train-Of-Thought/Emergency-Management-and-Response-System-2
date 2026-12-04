/* ============================== OFFICIAL PUBLISHER ADMINISTRATION ============================== */
const API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
let csrfToken = sessionStorage.getItem('emrs.csrfToken') || '';
const $ = id => document.getElementById(id);
async function api(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body) headers['Content-Type'] = 'application/json';
    if (options.method && options.method !== 'GET') {
        if (!csrfToken) { const tokenResponse = await fetch(`${API_BASE_URL}/api/csrf/token`, { credentials: 'include' }); const tokenData = await tokenResponse.json(); if (!tokenResponse.ok) throw new Error(tokenData.message || 'Security token unavailable.'); csrfToken = tokenData.csrfToken; sessionStorage.setItem('emrs.csrfToken', csrfToken); }
        headers['X-CSRF-Token'] = csrfToken;
    }
    const response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers, credentials: 'include' });
    const data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data.message || 'Request failed.'); return data;
}
function esc(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function date(v) { return v ? new Date(v).toLocaleString() : '—'; }

async function loadBarangays() {
    const data = await api('/api/registration/barangays');
    $('barangayId').innerHTML = '<option value="">Select barangay</option>' + data.barangays.map(b => `<option value="${b.barangay_id}">${esc(b.barangay_name)}</option>`).join('');
}
function updateScopeFields() {
    const type = $('officialType').value;
    if (type === 'Barangay Captain') $('scopeType').value = 'Barangay';
    if (type === 'Mayor / Municipal Official') $('scopeType').value = 'Municipality';
    $('scopeType').disabled = type !== 'Emergency Agency';
    $('organizationName').required = type === 'Emergency Agency';
    $('scopeType').dispatchEvent(new Event('change'));
}
function updateBarangayVisibility() {
    const barangay = $('scopeType').value === 'Barangay';
    $('barangayId').disabled = !barangay;
    $('barangayId').required = barangay;
}

async function loadPublishers() {
    const target = $('publisherList'); target.textContent = 'Loading…';
    const data = await api('/api/administrator/official-publishers');
    if (!data.publishers.length) { target.innerHTML = '<p class="muted">No official publisher appointments have been created.</p>'; return; }
    target.innerHTML = data.publishers.map(p => {
        const canReview = p.appointment_status === 'Pending';
        return `<article class="record-card"><h3>${esc(p.full_name || `Account #${p.user_id}`)}</h3><div class="record-meta"><span class="state-pill">${esc(p.appointment_status)}</span><span>${esc(p.official_type)}</span><span>${esc(p.organization_name || '')}</span><span>${esc(p.scope_type === 'Barangay' ? p.barangay_name : 'Municipality-wide')}</span><span>${esc(p.mobile_number)}</span></div><p class="muted">Created: ${esc(date(p.created_at))}</p>${canReview ? `<div class="record-actions"><button class="approve" data-review-publisher="${p.user_id}" data-decision="Approved">Approve appointment</button><button class="reject" data-review-publisher="${p.user_id}" data-decision="Rejected">Reject</button></div>` : ''}</article>`;
    }).join('');
}
async function loadPendingAnnouncements() {
    const target = $('pendingAnnouncements'); target.textContent = 'Loading…';
    const data = await api('/api/administrator/announcements/pending');
    if (!data.announcements.length) { target.innerHTML = '<p class="muted">There are no announcements awaiting approval.</p>'; return; }
    target.innerHTML = data.announcements.map(a => `<article class="record-card"><h3>${esc(a.title)}</h3><div class="record-meta"><span class="state-pill">Pending approval</span><span>${esc(a.official_type || 'Official')}</span><span>${esc(a.full_name || `Account #${a.created_by}`)}</span><span>${esc(a.audience === 'Barangay' ? a.barangay_name : 'Municipality-wide public')}</span><span>${esc(a.priority)}</span></div><p>${esc(a.body)}</p><p class="muted">Category: ${esc(a.category)} · Submitted: ${esc(date(a.created_at))}</p><div class="record-actions"><button class="approve" data-review-announcement="${a.announcement_id}" data-decision="Publish">Approve and publish</button><button class="reject" data-review-announcement="${a.announcement_id}" data-decision="Reject">Reject</button></div></article>`).join('');
}

$('officialType').addEventListener('change', updateScopeFields); $('scopeType').addEventListener('change', updateBarangayVisibility);
async function searchResidents() {
    const term = $('residentSearch').value.trim();
    if (term.length < 2) { $('publisherMessage').textContent = 'Enter at least two characters to search.'; return; }
    $('residentDetails').textContent = 'Searching eligible Resident accounts…';
    try {
        const data = await api(`/api/administrator/official-publishers/resident-accounts?search=${encodeURIComponent(term)}`);
        $('residentId').innerHTML = '<option value="">Select an eligible Resident</option>' + data.residents.map(r => {
            const name = [r.first_name, r.middle_name, r.surname].filter(Boolean).join(' ');
            return `<option value="${r.user_id}">${esc(name)} · ${esc(r.mobile_number)} · Account #${r.user_id} · ${esc(r.barangay_name)}</option>`;
        }).join('');
        $('residentDetails').textContent = data.residents.length ? `${data.residents.length} eligible Resident account(s) found.` : 'No eligible Resident accounts found. Confirm registration, mobile verification, and profile completion.';
    } catch (error) { $('residentDetails').textContent = error.message; }
}
$('searchResidents').addEventListener('click', searchResidents);
$('residentSearch').addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); searchResidents(); } });
$('residentId').addEventListener('change', () => {
    const selected = $('residentId').selectedOptions[0];
    if (selected && selected.value) $('residentDetails').textContent = `Selected: ${selected.textContent}. This Resident's login credentials and account status will not be changed.`;
});
$('publisherForm').addEventListener('submit', async event => {
    event.preventDefault(); const button = $('createPublisher'); button.disabled = true; $('publisherMessage').textContent = '';
    try {
        const data = await api('/api/administrator/official-publishers', { method: 'POST', body: JSON.stringify({
            userId: Number($('residentId').value), officialType: $('officialType').value,
            organizationName: $('organizationName').value, scopeType: $('scopeType').value,
            barangayId: $('scopeType').value === 'Barangay' ? $('barangayId').value : null
        }) });
        $('publisherMessage').textContent = data.message;
        event.target.reset(); $('residentId').innerHTML = '<option value="">Search and select a Resident</option>';
        updateScopeFields(); updateBarangayVisibility(); await loadPublishers();
    } catch (error) { $('publisherMessage').textContent = error.message; }
    finally { button.disabled = false; }
});

document.addEventListener('click', async event => {
    const publisherButton = event.target.closest('[data-review-publisher]');
    const announcementButton = event.target.closest('[data-review-announcement]');
    if (publisherButton) {
        const reason = publisherButton.dataset.decision === 'Rejected' ? window.prompt('Reason for rejecting this appointment:') : '';
        if (publisherButton.dataset.decision === 'Rejected' && reason === null) return;
        publisherButton.disabled = true;
        try { await api(`/api/administrator/official-publishers/${publisherButton.dataset.reviewPublisher}/review`, { method: 'PATCH', body: JSON.stringify({ decision: publisherButton.dataset.decision, reason: reason || '' }) }); await loadPublishers(); }
        catch (error) { window.alert(error.message); publisherButton.disabled = false; }
    }
    if (announcementButton) {
        const reason = announcementButton.dataset.decision === 'Reject' ? window.prompt('Reason for rejecting this announcement:') : '';
        if (announcementButton.dataset.decision === 'Reject' && reason === null) return;
        announcementButton.disabled = true;
        try { await api(`/api/administrator/announcements/${announcementButton.dataset.reviewAnnouncement}/review`, { method: 'PATCH', body: JSON.stringify({ decision: announcementButton.dataset.decision, reason: reason || '' }) }); await loadPendingAnnouncements(); }
        catch (error) { window.alert(error.message); announcementButton.disabled = false; }
    }
});
$('refreshPublishers').addEventListener('click', () => loadPublishers().catch(e => $('publisherList').textContent = e.message));
$('refreshAnnouncements').addEventListener('click', () => loadPendingAnnouncements().catch(e => $('pendingAnnouncements').textContent = e.message));
updateScopeFields(); updateBarangayVisibility();
Promise.all([loadBarangays(), loadPublishers(), loadPendingAnnouncements()]).catch(error => { $('publisherMessage').textContent = error.message; });
