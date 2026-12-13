/* ============================== API CONFIGURATION ============================== */

const API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
const featurePageTitle = document.getElementById('featurePageTitle');
const featurePageDescription = document.getElementById('featurePageDescription');
const featurePageContent = document.getElementById('featurePageContent');
const featureToast = document.getElementById('featureToast');
let csrfToken = sessionStorage.getItem('emrs.csrfToken');
let toastTimeout = null;

/* ============================== FEATURE DEFINITIONS ============================== */

const residentFeaturePages = {
    reports: {
        title: 'My Emergency Reports',
        description: 'Review emergency reports submitted through your registered resident account.'
    },
    alerts: {
        title: 'Alerts and Notifications',
        description: 'Review notifications delivered to your EMRS resident account.'
    },
    announcements: {
        title: 'Community Announcements',
        description: 'Read official announcements and public safety advisories relevant to the community.'
    },
    preparedness: {
        title: 'Emergency Preparedness',
        description: 'Review practical preparations that can help your household respond to emergencies.'
    },
    household: {
        title: 'Household Safety',
        description: 'Household information and safety coordination for registered residents.'
    },
    'community-map': {
        title: 'Community Map',
        description: 'Community safety information, official locations, and reviewed updates.'
    },
    evacuation: {
        title: 'Evacuation Centers',

        description: 'Find designated evacuation locations and their confirmed available information.'
    },
    assistance: {
        title: 'Community Assistance',
        description: 'Information about assistance needs and emergency support coordination.'
    },
    'hazard-watch': {
        title: 'Neighborhood Hazard Watch',
        description: 'Community observations that can be reviewed by authorized EMRS personnel.'
    },
    'official-publishing': {
        title: 'Official Announcement Publishing',
        description: 'Prepare community advisories within your approved official appointment and jurisdiction.'
    },
    profile: {
        title: 'My Profile',
        description: 'Review the personal and account information currently registered with EMRS.'
    },
    'evacuation-centers': {
        title: 'Evacuation Centers',
        description: 'Find designated evacuation locations and their confirmed available information.'
    },
    community: {
        title: 'Community Safety',
        description: 'Community safety information and official updates.'
    }
};

/* ============================== MESSAGE DISPLAY ============================== */

function showFeatureToast(message) {
    featureToast.textContent = message;
    featureToast.classList.add('visible');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(function () {
        featureToast.classList.remove('visible');
    }, 4000);
}

/* ============================== RETURN TO ACTIVE SOS ============================== */

function addBackToSosTrackingLink() {
    const backLink = createElement(
        'a',
        'feature-back-link feature-back-to-sos',
        '← Back to SOS Tracking'
    );

    backLink.href = '../resident-dashboard.html?screen=sosTrackingScreen';
    featurePageDescription.insertAdjacentElement('afterend', backLink);
}

/* ============================== API REQUEST ============================== */

async function ensureCsrfToken() {
    if (csrfToken) return csrfToken;

    let response;
    try {
        response = await fetch(`${API_BASE_URL}/api/csrf/token`, { credentials: 'include' });
    } catch (networkError) {
        throw new Error(`Cannot reach the EMRS API at ${API_BASE_URL}. Confirm the backend is running and FRONTEND_ORIGIN exactly matches ${window.location.origin}. Open this page through a local web server, not file://.`);
    }
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(data.message || 'Your sign-in session needs to be renewed.');
    }

    csrfToken = data.csrfToken;
    sessionStorage.setItem('emrs.csrfToken', csrfToken);
    return csrfToken;
}

async function residentFeatureRequest(path, options = {}) {
    const headers = { ...(options.headers || {}) };

    if (options.method && options.method !== 'GET') {
        headers['X-CSRF-Token'] = await ensureCsrfToken();
    }

    let response;
    try {
        response = await fetch(`${API_BASE_URL}${path}`, {
            ...options,
            headers,
            credentials: 'include'
        });
    } catch (networkError) {
        const origin = window.location.origin;
        throw new Error(
            `Cannot reach the EMRS API at ${API_BASE_URL}. ` +
            `Confirm that the backend is running and that FRONTEND_ORIGIN exactly matches ${origin}. ` +
            `Open the frontend through a local web server (not file://), then retry.`
        );
    }
    const data = await response.json().catch(() => ({}));

    if (response.status === 401) {
        window.location.href = '../../Authentication/Login/login.html';
        throw new Error('Your resident session has expired. Please sign in again.');
    }

    if (!response.ok) {
        throw new Error(data.message || 'Unable to load this EMRS service.');
    }

    return data;
}

/* ============================== SAFE CONTENT HELPERS ============================== */

function createElement(tagName, className, text) {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

function showEmptyState(message) {
    featurePageContent.replaceChildren(createElement('p', 'feature-empty-state', message));
}

function showServiceStatus(title, message) {
    const status = createElement('div', 'feature-service-status');
    status.append(createElement('strong', '', title), createElement('p', '', message));
    featurePageContent.replaceChildren(status);
}

/* ============================== RESIDENT REPORT HISTORY ============================== */

async function loadResidentReports() {
    try {
        const result = await residentFeatureRequest('/api/resident/reports');
        if (!Array.isArray(result.reports) || result.reports.length === 0) {
            showEmptyState('You have not submitted any emergency reports through this resident account yet. You can still submit an urgent emergency report without registering or signing in.');
            return;
        }
        const list = createElement('div', 'feature-record-list');
        result.reports.forEach(function (report) {
            const card = createElement('article', 'feature-record-card feature-resident-report-card');
            const status = createElement('span', `feature-record-status feature-status-chip feature-status-chip-${featureStatusClass(report.status)}`, report.status || 'Status unavailable');
            card.append(
                createElement('small', 'feature-record-meta', 'REPORT REFERENCE'),
                createElement('h2', '', report.reference_number || 'Reference unavailable'),
                status,
                createElement('strong', 'feature-resident-report-category', report.category_name || 'Emergency report'),
                createElement('small', 'feature-record-meta', `${report.barangay_name || 'Barangay unavailable'} · ${report.reported_at ? new Date(report.reported_at).toLocaleString() : 'Date unavailable'}`),
                createElement('p', '', report.description || 'No description provided.')
            );
            list.appendChild(card);
        });
        featurePageContent.replaceChildren(list);
    } catch (error) {
        showEmptyState(`${error.message} Your report history has not been changed.`);
    }
}

/* ============================== RESIDENT NOTIFICATIONS ============================== */

async function loadResidentNotifications() {
    try {
        const result = await residentFeatureRequest('/api/resident/notifications');
        if (!Array.isArray(result.notifications) || result.notifications.length === 0) {
            showEmptyState('You do not have any notifications yet. New account notifications will appear here.');
            return;
        }
        const list = createElement('div', 'feature-record-list');
        const unreadCount = result.notifications.filter(item => !item.is_read).length;
        list.appendChild(createElement('p', 'feature-service-status', `${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}`));
        result.notifications.forEach(function (notification) {
            const card = createElement('article', `feature-record-card feature-notification-card ${notification.is_read ? 'is-read' : 'is-unread'}`);
            card.append(
                createElement('span', `feature-notification-state ${notification.is_read ? 'is-read' : 'is-unread'}`, notification.is_read ? 'Read' : 'Unread'),
                createElement('p', '', notification.message || 'Notification message unavailable.'),
                createElement('small', 'feature-record-meta', notification.created_at ? new Date(notification.created_at).toLocaleString() : 'Date unavailable')
            );
            if (!notification.is_read) {
                const markReadButton = featureButton('Mark as read', async function () {
                    markReadButton.disabled = true;
                    try {
                        await residentFeatureRequest(`/api/resident/notifications/${notification.notification_id}/read`, { method: 'PATCH' });
                        notification.is_read = true;
                        await loadResidentNotifications();
                        showFeatureToast('Notification marked as read.');
                    } catch (error) {
                        markReadButton.disabled = false;
                        showFeatureToast(error.message);
                    }
                });
                card.appendChild(markReadButton);
            }
            list.appendChild(card);
        });
        featurePageContent.replaceChildren(list);
    } catch (error) {
        showEmptyState(`${error.message} Your notifications have not been changed.`);
    }
}

/* ============================== RESIDENT PROFILE ============================== */

async function loadResidentProfile() {
    try {
        const result = await residentFeatureRequest('/api/resident/profile');
        const profile = result.profile || {};
        const fullName = [profile.first_name, profile.middle_name, profile.surname].filter(Boolean).join(' ') || 'Not available';
        const rows = [
            ['Full name', fullName], ['Mobile number', profile.mobile_number || 'Not available'],
            ['Mobile verification', profile.mobile_verified ? 'Verified' : 'Not verified'],
            ['Barangay', profile.barangay_name || 'Not available'], ['Complete address', profile.complete_address || 'Not available'],
            ['Account status', profile.account_status || 'Not available'], ['Identity verification', profile.verification_status || 'Not submitted']
        ];
        const details = createElement('dl', 'feature-profile-details');
        rows.forEach(function (row) {
            const item = createElement('div', 'feature-profile-item');
            item.append(createElement('dt', '', row[0]), createElement('dd', '', row[1] || 'Not available'));
            details.appendChild(item);
        });
        featurePageContent.replaceChildren(details, createElement('p', 'feature-service-status', 'This page displays the account information currently registered with EMRS. Contact an authorized administrator if any details need correction.'));
    } catch (error) {
        showEmptyState(`${error.message} Your profile information could not be retrieved.`);
    }
}

/* ============================== PREPAREDNESS CHECKLIST ============================== */


/* ============================== NEW RESIDENT FEATURE API VIEWS ============================== */

function featureField(labelText, inputType = 'text', placeholder = '') {
    const wrapper = createElement('label', 'feature-form-field');
    wrapper.appendChild(createElement('span', '', labelText));
    const field = document.createElement(
        inputType === 'textarea' ? 'textarea' : (inputType === 'select' ? 'select' : 'input')
    );
    if (inputType !== 'textarea' && inputType !== 'select') field.type = inputType;
    field.placeholder = placeholder;
    field.className = 'feature-form-input';
    wrapper.appendChild(field);
    return { wrapper, field };
}


function featureButton(label, onClick, extraClass = '') {
    const button = createElement('button', `feature-action-button ${extraClass}`.trim(), label);
    button.type = 'button';
    button.addEventListener('click', onClick);
    return button;
}

/* ============================== SHARED STATUS AND ROUTING HELPERS ============================== */

function featureStatusClass(value) {
    return String(value || 'unknown').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'unknown';
}


function addMapDirections(map, destination, routeLayer, button) {
    if (routeLayer.activeButton && routeLayer.activeButton !== button) {
        routeLayer.activeButton.dataset.routeActive = 'false';
        routeLayer.activeButton.textContent = 'Directions from my location';
    }
    if (button.dataset.routeActive === 'true') {
        routeLayer.clearLayers();
        routeLayer.activeButton = null;
        button.dataset.routeActive = 'false';
        button.textContent = 'Directions from my location';
        return;
    }
    if (!destination || !Number.isFinite(destination.lat) || !Number.isFinite(destination.lng)) {
        showFeatureToast('Directions are unavailable because this location has no valid coordinates.');
        return;
    }
    if (!navigator.geolocation) {
        showFeatureToast('Location access is not supported by this browser.');
        return;
    }
    button.disabled = true;
    button.textContent = 'Finding your location…';
    navigator.geolocation.getCurrentPosition(async function (position) {
        const origin = [position.coords.longitude, position.coords.latitude];
        const target = [destination.lng, destination.lat];
        button.textContent = 'Calculating route…';
        try {
            const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${origin.join(',')};${target.join(',')}?overview=full&geometries=geojson`);
            const data = await response.json();
            if (!response.ok || !data.routes || !data.routes.length) throw new Error('No driving route found.');
            routeLayer.clearLayers();
            const route = data.routes[0];
            const line = L.geoJSON(route.geometry, { style: { color: '#4bb7df', weight: 5, opacity: 0.85 } }).addTo(routeLayer);
            map.fitBounds(line.getBounds(), { padding: [28, 28] });
            const distance = route.distance >= 1000 ? `${(route.distance / 1000).toFixed(1)} km` : `${Math.round(route.distance)} m`;
            const duration = Math.max(1, Math.round(route.duration / 60));
            showFeatureToast(`Route: ${distance} · about ${duration} min driving`);
            button.textContent = 'Clear route';
            button.disabled = false;
            button.dataset.routeActive = 'true';
            routeLayer.activeButton = button;
        } catch (error) {
            showFeatureToast(error.message || 'Could not calculate a route. Try again.');
            button.disabled = false;
            button.textContent = 'Directions from my location';
        }
    }, function (error) {
        const message = error.code === 1 ? 'Location permission was denied. Allow location access to get directions.' : 'Your current location could not be determined. Try again.';
        showFeatureToast(message);
        button.disabled = false;
        button.textContent = 'Directions from my location';
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 });
}


function renderAnnouncementList(announcements, filters = {}) {
    const searchTerm = (filters.search || '').trim().toLowerCase();
    const selectedPriority = filters.priority || 'All';
    const filtered = announcements.filter(function (announcement) {
        const matchesSearch = !searchTerm ||
            `${announcement.title} ${announcement.body} ${announcement.category || ''}`.toLowerCase().includes(searchTerm);
        const matchesPriority = selectedPriority === 'All' || announcement.priority === selectedPriority;
        return matchesSearch && matchesPriority;
    });

    const root = createElement('div', 'feature-record-list');
    const controls = createElement('div', 'feature-filter-bar');
    const search = document.createElement('input');
    search.type = 'search';
    search.className = 'feature-form-input';
    search.placeholder = 'Search announcements';
    search.setAttribute('aria-label', 'Search announcements');
    search.value = filters.search || '';

    const priority = document.createElement('select');
    priority.className = 'feature-form-input';
    priority.setAttribute('aria-label', 'Filter announcements by priority');
    ['All', 'Normal', 'Important', 'Urgent', 'Critical'].forEach(function (value) {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = value === 'All' ? 'All priorities' : value;
        priority.appendChild(option);
    });
    priority.value = selectedPriority;
    controls.append(search, priority);
    root.appendChild(controls);

    const list = createElement('div', 'feature-record-list');
    if (!filtered.length) {
        list.appendChild(createElement('p', 'feature-empty-state',
            announcements.length ? 'No announcements match these filters.' : 'There are no published announcements to display at this time.'));
    }

    filtered.forEach(function (announcement) {
        const card = createElement('article', `feature-record-card feature-announcement-card announcement-priority-${featureStatusClass(announcement.priority || 'normal')} ${announcement.is_read === true ? 'is-read' : 'is-unread'}`);
        const priorityLabel = createElement('span', `feature-record-status feature-status-chip feature-status-chip-${featureStatusClass(announcement.priority || 'normal')}`, announcement.priority || 'Normal');
        const heading = createElement('h2', '', announcement.title);
        const body = createElement('p', '', announcement.body);
        const meta = createElement('small', 'feature-record-meta',
            `${announcement.category || 'Community update'} · ${announcement.published_at ? new Date(announcement.published_at).toLocaleString() : 'Publication time unavailable'}`);
        card.append(priorityLabel, heading, meta, body);

        if (announcement.is_read === false && announcement.announcement_id) {
            card.appendChild(featureButton('Mark as read', async function () {
                try {
                    await residentFeatureRequest(`/api/resident/features/announcements/${announcement.announcement_id}/read`, { method: 'POST' });
                    announcement.is_read = true;
                    renderAnnouncementList(announcements, { search: search.value, priority: priority.value });
                    showFeatureToast('Announcement marked as read.');
                } catch (error) { showFeatureToast(error.message); }
            }));
        } else if (announcement.is_read === true) {
            card.appendChild(createElement('span', 'feature-announcement-read-label', '✓ Read'));
        }
        list.appendChild(card);
    });

    search.addEventListener('input', function () {
        renderAnnouncementList(announcements, { search: search.value, priority: priority.value });
        const replacement = featurePageContent.querySelector('input[type="search"]');
        if (replacement) {
            replacement.focus();
            replacement.setSelectionRange(replacement.value.length, replacement.value.length);
        }
    });
    priority.addEventListener('change', function () {
        renderAnnouncementList(announcements, { search: search.value, priority: priority.value });
    });

    root.appendChild(list);
    featurePageContent.replaceChildren(root);
}


async function loadAnnouncements() {
    try {
        const result = await residentFeatureRequest('/api/resident/features/announcements');
        renderAnnouncementList(result.announcements || []);
    } catch (error) { showEmptyState(`${error.message} Announcements could not be loaded.`); }
}


async function loadPreparedness() {
    try {
        const result = await residentFeatureRequest('/api/resident/features/preparedness');
        const items = result.items || [];
        const root = createElement('div', 'feature-preparedness');
        const checklist = createElement('div', 'feature-preparedness-grid');
        const completedCount = items.filter(item => item.completed).length;
        const progressCard = createElement('section', 'feature-preparedness-progress-card');
        const score = createElement('strong', 'feature-score', `${completedCount} of ${items.length} preparations completed`);
        const percent = items.length ? Math.round(completedCount / items.length * 100) : 0;
        const progress = createElement('div', 'feature-preparedness-progress');
        progress.setAttribute('role', 'progressbar'); progress.setAttribute('aria-valuemin', '0'); progress.setAttribute('aria-valuemax', '100'); progress.setAttribute('aria-valuenow', String(percent));
        const fill = createElement('span', 'feature-preparedness-progress-fill'); fill.style.width = `${percent}%`; progress.appendChild(fill);
        progressCard.append(score, progress, createElement('small', 'feature-record-meta', `${percent}% ready · Your checklist is saved to your EMRS account.`));
        root.appendChild(progressCard);
        const iconForItem = label => {
            const text = String(label || '').toLowerCase();
            if (text.includes('water') || text.includes('food')) return '🥫';
            if (text.includes('first-aid') || text.includes('medicine')) return '🩹';
            if (text.includes('flashlight') || text.includes('radio') || text.includes('battery') || text.includes('power')) return '🔦';
            if (text.includes('route') || text.includes('evacuation') || text.includes('meeting')) return '🧭';
            if (text.includes('contact')) return '📞';
            if (text.includes('document')) return '📄';
            if (text.includes('bag') || text.includes('kit')) return '🎒';
            return '✓';
        };
        items.forEach(function (item) {
            const card = createElement('label', `feature-preparedness-card ${item.completed ? 'is-completed' : ''}`);
            const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.checked = item.completed === true;
            const icon = createElement('span', 'feature-preparedness-icon', iconForItem(item.label)); icon.setAttribute('aria-hidden', 'true');
            const textWrap = createElement('span', 'feature-preparedness-text');
            textWrap.append(createElement('strong', '', item.label || 'Preparation item'), createElement('small', 'feature-record-meta', item.completed ? 'Completed' : 'Not yet completed'));
            card.append(checkbox, icon, textWrap);
            checkbox.addEventListener('change', async function () {
                const previous = item.completed === true;
                checkbox.disabled = true;
                card.classList.toggle('is-saving', true);
                try {
                    const updated = await residentFeatureRequest(`/api/resident/features/preparedness/${encodeURIComponent(item.key)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ completed: checkbox.checked }) });
                    const latest = updated.items || items;
                    if (!updated.items) item.completed = checkbox.checked;
                    latest.forEach(entry => { const match = items.find(original => original.key === entry.key); if (match) match.completed = entry.completed; });
                    const count = latest.filter(entry => entry.completed).length;
                    const latestPercent = latest.length ? Math.round(count / latest.length * 100) : 0;
                    score.textContent = `${count} of ${latest.length} preparations completed`;
                    fill.style.width = `${latestPercent}%`;
                    progress.setAttribute('aria-valuenow', String(latestPercent));
                    textWrap.querySelector('small').textContent = checkbox.checked ? 'Completed' : 'Not yet completed';
                    card.classList.toggle('is-completed', checkbox.checked);
                    showFeatureToast('Checklist progress saved.');
                } catch (error) {
                    checkbox.checked = previous;
                    showFeatureToast(error.message);
                } finally { checkbox.disabled = false; card.classList.remove('is-saving'); }
            });
            checklist.appendChild(card);
        });
        root.appendChild(checklist);
        if (!items.length) checklist.appendChild(createElement('p', 'feature-empty-state', 'Your preparedness checklist is not available yet.'));
        featurePageContent.replaceChildren(root, createElement('p', 'feature-service-status', 'Mark items as you prepare. Changes are saved to your resident account so you can continue later.'));
    } catch (error) { showEmptyState(`${error.message} Preparedness progress could not be loaded.`); }
}


async function loadEvacuationCenters() {
    try {
        const result = await residentFeatureRequest('/api/resident/features/evacuation-centers');
        const centers = result.centers || [];
        const root = createElement('div', 'feature-record-list');
        const controls = createElement('div', 'feature-filter-bar');
        const search = document.createElement('input');
        search.type = 'search';
        search.className = 'feature-form-input';
        search.placeholder = 'Search by center, address, or barangay';
        search.setAttribute('aria-label', 'Search evacuation centers');
        const status = document.createElement('select');
        status.className = 'feature-form-input';
        status.setAttribute('aria-label', 'Filter evacuation centers by status');
        ['All', 'Open', 'Full', 'Closed', 'Unknown'].forEach(value => {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = value === 'All' ? 'All statuses' : value;
            status.appendChild(option);
        });
        controls.append(search, status);
        root.appendChild(controls);

        const mapToggle = featureButton('Show map', function () {
            mapPanel.hidden = !mapPanel.hidden;
            mapToggle.textContent = mapPanel.hidden ? 'Show map' : 'Hide map';
            if (!mapPanel.hidden && map && mapLocations.length) {
                requestAnimationFrame(() => map.invalidateSize());
            }
        });
        mapToggle.classList.add('feature-evacuation-map-toggle');
        root.appendChild(mapToggle);

        const mapPanel = createElement('section', 'feature-evacuation-map-panel');
        mapPanel.hidden = true;
        const mapStatus = createElement('p', 'feature-service-status', 'Map locations are based on evacuation center coordinates.');
        const mapContainer = createElement('div', 'resident-evacuation-map');
        mapContainer.setAttribute('role', 'application');
        mapContainer.setAttribute('aria-label', 'Map of evacuation centers');
        mapPanel.append(mapStatus, mapContainer);
        root.appendChild(mapPanel);

        const list = createElement('div', 'feature-evacuation-center-list');
        let expandedCenterId = null;
        let map = null;
        const mapLocations = centers.filter(center => center.latitude !== null && center.latitude !== undefined && center.longitude !== null && center.longitude !== undefined && Number.isFinite(Number(center.latitude)) && Number.isFinite(Number(center.longitude)));

        function occupancyInfo(center) {
            const max = Number(center.capacity);
            const current = Number(center.occupancy);
            if (center.capacity === null || center.capacity === undefined || !Number.isFinite(max) || max <= 0 || center.occupancy === null || center.occupancy === undefined || !Number.isFinite(current) || current < 0) {
                return { percent: null, label: 'Occupancy unavailable', tone: 'unknown', remaining: null };
            }
            const percent = Math.min(100, Math.round(current / max * 100));
            let tone = 'low';
            let label = 'Low occupancy';
            if (center.status === 'Full' || percent >= 100) { tone = 'full'; label = 'Full'; }
            else if (percent > 75) { tone = 'almost-full'; label = 'Almost full'; }
            else if (percent > 25) { tone = 'available'; label = 'Available'; }
            return { percent, label, tone, remaining: Math.max(0, max - current) };
        }

        function statusTone(center) {
            const statusValue = String(center.status || 'Unknown');
            if (statusValue === 'Closed') return 'closed';
            if (statusValue === 'Unknown') return 'unknown';
            return 'open';
        }

        function renderMap() {
            if (!window.L || map || !mapLocations.length) return;
            map = L.map(mapContainer).setView([Number(mapLocations[0].latitude), Number(mapLocations[0].longitude)], 13);
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                maxZoom: 19, attribution: '&copy; OpenStreetMap contributors'
            }).addTo(map);
            const markers = [];
            const routeLayer = L.layerGroup().addTo(map);
            mapLocations.forEach(center => {
                const info = occupancyInfo(center);
                const marker = L.marker([Number(center.latitude), Number(center.longitude)]).addTo(map);
                const popup = createElement('div', 'feature-map-popup');
                popup.append(
                    createElement('strong', '', center.center_name || 'Evacuation Center'),
                    createElement('p', '', center.address || 'Address unavailable'),
                    createElement('p', '', `Status: ${center.status || 'Unknown'}`),
                    createElement('p', '', info.percent === null ? 'Occupancy unavailable' : `Occupancy: ${info.percent}% (${info.label})`)
                );
                const destination = { lat: Number(center.latitude), lng: Number(center.longitude) };
                const directionsButton = featureButton('Directions from my location', function () { addMapDirections(map, destination, routeLayer, directionsButton); });
                popup.appendChild(directionsButton);
                marker.bindPopup(popup);
                markers.push([Number(center.latitude), Number(center.longitude)]);
            });
            if (markers.length === 1) map.setView(markers[0], 15);
            else if (markers.length > 1) map.fitBounds(markers, { padding: [25, 25], maxZoom: 15 });
            mapStatus.textContent = `${mapLocations.length} evacuation center(s) mapped. Directions use your browser location and an external routing service; EMRS does not save your GPS coordinates.`;
            requestAnimationFrame(() => map.invalidateSize());
        }


        function render() {
            list.replaceChildren();
            const term = search.value.trim().toLowerCase();
            const filtered = centers.filter(center => {
                const searchable = `${center.center_name || ''} ${center.address || ''} ${center.barangay_name || ''}`.toLowerCase();
                return (!term || searchable.includes(term)) && (status.value === 'All' || center.status === status.value);
            });
            if (!filtered.length) {
                list.appendChild(createElement('p', 'feature-empty-state',
                    centers.length ? 'No evacuation centers match these filters.' : 'No evacuation center records are available yet. EMRS will not display unconfirmed center or capacity information.'));
                return;
            }
            filtered.forEach(center => {
                const centerId = center.center_id ?? center.center_name;
                const info = occupancyInfo(center);
                const card = createElement('article', 'feature-evacuation-center-card');
                const header = createElement('button', 'feature-evacuation-center-summary');
                header.type = 'button';
                header.setAttribute('aria-expanded', String(expandedCenterId === centerId));
                const titleBlock = createElement('span', 'feature-evacuation-center-title-block');
                titleBlock.append(
                    createElement('strong', 'feature-evacuation-center-title', center.center_name || 'Evacuation Center'),
                    createElement('small', 'feature-record-meta', `${center.barangay_name || 'Barangay not specified'} · ${center.status || 'Unknown'}`)
                );
                const badges = createElement('span', 'feature-evacuation-center-badges');
                const statusBadge = createElement('span', `feature-evacuation-status-badge feature-status-${statusTone(center)}`, center.status || 'Unknown');
                badges.appendChild(statusBadge);
                const occupancyBadge = createElement('span', `feature-evacuation-occupancy-badge feature-occupancy-${info.tone}`, info.percent === null ? 'N/A' : `${info.percent}%`);
                badges.appendChild(occupancyBadge);
                const arrow = createElement('span', 'feature-evacuation-chevron', expandedCenterId === centerId ? '▴' : '▾');
                header.append(titleBlock, badges, arrow);
                header.addEventListener('click', function () {
                    expandedCenterId = expandedCenterId === centerId ? null : centerId;
                    render();
                });
                card.appendChild(header);

                if (expandedCenterId === centerId) {
                    const details = createElement('div', 'feature-evacuation-center-details');
                    details.appendChild(createElement('p', '', center.address || 'Address not recorded.'));
                    if (info.percent === null) details.appendChild(createElement('p', '', 'Occupancy percentage unavailable because confirmed capacity or occupant count is missing.'));
                    else {
                        const progress = createElement('div', `feature-evacuation-occupancy-progress feature-occupancy-${info.tone}`);
                        progress.setAttribute('role', 'progressbar');
                        progress.setAttribute('aria-valuemin', '0');
                        progress.setAttribute('aria-valuemax', '100');
                        progress.setAttribute('aria-valuenow', String(info.percent));
                        const fill = createElement('span', 'feature-evacuation-occupancy-fill');
                        fill.style.width = `${info.percent}%`;
                        progress.appendChild(fill);
                        details.append(progress, createElement('strong', 'feature-evacuation-occupancy-label', `${info.percent}% occupied · ${info.label}`));
                    }
                    if (center.capacity !== null && center.capacity !== undefined) details.appendChild(createElement('p', '', `Maximum capacity: ${center.capacity}`));
                    details.appendChild(createElement('small', 'feature-record-meta', center.capacity_source ? `Capacity source: ${center.capacity_source}` : 'Capacity source not recorded.'));
                    details.appendChild(createElement('small', 'feature-record-meta', center.capacity_updated_at ? `Last capacity update: ${new Date(center.capacity_updated_at).toLocaleString()}` : 'Last capacity update not recorded.'));
                    if (Array.isArray(center.facilities) && center.facilities.length) details.appendChild(createElement('p', '', `Facilities: ${center.facilities.join(', ')}`));
                    if (center.accessibility_info) details.appendChild(createElement('p', '', `Accessibility: ${center.accessibility_info}`));
                    if (center.contact_name) details.appendChild(createElement('p', '', `Contact: ${center.contact_name}`));
                    if (center.contact_number) details.appendChild(createElement('p', '', `Phone: ${center.contact_number}`));
                    if (center.latitude !== null && center.longitude !== null) details.appendChild(createElement('small', 'feature-record-meta', `Coordinates: ${center.latitude}, ${center.longitude}`));
                    card.appendChild(details);
                }
                list.appendChild(card);
            });
        }
        search.addEventListener('input', render);
        status.addEventListener('change', render);
        mapToggle.addEventListener('click', renderMap);
        root.appendChild(list);
        featurePageContent.replaceChildren(root);
        render();
    } catch (error) { showEmptyState(`${error.message} Evacuation center information could not be loaded.`); }
}


async function loadAssistance() {
    try {
        const result = await residentFeatureRequest('/api/resident/features/assistance/programs');
        const root = createElement('div', 'feature-record-list');

        /* ============================== ASSISTANCE REQUEST FORM ============================== */

        const form = createElement('form', 'feature-record-card');
        form.appendChild(createElement('h2', '', 'Submit an assistance request'));

        const typeField = featureField('Request type', 'text', 'Type of assistance needed');
        const detailsField = featureField('Details', 'textarea', 'Describe your request and relevant details');

        const programSelect = document.createElement('select');
        programSelect.className = 'feature-form-input';

        const noneOption = document.createElement('option');
        noneOption.value = '';
        noneOption.textContent = 'General request';
        programSelect.appendChild(noneOption);

        (result.programs || []).forEach(function (program) {
            const option = document.createElement('option');
            option.value = program.program_id;
            option.textContent = program.program_name;
            programSelect.appendChild(option);
        });

        const programLabel = createElement('label', 'feature-form-field');
        programLabel.append(
            createElement('span', '', 'Program (optional)'),
            programSelect
        );

        const submit = featureButton('Submit request', async function () {
            if (!typeField.field.value.trim() || !detailsField.field.value.trim()) {
                return showFeatureToast('Complete the request type and details first.');
            }

            submit.disabled = true;

            try {
                await residentFeatureRequest('/api/resident/features/assistance/requests', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        requestType: typeField.field.value.trim(),
                        details: detailsField.field.value.trim(),
                        programId: programSelect.value || null
                    })
                });

                showFeatureToast('Assistance request submitted.');
                await loadAssistance();
            } catch (error) {
                showFeatureToast(error.message);
                submit.disabled = false;
            }
        });

        form.append(typeField.wrapper, detailsField.wrapper, programLabel, submit);
        root.appendChild(form);

        /* ============================== EXPANDABLE PROGRAMS ============================== */

        const programsSection = createElement('section', 'feature-record-list');
        programsSection.appendChild(createElement('h2', '', 'Available assistance programs'));

        let expandedProgramId = null;

        (result.programs || []).forEach(function (program, programIndex) {
            const programKey = program.program_id ?? program.program_name ?? programIndex;
            const card = createElement('article', 'feature-record-card feature-assistance-program-card');

            const header = createElement('button', 'feature-assistance-program-toggle');
            header.type = 'button';
            header.setAttribute('aria-expanded', 'false');

            const title = createElement('span', 'feature-assistance-program-title', program.program_name);
            const arrow = createElement('span', 'feature-assistance-program-chevron', '▾');

            header.append(title, arrow);

            const details = createElement('div', 'feature-assistance-program-details');
            details.hidden = true;

            details.appendChild(createElement('p', '', program.description || 'No program description available.'));

            if (program.eligibility) {
                details.appendChild(createElement('p', '', `Eligibility: ${program.eligibility}`));
            }

            if (program.instructions) {
                details.appendChild(createElement('p', '', `Instructions: ${program.instructions}`));
            }

            if (program.contact_information) {
                details.appendChild(createElement('p', '', `Contact: ${program.contact_information}`));
            }

            header.addEventListener('click', function () {
                const isCurrentlyExpanded = expandedProgramId === programKey;
                expandedProgramId = isCurrentlyExpanded ? null : programKey;

                programsSection.querySelectorAll('.feature-assistance-program-card').forEach(function (otherCard) {
                    const otherHeader = otherCard.querySelector('.feature-assistance-program-toggle');
                    const otherDetails = otherCard.querySelector('.feature-assistance-program-details');
                    const otherArrow = otherCard.querySelector('.feature-assistance-program-chevron');

                    if (otherHeader && otherDetails) {
                        const shouldExpand = !isCurrentlyExpanded && otherCard === card;

                        otherHeader.setAttribute('aria-expanded', String(shouldExpand));
                        otherDetails.hidden = !shouldExpand;

                        if (otherArrow) {
                            otherArrow.textContent = shouldExpand ? '▴' : '▾';
                        }
                    }
                });
            });

            card.append(header, details);
            programsSection.appendChild(card);
        });

        root.appendChild(programsSection);

        /* ============================== REQUEST HISTORY ============================== */

        const requestsSection = createElement('section', 'feature-record-list');
        requestsSection.appendChild(createElement('h2', '', 'My requests'));

        (result.requests || []).forEach(function (request) {
            const card = createElement('article', 'feature-record-card feature-assistance-request-card');

            const status = createElement(
                'span',
                `feature-assistance-request-status feature-status-chip feature-status-chip-${featureStatusClass(request.status || 'unknown')}`,
                request.status || 'Status unavailable'
            );

            const heading = createElement('h3', '', request.request_type || 'Assistance request');

            const timestamp = createElement(
                'small',
                'feature-record-meta',
                request.created_at ? new Date(request.created_at).toLocaleString() : 'Date unavailable'
            );

            card.append(
                status,
                heading,
                timestamp,
                createElement('p', '', request.details || 'No request details.')
            );

            if (request.status_notes) {
                card.appendChild(
                    createElement('p', 'feature-assistance-request-update', `Update: ${request.status_notes}`)
                );
            }

            requestsSection.appendChild(card);
        });

        if (!result.requests || result.requests.length === 0) {
            requestsSection.appendChild(
                createElement('p', 'feature-empty-state', 'You have not submitted any assistance requests yet.')
            );
        }

        root.appendChild(requestsSection);
        featurePageContent.replaceChildren(root);

    } catch (error) {
        showEmptyState(`${error.message} Assistance services could not be loaded.`);
    }
}



async function loadHazardWatch() {
    try {
        const result = await residentFeatureRequest('/api/resident/features/hazard-observations');
        const root = createElement('div', 'feature-record-list');
        const form = createElement('form', 'feature-record-card');
        form.appendChild(createElement('h2', '', 'Report a community hazard observation'));
        const categoryField = featureField('Hazard type', 'select');
        categoryField.field.replaceChildren();
        ['Flooding', 'Landslide risk', 'Fallen tree', 'Road obstruction', 'Damaged infrastructure', 'Fire/smoke', 'Other'].forEach(function (value) {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = value;
            categoryField.field.appendChild(option);
        });
        const descriptionField = featureField('Description', 'textarea', 'Describe what you observed');
        const locationField = featureField('Location description', 'text', 'Street, landmark, or nearby location');
        const submit = featureButton('Submit observation', async function () {
            if (!categoryField.field.value.trim() || !descriptionField.field.value.trim() || !locationField.field.value.trim()) return showFeatureToast('Please complete all observation fields, including its location.');
            submit.disabled = true;
            try {
                await residentFeatureRequest('/api/resident/features/hazard-observations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ category: categoryField.field.value.trim(), description: descriptionField.field.value.trim(), locationDescription: locationField.field.value.trim() }) });
                showFeatureToast('Observation submitted as Unverified for review.');
                await loadHazardWatch();
            } catch (error) { showFeatureToast(error.message); submit.disabled = false; }
        });
        form.append(categoryField.wrapper, descriptionField.wrapper, locationField.wrapper, createElement('p', 'feature-service-status', 'Community observations are not emergency reports. All new submissions are Unverified until reviewed by authorized personnel.'), submit);
        root.appendChild(form);
        const history = createElement('section', 'feature-record-list'); history.appendChild(createElement('h2', '', 'My observations'));
        (result.observations || []).forEach(observation => {
            const card = createElement('article', 'feature-record-card');
            card.append(createElement('span', `feature-record-status feature-status-chip feature-status-chip-${featureStatusClass(observation.status || 'unverified')}`, observation.status || 'Unverified'), createElement('h2', '', observation.category), createElement('small', 'feature-record-meta', observation.created_at ? new Date(observation.created_at).toLocaleString() : 'Date unavailable'), createElement('p', '', observation.description), createElement('p', '', observation.location_description || 'Location description unavailable'));
            if (observation.reviewer_notes) card.append(createElement('p', '', `Review update: ${observation.reviewer_notes}`));
            history.appendChild(card);
        });
        if (!result.observations || result.observations.length === 0) history.appendChild(createElement('p', 'feature-empty-state', 'You have not submitted any community observations yet.'));
        root.appendChild(history);
        featurePageContent.replaceChildren(root);
    } catch (error) { showEmptyState(`${error.message} Hazard observations could not be loaded.`); }
}


async function loadCommunityMapData() {
    try {
        const result = await residentFeatureRequest('/api/resident/features/map-data');
        const center = [10.2447, 123.7967];
        const root = createElement('div', 'feature-record-list');
        root.appendChild(createElement('p', 'feature-service-status',
            'The map displays geocoded evacuation centers and reviewed, verified observations only. Unverified reports are not presented as confirmed hazards.'));
        const patterns = result.hazardPatterns || [];
        const patternPanel = createElement('section', 'feature-hazard-pattern-panel');
        patternPanel.appendChild(createElement('h2', '', 'Community Hazard Pattern Signals'));
        patternPanel.appendChild(createElement('p', 'feature-service-status',
            'Potential patterns are grouped from at least three verified observations in an approximate one-kilometre coordinate area during the last 30 days. These are informational signals, not forecasts or confirmed active emergencies.'));
        if (patterns.length) {
            patterns.forEach(pattern => {
                const card = createElement('article', 'feature-record-card feature-hazard-pattern-card');
                card.append(
                    createElement('strong', '', pattern.category),
                    createElement('span', 'feature-record-status', `${pattern.observation_count} verified observations`),
                    createElement('small', 'feature-record-meta', `Approximate area: ${Number(pattern.latitude_band).toFixed(2)}, ${Number(pattern.longitude_band).toFixed(2)}`),
                    createElement('small', 'feature-record-meta', `Most recent observation: ${new Date(pattern.last_observed_at).toLocaleString()}`)
                );
                patternPanel.appendChild(card);
            });
        } else {
            patternPanel.appendChild(createElement('p', 'feature-empty-state', 'No repeated verified observation patterns met the current threshold in the last 30 days.'));
        }
        root.appendChild(patternPanel);
        root.appendChild(featureButton('Submit a community observation', function () {
            window.location.href = 'resident-feature.html?feature=hazard-watch';
        }, 'feature-map-observation-link'));

        const toolbar = createElement('div', 'feature-filter-bar');
        const refresh = featureButton('Refresh map data', async function () {
            refresh.disabled = true;
            refresh.textContent = 'Refreshing…';
            if (map) map.remove();
            await loadCommunityMapData();
        });
        const centerToggle = document.createElement('input');
        centerToggle.type = 'checkbox';
        centerToggle.checked = true;
        centerToggle.id = 'mapShowCenters';
        const centerLabel = createElement('label', 'feature-map-layer-toggle');
        centerLabel.append(centerToggle, createElement('span', '', 'Evacuation centers'));
        const verifiedToggle = document.createElement('input');
        verifiedToggle.type = 'checkbox';
        verifiedToggle.checked = true;
        verifiedToggle.id = 'mapShowVerified';
        const verifiedLabel = createElement('label', 'feature-map-layer-toggle');
        verifiedLabel.append(verifiedToggle, createElement('span', '', 'Verified observations'));
        const patternToggle = document.createElement('input');
        patternToggle.type = 'checkbox';
        patternToggle.checked = true;
        patternToggle.id = 'mapShowPatterns';
        const patternLabel = createElement('label', 'feature-map-layer-toggle');
        patternLabel.append(patternToggle, createElement('span', '', 'Pattern signals'));
        toolbar.append(refresh, centerLabel, verifiedLabel, patternLabel);
        root.appendChild(toolbar);

        const mapPanel = createElement('section', 'feature-map-panel');
        const mapStatus = createElement('p', 'feature-service-status', 'Loading map data…');
        const mapContainer = createElement('div', 'resident-community-map');
        mapContainer.setAttribute('role', 'application');
        mapContainer.setAttribute('aria-label', 'Interactive map of evacuation centers, verified observations, and hazard pattern signals');
        mapPanel.append(mapStatus, mapContainer);
        root.appendChild(mapPanel);

        const locations = [
            ...(result.centers || []).filter(item => item.latitude !== null && item.longitude !== null && Number.isFinite(Number(item.latitude)) && Number.isFinite(Number(item.longitude))).map(item => ({
                title: item.center_name, description: item.address, status: item.status,
                lat: Number(item.latitude), lng: Number(item.longitude), type: 'Evacuation center', layer: 'center'
            })),
            ...(result.verifiedObservations || []).filter(item => item.latitude !== null && item.longitude !== null && Number.isFinite(Number(item.latitude)) && Number.isFinite(Number(item.longitude))).map(item => ({
                title: item.category, description: item.location_description || item.description, status: 'Verified',
                lat: Number(item.latitude), lng: Number(item.longitude), type: 'Verified community observation', layer: 'verified'
            })),
            ...patterns.filter(item => Number.isFinite(Number(item.latitude_band)) && Number.isFinite(Number(item.longitude_band))).map(item => ({
                title: `${item.category} pattern signal`,
                description: `${item.observation_count} verified observations in an approximate coordinate area during the last 30 days. Informational signal only.`,
                status: 'Pattern signal · not an active emergency',
                lat: Number(item.latitude_band), lng: Number(item.longitude_band),
                type: 'Potential hazard pattern', layer: 'pattern'
            }))
        ];
        const listing = createElement('div', 'feature-record-list');
        root.appendChild(listing);
        featurePageContent.replaceChildren(root);

        let map = null;
        let centerLayer = null;
        let verifiedLayer = null;
        let patternLayer = null;
        let routeLayer = null;
        if (window.L) {
            map = L.map(mapContainer).setView(center, 13);
            L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                maxZoom: 19, attribution: '&copy; OpenStreetMap contributors'
            }).addTo(map);
            centerLayer = L.layerGroup().addTo(map);
            verifiedLayer = L.layerGroup().addTo(map);
            patternLayer = L.layerGroup().addTo(map);
            routeLayer = L.layerGroup().addTo(map);

            locations.forEach(location => {
                const targetLayer = location.layer === 'center' ? centerLayer : location.layer === 'pattern' ? patternLayer : verifiedLayer;
                const marker = location.layer === 'pattern'
                    ? L.circleMarker([location.lat, location.lng], { radius: 13, color: '#ffffff', weight: 3, fillColor: '#b68a27', fillOpacity: 0.95 }).addTo(targetLayer)
                    : L.marker([location.lat, location.lng]).addTo(targetLayer);
                const popup = createElement('div', 'feature-map-popup');
                popup.append(
                    createElement('strong', '', location.title),
                    createElement('p', '', location.type),
                    createElement('p', '', location.description || 'Location description unavailable'),
                    createElement('p', '', `Status: ${location.status}`)
                );
                if (location.layer !== 'pattern') {
                    const directionsButton = featureButton('Directions from my location', function () { addMapDirections(map, location, routeLayer, directionsButton); });
                    popup.appendChild(directionsButton);
                } else {
                    popup.appendChild(createElement('small', 'feature-record-meta', 'Approximate cluster center only. This pattern signal is not a precise incident location.'));
                }
                marker.bindPopup(popup);
            });

            function updateLayers() {
                if (centerToggle.checked) map.addLayer(centerLayer);
                else map.removeLayer(centerLayer);
                if (verifiedToggle.checked) map.addLayer(verifiedLayer);
                else map.removeLayer(verifiedLayer);
                if (patternToggle.checked) map.addLayer(patternLayer);
                else map.removeLayer(patternLayer);
            }
            centerToggle.addEventListener('change', updateLayers);
            verifiedToggle.addEventListener('change', updateLayers);
            patternToggle.addEventListener('change', updateLayers);

            const visibleLocations = locations.filter(location =>
                (location.layer === 'center' && centerToggle.checked) ||
                (location.layer === 'verified' && verifiedToggle.checked) ||
                (location.layer === 'pattern' && patternToggle.checked));
            const bounds = visibleLocations.map(location => [location.lat, location.lng]);
            if (bounds.length === 1) map.setView(bounds[0], 15);
            else if (bounds.length > 1) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 });
            mapStatus.textContent = `${locations.length} mapped location(s). Use the layer controls to filter markers. Directions use your browser location and an external routing service; EMRS does not save your GPS coordinates.`;
            requestAnimationFrame(() => map.invalidateSize());
        } else {
            mapStatus.textContent = 'The interactive map library could not be loaded. The location listing remains available.';
            centerToggle.disabled = true;
            verifiedToggle.disabled = true;
            patternToggle.disabled = true;
        }

        const filteredLocations = () => locations.filter(location =>
            (location.layer === 'center' && centerToggle.checked) ||
            (location.layer === 'verified' && verifiedToggle.checked) ||
            (location.layer === 'pattern' && patternToggle.checked));
        function renderLocationList() {
            listing.replaceChildren();
            const visible = filteredLocations();
            if (!visible.length) {
                listing.appendChild(createElement('p', 'feature-empty-state',
                    locations.length ? 'No locations are visible with the selected map layers.' : 'No mapped locations are available yet. Authorized records with coordinates will appear here.'));
                return;
            }
            visible.forEach(location => {
                const card = createElement('article', 'feature-record-card');
                card.append(
                    createElement('h2', '', location.title),
                    createElement('small', 'feature-record-meta', location.type),
                    createElement('p', '', location.description || 'Location description not available'),
                    createElement('span', 'feature-record-status', location.status),
                    createElement('small', 'feature-record-meta', location.layer === 'pattern' ? `Approximate area: ${location.lat.toFixed(2)}, ${location.lng.toFixed(2)}` : `${location.lat}, ${location.lng}`)
                );
                listing.appendChild(card);
            });
        }
        centerToggle.addEventListener('change', renderLocationList);
        verifiedToggle.addEventListener('change', renderLocationList);
        patternToggle.addEventListener('change', renderLocationList);
        renderLocationList();
    } catch (error) { showEmptyState(`${error.message} Community map data could not be loaded.`); }
}

async function loadHousehold() {
    try {
        const result = await residentFeatureRequest('/api/resident/features/household');
        const root = createElement('div', 'feature-record-list');
        const form = createElement('form', 'feature-record-card');
        form.appendChild(createElement('h2', '', 'Household safety details'));
        const meetingPoint = featureField('Emergency meeting point', 'text', 'Where your household should meet');
        const notes = featureField('Household safety notes', 'textarea', 'Optional notes to help household members plan');
        meetingPoint.field.value = result.household?.emergency_meeting_point || '';
        notes.field.value = result.household?.notes || '';
        const membersArea = createElement('section', 'feature-record-list'); membersArea.appendChild(createElement('h3', '', 'Household members'));
        const memberRows = [];
        function addMemberRow(initial = {}) {
            const row = createElement('div', 'feature-record-card');
            const name = featureField('Name', 'text', 'Household member name'); name.field.value = initial.member_name || '';
            const relation = featureField('Relationship', 'text', 'Relationship'); relation.field.value = initial.relationship || '';
            const age = featureField('Age (optional)', 'number', 'Age'); age.field.min = '0'; age.field.value = initial.age ?? '';
            const phone = featureField('Contact number (optional)', 'tel', 'Contact number'); phone.field.value = initial.contact_number || '';
            const needs = featureField('Assistance needs (optional)', 'textarea', 'Special assistance or accessibility needs'); needs.field.value = initial.assistance_notes || '';
            const remove = featureButton('Remove member', () => { row.remove(); const index = memberRows.indexOf(record); if (index >= 0) memberRows.splice(index, 1); });
            row.append(name.wrapper, relation.wrapper, age.wrapper, phone.wrapper, needs.wrapper, remove);
            const record = { name, relation, age, phone, needs, row };
            memberRows.push(record); membersArea.appendChild(row);
        }
        (result.members || []).forEach(addMemberRow);
        if (!memberRows.length) addMemberRow();
        membersArea.appendChild(featureButton('Add household member', () => addMemberRow()));
        const contactsArea = createElement('section', 'feature-record-list'); contactsArea.appendChild(createElement('h3', '', 'Emergency contacts'));
        const contactRows = [];
        function addContactRow(initial = {}) {
            const row = createElement('div', 'feature-record-card');
            const name = featureField('Contact name', 'text', 'Emergency contact name'); name.field.value = initial.contact_name || '';
            const relation = featureField('Relationship', 'text', 'Relationship'); relation.field.value = initial.relationship || '';
            const phone = featureField('Phone number', 'tel', 'Contact number'); phone.field.value = initial.contact_number || '';
            const primary = document.createElement('input'); primary.type = 'checkbox'; primary.checked = initial.is_primary === true;
            const primaryLabel = createElement('label', 'feature-form-field'); primaryLabel.append(primary, createElement('span', '', 'Primary contact'));
            primary.addEventListener('change', function () { if (primary.checked) contactRows.forEach(existing => { if (existing.primary !== primary) existing.primary.checked = false; }); });
            const record = { name, relation, phone, primary, row };
            const remove = featureButton('Remove contact', () => { row.remove(); const index = contactRows.indexOf(record); if (index >= 0) contactRows.splice(index, 1); });
            row.append(name.wrapper, relation.wrapper, phone.wrapper, primaryLabel, remove);
            contactRows.push(record); contactsArea.appendChild(row);
        }
        (result.contacts || []).forEach(addContactRow);
        contactsArea.appendChild(featureButton('Add emergency contact', () => addContactRow()));
        const save = featureButton('Save household information', async function () {
            if (memberRows.some(record => record.age.field.value !== '' && !record.age.field.checkValidity())) return showFeatureToast('Please enter a valid household member age.');
            if (contactRows.some(record => record.name.field.value.trim() || record.phone.field.value.trim()) && contactRows.some(record => !record.name.field.value.trim() || !record.phone.field.value.trim())) return showFeatureToast('Complete both the contact name and phone number, or remove the incomplete contact row.');
            save.disabled = true;
            const members = memberRows.filter(record => record.name.field.value.trim()).map(record => ({ name: record.name.field.value.trim(), relationship: record.relation.field.value.trim(), age: record.age.field.value, contactNumber: record.phone.field.value.trim(), assistanceNotes: record.needs.field.value.trim() }));
            const contacts = contactRows.filter(record => record.name.field.value.trim() && record.phone.field.value.trim()).map(record => ({ name: record.name.field.value.trim(), relationship: record.relation.field.value.trim(), contactNumber: record.phone.field.value.trim(), isPrimary: record.primary.checked }));
            try {
                await residentFeatureRequest('/api/resident/features/household', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ emergencyMeetingPoint: meetingPoint.field.value.trim(), notes: notes.field.value.trim(), members, contacts }) });
                showFeatureToast('Household information saved.'); await loadHousehold();
            } catch (error) { showFeatureToast(error.message); save.disabled = false; }
        });
        form.append(meetingPoint.wrapper, notes.wrapper, membersArea, contactsArea, createElement('p', 'feature-service-status', 'Household details are private to your account. Only include information you are comfortable storing in EMRS.'), save);
        root.appendChild(form); featurePageContent.replaceChildren(root);
    } catch (error) { showEmptyState(`${error.message} Household information could not be loaded.`); }
}


/* ============================== OFFICIAL ANNOUNCEMENT PUBLISHING ============================== */
async function loadOfficialPublishing() {
    try {
        const [profileResult, announcementResult] = await Promise.all([
            residentFeatureRequest('/api/official/profile'),
            residentFeatureRequest('/api/official/announcements')
        ]);
        const profile = profileResult.profile;
        const root = createElement('div', 'feature-record-list');
        const scope = profile.scope_type === 'Barangay' ? profile.barangay_name : 'Municipality-wide';
        const notice = createElement('div', 'feature-service-status');
        notice.append(createElement('strong', '', `${profile.official_type} · ${profile.organization_name || scope}`), createElement('p', '', `Approved publishing scope: ${scope}. All submissions remain pending until separately approved by an Administrator.`));
        root.appendChild(notice);

        const form = createElement('form', 'feature-edit-form');
        const title = featureField('Announcement title', 'text', 'Enter a clear advisory title'); title.field.maxLength = 180; title.field.required = true;
        const category = featureField('Category', 'text', 'e.g. Emergency Advisory'); category.field.maxLength = 60; category.field.required = true;
        const body = featureField('Announcement details', 'textarea', 'Provide verified instructions and relevant details'); body.field.maxLength = 12000; body.field.rows = 6; body.field.required = true;
        const priority = featureField('Priority', 'select');
        [['Normal','Normal'],['Important','Important'],['Urgent','Urgent'],['Critical','Critical']].forEach(([label,value]) => priority.field.add(new Option(label,value)));
        const expiry = featureField('Expiration (optional)', 'datetime-local');
        const submit = featureButton('Submit for Administrator Approval', async function () {
            if (!form.reportValidity()) return;
            submit.disabled = true;
            try {
                const payload = { title: title.field.value.trim(), category: category.field.value.trim(), body: body.field.value.trim(), priority: priority.field.value, expiresAt: expiry.field.value || null };
                const result = await residentFeatureRequest('/api/official/announcements', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
                showFeatureToast(result.message || 'Announcement submitted for approval.');
                await loadOfficialPublishing();
            } catch (error) { showFeatureToast(error.message); submit.disabled = false; }
        });
        form.addEventListener('submit', event => event.preventDefault());
        form.append(title.wrapper, category.wrapper, body.wrapper, priority.wrapper, expiry.wrapper, submit);
        root.appendChild(form);

        root.appendChild(createElement('h2', '', 'My submitted announcements'));
        if (!announcementResult.announcements.length) root.appendChild(createElement('p', 'feature-empty-state', 'You have not submitted any announcements yet.'));
        announcementResult.announcements.forEach(item => {
            const card = createElement('article', 'feature-record-card');
            card.append(createElement('strong', '', item.title), createElement('span', 'feature-record-status', item.publication_status), createElement('p', '', `${item.priority} · ${item.category} · ${new Date(item.created_at).toLocaleString()}`));
            root.appendChild(card);
        });
        featurePageContent.replaceChildren(root);
    } catch (error) {
        showEmptyState(error.message || 'Your approved official publishing appointment could not be loaded.');
    }
}

/* ============================== FEATURE PAGE INITIALIZATION ============================== */

function initializeResidentFeaturePage() {
    const params = new URLSearchParams(window.location.search);
    const featureKey = params.get('feature') || 'community';
    const feature = residentFeaturePages[featureKey];

    if (!feature) {
        featurePageTitle.textContent = 'Service not found';
        featurePageDescription.textContent = 'The requested resident service is not available.';
        showEmptyState('Return to the Resident Dashboard and select an available service.');
        return;
    }

    document.title = `${feature.title} | EMRS`;
    featurePageTitle.textContent = feature.title;
    featurePageDescription.textContent = feature.description;
    addBackToSosTrackingLink();

    const activeNav = featureKey === 'community' || featureKey === 'community-map' ? 'community' : featureKey;
    document.querySelectorAll('[data-feature-nav]').forEach(function (item) {
        const isActive = item.dataset.featureNav === activeNav;
        item.classList.toggle('active', isActive);
        if (isActive) item.setAttribute('aria-current', 'page');
        else item.removeAttribute('aria-current');
    });

    if (featureKey === 'reports') return loadResidentReports();
    if (featureKey === 'alerts') return loadResidentNotifications();
    if (featureKey === 'profile') return loadResidentProfile();
    if (featureKey === 'preparedness') return loadPreparedness();
    if (featureKey === 'announcements') return loadAnnouncements();
    if (featureKey === 'household') return loadHousehold();
    if (featureKey === 'community-map') return loadCommunityMapData();
    if (featureKey === 'evacuation' || featureKey === 'evacuation-centers') return loadEvacuationCenters();
    if (featureKey === 'assistance') return loadAssistance();
    if (featureKey === 'hazard-watch') return loadHazardWatch();
    if (featureKey === 'official-publishing') return loadOfficialPublishing();

    const serviceMessages = {
        announcements: ['Official announcements are not connected yet.', 'This page will display published announcements from authorized EMRS sources once the announcement publishing workflow and database design are approved. No sample advisories are shown as real notices.'],
        household: ['Household services are not connected yet.', 'Household member records, emergency contacts, and safety check-ins need an approved private account-linked data service before information can be saved or shared.'],
        'community-map': ['Community map data is not connected yet.', 'The map will distinguish verified incidents, official advisories, and unverified resident observations. Predictions and observations will never be displayed as confirmed hazards.'],
        evacuation: ['Evacuation center data is not connected yet.', 'This page will show designated centers and capacity information only when confirmed records and authorized updates are available.'],
        assistance: ['Assistance requests are not enabled yet.', 'Requests need a protected submission and review workflow so residents can understand the status of their request without exposing private information.'],
        'hazard-watch': ['Hazard observation submission is not connected yet.', 'Resident observations must remain unverified until reviewed. Dispatchers retain exclusive responsibility for emergency reports and SOS alerts; this feature will not label observations as confirmed incidents.'],
        community: ['Community safety information is not connected yet.', 'Official public advisories and verified community information will appear here when the authorized data sources are integrated.']
    };
    const message = serviceMessages[featureKey];
    if (message) showServiceStatus(message[0], message[1]);
}

initializeResidentFeaturePage();
