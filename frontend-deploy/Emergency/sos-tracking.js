/* ============================== SOS TRACKING CONFIGURATION ============================== */

const TRACKING_API_BASE = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
const trackingParams = new URLSearchParams(window.location.search);
if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) document.documentElement.classList.add('reduced-motion');
const trackingMode = trackingParams.get('mode') === 'guest' ? 'guest' : 'resident';
let trackingReference = localStorage.getItem('emrs.guestSOSReference') || '';
let trackingAccessToken = localStorage.getItem('emrs.guestSOSAccessToken') || '';
let trackingAlertId = Number(localStorage.getItem('emrs.residentSOSAlertId')) || 0;
let trackingCsrfToken = sessionStorage.getItem('emrs.csrfToken') || '';
let trackingPollTimer = null;
let reporterWatchId = null;
let reporterLocationLastSentAt = 0;
let reporterLocationErrorSentAt = 0;
let trackingMap = null;
let trackingMarkers = null;
let trackingRoute = null;
let lastRouteSignature = '';
let routeRequestSequence = 0;
let trackingFinished = false;
let reporterSharingStarted = false;

/* ============================== TRACKING REQUEST HELPERS ============================== */


/* ============================== CSRF TOKEN MANAGEMENT ============================== */

async function getTrackingCsrfToken() {
    const response = await fetch(
        `${TRACKING_API_BASE}/api/csrf/token`,
        {
            method: 'GET',
            credentials: 'include',
            cache: 'no-store',
            headers: {
                'Accept': 'application/json'
            }
        }
    );

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.csrfToken) {
        throw new Error(
            data.message || 'Unable to initialize secure tracking.'
        );
    }

    trackingCsrfToken = data.csrfToken;

    sessionStorage.setItem(
        'emrs.csrfToken',
        trackingCsrfToken
    );

    return trackingCsrfToken;
}

/* ============================== TRACKING REQUESTS ============================== */

async function trackingRequest(path, options = {}) {
    const method = (options.method || 'GET').toUpperCase();

    async function sendRequest(csrfToken = '') {
        const headers = {
            ...(options.headers || {})
        };

        if (options.body) {
            headers['Content-Type'] = 'application/json';
        }

        if (method !== 'GET' && csrfToken) {
            headers['X-CSRF-Token'] = csrfToken;
        }

        const response = await fetch(
            `${TRACKING_API_BASE}${path}`,
            {
                ...options,
                method,
                headers,
                credentials: 'include',
                cache: 'no-store'
            }
        );

        const data = await response.json().catch(() => ({}));

        return { response, data };
    }

    /* ============================== INITIAL REQUEST ============================== */

    let csrfToken = '';

    if (method !== 'GET') {
        csrfToken = await getTrackingCsrfToken();
    }

    let result = await sendRequest(csrfToken);

    /* ============================== CSRF RECOVERY ============================== */

    if (
        method !== 'GET' &&
        result.response.status === 403 &&
        result.data.message === 'CSRF token validation failed.'
    ) {
        trackingCsrfToken = '';

        sessionStorage.removeItem('emrs.csrfToken');

        csrfToken = await getTrackingCsrfToken();

        result = await sendRequest(csrfToken);
    }

    /* ============================== RESPONSE VALIDATION ============================== */

    if (!result.response.ok) {
        throw new Error(
            result.data.message ||
            'Unable to retrieve emergency tracking information.'
        );
    }

    return result.data;
}


function getTrackingAccessHeaders() {
    return trackingMode === 'guest' ? { 'X-SOS-Access-Token': trackingAccessToken } : {};
}

async function getCurrentAlert() {
    if (trackingMode === 'guest') {
        if (!trackingReference || !trackingAccessToken) throw new Error('Guest tracking reference or private access key is missing from this browser.');
        return trackingRequest(`/api/emergency-reports/guest-sos/${encodeURIComponent(trackingReference)}`, {
            headers: getTrackingAccessHeaders()
        });
    }
    if (!trackingAlertId) {
        const current = await trackingRequest('/api/resident/sos/current');
        if (!current.alert) throw new Error('No Resident SOS alert is available for tracking.');
        trackingAlertId = Number(current.alert.alert_id);
        localStorage.setItem('emrs.residentSOSAlertId', String(trackingAlertId));
        return current;
    }
    return trackingRequest(`/api/resident/sos/${trackingAlertId}`);
}

async function sendReporterLocation(location) {
    const path = trackingMode === 'guest'
        ? `/api/emergency-reports/guest-sos/${encodeURIComponent(trackingReference)}/location`
        : `/api/resident/sos/${trackingAlertId}/location`;
    await trackingRequest(path, {
        method: 'PATCH',
        headers: getTrackingAccessHeaders(),
        body: JSON.stringify(location)
    });
}

/* ============================== GUEST / RESIDENT ASSISTANCE CONFIRMATION ============================== */

async function submitAssistanceConfirmation(assistanceReceived) {
    const reason = document.getElementById('confirmationReason').value.trim();
    if (!assistanceReceived && !reason) {
        document.getElementById('confirmationMessage').textContent = 'Please explain why you still need assistance.';
        document.getElementById('confirmationReason').focus();
        return;
    }
    const buttons = document.querySelectorAll('#confirmationPanel button');
    buttons.forEach(button => { button.disabled = true; });
    document.getElementById('confirmationMessage').textContent = 'Submitting your confirmation securely...';
    try {
        const path = trackingMode === 'guest'
            ? `/api/emergency-reports/guest-sos/${encodeURIComponent(trackingReference)}/confirmation`
            : `/api/resident/sos/${trackingAlertId}/confirmation`;
        const result = await trackingRequest(path, {
            method: 'POST', headers: getTrackingAccessHeaders(),
            body: JSON.stringify({ alertId: trackingMode === 'guest' ? Number(window.currentTrackingAlertId) : (trackingAlertId || Number(window.currentTrackingAlertId)), assistanceReceived, reason })
        });
        document.getElementById('confirmationMessage').textContent = result.message || 'Your confirmation has been recorded.';
        await refreshTracking();
    } catch (error) {
        document.getElementById('confirmationMessage').textContent = error.message;
    } finally { buttons.forEach(button => { button.disabled = false; }); }
}

/* ============================== REPORTER LOCATION SHARING ============================== */

function startReporterLocationSharing() {
    if (trackingFinished || reporterWatchId !== null) return;
    if (!navigator.geolocation) {
        document.getElementById('reporterLocationStatus').textContent = 'Reporter location: this browser does not support GPS sharing.';
        return;
    }

    reporterWatchId = navigator.geolocation.watchPosition(async position => {
        const now = Date.now();
        if (now - reporterLocationLastSentAt < 8000) return;
        reporterLocationLastSentAt = now;
        const location = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            locationStatus: 'Available'
        };
        try {
            await sendReporterLocation(location);
            document.getElementById('reporterLocationStatus').textContent = `Reporter location: GPS updated at ${new Date().toLocaleTimeString()}.`;
        } catch (error) {
            document.getElementById('trackingError').textContent = error.message;
        }
    }, async error => {
        const now = Date.now();
        if (now - reporterLocationErrorSentAt < 60000) return;
        reporterLocationErrorSentAt = now;
        const locationStatus = error.code === error.PERMISSION_DENIED
            ? 'Permission Denied'
            : error.code === error.TIMEOUT ? 'Timed Out' : 'Unavailable';
        document.getElementById('reporterLocationStatus').textContent = `Reporter location: ${locationStatus}. Showing the last recorded position, if available.`;
        try { await sendReporterLocation({ latitude: null, longitude: null, locationStatus }); }
        catch (updateError) { document.getElementById('trackingError').textContent = updateError.message; }
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
}

function stopReporterLocationSharing() {
    if (reporterWatchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(reporterWatchId);
    reporterWatchId = null;
}

/* ============================== TRACKING MAP ============================== */

function initializeTrackingMap() {
    const element = document.getElementById('trackingMap');
    if (!element || !window.L || trackingMap) return;
    trackingMap = L.map(element, { zoomControl: true }).setView([10.2447, 123.7967], 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors'
    }).addTo(trackingMap);
    trackingMarkers = L.layerGroup().addTo(trackingMap);
}

function isFreshLocation(updatedAt, maxAgeMs = 60000) {
    if (!updatedAt) return false;
    const timestamp = new Date(updatedAt).getTime();
    const age = Date.now() - timestamp;
    return Number.isFinite(timestamp) && age >= -30000 && age <= maxAgeMs;
}

async function updateTrackingMap(alert) {
    const hasReporter = alert.location_status === 'Available' &&
        Number.isFinite(Number(alert.latitude)) && Number.isFinite(Number(alert.longitude));
    const resources = Array.isArray(alert.response_resources) ? alert.response_resources : [];
    const responderPositions = resources.flatMap(resource => (Array.isArray(resource.responders) ? resource.responders : [])
        .filter(person => person.latitude !== null && person.latitude !== undefined && Number.isFinite(Number(person.latitude)) && Number.isFinite(Number(person.longitude)))
        .map(person => ({ ...person, assignment_status: person.status, recorded_at: person.location_updated_at, unit_code: resource.unit_code, unit_status: resource.dispatch_status })));
    const leadResponder = responderPositions
        .filter(person => person.is_lead && ['Acknowledged', 'En Route', 'On Scene'].includes(person.assignment_status))
        .sort((a, b) => new Date(b.recorded_at || 0).getTime() - new Date(a.recorded_at || 0).getTime())[0] || null;
    const activeUnit = ['Assigned', 'Acknowledged', 'En Route', 'On Scene'].includes(alert.dispatch_status);
    const hasUnit = activeUnit && alert.unit_latitude !== null && alert.unit_latitude !== undefined &&
        Number.isFinite(Number(alert.unit_latitude)) && Number.isFinite(Number(alert.unit_longitude));
    const reporter = hasReporter ? { latitude: Number(alert.latitude), longitude: Number(alert.longitude) } : null;
    const unit = leadResponder ? { latitude: Number(leadResponder.latitude), longitude: Number(leadResponder.longitude) }
        : hasUnit ? { latitude: Number(alert.unit_latitude), longitude: Number(alert.unit_longitude) } : null;
    const reporterFresh = isFreshLocation(alert.reporter_location_updated_at);
    const unitFresh = leadResponder ? isFreshLocation(leadResponder.recorded_at) : isFreshLocation(alert.unit_location_updated_at);

    initializeTrackingMap();
    if (!trackingMap || !trackingMarkers) {
        const fallback = [];
        if (reporter) fallback.push(`Reporter: ${reporter.latitude.toFixed(6)}, ${reporter.longitude.toFixed(6)}`);
        if (unit) fallback.push(`Response unit: ${unit.latitude.toFixed(6)}, ${unit.longitude.toFixed(6)}`);
        document.getElementById('trackingMap').textContent = fallback.join(' | ') || 'No GPS coordinates are available.';
        document.getElementById('trackingMapMessage').textContent = 'Interactive map is unavailable. Available coordinates are listed instead.';
        return;
    }

    trackingMarkers.clearLayers();
    const bounds = [];
    if (reporter) {
        const point = [reporter.latitude, reporter.longitude];
        L.circleMarker(point, { radius: 10, color: '#ffffff', weight: 3, fillColor: reporterFresh ? '#d94755' : '#8996a3', fillOpacity: 1 })
            .bindPopup(reporterFresh ? 'Reporter current GPS location' : 'Reporter last known position (stale)').addTo(trackingMarkers);
        bounds.push(point);
    }
    if (resources.length) {
        resources.forEach(resource => {
            if (resource.latitude === null || resource.latitude === undefined || !Number.isFinite(Number(resource.latitude)) || !Number.isFinite(Number(resource.longitude))) return;
            const point = [Number(resource.latitude), Number(resource.longitude)];
            const fresh = isFreshLocation(resource.location_updated_at);
            const active = !['Completed', 'Cancelled', 'Unable to Respond'].includes(resource.dispatch_status);
            L.circleMarker(point, { radius: 8, color: '#ffffff', weight: 2, fillColor: active && fresh ? '#2877b8' : '#8996a3', fillOpacity: 1 })
                .bindPopup(`${resource.unit_code || 'Response unit'} · ${resource.dispatch_status}${active && fresh ? ' · Current unit GPS' : ' · Last known unit GPS'}`).addTo(trackingMarkers);
            bounds.push(point);
        });
    } else if (unit) {
        const point = [unit.latitude, unit.longitude];
        L.circleMarker(point, { radius: 9, color: '#ffffff', weight: 3, fillColor: unitFresh ? '#2877b8' : '#8996a3', fillOpacity: 1 })
            .bindPopup(unitFresh ? `${alert.unit_code || 'Assigned response unit'} · Current GPS position` : `${alert.unit_code || 'Assigned response unit'} · Last known position (stale)`).addTo(trackingMarkers);
        bounds.push(point);
    }
    responderPositions.forEach(person => {
        const point = [Number(person.latitude), Number(person.longitude)];
        const fresh = isFreshLocation(person.recorded_at);
        const lead = person.is_lead === true;
        const active = !['Completed', 'Unable to Respond'].includes(person.assignment_status);
        L.circleMarker(point, { radius: lead ? 10 : 8, color: '#ffffff', weight: 3, fillColor: active && fresh ? (lead ? '#174f86' : '#398c9c') : '#8996a3', fillOpacity: 1 })
            .bindPopup(`${lead ? 'Lead Responder' : 'Supporting Responder'} · ${person.unit_code || 'Response unit'} · ${person.assignment_status}${active && fresh ? ' · Current GPS' : ' · Last known GPS'}`).addTo(trackingMarkers);
        bounds.push(point);
    });
    if (bounds.length > 1) trackingMap.fitBounds(bounds, { padding: [35, 35], maxZoom: 16 });
    else if (bounds.length === 1) trackingMap.setView(bounds[0], 16);
    else trackingMap.setView([10.2447, 123.7967], 13);

    if (!reporter) {
        document.getElementById('trackingMapMessage').textContent = 'Reporter GPS is unavailable. The emergency report remains active.';
        document.getElementById('trackingDistance').textContent = 'Not available';
        document.getElementById('trackingEta').textContent = 'Not available';
        document.getElementById('trackingEtaNote').textContent = 'A road route requires a valid reporter GPS position.';
        if (trackingRoute) trackingMap.removeLayer(trackingRoute);
        trackingRoute = null;
        routeRequestSequence += 1;
        lastRouteSignature = '';
        return;
    }
    if (['On Scene', 'Awaiting Confirmation', 'Completed', 'Closed'].includes(alert.alert_status)) {
        document.getElementById('trackingMapMessage').textContent = alert.alert_status === 'On Scene'
            ? 'A response resource has arrived on scene. Live arrival estimates are no longer shown.'
            : alert.alert_status === 'Awaiting Confirmation'
                ? 'The response is awaiting your confirmation. Arrival estimates have stopped.'
                : 'The emergency response has ended. Displayed responder positions are last recorded locations.';
        document.getElementById('trackingDistance').textContent = 'Arrival reached';
        document.getElementById('trackingEta').textContent = 'On scene';
        document.getElementById('trackingEtaNote').textContent = 'Live ETA is stopped after arrival.';
        if (trackingRoute) trackingMap.removeLayer(trackingRoute);
        trackingRoute = null; routeRequestSequence += 1; lastRouteSignature = '';
        return;
    }

    if (!unit) {
        document.getElementById('trackingMapMessage').textContent = 'Waiting for the lead Responder or assigned Personnel to share an authorized GPS location.';
        document.getElementById('trackingDistance').textContent = 'Waiting for responder GPS';
        document.getElementById('trackingEta').textContent = 'Not available yet';
        document.getElementById('trackingEtaNote').textContent = 'ETA appears when a valid road route is available.';
        if (trackingRoute) trackingMap.removeLayer(trackingRoute);
        trackingRoute = null;
        routeRequestSequence += 1;
        lastRouteSignature = '';
        return;
    }
    if (!reporterFresh || !unitFresh) {
        const freshness = [!reporterFresh ? 'reporter' : '', !unitFresh ? 'response unit' : ''].filter(Boolean).join(' and ');
        document.getElementById('trackingMapMessage').textContent = `Showing last known positions. The ${freshness} GPS update is stale; waiting for a fresh location before calculating the route.`;
        document.getElementById('trackingDistance').textContent = 'Waiting for fresh GPS';
        document.getElementById('trackingEta').textContent = 'Not available';
        document.getElementById('trackingEtaNote').textContent = 'ETA is withheld when either location is stale.';
        if (trackingRoute) trackingMap.removeLayer(trackingRoute);
        trackingRoute = null;
        routeRequestSequence += 1;
        lastRouteSignature = '';
        return;
    }

    document.getElementById('trackingMapMessage').textContent = 'Both GPS positions are current. Calculating the road route and estimated arrival time.';
    const signature = `${unit.latitude.toFixed(5)},${unit.longitude.toFixed(5)}>${reporter.latitude.toFixed(5)},${reporter.longitude.toFixed(5)}`;
    if (signature === lastRouteSignature && trackingRoute) return;
    if (trackingRoute) trackingMap.removeLayer(trackingRoute);
    trackingRoute = null;
    lastRouteSignature = signature;
    const requestId = ++routeRequestSequence;
    try {
        if (!window.EMRSRouteService) throw new Error('Road-routing service is unavailable in this browser session.');
        const route = await window.EMRSRouteService.getDrivingRoute(unit, reporter);
        if (requestId !== routeRequestSequence) return;
        trackingRoute = L.polyline(route.coordinates, { color: '#277c63', weight: 5, opacity: 0.85 }).addTo(trackingMap);
        trackingMap.fitBounds(trackingRoute.getBounds(), { padding: [35, 35], maxZoom: 16 });
        const distanceKm = route.distanceMeters / 1000;
        const durationMinutes = Math.max(1, Math.round(route.durationSeconds / 60));
        const eta = new Date(Date.now() + route.durationSeconds * 1000);
        document.getElementById('trackingDistance').textContent = `${distanceKm.toFixed(1)} km`;
        document.getElementById('trackingEta').textContent = eta.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        document.getElementById('trackingEtaNote').textContent = `Approximately ${durationMinutes} minute(s), based on the current road route. Actual arrival may vary.`;
        document.getElementById('trackingMapMessage').textContent = 'Current reporter and response-unit positions with a road route.';
    } catch (error) {
        if (requestId !== routeRequestSequence) return;
        document.getElementById('trackingDistance').textContent = 'Not available';
        document.getElementById('trackingEta').textContent = 'Not available';
        document.getElementById('trackingEtaNote').textContent = error.message;
        document.getElementById('trackingMapMessage').textContent = 'Both GPS positions are shown, but a road route could not be retrieved.';
        lastRouteSignature = '';
    }
}

/* ============================== RENDER TRACKING DETAILS ============================== */

function renderTracking(alert) {
    document.getElementById('trackingReference').textContent = alert.reference_number || 'Not available';
    const emergencyType = document.getElementById('trackingEmergencyType');
    if (emergencyType) emergencyType.textContent = alert.emergency_type ? `${alert.emergency_type}${alert.category_description ? ` · ${alert.category_description}` : ''}` : 'Not specified; Dispatcher may classify the emergency.';
    document.getElementById('trackingStatus').textContent = alert.alert_status || 'Pending';
    document.getElementById('trackingStatus').classList.toggle('is-active', !['Completed', 'Closed'].includes(alert.alert_status));
    document.getElementById('trackingMessage').textContent = ({
        Pending: 'Your SOS has been received and is waiting for Dispatcher review.',
        Acknowledged: 'The Dispatcher has acknowledged your alert and is coordinating a response unit.',
        Assigned: 'A response unit has been assigned. Personnel must acknowledge and begin responding.',
        'En Route': 'Your assigned response unit is travelling toward your reported location.',
        'On Scene': 'Your assigned response unit has arrived at the reported location.',
        'Awaiting Confirmation': 'Personnel has requested completion. Please confirm whether you received the assistance you needed.',
        Completed: 'The response has been completed. Live location sharing is stopping.',
        Closed: 'The Dispatcher has closed this emergency alert.'
    })[alert.alert_status] || 'Your emergency response is being coordinated.';

    const statusOrder = ['Pending', 'Acknowledged', 'Assigned', 'En Route', 'On Scene', 'Awaiting Confirmation', 'Completed'];
    const currentIndex = statusOrder.indexOf(alert.alert_status);
    document.querySelectorAll('#trackingTimeline span').forEach(element => {
        const index = statusOrder.indexOf(element.dataset.status);
        element.classList.toggle('is-complete', index >= 0 && currentIndex >= 0 && index < currentIndex);
        element.classList.toggle('is-current', index === currentIndex);
    });
    const historyTarget = document.getElementById('trackingHistory');
    if (historyTarget) {
        historyTarget.replaceChildren();
        (Array.isArray(alert.timeline) ? alert.timeline : []).forEach(entry => {
            const item = document.createElement('li');
            const heading = document.createElement('strong'); heading.textContent = entry.new_status || 'Status update';
            const time = document.createElement('time'); time.dateTime = entry.changed_at || ''; time.textContent = entry.changed_at ? new Date(entry.changed_at).toLocaleString() : 'Timestamp unavailable';
            item.append(heading, time);
            if (entry.notes) { const note = document.createElement('p'); note.textContent = entry.notes; item.appendChild(note); }
            historyTarget.appendChild(item);
        });
    }

    document.getElementById('trackingUnit').textContent = alert.unit_code
        ? `${alert.unit_code} · ${alert.unit_type || 'Response unit'} · ${alert.dispatch_status || alert.alert_status}`
        : 'Not assigned yet';
    const resourceSummary = (Array.isArray(alert.response_resources) ? alert.response_resources : []).map(resource => {
        const responders = (resource.responders || []).map(person => {
            const updated = person.location_updated_at ? new Date(person.location_updated_at).toLocaleTimeString() : 'GPS not shared';
            const fresh = person.location_updated_at && isFreshLocation(person.location_updated_at) ? 'current' : 'last known';
            return `${person.is_lead ? 'Lead' : 'Supporting'} Responder · ${person.status} · ${fresh} GPS ${updated}`;
        }).join(', ');
        return `${resource.unit_code || 'Response unit'} · ${resource.dispatch_status}${responders ? ` · ${responders}` : ''}`;
    });
    const responderTarget = document.getElementById('trackingResponders');
    if (responderTarget) responderTarget.textContent = resourceSummary.length ? resourceSummary.join(' | ') : 'No Responders have been deployed yet.';
    const confirmationPanel = document.getElementById('confirmationPanel');
    if (confirmationPanel) confirmationPanel.hidden = alert.alert_status !== 'Awaiting Confirmation';
    window.currentTrackingAlertId = Number(alert.alert_id);
    if (alert.alert_status === 'Awaiting Confirmation') {
        document.getElementById('trackingMessage').textContent = 'Personnel has requested completion. Please confirm whether assistance was actually received. If you still need help, tell us so the Dispatcher can continue coordinating the response.';
    }
    const assignedPersonnel = Array.isArray(alert.assigned_personnel)
        ? alert.assigned_personnel.map(person => `${person.display_name} · ${person.staff_type || 'Personnel'}`).join(', ')
        : '';
    document.getElementById('trackingPersonnel').textContent = alert.unit_code
        ? assignedPersonnel || 'Assigned Personnel details are not available yet. The unit will share GPS when authorized Personnel enables it.'
        : 'The Dispatcher will assign an available response unit after reviewing your SOS.';

    const reporterTime = alert.reporter_location_updated_at ? new Date(alert.reporter_location_updated_at) : null;
    const reporterStale = reporterTime && !isFreshLocation(alert.reporter_location_updated_at);
    document.getElementById('reporterLocationStatus').textContent = alert.location_status === 'Available'
        ? `Reporter GPS last updated: ${reporterTime ? reporterTime.toLocaleString() : 'Timestamp unavailable'}${reporterStale ? ' · STALE / LAST KNOWN POSITION' : ''}.`
        : `Reporter GPS status: ${alert.location_status || 'Unavailable'}. The last recorded coordinates are not presented as current.`;

    const unitTime = alert.unit_location_updated_at ? new Date(alert.unit_location_updated_at) : null;
    const unitStale = unitTime && !isFreshLocation(alert.unit_location_updated_at);
    document.getElementById('unitLocationStatus').textContent = alert.unit_location_updated_at
        ? `Response unit GPS last updated: ${unitTime.toLocaleString()}${unitStale ? ' · STALE / LAST KNOWN POSITION' : ''}.`
        : 'Response unit GPS: waiting for the assigned Personnel member to enable sharing.';

    /* ============================== LEAD RESPONDER GPS STATUS ============================== */

    const responderStatusTarget = document.getElementById('responderLocationStatus');
    if (responderStatusTarget) {
        const leadResponderRecords = (Array.isArray(alert.response_resources) ? alert.response_resources : [])
            .flatMap(resource => (Array.isArray(resource.responders) ? resource.responders : [])
                .filter(person => person.is_lead === true));
        const latestLeadResponder = leadResponderRecords
            .filter(person => person.location_updated_at)
            .sort((a, b) => new Date(b.location_updated_at).getTime() - new Date(a.location_updated_at).getTime())[0];

        if (latestLeadResponder) {
            const responderTime = new Date(latestLeadResponder.location_updated_at);
            const responderStale = !isFreshLocation(latestLeadResponder.location_updated_at);
            responderStatusTarget.textContent = `Lead Responder GPS last updated: ${responderTime.toLocaleString()}${responderStale ? ' · STALE / LAST KNOWN POSITION' : ' · CURRENT'}.`;
        } else if (leadResponderRecords.length) {
            responderStatusTarget.textContent = 'Lead Responder GPS: assigned, but no GPS location has been shared yet.';
        } else {
            responderStatusTarget.textContent = 'Lead Responder GPS: no Lead Responder has been assigned yet.';
        }
    }

    updateTrackingMap(alert);
    if (['Completed', 'Closed'].includes(alert.alert_status)) {
        trackingFinished = true;
        stopReporterLocationSharing();
        if (trackingPollTimer) clearInterval(trackingPollTimer);
        trackingPollTimer = null;
        if (trackingMode === 'guest') {
            /* Preserve guest tracking credentials so the completed incident can still be reviewed after refresh. */
        }
    }
}

/* ============================== REFRESH AND INITIALIZE ============================== */

async function refreshTracking() {
    try {
        document.getElementById('trackingError').textContent = '';
        const result = await getCurrentAlert();
        if (!result.alert) throw new Error('No emergency tracking record was returned.');
        renderTracking(result.alert);
        if (!trackingFinished && !reporterSharingStarted && !['Completed', 'Closed'].includes(result.alert.alert_status)) {
            reporterSharingStarted = true;
            startReporterLocationSharing();
        }
    } catch (error) {
        document.getElementById('trackingError').textContent = error.message;
    }
}

function initializeTrackingPage() {
    document.getElementById('trackingBackLink').href = trackingMode === 'guest'
        ? '../Guest/guest-dashboard.html'
        : '../Resident/resident-dashboard.html';
    if (trackingMode === 'guest') {
        if (!trackingReference || !trackingAccessToken) {
            document.getElementById('trackingError').textContent = 'Guest tracking access is not saved in this browser. Return to the Guest Dashboard and enter your reference and access key.';
        }
    }

    refreshTracking();
    trackingPollTimer = setInterval(refreshTracking, 10000);
}

document.getElementById('trackingRefreshButton').addEventListener('click', refreshTracking);
document.getElementById('confirmAssistanceButton')?.addEventListener('click', () => submitAssistanceConfirmation(true));
document.getElementById('stillNeedHelpButton')?.addEventListener('click', () => submitAssistanceConfirmation(false));
window.addEventListener('beforeunload', stopReporterLocationSharing);
initializeTrackingPage();
