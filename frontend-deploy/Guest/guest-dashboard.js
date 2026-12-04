/* ============================== GUEST DASHBOARD CONFIGURATION ============================== */

const GUEST_API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
const guestScreens = document.getElementById('dashboardScreens');
let guestCsrfToken = sessionStorage.getItem('emrs.csrfToken');
let guestCountdown = null;
let guestCountdownInterval = null;
let guestSOSCancelled = false;
let guestSOSSubmittedThisRun = false;
let guestHoldTimer = null;
let guestHoldProgress = null;
let guestHoldStart = 0;
let guestIsHolding = false;
let guestLocation = { latitude: null, longitude: null, locationStatus: 'Unavailable' };
let guestLocationPromise = null;
let guestMap = null;
let guestMapLayer = null;
let guestTrackingTimer = null;

/* ============================== SOS CATEGORY OPTIONS ============================== */
async function loadGuestSOSCategories() {
    const select = document.getElementById('guestSOSCategory');
    if (!select) return;
    try {
        const response = await fetch(`${GUEST_API_BASE_URL}/api/emergency-reports/sos-categories`, { cache: 'no-store' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Category list unavailable.');
        select.replaceChildren(new Option('Not sure / Skip for now', ''));
        (data.categories || []).forEach(category => select.add(new Option(category.category_name, category.category_id)));
    } catch (error) { console.warn('SOS categories unavailable:', error.message); }
}
function guestSOSCategoryPayload() {
    const select = document.getElementById('guestSOSCategory');
    const description = document.getElementById('guestSOSCategoryDescription');
    const isOther = select?.selectedOptions?.[0]?.textContent?.trim().toLowerCase() === 'other';
    const text = description?.value.trim() || '';
    return isOther && !text ? { categoryId: null, categoryDescription: null } : { categoryId: select?.value ? Number(select.value) : null, categoryDescription: isOther ? text : null };
}

/* ============================== SHARED REQUEST HELPERS ============================== */

async function guestGetCsrf() {
    if (guestCsrfToken) return guestCsrfToken;
    const response = await fetch(`${GUEST_API_BASE_URL}/api/csrf/token`, { credentials: 'include' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Unable to initialize request security.');
    guestCsrfToken = data.csrfToken;
    sessionStorage.setItem('emrs.csrfToken', guestCsrfToken);
    return guestCsrfToken;
}

async function guestApi(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body) headers['Content-Type'] = 'application/json';
    if (options.method && options.method !== 'GET') headers['X-CSRF-Token'] = await guestGetCsrf();
    const response = await fetch(`${GUEST_API_BASE_URL}${path}`, { ...options, headers, credentials: 'include' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'The request could not be completed.');
    return data;
}

/* ============================== DASHBOARD SCREEN NAVIGATION ============================== */

document.querySelectorAll('[data-screen-target]').forEach(button => {
    button.addEventListener('click', () => {
        const target = document.getElementById(button.dataset.screenTarget);
        if (!target) return;
        if (target.id === 'guestTrackingScreen' && localStorage.getItem('emrs.guestSOSReference') && localStorage.getItem('emrs.guestSOSAccessToken')) {
            window.location.href = '../Emergency/sos-tracking.html?mode=guest';
            return;
        }
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        document.querySelectorAll('.bottom-nav-item').forEach(item => item.classList.toggle('active', item.dataset.screenTarget === target.id));
        if (target.id === 'guestTrackingScreen') startGuestTracking();
        else stopGuestTracking();
    });
});

/* ============================== GUEST SOS LOCATION AND SUBMISSION ============================== */

function getGuestLocation() {
    return new Promise(resolve => {
        if (!navigator.geolocation) return resolve({ latitude: null, longitude: null, locationStatus: 'Unavailable' });
        navigator.geolocation.getCurrentPosition(position => resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude, locationStatus: 'Available' }), error => resolve({ latitude: null, longitude: null, locationStatus: error.code === 1 ? 'Permission Denied' : error.code === 3 ? 'Timed Out' : 'Unavailable' }), { enableHighAccuracy: true, timeout: 6000, maximumAge: 15000 });
    });
}

function resetGuestHold() {
    clearTimeout(guestHoldTimer);
    clearInterval(guestHoldProgress);
    guestHoldTimer = null;
    guestHoldProgress = null;
    guestIsHolding = false;
    const button = document.getElementById('guestSosButton');
    button.classList.remove('holding');
    button.style.setProperty('--sos-progress', '0%');
    document.getElementById('sosHoldLabel').textContent = window.EMRSDashboardTranslate?.('holdThree') || 'Hold for 3 seconds';
}

function beginGuestHold(event) {
    if (guestIsHolding || (event.button !== undefined && event.button !== 0)) return;
    event.preventDefault();
    guestIsHolding = true;
    guestHoldStart = Date.now();
    const button = document.getElementById('guestSosButton');
    button.classList.add('holding');
    guestHoldProgress = setInterval(() => button.style.setProperty('--sos-progress', `${Math.min(100, (Date.now() - guestHoldStart) / 3000 * 100)}%`), 35);
    guestHoldTimer = setTimeout(() => { resetGuestHold(); beginGuestCountdown(); }, 3000);
}

function releaseGuestHold() {
    if (!guestIsHolding) return;
    resetGuestHold();
    document.getElementById('guestSosInstruction').textContent = 'Hold the SOS button for the full three seconds to begin.';
}

function beginGuestCountdown() {
    guestSOSCancelled = false;
    guestSOSSubmittedThisRun = false;
    const overlay = document.getElementById('guestSosOverlay');
    overlay.hidden = false;
    document.body.style.overflow = 'hidden';
    let seconds = 5;
    document.getElementById('guestCountdownNumber').textContent = seconds;
    document.getElementById('guestCountdownProgress').style.width = '100%';
    document.getElementById('guestCountdownLocation').textContent = 'Requesting your location permission...';
    guestLocation = { latitude: null, longitude: null, locationStatus: 'Checking' };
    guestLocationPromise = getGuestLocation();
    guestLocationPromise.then(location => {
        guestLocation = location;
        document.getElementById('guestCountdownLocation').textContent = location.locationStatus === 'Available' ? 'Your current location is ready to share.' : 'Location unavailable. You can still send the SOS alert.';
    });
    guestCountdownInterval = setInterval(() => {
        seconds -= 1;
        document.getElementById('guestCountdownNumber').textContent = seconds;
        document.getElementById('guestCountdownProgress').style.width = `${Math.max(0, seconds / 5 * 100)}%`;
        if (seconds <= 0) { clearInterval(guestCountdownInterval); guestCountdownInterval = null; submitGuestSOS(); }
    }, 1000);
}

async function submitGuestSOS() {
    try {
        if (guestLocation.locationStatus === 'Checking') guestLocation = await (guestLocationPromise || getGuestLocation());
        if (guestSOSCancelled) return;
        const cancelButton = document.getElementById('guestCancelSos');
        cancelButton.disabled = true;
        cancelButton.textContent = 'Sending alert...';
        const requestId = crypto.randomUUID();
        const data = await guestApi('/api/emergency-reports/sos', { method: 'POST', body: JSON.stringify({ requestId, ...guestLocation, ...guestSOSCategoryPayload() }) });
        guestSOSSubmittedThisRun = true;
        sessionStorage.setItem('emrs.guestSOSReference', data.alert.reference_number);
        sessionStorage.setItem('emrs.guestSOSAccessToken', data.guestAccessToken);
        localStorage.setItem('emrs.guestSOSReference', data.alert.reference_number);
        localStorage.setItem('emrs.guestSOSAccessToken', data.guestAccessToken);
        document.getElementById('guestTrackingNav').classList.add('has-active-alert');
        document.getElementById('guestTrackingReferenceInput').value = data.alert.reference_number;
        document.getElementById('guestTrackingTokenInput').value = data.guestAccessToken;
        document.getElementById('guestCountdownTitle').textContent = 'SOS alert received';
        document.getElementById('guestCountdownMessage').textContent = data.message;
        document.getElementById('guestCountdownNumber').textContent = '✓';
        document.getElementById('guestCountdownProgress').style.width = '100%';
        document.getElementById('guestCountdownLocation').textContent = `Tracking reference: ${data.alert.reference_number}. Your private tracking access has been saved in this browser. Keep this device secure; anyone with access to it may be able to reopen tracking.`;
        document.getElementById('guestCancelSos').disabled = false;
        document.getElementById('guestCancelSos').textContent = 'Open live tracking';
        document.getElementById('guestCancelSos').onclick = () => {
            document.getElementById('guestSosOverlay').hidden = true;
            document.body.style.overflow = '';
            window.location.href = '../Emergency/sos-tracking.html?mode=guest';
        };
        window.setTimeout(() => {
            if (guestSOSSubmittedThisRun && !document.getElementById('guestSosOverlay').hidden) {
                window.location.href = '../Emergency/sos-tracking.html?mode=guest';
            }
        }, 1800);
    } catch (error) {
        document.getElementById('guestCountdownTitle').textContent = 'SOS could not be confirmed';
        document.getElementById('guestCountdownMessage').textContent = error.message;
        document.getElementById('guestCountdownNumber').textContent = '!';
        document.getElementById('guestCountdownLocation').textContent = 'If this is an immediate emergency, call (032) 273-0000.';
        document.getElementById('guestCancelSos').disabled = false;
        document.getElementById('guestCancelSos').textContent = 'Close';
        document.getElementById('guestCancelSos').onclick = () => { document.getElementById('guestSosOverlay').hidden = true; document.body.style.overflow = ''; };
    }
}

document.getElementById('guestSosButton').addEventListener('pointerdown', beginGuestHold);
window.addEventListener('pointerup', releaseGuestHold);
window.addEventListener('pointercancel', releaseGuestHold);
window.addEventListener('blur', releaseGuestHold);
document.getElementById('guestSosButton').addEventListener('contextmenu', event => event.preventDefault());
document.getElementById('guestCancelSos').addEventListener('click', () => {
    if (guestSOSSubmittedThisRun) return;
    guestSOSCancelled = true;
    if (guestCountdownInterval) clearInterval(guestCountdownInterval);
    guestCountdownInterval = null;
    document.getElementById('guestSosOverlay').hidden = true;
    document.body.style.overflow = '';
});

/* ============================== GUEST SOS TRACKING ============================== */

function initializeGuestMap() {
    const element = document.getElementById('guestTrackingMap');
    if (!window.L || guestMap || !element) return;
    guestMap = L.map(element).setView([10.2447, 123.7967], 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(guestMap);
    guestMapLayer = L.layerGroup().addTo(guestMap);
}

async function refreshGuestTracking() {
    const reference = document.getElementById('guestTrackingReferenceInput').value.trim() || localStorage.getItem('emrs.guestSOSReference') || sessionStorage.getItem('emrs.guestSOSReference');
    const token = document.getElementById('guestTrackingTokenInput').value.trim() || localStorage.getItem('emrs.guestSOSAccessToken') || sessionStorage.getItem('emrs.guestSOSAccessToken');
    if (!reference || !token) {
        document.getElementById('guestTrackingReference').textContent = 'No guest SOS submitted';
        document.getElementById('guestTrackingMessage').textContent = 'Submit an SOS from the Home screen to receive a private tracking reference.';
        return;
    }
    try {
        const data = await guestApi(`/api/emergency-reports/guest-sos/${encodeURIComponent(reference)}`, { headers: { 'X-SOS-Access-Token': token } });
        const alert = data.alert;
        document.getElementById('guestTrackingReference').textContent = alert.reference_number;
        document.getElementById('guestTrackingStatus').textContent = alert.alert_status;
        document.getElementById('guestTrackingMessage').textContent = alert.dispatch_status ? `Response unit status: ${alert.dispatch_status}.` : 'Your alert is waiting for Dispatcher review and response-unit assignment.';
        const activeUnit = ['Assigned', 'Acknowledged', 'En Route', 'On Scene'].includes(alert.dispatch_status);
        document.getElementById('guestTrackingUnit').textContent = alert.unit_code ? `${activeUnit ? 'Assigned unit' : 'Previous unit'}: ${alert.unit_code} · ${alert.unit_type || 'Response unit'} · ${alert.dispatch_status}` : 'No response unit has been assigned yet.';
        if (alert.unit_location_updated_at) {
            const gpsUpdatedAt = new Date(alert.unit_location_updated_at);
            const gpsIsStale = Date.now() - gpsUpdatedAt.getTime() > 30000;
            document.getElementById('guestTrackingUpdated').textContent = `${activeUnit ? 'Responder GPS last updated' : 'Last GPS recorded from the previous response unit'}: ${gpsUpdatedAt.toLocaleString()}${activeUnit && gpsIsStale ? ' · Location may be stale; waiting for a newer GPS update.' : ''}`;
        } else {
            document.getElementById('guestTrackingUpdated').textContent = 'Responder GPS location will appear after Personnel begins sharing their location.';
        }
        const hasActiveUnitGPS = activeUnit && alert.unit_latitude !== null && alert.unit_latitude !== undefined;
        document.getElementById('guestMapStatus').textContent = hasActiveUnitGPS ? 'Showing the reported location and latest active responder GPS position.' : 'Waiting for an active response unit GPS update.';
        initializeGuestMap();
        if (guestMapLayer) {
            guestMapLayer.clearLayers();
            const bounds = [];
            if (alert.latitude !== null && alert.latitude !== undefined) {
                const point = [Number(alert.latitude), Number(alert.longitude)];
                L.circleMarker(point, { radius: 10, color: '#ffffff', weight: 3, fillColor: '#d94755', fillOpacity: 1 }).bindPopup('Reported emergency location').addTo(guestMapLayer);
                bounds.push(point);
            }
            if (hasActiveUnitGPS) {
                const point = [Number(alert.unit_latitude), Number(alert.unit_longitude)];
                L.circleMarker(point, { radius: 9, color: '#ffffff', weight: 3, fillColor: '#2877b8', fillOpacity: 1 }).bindPopup(`Responder · ${alert.unit_code || 'Response unit'}`).addTo(guestMapLayer);
                bounds.push(point);
            }
            if (bounds.length > 1) guestMap.fitBounds(bounds, { padding: [35, 35], maxZoom: 16 });
            else if (bounds.length === 1) guestMap.setView(bounds[0], 16);
            window.setTimeout(() => guestMap.invalidateSize(), 100);
        } else if (!window.L) {
            const coordinates = [];
            if (alert.latitude !== null && alert.latitude !== undefined) coordinates.push(`Reported location: ${Number(alert.latitude).toFixed(6)}, ${Number(alert.longitude).toFixed(6)}`);
            if (hasActiveUnitGPS) coordinates.push(`Responder location: ${Number(alert.unit_latitude).toFixed(6)}, ${Number(alert.unit_longitude).toFixed(6)}`);
            document.getElementById('guestTrackingMap').textContent = coordinates.join(' | ') || 'The interactive map could not load and GPS coordinates are unavailable.';
            document.getElementById('guestMapStatus').textContent = 'Map tiles are unavailable. Available GPS coordinates are shown instead.';
        }
    } catch (error) {
        document.getElementById('guestTrackingMessage').textContent = error.message;
    }
}

function startGuestTracking() {
    stopGuestTracking();
    refreshGuestTracking();
    guestTrackingTimer = setInterval(refreshGuestTracking, 10000);
}
function stopGuestTracking() {
    if (guestTrackingTimer) clearInterval(guestTrackingTimer);
    guestTrackingTimer = null;
}
document.getElementById('guestRefreshTracking').addEventListener('click', refreshGuestTracking);
document.getElementById('guestTrackingAccessForm').addEventListener('submit', async event => {
    event.preventDefault();
    const reference = document.getElementById('guestTrackingReferenceInput').value.trim();
    const token = document.getElementById('guestTrackingTokenInput').value.trim();
    if (reference && token) {
        localStorage.setItem('emrs.guestSOSReference', reference);
        localStorage.setItem('emrs.guestSOSAccessToken', token);
        sessionStorage.setItem('emrs.guestSOSReference', reference);
        sessionStorage.setItem('emrs.guestSOSAccessToken', token);
    }
    await refreshGuestTracking();
});

/* ============================== PUBLIC AND RESTRICTED FEATURE NAVIGATION ============================== */

document.querySelectorAll('[data-restricted]').forEach(button => button.addEventListener('click', () => {
    const featureName = button.dataset.restricted || 'Resident feature';
    window.location.href = `guest-feature.html?feature=restricted&name=${encodeURIComponent(featureName)}`;
}));

document.querySelectorAll('[data-public-feature]').forEach(button => button.addEventListener('click', () => {
    const featureName = button.dataset.publicFeature;
    window.location.href = `guest-feature.html?feature=${encodeURIComponent(featureName)}`;
}));

/* ============================== INITIALIZE GUEST DASHBOARD ============================== */

/* ============================== PUBLIC ANNOUNCEMENT PREVIEW ============================== */

async function loadGuestAnnouncementPreview() {
    const root = document.getElementById('guestPublicContent');
    root.replaceChildren();
    try {
        const data = await guestApi('/api/resident/features/announcements/public');
        const announcements = Array.isArray(data.announcements) ? data.announcements.slice(0, 3) : [];
        if (!announcements.length) {
            const empty = document.createElement('p');
            empty.className = 'tracking-note';
            empty.textContent = 'There are no current public municipality-wide announcements.';
            root.appendChild(empty);
            return;
        }
        announcements.forEach(item => {
            const card = document.createElement('article');
            card.className = `announcement-preview-card priority-${String(item.priority || 'normal').toLowerCase()}`;
            const heading = document.createElement('strong');
            heading.textContent = item.title || 'Public announcement';
            const meta = document.createElement('small');
            meta.textContent = `${item.priority || 'Normal'} · ${item.category || 'Community update'} · ${item.published_at ? new Date(item.published_at).toLocaleString() : 'Publication date unavailable'}`;
            const body = document.createElement('p');
            body.textContent = item.body || '';
            card.append(heading, meta, body);
            root.appendChild(card);
        });
    } catch (error) {
        const message = document.createElement('p');
        message.className = 'tracking-note';
        message.textContent = 'Public announcements could not be loaded right now. Please try again later.';
        root.appendChild(message);
    }
}

loadGuestAnnouncementPreview();
document.getElementById('guestSOSCategory')?.addEventListener('change', () => {
    const selected = document.getElementById('guestSOSCategory').selectedOptions[0];
    document.getElementById('guestSOSCategoryDescription').hidden = selected?.textContent?.trim().toLowerCase() !== 'other';
});
loadGuestSOSCategories();

if (localStorage.getItem('emrs.guestSOSReference') || sessionStorage.getItem('emrs.guestSOSReference')) {
    document.getElementById('guestTrackingNav').classList.add('has-active-alert');
    document.getElementById('guestTrackingReferenceInput').value = localStorage.getItem('emrs.guestSOSReference') || sessionStorage.getItem('emrs.guestSOSReference') || '';
    document.getElementById('guestTrackingTokenInput').value = localStorage.getItem('emrs.guestSOSAccessToken') || sessionStorage.getItem('emrs.guestSOSAccessToken') || '';
}


/* ============================== DEEP-LINKED DASHBOARD SCREEN ============================== */

const initialGuestScreen = new URLSearchParams(window.location.search).get('screen');
if (initialGuestScreen === 'tracking') {
    document.getElementById('guestTrackingNav').click();
} else if (initialGuestScreen === 'services') {
    document.querySelector('[data-screen-target="guestServicesScreen"]')?.click();
}
