/* ============================== GUEST FEATURE CONFIGURATION ============================== */

const GUEST_FEATURE_API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
const guestFeatureRoot = document.getElementById('guestFeatureContent');
let guestFeatureMap = null;

/* ============================== SAFE DOM HELPERS ============================== */

function guestFeatureElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined && text !== null) element.textContent = String(text);
    return element;
}

async function guestFeatureGet(path) {
    const response = await fetch(`${GUEST_FEATURE_API_BASE_URL}${path}`, { credentials: 'include', headers: { 'Accept': 'application/json' } });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'Unable to load public information.');
    return data;
}

function showGuestFeatureError(message) {
    guestFeatureRoot.replaceChildren(guestFeatureElement('p', 'feature-empty-state', message));
}

/* ============================== PUBLIC ANNOUNCEMENTS ============================== */

async function loadGuestAnnouncements() {
    document.getElementById('guestFeatureTitle').textContent = 'Public Announcements';
    document.getElementById('guestFeatureDescription').textContent = 'Official announcements published for public access.';
    try {
        const data = await guestFeatureGet('/api/resident/features/announcements/public');
        const announcements = data.announcements || [];
        if (!announcements.length) return showGuestFeatureError('No public announcements are currently available.');
        const fragment = document.createDocumentFragment();
        announcements.forEach(item => {
            const card = guestFeatureElement('article', 'guest-public-record');
            card.append(
                guestFeatureElement('h2', '', item.title),
                guestFeatureElement('small', '', `${item.priority || 'Normal'} · ${item.category || 'Community update'} · ${item.published_at ? new Date(item.published_at).toLocaleString() : 'Publication date unavailable'}`),
                guestFeatureElement('p', '', item.body || ''),
                guestFeatureElement('small', '', item.expires_at ? `Expires: ${new Date(item.expires_at).toLocaleString()}` : 'No expiration date recorded')
            );
            fragment.appendChild(card);
        });
        guestFeatureRoot.replaceChildren(fragment);
    } catch (error) { showGuestFeatureError(error.message); }
}

/* ============================== PUBLIC EVACUATION CENTERS ============================== */

async function loadGuestEvacuationCenters() {
    document.getElementById('guestFeatureTitle').textContent = 'Evacuation Centers';
    document.getElementById('guestFeatureDescription').textContent = 'Publicly available evacuation-center locations and confirmed occupancy information.';
    try {
        const data = await guestFeatureGet('/api/resident/features/evacuation-centers');
        const centers = data.centers || [];
        if (!centers.length) return showGuestFeatureError('No evacuation-center information is currently available.');
        const fragment = document.createDocumentFragment();
        const mapped = centers.filter(item => item.latitude !== null && item.latitude !== undefined && item.longitude !== null && item.longitude !== undefined && Number.isFinite(Number(item.latitude)) && Number.isFinite(Number(item.longitude)));
        let mapElement = null;
        if (mapped.length) {
            mapElement = guestFeatureElement('div', 'guest-evacuation-map');
            mapElement.id = 'guestFeatureEvacuationMap';
            mapElement.setAttribute('role', 'application');
            mapElement.setAttribute('aria-label', 'Map of public evacuation centers');
            fragment.appendChild(mapElement);
        }

        centers.forEach(item => {
            const capacity = Number(item.capacity);
            const occupancy = Number(item.occupancy);
            const valid = item.capacity !== null && item.capacity !== undefined && Number.isFinite(capacity) && capacity > 0 && item.occupancy !== null && item.occupancy !== undefined && Number.isFinite(occupancy) && occupancy >= 0;
            const percent = valid ? Math.min(100, Math.round(occupancy / capacity * 100)) : null;
            const tone = item.status === 'Full' || percent === 100 ? 'full' : percent !== null && percent > 75 ? 'almost-full' : percent !== null && percent > 25 ? 'available' : percent !== null ? 'low' : 'unknown';
            const label = percent === null ? 'Occupancy unavailable' : tone === 'full' ? 'Full' : tone === 'almost-full' ? 'Almost full' : tone === 'available' ? 'Available' : 'Low occupancy';
            const card = guestFeatureElement('article', 'guest-public-record');
            card.append(
                guestFeatureElement('h2', '', item.center_name || 'Evacuation Center'),
                guestFeatureElement('small', '', `${item.barangay_name || 'Barangay not specified'} · ${item.status || 'Unknown'}`),
                guestFeatureElement('p', '', item.address || 'Address not recorded.'),
                guestFeatureElement('span', `guest-occupancy-badge guest-occupancy-${tone}`, percent === null ? label : `${percent}% · ${label}`),
                guestFeatureElement('p', '', valid ? `${occupancy} / ${capacity} occupants` : label),
                guestFeatureElement('small', '', item.capacity_source ? `Capacity source: ${item.capacity_source}` : 'Capacity source not recorded.')
            );
            fragment.appendChild(card);
        });
        guestFeatureRoot.replaceChildren(fragment);

        if (mapElement && window.L) {
            if (guestFeatureMap) guestFeatureMap.remove();
            guestFeatureMap = L.map(mapElement).setView([Number(mapped[0].latitude), Number(mapped[0].longitude)], 13);
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(guestFeatureMap);
            const points = [];
            mapped.forEach(item => {
                const point = [Number(item.latitude), Number(item.longitude)];
                const popup = guestFeatureElement('strong', '', item.center_name || 'Evacuation Center');
                L.marker(point).bindPopup(popup).addTo(guestFeatureMap);
                points.push(point);
            });
            if (points.length > 1) guestFeatureMap.fitBounds(points, { padding: [25, 25], maxZoom: 15 });
            window.setTimeout(() => guestFeatureMap && guestFeatureMap.invalidateSize(), 150);
        } else if (mapElement && !window.L) {
            mapElement.textContent = 'Map library unavailable. Center details remain listed below.';
        }
    } catch (error) { showGuestFeatureError(error.message); }
}

/* ============================== PUBLIC HOTLINES ============================== */

function loadGuestHotlines() {
    document.getElementById('guestFeatureTitle').textContent = 'Emergency Hotlines';
    document.getElementById('guestFeatureDescription').textContent = 'Contact emergency services directly when immediate assistance is required.';
    const card = guestFeatureElement('article', 'guest-public-record');
    card.append(guestFeatureElement('h2', '', 'Minglanilla MDRRMO'), guestFeatureElement('p', '', '24/7 Municipal Disaster Risk Reduction and Management Office hotline'));
    const link = guestFeatureElement('a', 'guest-hotline-link', '(032) 273-0000');
    link.href = 'tel:0322730000';
    card.appendChild(link);
    guestFeatureRoot.replaceChildren(card);
}

/* ============================== REGISTRATION-RESTRICTED FEATURES ============================== */

function loadGuestRestrictedFeature() {
    const parameters = new URLSearchParams(window.location.search);
    const feature = parameters.get('name') || 'This feature';
    document.getElementById('guestFeatureTitle').textContent = `${feature} requires registration`;
    document.getElementById('guestFeatureDescription').textContent = 'This service is connected to a resident account and is not available in guest mode.';
    const card = guestFeatureElement('section', 'guest-registration-prompt');
    card.append(
        guestFeatureElement('h2', '', 'Create a Resident Account'),
        guestFeatureElement('p', '', 'Register and verify your mobile number to access account-linked reports, household information, preparedness progress, assistance requests, hazard submissions, and your personal profile.'),
        guestFeatureElement('p', '', 'You can continue using Emergency SOS, public announcements, evacuation-center information, and emergency hotlines without registering.')
    );
    const link = guestFeatureElement('a', '', 'Create a Resident Account');
    link.href = '../Authentication/Register/register.html';
    card.appendChild(link);
    guestFeatureRoot.replaceChildren(card);
}

/* ============================== INITIALIZE GUEST FEATURE PAGE ============================== */

const guestFeatureParameters = new URLSearchParams(window.location.search);
const feature = guestFeatureParameters.get('feature') || 'announcements';
document.querySelectorAll('.bottom-nav-item').forEach(item => item.classList.remove('active'));
if (feature === 'announcements') document.querySelector('.bottom-nav-item[href*="feature=announcements"]')?.classList.add('active');
else if (feature === 'restricted' && guestFeatureParameters.get('name') === 'Personal Profile') document.querySelector('.bottom-nav-item[href*="Personal%20Profile"]')?.classList.add('active');
else document.querySelector('.bottom-nav-item[href*="screen=services"]')?.classList.add('active');
if (feature === 'announcements') loadGuestAnnouncements();
else if (feature === 'evacuation') loadGuestEvacuationCenters();
else if (feature === 'hotlines') loadGuestHotlines();
else if (feature === 'restricted') loadGuestRestrictedFeature();
else showGuestFeatureError('This public service is not available. Return to the Guest Dashboard.');
