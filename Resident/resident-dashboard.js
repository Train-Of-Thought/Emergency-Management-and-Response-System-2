/* ============================== API CONFIGURATION ============================== */

const API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
const sosButton = document.getElementById('sosButton');
const sosHoldLabel = document.getElementById('sosHoldLabel');
const sosInstruction = document.getElementById('sosInstruction');
const sosOverlay = document.getElementById('sosOverlay');
const countdownNumber = document.getElementById('countdownNumber');
const countdownMessage = document.getElementById('countdownMessage');
const countdownLocation = document.getElementById('countdownLocation');
const cancelSOSButton = document.getElementById('cancelSOSButton');
const sosProgressRing = document.getElementById('sosProgressRing');
const countdownProgressBar = document.getElementById('countdownProgressBar');
const viewSOSTrackingButton = document.getElementById('viewSOSTrackingButton');
const demoToast = document.getElementById('demoToast');
const residentReportHistory = document.getElementById('residentReportHistory');
let holdTimer = null;
let holdProgressTimer = null;
let holdStartedAt = 0;
let countdownTimer = null;
let toastTimeout = null;
let isHolding = false;
let sosCountdownActive = false;
let sosRequestCompleted = false;
let csrfToken = sessionStorage.getItem('emrs.csrfToken');
let currentResidentProfile = null;
let currentResidentNotifications = [];
let currentSOSAlertId = Number(localStorage.getItem('emrs.residentSOSAlertId')) || null;
let sosTrackingPollTimer = null;
let sosTrackingMap = null;
let sosTrackingLayer = null;
let currentSOSLocation = {
    latitude: null,
    longitude: null,
    locationStatus: 'Unavailable'
};

/* ============================== RESIDENT SOS CATEGORY OPTIONS ============================== */

async function loadResidentSOSCategories() {
    const select = document.getElementById('residentSOSCategory');
    if (!select) return;

    try {
        const response = await fetch(`${API_BASE_URL}/api/emergency-reports/sos-categories`, {
            cache: 'no-store'
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || 'Category list unavailable.');
        }

        select.replaceChildren(new Option('Not sure / Skip for now', ''));

        (data.categories || []).forEach(category => {
            select.add(new Option(category.category_name, category.category_id));
        });
    } catch (error) {
        console.warn('SOS categories unavailable:', error.message);
    }
}

function residentSOSCategoryPayload() {
    const select = document.getElementById('residentSOSCategory');
    const description = document.getElementById('residentSOSCategoryDescription');

    const isOther = select?.selectedOptions?.[0]?.textContent?.trim().toLowerCase() === 'other';
    const text = description?.value.trim() || '';

    return isOther && !text
        ? { categoryId: null, categoryDescription: null }
        : {
            categoryId: select?.value ? Number(select.value) : null,
            categoryDescription: isOther ? text : null
        };
}

/* ============================== MESSAGE DISPLAY ============================== */

function showToast(message) {
    demoToast.textContent = message;
    demoToast.classList.add('visible');

    clearTimeout(toastTimeout);

    toastTimeout = setTimeout(() => {
        demoToast.classList.remove('visible');
    }, 4000);
}

/* ============================== API REQUEST ============================== */

async function ensureCsrfToken() {
    if (csrfToken) return csrfToken;

    let response;

    try {
        response = await fetch(`${API_BASE_URL}/api/csrf/token`, {
            credentials: 'include'
        });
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

async function residentRequest(path, options = {}) {
    const headers = { ...(options.headers || {}) };

    if (options.body) {
        headers['Content-Type'] = 'application/json';
    }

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
        throw new Error(`Cannot reach the EMRS API at ${API_BASE_URL}. Confirm the backend is running and FRONTEND_ORIGIN exactly matches ${window.location.origin}.`);
    }

    const data = await response.json().catch(() => ({}));

    if (response.status === 401) {
        window.location.href = '../Authentication/Login/login.html';
    }

    if (!response.ok) {
        console.error('EMRS RESIDENT API ERROR:', {
            endpoint: path,
            status: response.status,
            response: data
        });

        throw new Error(data.message || 'Unable to complete your request.');
    }

    return data;
}

/* ============================== PERSONALIZED PROFILE ============================== */

async function loadResidentDashboard() {
    try {
        const [profileData, reportsData, sosHistoryData] = await Promise.all([
            residentRequest('/api/resident/profile'),
            residentRequest('/api/resident/reports'),
            residentRequest('/api/resident/sos/history').catch(error => {
                console.warn('Resident SOS history could not be loaded:', error.message);
                showToast('Your SOS history is temporarily unavailable. Other dashboard information will still load.');
                return { history: [] };
            })
        ]);

        currentResidentProfile = profileData.profile;

        const officialAccess = await residentRequest('/api/official/profile').catch(() => null);

        if (officialAccess && officialAccess.profile) {
            const grid = document.querySelector('.feature-grid');

            if (grid && !grid.querySelector('[data-feature="official-publishing"]')) {
                const button = document.createElement('button');

                button.type = 'button';
                button.className = 'feature-button';
                button.dataset.feature = 'official-publishing';

                button.innerHTML = '<span class="feature-icon announcements-icon" aria-hidden="true">▣</span><span class="feature-name">Official Publishing</span>';

                button.addEventListener('click', () => openFeature('official-publishing'));

                grid.appendChild(button);
            }
        }

        document.getElementById('residentName').textContent =
            `${currentResidentProfile.first_name} ${currentResidentProfile.surname}`;

        document.getElementById('residentLocation').textContent =
            `⌖ ${currentResidentProfile.barangay_name}, Minglanilla`;

        document.getElementById('residentConnectionStatus').innerHTML =
            '<span class="connection-dot"></span> Connected';

        renderReportHistory(reportsData.reports, sosHistoryData.history);

        try {
            const notificationData = await residentRequest('/api/resident/notifications');
            updateNotificationIndicator(notificationData.notifications);
        } catch (notificationError) {
            updateNotificationIndicator([]);
        }

    } catch (error) {
        showToast(error.message);
        residentReportHistory.textContent = 'Your account information could not be loaded.';
    }
}

/* ============================== RESIDENT REPORT HISTORY ============================== */

function renderReportHistory(reports, sosHistory = []) {
    residentReportHistory.replaceChildren();
    reports = Array.isArray(reports) ? reports : [];
    sosHistory = Array.isArray(sosHistory) ? sosHistory : [];

    if (!reports.length && !sosHistory.length) {
        const empty = document.createElement('p');

        empty.className = 'tracking-note';
        empty.textContent = 'You have not submitted any reports through this account yet. You can still submit an emergency report without signing in.';

        residentReportHistory.appendChild(empty);
        return;
    }

    reports.forEach(function (report) {
        const item = document.createElement('article');
        item.className = 'resident-history-item';

        const title = document.createElement('strong');
        title.textContent = `${report.reference_number} · ${report.category_name}`;

        const meta = document.createElement('small');
        meta.textContent = `${report.barangay_name} · ${new Date(report.reported_at).toLocaleString()}`;

        const description = document.createElement('p');
        description.textContent = report.description;

        const status = document.createElement('span');
        status.className = 'resident-history-status';
        status.textContent = report.status;

        item.append(title, meta, description, status);
        residentReportHistory.appendChild(item);
    });

    if (sosHistory.length) {
        const heading = document.createElement('h3');
        heading.className = 'resident-history-subheading';
        heading.textContent = 'Emergency SOS History';
        residentReportHistory.appendChild(heading);

        sosHistory.forEach(function (alert) {
            const item = document.createElement('article');
            item.className = 'resident-history-item';

            const title = document.createElement('strong');
            title.textContent = `${alert.reference_number} · ${alert.emergency_type || 'Emergency SOS'}`;

            const meta = document.createElement('small');
            meta.textContent = `${alert.barangay_name || 'Location unavailable'} · ${new Date(alert.created_at).toLocaleString()}`;

            const details = document.createElement('p');
            details.textContent = alert.category_description || (alert.unit_code
                ? `Response unit: ${alert.unit_code} · ${alert.unit_type || 'Response unit'}`
                : 'SOS alert submitted through your resident account.');

            const status = document.createElement('span');
            status.className = 'resident-history-status';
            status.textContent = alert.alert_status || 'Status unavailable';

            item.append(title, meta, details, status);
            residentReportHistory.appendChild(item);
        });
    }
}

/* ============================== SOS LOCATION ============================== */

function getSOSLocation() {
    return new Promise(function (resolve) {
        if (!navigator.geolocation) {
            resolve({
                latitude: null,
                longitude: null,
                locationStatus: 'Unavailable'
            });
            return;
        }

        navigator.geolocation.getCurrentPosition(
            function (position) {
                resolve({
                    latitude: position.coords.latitude,
                    longitude: position.coords.longitude,
                    locationStatus: 'Available'
                });
            },
            function (error) {
                const status = error.code === error.PERMISSION_DENIED
                    ? 'Permission Denied'
                    : error.code === error.TIMEOUT
                        ? 'Timed Out'
                        : 'Unavailable';

                resolve({
                    latitude: null,
                    longitude: null,
                    locationStatus: status
                });
            },
            {
                enableHighAccuracy: true,
                timeout: 4000,
                maximumAge: 30000
            }
        );
    });
}

/* ============================== SOS COUNTDOWN ============================== */

function resetSOSHold() {
    clearTimeout(holdTimer);
    clearInterval(holdProgressTimer);

    holdTimer = null;
    holdProgressTimer = null;
    holdStartedAt = 0;
    isHolding = false;

    sosButton.classList.remove('holding');
    sosButton.style.setProperty('--sos-progress', '0%');

    sosHoldLabel.textContent =
        window.EMRSDashboardTranslate?.('holdThree') || 'Hold for 3 seconds';
}

function startSOSHold(event) {
    if (isHolding || sosCountdownActive || (event.button !== undefined && event.button !== 0)) {
        return;
    }

    event.preventDefault();

    isHolding = true;
    holdStartedAt = Date.now();

    sosButton.classList.add('holding');
    sosButton.style.setProperty('--sos-progress', '0%');

    sosHoldLabel.textContent =
        window.EMRSDashboardTranslate?.('keepHolding') || 'Keep holding...';

    sosInstruction.textContent = 'Keep holding to start the emergency countdown.';

    holdProgressTimer = setInterval(function () {
        const progress = Math.min(100, ((Date.now() - holdStartedAt) / 3000) * 100);
        sosButton.style.setProperty('--sos-progress', `${progress}%`);
    }, 30);

    holdTimer = setTimeout(function () {
        resetSOSHold();
        startSOSCountdown();
    }, 3000);
}

function releaseSOSHold() {
    if (!isHolding) return;

    resetSOSHold();

    sosInstruction.textContent =
        'Hold the button for the full 3 seconds to start the SOS countdown.';
}

function startSOSCountdown() {
    sosCountdownActive = true;
    sosRequestCompleted = false;

    viewSOSTrackingButton.hidden = true;

    let remainingSeconds = 5;

    currentSOSLocation = {
        latitude: null,
        longitude: null,
        locationStatus: 'Checking'
    };

    sosOverlay.hidden = false;

    countdownMessage.textContent =
        'Your SOS alert will be sent to the Dispatcher in:';

    countdownNumber.textContent = remainingSeconds;
    countdownProgressBar.style.width = '100%';
    countdownLocation.textContent = 'Checking your location...';

    cancelSOSButton.disabled = false;
    cancelSOSButton.textContent = 'Cancel alert';

    document.body.style.overflow = 'hidden';

    getSOSLocation().then(function (location) {
        currentSOSLocation = location;

        if (!sosCountdownActive || sosRequestCompleted) return;

        countdownLocation.textContent =
            location.locationStatus === 'Available'
                ? 'Your current location is ready to share.'
                : 'Location unavailable. Your SOS can still be sent.';
    });

    countdownTimer = setInterval(function () {
        remainingSeconds -= 1;

        countdownNumber.textContent = remainingSeconds;

        countdownProgressBar.style.width =
            `${Math.max(0, remainingSeconds / 5 * 100)}%`;

        if (remainingSeconds <= 0) {
            clearInterval(countdownTimer);
            countdownTimer = null;

            sendSOSAlert();
        }
    }, 1000);
}

function cancelSOSCountdown() {
    if (!sosCountdownActive) return;

    clearInterval(countdownTimer);

    countdownTimer = null;
    sosCountdownActive = false;
    sosRequestCompleted = false;

    sosOverlay.hidden = true;
    countdownProgressBar.style.width = '0%';

    document.body.style.overflow = '';

    sosInstruction.textContent =
        'SOS cancelled. Hold the button again if you need emergency assistance.';

    showToast('SOS alert cancelled. No alert was sent.');
}

async function sendSOSAlert() {
    if (currentSOSLocation.locationStatus === 'Checking') {
        currentSOSLocation = {
            latitude: null,
            longitude: null,
            locationStatus: 'Timed Out'
        };
    }

    countdownMessage.textContent =
        'Sending your SOS alert to the Dispatcher...';

    countdownNumber.textContent = '…';

    countdownLocation.textContent =
        'Please keep this screen open until EMRS confirms receipt.';

    cancelSOSButton.disabled = true;
    cancelSOSButton.textContent = 'Sending...';

        try {
        const result = await residentRequest('/api/resident/sos', {
            method: 'POST',
            body: JSON.stringify({
                requestId: crypto.randomUUID(),
                latitude: currentSOSLocation.latitude,
                longitude: currentSOSLocation.longitude,
                locationStatus: currentSOSLocation.locationStatus,
                ...residentSOSCategoryPayload()
            })
        });

        sosRequestCompleted = true;

        currentSOSAlertId = result.alert.alert_id;

        localStorage.setItem(
            'emrs.residentSOSAlertId',
            String(result.alert.alert_id)
        );

        viewSOSTrackingButton.hidden = false;

        countdownMessage.textContent =
            'Your SOS alert was received by EMRS.';

        countdownNumber.textContent = '✓';

        countdownLocation.textContent =
            `Reference number: ${result.alert.reference_number}`;

        cancelSOSButton.disabled = false;
        cancelSOSButton.textContent = 'Open live tracking';

        sosInstruction.textContent =
            'Your SOS alert has been received by the Dispatcher.';

        window.setTimeout(() => {
            if (sosRequestCompleted && !sosOverlay.hidden) {
                window.location.href =
                    '../Emergency/sos-tracking.html?mode=resident';
            }
        }, 1800);

    } catch (error) {
        sosRequestCompleted = true;

        viewSOSTrackingButton.hidden = true;

        countdownMessage.textContent =
            'Your SOS alert could not be confirmed.';

        countdownNumber.textContent = '!';

        countdownLocation.textContent = error.message;

        cancelSOSButton.disabled = false;
        cancelSOSButton.textContent = 'Close';

        sosInstruction.textContent =
            'The SOS alert was not confirmed. Please use the emergency report form or call the hotline.';
    }
}

function closeSOSDialog() {
    sosCountdownActive = false;
    sosRequestCompleted = false;

    sosOverlay.hidden = true;

    document.body.style.overflow = '';

    cancelSOSButton.textContent = 'Cancel alert';

    showToast('SOS dialog closed.');
}

sosButton.addEventListener('pointerdown', startSOSHold);

window.addEventListener('pointerup', releaseSOSHold);
window.addEventListener('pointercancel', releaseSOSHold);
window.addEventListener('blur', releaseSOSHold);

sosButton.addEventListener('contextmenu', event => event.preventDefault());

/* ============================== RESIDENT SOS CONFIRMATION ACTION ============================== */

cancelSOSButton.addEventListener('click', function () {

    // Allow cancellation while the SOS countdown is still active.
    if (sosCountdownActive && countdownTimer) {
        cancelSOSCountdown();
        return;
    }

    // After successful submission, open the resident tracking page.
    if (sosRequestCompleted && !viewSOSTrackingButton.hidden) {
        sosOverlay.hidden = true;
        document.body.style.overflow = '';

        window.location.href =
            '../Emergency/sos-tracking.html?mode=resident';

        return;
    }

    // If submission failed, allow the user to close the dialog.
    if (sosRequestCompleted) {
        closeSOSDialog();
    }
});

/* ============================== RESIDENT SOS TRACKING ============================== */

function initializeSOSTrackingMap() {
    const container = document.getElementById('sosTrackingMap');

    if (!container || !window.L || sosTrackingMap) return;

    sosTrackingMap = L.map(container, {
        zoomControl: true
    }).setView([10.2447, 123.7967], 13);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors'
    }).addTo(sosTrackingMap);

    sosTrackingLayer = L.layerGroup().addTo(sosTrackingMap);
}

function renderSOSTracking(alert) {
    const trackingNavButton = document.getElementById('sosTrackingNavButton');
    const alertIsFinished = !alert || ['Completed', 'Closed'].includes(alert.alert_status);

    // Hide the active SOS tracking shortcut when there is no active alert.
    // Keep the historical SOS record visible in the dashboard tracking screen.
    if (trackingNavButton) {
        trackingNavButton.hidden = alertIsFinished;
        trackingNavButton.style.display = alertIsFinished ? 'none' : '';
        trackingNavButton.setAttribute('aria-hidden', String(alertIsFinished));
    }

    const reference = document.getElementById('sosTrackingReference');
    const status = document.getElementById('sosTrackingStatus');
    const message = document.getElementById('sosTrackingMessage');
    const unit = document.getElementById('sosTrackingUnit');
    const updated = document.getElementById('sosTrackingUpdated');
    const mapStatus = document.getElementById('sosTrackingMapStatus');
    const timeline = document.getElementById('sosTrackingTimeline');

    if (!alert) {
        reference.textContent = 'No SOS alert found';
        status.textContent = 'Waiting';

        message.textContent =
            'When you send an SOS alert, its Dispatcher and response-unit progress will appear here.';

        unit.textContent = 'No response unit has been assigned.';
        updated.textContent = 'No location updates are available.';
        mapStatus.textContent = 'No SOS location is available to display.';

        timeline.querySelectorAll('.tracking-step').forEach((step, index) => {
            step.classList.toggle('active', index === 0);
        });

        if (sosTrackingLayer) {
            sosTrackingLayer.clearLayers();
        } else {
            document.getElementById('sosTrackingMap').textContent =
                'No SOS location is available to display.';
        }

        return;
    }

    const currentStatus = alert.alert_status || 'Pending';

    const progressIndex = ({
        Pending: 0,
        Acknowledged: 1,
        Assigned: 2,
        'En Route': 3,
        'On Scene': 4,
        Completed: 5,
        Closed: 5
    })[currentStatus] ?? 0;

    reference.textContent = alert.reference_number;
    status.textContent = currentStatus;

    message.textContent = ({
        Pending: 'Your alert has been received and is waiting for Dispatcher review.',
        Acknowledged: 'The Dispatcher has acknowledged your alert and is coordinating a response unit.',
        Assigned: 'A response unit has been assigned. The assigned personnel must acknowledge before moving.',
        'En Route': 'Your assigned response unit is travelling to your reported location.',
        'On Scene': 'Your assigned response unit has arrived at the incident location.',
        Completed: 'The response unit has marked its response as completed. The Dispatcher will close the alert after review.',
        Closed: 'The Dispatcher has closed this SOS alert.'
    })[currentStatus] || 'Your SOS alert is being processed.';

    timeline.querySelectorAll('.tracking-step').forEach((step, index) => {
        step.classList.toggle('active', index <= progressIndex);
    });

    unit.textContent = alert.unit_code
        ? ['Unable to Respond', 'Cancelled'].includes(alert.dispatch_status)
            ? `Previous unit: ${alert.unit_code} · ${alert.dispatch_status}. ${alert.dispatch_notes ? `Personnel update: ${alert.dispatch_notes}. ` : ''}The Dispatcher is coordinating the next response unit.`
            : alert.dispatch_status === 'Completed'
                ? `Previous unit: ${alert.unit_code} · Response completed. The displayed GPS timestamp is historical, not a live responder position.`
                : `Assigned response unit: ${alert.unit_code} · ${alert.unit_type || 'Response unit'} · ${alert.dispatch_status || currentStatus}`
        : 'No response unit has been assigned yet.';

    const hasResidentGPS = alert.location_status === 'Available' &&
        Number.isFinite(Number(alert.latitude)) &&
        Number.isFinite(Number(alert.longitude));

    const hasActiveResponseUnit = [
        'Assigned',
        'Acknowledged',
        'En Route',
        'On Scene'
    ].includes(alert.dispatch_status);

    const hasUnitGPS = hasActiveResponseUnit &&
        alert.unit_latitude !== null &&
        alert.unit_latitude !== undefined &&
        Number.isFinite(Number(alert.unit_latitude)) &&
        Number.isFinite(Number(alert.unit_longitude));

    initializeSOSTrackingMap();

    if (sosTrackingLayer) {
        sosTrackingLayer.clearLayers();

        const bounds = [];

        if (hasResidentGPS) {
            const point = [
                Number(alert.latitude),
                Number(alert.longitude)
            ];

            L.circleMarker(point, {
                radius: 10,
                color: '#ffffff',
                weight: 3,
                fillColor: '#d94755',
                fillOpacity: 1
            })
                .bindPopup('Your reported location')
                .addTo(sosTrackingLayer);

            bounds.push(point);
        }

        if (hasUnitGPS) {
            const point = [
                Number(alert.unit_latitude),
                Number(alert.unit_longitude)
            ];

            L.circleMarker(point, {
                radius: 9,
                color: '#ffffff',
                weight: 3,
                fillColor: '#2877b8',
                fillOpacity: 1
            })
                .bindPopup(`${alert.unit_code || 'Assigned response unit'} · Latest GPS position`)
                .addTo(sosTrackingLayer);

            bounds.push(point);
        }

        if (bounds.length > 1) {
            sosTrackingMap.fitBounds(bounds, {
                padding: [35, 35],
                maxZoom: 16
            });
        } else if (bounds.length === 1) {
            sosTrackingMap.setView(bounds[0], 16);
        } else {
            sosTrackingMap.setView([10.2447, 123.7967], 13);
        }

        window.setTimeout(() => sosTrackingMap?.invalidateSize(), 150);
    }

    if (!hasResidentGPS && !hasUnitGPS) {
        mapStatus.textContent =
            'GPS coordinates are unavailable. Your SOS alert remains visible to the Dispatcher.';

    } else if (hasResidentGPS && hasUnitGPS) {
        mapStatus.textContent =
            'Red marker: your reported location. Blue marker: latest response-unit GPS position.';

    } else if (hasResidentGPS) {
        mapStatus.textContent =
            'Your reported location is shown. The response unit GPS position will appear when personnel enable sharing.';

    } else {
        mapStatus.textContent =
            'Your response unit location is shown. Your original SOS location was unavailable.';
    }

    if (!window.L) {
        const coordinateSummary = [
            hasResidentGPS
                ? `Your location: ${Number(alert.latitude).toFixed(6)}, ${Number(alert.longitude).toFixed(6)}`
                : '',
            hasUnitGPS
                ? `Response unit: ${Number(alert.unit_latitude).toFixed(6)}, ${Number(alert.unit_longitude).toFixed(6)}`
                : ''
        ].filter(Boolean).join(' | ');

        document.getElementById('sosTrackingMap').textContent =
            coordinateSummary ||
            'The interactive map could not load and GPS coordinates are unavailable.';

        mapStatus.textContent =
            'Map tiles are unavailable. The available GPS coordinates are shown instead.';
    }

    if (alert.unit_location_updated_at) {
        const gpsUpdatedAt = new Date(alert.unit_location_updated_at);
        const gpsIsStale = Date.now() - gpsUpdatedAt.getTime() > 30000;

        updated.textContent =
            `${hasActiveResponseUnit ? 'Last response-unit GPS update' : 'Last recorded GPS from the previous response unit'}: ${gpsUpdatedAt.toLocaleString()}${hasActiveResponseUnit && gpsIsStale ? ' · Location may be stale; waiting for a newer GPS update.' : ''}`;

    } else {
        updated.textContent =
            'Waiting for the assigned response unit to enable GPS sharing.';
    }
}

async function refreshSOSTracking() {
    try {
        const path = currentSOSAlertId
            ? `/api/resident/sos/${currentSOSAlertId}`
            : '/api/resident/sos/current';

        const result = await residentRequest(path);

        if (result.alert) {
            currentSOSAlertId = result.alert.alert_id;
        }

        renderSOSTracking(result.alert);

    } catch (error) {
        document.getElementById('sosTrackingMessage').textContent =
            error.message;
    }
}

async function loadCurrentSOSTracking() {
    try {
        const result = await residentRequest('/api/resident/sos/current');

        if (result.alert) {
            currentSOSAlertId = result.alert.alert_id;
        }

        renderSOSTracking(result.alert);

    } catch (error) {
        document.getElementById('sosTrackingMessage').textContent =
            error.message;
    }
}

function startSOSTrackingPolling() {
    clearInterval(sosTrackingPollTimer);

    refreshSOSTracking();

    sosTrackingPollTimer = setInterval(refreshSOSTracking, 10000);
}

viewSOSTrackingButton.addEventListener('click', function () {
    sosOverlay.hidden = true;
    document.body.style.overflow = '';

    window.location.href =
        '../Emergency/sos-tracking.html?mode=resident';
});

document.getElementById('refreshSOSTrackingButton').addEventListener(
    'click',
    refreshSOSTracking
);

document.getElementById('sosTrackingNavButton').addEventListener('click', function () {
    window.location.href =
        '../Emergency/sos-tracking.html?mode=resident';
});

/* ============================== RESIDENT FEATURE NAVIGATION ============================== */

const featureOverlay = document.getElementById('featureOverlay');
const featureDialogTitle = document.getElementById('featureDialogTitle');
const featureDialogContent = document.getElementById('featureDialogContent');
const closeFeatureButton = document.getElementById('closeFeatureButton');

const residentFeatures = {
    preparedness: {
        title: 'Emergency Preparedness',
        description: 'Build a personal readiness plan for typhoons, floods, earthquakes, and other local hazards.',
        items: [
            'Prepare drinking water and ready-to-eat food.',
            'Keep a first-aid kit and essential medicines.',
            'Prepare a flashlight, radio, batteries, and power bank.',
            'Know your household evacuation route.',
            'Keep emergency contacts written and accessible.'
        ],
        note: 'Your readiness assessment and saved score will be connected to your resident account when the preparedness service is integrated.'
    },

    household: {
        title: 'Household Safety',
        description: 'Keep household members and emergency contacts organized for an emergency.',
        items: [
            'Household members and their emergency contacts',
            'Family safety check-in: Safe, Need Assistance, Evacuated, or Unable to Respond',
            'Household meeting point and evacuation plan'
        ],
        note: 'Household membership and safety check-ins require private, account-linked storage. This screen does not transmit or share household information yet.'
    },

    'community-map': {
        title: 'Community Map',
        description: 'A shared view for community safety information in Minglanilla.',
        items: [
            'Verified incidents and official advisories',
            'Resident hazard observations pending verification',
            'Evacuation centers and their reported capacity',
            'Potentially affected areas clearly marked as estimates'
        ],
        note: 'Only verified information should be presented as confirmed. Map layers will be connected to authorized EMRS data sources.'
    },

    'evacuation-centers': {
        title: 'Evacuation Centers',
        description: 'Find evacuation locations and review available facilities.',
        items: [
            'Center location and directions',
            'Reported occupancy and remaining capacity',
            'Available facilities and accessibility information'
        ],
        note: 'Capacity figures must be updated by authorized personnel. No live capacity information is currently connected.'
    },

    assistance: {
        title: 'Community Assistance',
        description: 'Request help during an emergency and understand how community needs are coordinated.',
        items: [
            'Food and drinking water',
            'Temporary shelter',
            'Transportation and evacuation support',
            'Medical or mobility assistance'
        ],
        note: 'Requests and resource matching must be handled through a protected service and reviewed by authorized responders. Submission is not enabled in this dashboard build.'
    },

    'hazard-watch': {
        title: 'Neighborhood Hazard Watch',
        description: 'Share observations that may help the community and Dispatchers identify developing hazards.',
        items: [
            'Rising floodwater or unusual water levels',
            'Blocked roads or fallen trees',
            'Damaged infrastructure',
            'Photos and location details for Dispatcher review'
        ],
        note: 'Observations are not confirmed incidents. Submission and verification workflows require their dedicated database records and Dispatcher tools.'
    },

    announcements: {
        title: 'Community Announcements',
        description: 'Read detailed community updates, preparedness information, and official emergency advisories relevant to your area.',
        items: [
            'Announcements can contain a title, detailed text, images, priority, issuing authority, affected barangays, publication date, and expiration date.',
            'Normal announcements may be edited after publication with a visible revision history.',
            'Important, Urgent, and Critical announcements are locked after publication. Corrections must be published as separate linked posts.',
            'Critical public safety warnings must reach all affected areas, even when they are not the resident’s registered barangay.'
        ],
        note: 'The examples below are visual samples only. Announcement creation, image uploads, publishing permissions, barangay targeting, and approval workflows will be connected after the role and database design are reviewed with your data analyst.'
    },

    community: {
        title: 'Community Safety',
        description: 'Community safety information brings together verified incidents, advisories, evacuation information, and reviewed hazard observations.',
        items: [
            'Official community announcements',
            'Verified hazard and incident updates',
            'Evacuation information',
            'Reviewed neighborhood observations'
        ],
        note: 'Public emergency advisories remain accessible without a resident account. Private resident information is never shown on the public community view.'
    },

    profile: {
        title: 'My Profile',
        description: 'Review the account information currently registered with EMRS.',
        items: [
            'Check your verified mobile number',
            'Review your registered barangay and address',
            'Check your account and identity-verification status'
        ],
        note: 'This workspace displays information already saved to your account. Editing personal details and saving accessibility preferences are not connected yet.'
    }
};

function openFeature(featureKey) {
    const featureRoutes = {
        reports: 'reports',
        alerts: 'alerts',
        announcements: 'announcements',
        preparedness: 'preparedness',
        household: 'household',
        'community-map': 'community-map',
        'evacuation-centers': 'evacuation',
        evacuation: 'evacuation',
        assistance: 'assistance',
        'hazard-watch': 'hazard-watch',
        profile: 'profile',
        'official-publishing': 'official-publishing',
        community: 'community-map'
    };

    const pageFeature = featureRoutes[featureKey];

    if (!pageFeature) return;

    window.location.href =
        `features/resident-feature.html?feature=${encodeURIComponent(pageFeature)}`;
}

function renderAnnouncementPreviews() {
    const previewHeading = document.createElement('h3');
    previewHeading.textContent = 'Priority appearance preview';

    const previewList = document.createElement('div');
    previewList.className = 'announcement-preview-list';

    const samples = [
        {
            priority: 'normal',
            title: 'Community Information',
            description: 'General community information and reminders can be shared here.',
            status: 'Editable after publication'
        },
        {
            priority: 'important',
            title: 'Preparedness Reminder',
            description: 'Important preparedness information that residents should review in advance.',
            status: 'Locked after publication · Corrections use a new post'
        },
        {
            priority: 'urgent',
            title: 'Urgent Safety Advisory',
            description: 'Time-sensitive safety information requiring prompt attention from affected residents.',
            status: 'Locked after publication · Corrections use a new post'
        },
        {
            priority: 'critical',
            title: 'Critical Emergency Advisory',
            description: 'Official life-safety instructions for residents in an affected area.',
            status: 'Locked after publication · Corrections use a new post'
        }
    ];

    samples.forEach(function (sample) {
        const card = document.createElement('article');
        card.className = `announcement-preview-card priority-${sample.priority}`;

        const header = document.createElement('div');
        header.className = 'announcement-preview-header';

        const title = document.createElement('strong');
        title.textContent = sample.title;

        const priority = document.createElement('span');
        priority.className = 'announcement-priority-label';
        priority.textContent = sample.priority;

        const descriptionText = document.createElement('p');
        descriptionText.textContent = sample.description;

        const status = document.createElement('small');
        status.className = 'announcement-preview-meta';
        status.textContent = sample.status;

        header.append(title, priority);
        card.append(header, descriptionText, status);

        previewList.appendChild(card);
    });

    const attachmentNote = document.createElement('p');
    attachmentNote.className = 'announcement-preview-notice';

    attachmentNote.textContent =
        'Planned announcement content: detailed text with image attachments, issuing authority, affected barangay or area, priority, publication time, and expiration date. These sample cards are not live advisories.';

    featureDialogContent.append(
        previewHeading,
        previewList,
        attachmentNote
    );
}

function renderPreparednessAssessment() {
    const assessment = document.createElement('div');
    assessment.className = 'readiness-assessment';

    const heading = document.createElement('h3');
    heading.textContent = 'Quick readiness check';

    const instructions = document.createElement('p');
    instructions.textContent =
        'Select the preparations your household already has in place. Your score updates as you make selections.';

    const checklist = document.createElement('div');
    checklist.className = 'readiness-checklist';

    const questions = [
        'Drinking water and food for at least three days',
        'First-aid kit and essential medicines',
        'Flashlight, radio, batteries, and power bank',
        'Known evacuation route and meeting point',
        'Emergency contacts available to every household member'
    ];

    const score = document.createElement('strong');
    score.className = 'readiness-score';
    score.textContent = 'Readiness score: 0%';

    questions.forEach(function (question) {
        const label = document.createElement('label');
        label.className = 'readiness-item';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';

        checkbox.addEventListener('change', updateScore);

        const text = document.createElement('span');
        text.textContent = question;

        label.append(checkbox, text);
        checklist.appendChild(label);
    });

    function updateScore() {
        const checked = checklist.querySelectorAll('input:checked').length;

        score.textContent =
            `Readiness score: ${Math.round((checked / questions.length) * 100)}%`;
    }

    assessment.append(heading, instructions, checklist, score);

    featureDialogContent.appendChild(assessment);
}

function closeFeature() {
    featureOverlay.hidden = true;
    document.body.style.overflow = '';
}

closeFeatureButton.addEventListener('click', closeFeature);

featureOverlay.addEventListener('click', function (event) {
    if (event.target === featureOverlay) {
        closeFeature();
    }
});

window.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !featureOverlay.hidden) {
        closeFeature();
    }
});

document.querySelectorAll('[data-feature], [data-action]').forEach(function (button) {
    button.addEventListener('click', function () {
        openFeature(button.dataset.action || button.dataset.feature);
    });
});

/* ============================== DASHBOARD SCREEN NAVIGATION ============================== */

const dashboardScreens = document.getElementById('dashboardScreens');

document.querySelectorAll('[data-screen-target]').forEach(function (button) {
    button.addEventListener('click', function () {
        const target = document.getElementById(button.dataset.screenTarget);

        if (!target) return;

        dashboardScreens.scrollTo({
            top: target.offsetTop - dashboardScreens.offsetTop,
            behavior: 'smooth'
        });

        document.querySelectorAll('.bottom-nav-item').forEach(function (item) {
            item.classList.toggle(
                'active',
                item.dataset.screenTarget === button.dataset.screenTarget
            );

            item.removeAttribute('aria-current');
        });

        if (button.classList.contains('bottom-nav-item')) {
            button.setAttribute('aria-current', 'page');
        }
    });
});

let screenScrollFrame = null;

dashboardScreens.addEventListener('scroll', function () {
    if (screenScrollFrame) {
        cancelAnimationFrame(screenScrollFrame);
    }

    screenScrollFrame = requestAnimationFrame(function () {
        const servicesTop =
            document.getElementById('servicesScreen').offsetTop -
            dashboardScreens.offsetTop;

        const trackingTop =
            document.getElementById('sosTrackingScreen').offsetTop -
            dashboardScreens.offsetTop;

        const onTrackingScreen =
            dashboardScreens.scrollTop >= trackingTop - 80;

        const onServicesScreen =
            dashboardScreens.scrollTop >= servicesTop / 2 &&
            !onTrackingScreen;

        const homeButton = document.querySelector(
            '.bottom-nav-item[data-screen-target="emergencyScreen"]'
        );

        const trackingButton =
            document.getElementById('sosTrackingNavButton');

        homeButton.classList.toggle(
            'active',
            !onServicesScreen && !onTrackingScreen
        );

        trackingButton.classList.toggle('active', onTrackingScreen);

        if (onTrackingScreen && !sosTrackingPollTimer) {
            startSOSTrackingPolling();
        }

        if (!onTrackingScreen && sosTrackingPollTimer) {
            clearInterval(sosTrackingPollTimer);
            sosTrackingPollTimer = null;
        }

        if (!onServicesScreen && !onTrackingScreen) {
            homeButton.setAttribute('aria-current', 'page');
            trackingButton.removeAttribute('aria-current');

        } else if (onTrackingScreen) {
            homeButton.removeAttribute('aria-current');
            trackingButton.setAttribute('aria-current', 'page');

        } else {
            homeButton.removeAttribute('aria-current');
            trackingButton.removeAttribute('aria-current');
        }

        screenScrollFrame = null;
    });
});

/* ============================== NOTIFICATION INDICATOR ============================== */

function updateNotificationIndicator(notifications) {
    currentResidentNotifications = Array.isArray(notifications)
        ? notifications
        : [];

    const unreadCount = currentResidentNotifications.filter(function (notification) {
        return notification.is_read !== true;
    }).length;

    const indicator = document.querySelector('.notification-indicator');
    const notificationButton = document.getElementById('notificationButton');

    if (indicator) {
        indicator.hidden = unreadCount === 0;
    }

    if (notificationButton) {
        notificationButton.setAttribute(
            'aria-label',
            unreadCount
                ? `View notifications, ${unreadCount} unread`
                : 'View notifications'
        );
    }
}

/* ============================== NOTIFICATIONS ============================== */

async function loadResidentNotifications() {
    try {
        const result = await residentRequest('/api/resident/notifications');

        updateNotificationIndicator(result.notifications);

        featureDialogTitle.textContent = 'Notifications';
        featureDialogContent.replaceChildren();

        if (!result.notifications.length) {
            const empty = document.createElement('p');

            empty.className = 'feature-description';
            empty.textContent = 'You do not have any notifications yet.';

            featureDialogContent.appendChild(empty);
        }

        result.notifications.forEach(function (notification) {
            const item = document.createElement('article');

            item.className =
                `resident-notification${notification.is_read ? ' is-read' : ''}`;

            const message = document.createElement('p');
            message.textContent = notification.message;

            const date = document.createElement('small');
            date.textContent = new Date(notification.created_at).toLocaleString();

            item.append(message, date);

            if (!notification.is_read) {
                const markRead = document.createElement('button');

                markRead.type = 'button';
                markRead.textContent = 'Mark as read';

                markRead.addEventListener('click', async function () {
                    markRead.disabled = true;

                    try {
                        await residentRequest(
                            `/api/resident/notifications/${notification.notification_id}/read`,
                            { method: 'PATCH' }
                        );

                        notification.is_read = true;

                        updateNotificationIndicator(currentResidentNotifications);

                        item.classList.add('is-read');
                        markRead.remove();

                    } catch (error) {
                        markRead.disabled = false;
                        showToast(error.message);
                    }
                });

                item.appendChild(markRead);
            }

            featureDialogContent.appendChild(item);
        });

        featureOverlay.hidden = false;
        document.body.style.overflow = 'hidden';

        closeFeatureButton.focus();

    } catch (error) {
        showToast(error.message);
    }
}

/* ============================== LOGOUT ============================== */

document.getElementById('residentLogoutButton').addEventListener('click', async function () {
    try {
        await residentRequest('/api/session/logout', {
            method: 'POST'
        });

        sessionStorage.removeItem('emrs.csrfToken');

        window.location.href = '../Landing/index.html';

    } catch (error) {
        showToast(error.message);
    }
});

/* ============================== GREETING ============================== */

const currentHour = new Date().getHours();

document.getElementById('greetingText').textContent =
    currentHour < 12
        ? 'Good morning,'
        : currentHour < 18
            ? 'Good afternoon,'
            : 'Good evening,';

/* ============================== INITIALIZE DASHBOARD ============================== */

document.getElementById('residentSOSCategory')?.addEventListener('change', () => {
    const selected =
        document.getElementById('residentSOSCategory').selectedOptions[0];

    document.getElementById('residentSOSCategoryDescription').hidden =
        selected?.textContent?.trim().toLowerCase() !== 'other';
});

/* ============================== VERIFY RESIDENT ACCESS BEFORE INITIALIZATION ============================== */

async function initializeResidentDashboard() {
    try {
        const response = await fetch(`${API_BASE_URL}/api/session/current`, {
            method: 'GET',
            credentials: 'include',
            cache: 'no-store'
        });

        const session = await response.json().catch(() => ({}));

        if (
            !response.ok ||
            session.authenticated !== true ||
            Number(session.roleId) !== 1
        ) {
            sessionStorage.removeItem('emrs.csrfToken');

            window.location.replace(
                '../Guest/guest-dashboard.html?access=pending'
            );

            return;
        }

        loadResidentSOSCategories();
        loadResidentDashboard();
        loadCurrentSOSTracking();

    } catch (error) {
        sessionStorage.removeItem('emrs.csrfToken');

        window.location.replace(
            '../Guest/guest-dashboard.html?access=pending'
        );
    }
}

initializeResidentDashboard();