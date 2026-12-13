/* ============================== RESPONDER WORKSPACE CONFIGURATION ============================== */

const RESPONDER_API_BASE = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';

let responderCsrfToken = sessionStorage.getItem('emrs.csrfToken') || '';
let responderLogoutInProgress = false;

let responderAssignments = [];
const openResponderCommunication = new Set();
const loadingResponderCommunication = new Set();
let responderPollTimer = null;
let responderRenderSignature = '';

const activeWatches = new Map();
const pendingGpsStarts = new Set();
const gpsLastSentAt = new Map();
const gpsRetryTimers = new Map();
const responderMapInstances = new Map();

const RESPONDER_GPS_STORAGE_KEY = 'emrs.responderGpsAssignments';

const RESPONDER_MAP_DEFAULT_CENTER = [10.2447, 123.7967];
const RESPONDER_ROUTE_SERVICE = 'https://router.project-osrm.org/route/v1/driving';

/* ============================== GPS PREFERENCE STORAGE ============================== */

function getSavedGpsAssignments() {
    try {
        const values = JSON.parse(
            sessionStorage.getItem(RESPONDER_GPS_STORAGE_KEY) || '[]'
        );

        return Array.isArray(values)
            ? values.map(Number).filter(Number.isInteger)
            : [];

    } catch (_) {
        return [];
    }
}

function saveGpsAssignment(assignmentId, enabled) {
    const values = new Set(getSavedGpsAssignments());

    if (enabled) {
        values.add(Number(assignmentId));
    } else {
        values.delete(Number(assignmentId));
    }

    sessionStorage.setItem(
        RESPONDER_GPS_STORAGE_KEY,
        JSON.stringify([...values])
    );
}


/* ============================== GENERAL HELPERS ============================== */

function responderCoordinate(value) {
    if (value === null || value === undefined || value === '') {
        return null;
    }

    const parsed = Number(value);

    return Number.isFinite(parsed) ? parsed : null;
}

function isValidResponderCoordinate(latitude, longitude) {
    return latitude !== null &&
        longitude !== null &&
        latitude >= -90 &&
        latitude <= 90 &&
        longitude >= -180 &&
        longitude <= 180;
}

function getCallerCoordinates(assignment) {
    const latitude = responderCoordinate(
        assignment.last_latitude ?? assignment.latitude
    );

    const longitude = responderCoordinate(
        assignment.last_longitude ?? assignment.longitude
    );

    if (!isValidResponderCoordinate(latitude, longitude)) {
        return null;
    }

    return {
        latitude,
        longitude
    };
}

function formatResponderDistance(meters) {
    if (!Number.isFinite(meters)) return 'Unavailable';

    if (meters >= 1000) {
        return `${(meters / 1000).toFixed(1)} km`;
    }

    return `${Math.round(meters)} m`;
}

function formatResponderDuration(seconds) {
    if (!Number.isFinite(seconds)) return 'Unavailable';

    const minutes = Math.max(1, Math.round(seconds / 60));

    if (minutes >= 60) {
        const hours = Math.floor(minutes / 60);
        const remainingMinutes = minutes % 60;

        return remainingMinutes
            ? `${hours} hr ${remainingMinutes} min`
            : `${hours} hr`;
    }

    return `${minutes} min`;
}

function responderDistanceBetween(first, second) {
    const earthRadius = 6371000;

    const toRadians = value => value * Math.PI / 180;

    const latitudeDifference = toRadians(
        second.latitude - first.latitude
    );

    const longitudeDifference = toRadians(
        second.longitude - first.longitude
    );

    const firstLatitude = toRadians(first.latitude);
    const secondLatitude = toRadians(second.latitude);

    const calculation =
        Math.sin(latitudeDifference / 2) ** 2 +
        Math.cos(firstLatitude) *
        Math.cos(secondLatitude) *
        Math.sin(longitudeDifference / 2) ** 2;

    return earthRadius * 2 * Math.atan2(
        Math.sqrt(calculation),
        Math.sqrt(1 - calculation)
    );
}

function responderPopup(title, description) {
    const wrapper = document.createElement('div');
    wrapper.className = 'responder-map-popup';

    const heading = document.createElement('strong');
    heading.textContent = title;

    const paragraph = document.createElement('p');
    paragraph.textContent = description;

    wrapper.append(heading, paragraph);

    return wrapper;
}


/* ============================== API SECURITY ============================== */

async function responderGetCsrf(forceRefresh = false) {
    if (forceRefresh) {
        responderCsrfToken = '';
        sessionStorage.removeItem('emrs.csrfToken');
    }

    if (responderCsrfToken) {
        return responderCsrfToken;
    }

    const response = await fetch(
        `${RESPONDER_API_BASE}/api/csrf/token`,
        {
            credentials: 'include',
            cache: 'no-store'
        }
    );

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.csrfToken) {
        throw new Error(
            data.message || 'Unable to initialize security token.'
        );
    }

    responderCsrfToken = data.csrfToken;

    sessionStorage.setItem(
        'emrs.csrfToken',
        responderCsrfToken
    );

    return responderCsrfToken;
}


async function responderRequest(path, options = {}) {
    const method = (options.method || 'GET').toUpperCase();

    const headers = {
        ...(options.headers || {})
    };

    if (options.body) {
        headers['Content-Type'] = 'application/json';
    }

    if (method !== 'GET') {
        headers['X-CSRF-Token'] = await responderGetCsrf();
    }

    let response = await fetch(
        `${RESPONDER_API_BASE}${path}`,
        {
            ...options,
            method,
            headers,
            credentials: 'include',
            cache: 'no-store'
        }
    );

    let data = await response.json().catch(() => ({}));

    // Refresh the token and retry once if CSRF validation fails.
    if (
        response.status === 403 &&
        method !== 'GET' &&
        data.message === 'CSRF token validation failed.'
    ) {
        headers['X-CSRF-Token'] = await responderGetCsrf(true);

        response = await fetch(
            `${RESPONDER_API_BASE}${path}`,
            {
                ...options,
                method,
                headers,
                credentials: 'include',
                cache: 'no-store'
            }
        );

        data = await response.json().catch(() => ({}));
    }

    if (!response.ok) {
        const error = new Error(
            data.message || 'EMRS request failed.'
        );

        error.status = response.status;

        throw error;
    }

    return data;
}


/* ============================== RESPONDER ALERTS ============================== */

function showResponderAlert(message) {
    const element = document.getElementById('responderAlert');

    if (!element) return;

    element.textContent = message;
    element.hidden = false;
}


/* ============================== MAP ROUTING ============================== */

async function requestResponderRoute(mapController) {
    if (
        !mapController ||
        !mapController.callerPosition ||
        !mapController.responderPosition ||
        mapController.routeRequestInProgress
    ) {
        return;
    }

    const caller = mapController.callerPosition;
    const responder = mapController.responderPosition;

    const previousOrigin = mapController.lastRouteOrigin;

    if (
        previousOrigin &&
        responderDistanceBetween(previousOrigin, responder) < 75
    ) {
        return;
    }

    mapController.routeRequestInProgress = true;

    const requestNumber = ++mapController.routeRequestNumber;

    mapController.lastRouteOrigin = {
        latitude: responder.latitude,
        longitude: responder.longitude
    };

    mapController.setStatus(
        'Calculating road route to the reported emergency location...'
    );

    const routeUrl =
        `${RESPONDER_ROUTE_SERVICE}/` +
        `${responder.longitude},${responder.latitude};` +
        `${caller.longitude},${caller.latitude}` +
        '?overview=full&geometries=geojson';

    try {
        const response = await fetch(routeUrl, {
            method: 'GET',
            cache: 'no-store'
        });

        if (!response.ok) {
            throw new Error('Routing service is unavailable.');
        }

        const data = await response.json();

        if (
            requestNumber !== mapController.routeRequestNumber
        ) {
            return;
        }

        if (
            data.code !== 'Ok' ||
            !Array.isArray(data.routes) ||
            !data.routes.length
        ) {
            throw new Error('No road route was returned.');
        }

        const route = data.routes[0];

        const coordinates = route.geometry.coordinates.map(
            coordinate => [
                coordinate[1],
                coordinate[0]
            ]
        );

        mapController.routeLayer.clearLayers();

        L.polyline(coordinates, {
            color: '#2877b8',
            weight: 6,
            opacity: 0.9,
            lineCap: 'round',
            lineJoin: 'round'
        }).addTo(mapController.routeLayer);

        mapController.routeAvailable = true;

        mapController.setStatus(
            `Road route available · ${formatResponderDistance(route.distance)} · ` +
            `Estimated travel time: ${formatResponderDuration(route.duration)}.`
        );

        mapController.fitRoute();

    } catch (error) {
        if (
            requestNumber !== mapController.routeRequestNumber
        ) {
            return;
        }

        mapController.routeLayer.clearLayers();

        L.polyline(
            [
                [responder.latitude, responder.longitude],
                [caller.latitude, caller.longitude]
            ],
            {
                color: '#2877b8',
                weight: 4,
                opacity: 0.85,
                dashArray: '8, 10'
            }
        ).addTo(mapController.routeLayer);

        mapController.routeAvailable = false;

        const straightDistance = responderDistanceBetween(
            responder,
            caller
        );

        mapController.setStatus(
            `Road routing is unavailable. Showing a straight-line reference only ` +
            `(${formatResponderDistance(straightDistance)}). ` +
            `Use the navigation link for directions.`
        );

        mapController.fitRoute();

    } finally {
        if (requestNumber === mapController.routeRequestNumber) {
            mapController.routeRequestInProgress = false;
        }
    }
}


/* ============================== RESPONDER MAP CREATION ============================== */

function createResponderMap(assignment) {
    if (!window.L) {
        return;
    }

    const assignmentId = Number(
        assignment.dispatch_responder_id
    );

    const mapContainer = document.getElementById(
        `responderMap-${assignmentId}`
    );

    const statusElement = document.getElementById(
        `responderMapStatus-${assignmentId}`
    );

    if (!mapContainer || !statusElement) {
        return;
    }

    if (responderMapInstances.has(assignmentId)) {
        responderMapInstances.get(assignmentId).map.remove();
        responderMapInstances.delete(assignmentId);
    }

    const caller = getCallerCoordinates(assignment);

    const initialCenter = caller
        ? [caller.latitude, caller.longitude]
        : RESPONDER_MAP_DEFAULT_CENTER;

    const map = L.map(mapContainer, {
        zoomControl: true,
        scrollWheelZoom: true
    }).setView(initialCenter, caller ? 15 : 12);

    L.tileLayer(
        'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
        {
            maxZoom: 19,
            attribution:
                '&copy; <a href="https://www.openstreetmap.org/copyright" ' +
                'target="_blank" rel="noopener">OpenStreetMap</a> contributors'
        }
    ).addTo(map);

    const routeLayer = L.layerGroup().addTo(map);

    let callerMarker = null;
    let responderMarker = null;

    const controller = {
        map,
        routeLayer,
        callerPosition: caller,
        responderPosition: null,
        routeRequestNumber: 0,
        routeRequestInProgress: false,
        routeAvailable: false,
        lastRouteOrigin: null,

        setStatus(message) {
            statusElement.textContent = message;
        },

        fitRoute() {
            const points = [];

            if (this.callerPosition) {
                points.push([
                    this.callerPosition.latitude,
                    this.callerPosition.longitude
                ]);
            }

            if (this.responderPosition) {
                points.push([
                    this.responderPosition.latitude,
                    this.responderPosition.longitude
                ]);
            }

            if (points.length > 1) {
                map.fitBounds(
                    L.latLngBounds(points).pad(0.2),
                    { maxZoom: 16 }
                );
            } else if (points.length === 1) {
                map.setView(points[0], 15);
            }
        },

        setResponderPosition(position) {
            this.responderPosition = position;

            const markerIcon = L.divIcon({
                className: 'responder-map-marker-wrapper',
                html:
                    '<span class="responder-map-marker ' +
                    'responder-map-marker-responder">R</span>',
                iconSize: [36, 36],
                iconAnchor: [18, 18]
            });

            if (!responderMarker) {
                responderMarker = L.marker(
                    [
                        position.latitude,
                        position.longitude
                    ],
                    {
                        icon: markerIcon,
                        title: 'Responder current GPS position'
                    }
                ).addTo(map);

                responderMarker.bindPopup(
                    responderPopup(
                        'Responder Location',
                        'Your current GPS position.'
                    )
                );
            } else {
                responderMarker.setLatLng([
                    position.latitude,
                    position.longitude
                ]);
            }

            requestResponderRoute(this);
        },

        clearResponderPosition() {
            this.responderPosition = null;
            this.lastRouteOrigin = null;
            this.routeRequestNumber += 1;
            this.routeRequestInProgress = false;
            this.routeAvailable = false;

            if (responderMarker) {
                map.removeLayer(responderMarker);
                responderMarker = null;
            }

            routeLayer.clearLayers();

            if (this.callerPosition) {
                this.setStatus(
                    'Caller location is displayed. Enable GPS sharing to show your position and calculate a route.'
                );

                map.setView(
                    [
                        this.callerPosition.latitude,
                        this.callerPosition.longitude
                    ],
                    15
                );
            } else {
                this.setStatus(
                    'No caller GPS coordinates are currently available.'
                );
            }
        },

        focusCaller() {
            if (!this.callerPosition) {
                this.setStatus(
                    'The caller has not provided usable GPS coordinates.'
                );
                return;
            }

            map.setView(
                [
                    this.callerPosition.latitude,
                    this.callerPosition.longitude
                ],
                16
            );

            if (callerMarker) {
                callerMarker.openPopup();
            }
        },

        openNavigation() {
            if (!this.callerPosition) {
                this.setStatus(
                    'The caller location is unavailable for navigation.'
                );
                return;
            }

            const destination =
                `${this.callerPosition.latitude},${this.callerPosition.longitude}`;

            const origin = this.responderPosition
                ? `&origin=${encodeURIComponent(
                    `${this.responderPosition.latitude},${this.responderPosition.longitude}`
                )}`
                : '';

            const url =
                'https://www.google.com/maps/dir/?api=1' +
                `&destination=${encodeURIComponent(destination)}` +
                `${origin}&travelmode=driving`;

            window.open(url, '_blank', 'noopener,noreferrer');
        }
    };

    if (caller) {
        const callerIcon = L.divIcon({
            className: 'responder-map-marker-wrapper',
            html:
                '<span class="responder-map-marker ' +
                'responder-map-marker-caller">!</span>',
            iconSize: [36, 36],
            iconAnchor: [18, 18]
        });

        callerMarker = L.marker(
            [
                caller.latitude,
                caller.longitude
            ],
            {
                icon: callerIcon,
                title: 'Resident / Guest reported location'
            }
        ).addTo(map);

        const locationTime = assignment.location_updated_at
            ? new Date(assignment.location_updated_at).toLocaleString()
            : 'Timestamp unavailable';

        callerMarker.bindPopup(
            responderPopup(
                'Resident / Guest Location',
                `Latest reported GPS position. Updated: ${locationTime}`
            )
        );

        controller.setStatus(
            `Caller GPS location available · Last updated: ${locationTime}. ` +
            `Enable GPS sharing to display your position and calculate a road route.`
        );

    } else {
        controller.setStatus(
            'The caller has not provided usable GPS coordinates. The map will update when location data becomes available.'
        );
    }

    responderMapInstances.set(
        assignmentId,
        controller
    );

    const focusButton = document.getElementById(
        `responderMapFocus-${assignmentId}`
    );

    const navigationButton = document.getElementById(
        `responderMapNavigate-${assignmentId}`
    );

    if (focusButton) {
        focusButton.addEventListener(
            'click',
            () => controller.focusCaller()
        );
    }

    if (navigationButton) {
        navigationButton.addEventListener(
            'click',
            () => controller.openNavigation()
        );
    }

    window.setTimeout(() => {
        map.invalidateSize();
    }, 150);
}


/* ============================== MAP POSITION UPDATES ============================== */

function updateResponderMapPosition(
    assignmentId,
    latitude,
    longitude
) {
    const controller = responderMapInstances.get(
        Number(assignmentId)
    );

    if (!controller) return;

    const position = {
        latitude: responderCoordinate(latitude),
        longitude: responderCoordinate(longitude)
    };

    if (
        !isValidResponderCoordinate(
            position.latitude,
            position.longitude
        )
    ) {
        return;
    }

    controller.setResponderPosition(position);
}

function clearResponderMapPosition(assignmentId) {
    const controller = responderMapInstances.get(
        Number(assignmentId)
    );

    if (!controller) return;

    controller.clearResponderPosition();
}

function clearResponderMaps() {
    responderMapInstances.forEach(controller => {
        controller.map.remove();
    });

    responderMapInstances.clear();
}


/* ============================== DEPLOYMENT STATUS ============================== */

async function updateResponderStatus(assignmentId, status) {
    let notes = '';

    if (status === 'Unable to Respond') {
        notes = window.prompt(
            'Please explain why you cannot respond:'
        ) || '';

        if (!notes.trim()) return;
    }

    try {
        const result = await responderRequest(
            `/api/responder/assignments/${assignmentId}/status`,
            {
                method: 'PATCH',
                body: JSON.stringify({
                    status,
                    notes
                })
            }
        );

        showResponderAlert(
            result.message || `Deployment updated to ${status}.`
        );

        await loadResponderAssignments();
        await loadResponderHistory();

    } catch (error) {
        showResponderAlert(error.message);
    }
}


/* ============================== RESPONDER FIELD COMPLETION ============================== */

async function completeResponderAssignment(assignment) {
    const assignmentId = Number(assignment.dispatch_responder_id);
    let outcome;
    if (assignment.is_lead) {
        const selected = window.prompt(
            'Select the field outcome by entering its number:\n1 - Resolved\n2 - Stabilized and transferred\n3 - Further assistance required\n4 - Unable to resolve'
        );
        const outcomes = {
            '1': 'Resolved',
            '2': 'Stabilized and transferred',
            '3': 'Further assistance required',
            '4': 'Unable to resolve'
        };
        outcome = outcomes[String(selected || '').trim()];
        if (!outcome) return;
    } else {
        const confirmed = window.confirm(
            'Confirm that you have finished your field deployment? The lead Responder remains responsible for the overall field outcome.'
        );
        if (!confirmed) return;
    }

    const notes = window.prompt('Optional completion notes:') || '';
    try {
        const result = await responderRequest(
            `/api/responder/assignments/${assignmentId}/complete`,
            {
                method: 'POST',
                body: JSON.stringify({ outcome, notes })
            }
        );
        showResponderAlert(result.message || 'Field completion recorded.');
        await loadResponderAssignments();
    } catch (error) {
        showResponderAlert(error.message);
    }
}


/* ============================== GPS BUTTON STATE ============================== */

function syncResponderGpsButton(assignmentId) {
    const button = document.querySelector(
        `[data-gps-assignment-id="${Number(assignmentId)}"]`
    );

    if (!button) return;

    const id = Number(assignmentId);

    const pending = pendingGpsStarts.has(id);
    const active = activeWatches.has(id);

    button.disabled = pending;

    button.textContent = pending
        ? 'GPS Starting…'
        : (
            active
                ? 'Stop GPS Sharing'
                : 'Enable GPS Sharing'
        );

    button.setAttribute('aria-live', 'polite');
}


/* ============================== RESPONDER GPS SHARING ============================== */

function startResponderLocation(assignmentId) {
    const id = Number(assignmentId);

    if (!navigator.geolocation) {
        showResponderAlert(
            'This device does not support GPS location sharing.'
        );
        return;
    }

    if (
        activeWatches.has(id) ||
        pendingGpsStarts.has(id)
    ) {
        return;
    }

    pendingGpsStarts.add(id);

    syncResponderGpsButton(id);

    showResponderAlert(
        'Waiting for a GPS position and confirmation from the EMRS server…'
    );

    let watchId = null;
    let firstLocationSaved = false;
    let requestInFlight = false;
    let latestPosition = null;
    let rateLimitRetries = 0;

    const stopFailedStart = message => {
        if (watchId !== null) {
            navigator.geolocation.clearWatch(watchId);
        }

        activeWatches.delete(id);
        pendingGpsStarts.delete(id);
        gpsLastSentAt.delete(id);

        const timer = gpsRetryTimers.get(id);

        if (timer) {
            clearTimeout(timer);
        }

        gpsRetryTimers.delete(id);

        saveGpsAssignment(id, false);

        clearResponderMapPosition(id);

        syncResponderGpsButton(id);

        showResponderAlert(message);
    };

    const sendPosition = async position => {
        if (requestInFlight || !position) return;

        const elapsed =
            Date.now() - (gpsLastSentAt.get(id) || 0);

        if (elapsed < 5000) return;

        requestInFlight = true;
        gpsLastSentAt.set(id, Date.now());

        try {
            const result = await responderRequest(
                `/api/responder/assignments/${id}/location`,
                {
                    method: 'POST',
                    body: JSON.stringify({
                        latitude: position.coords.latitude,
                        longitude: position.coords.longitude
                    })
                }
            );

            if (!result.success || !result.location) {
                throw new Error(
                    'The server did not confirm that the GPS position was saved.'
                );
            }

            gpsLastSentAt.set(id, Date.now());

            if (!firstLocationSaved) {
                firstLocationSaved = true;

                pendingGpsStarts.delete(id);

                saveGpsAssignment(id, true);

                syncResponderGpsButton(id);

                showResponderAlert(
                    `GPS sharing confirmed. Location saved at ${
                        new Date(
                            result.location.recorded_at || Date.now()
                        ).toLocaleTimeString()
                    }.`
                );
            }

        } catch (error) {
            if (
                error.status === 409 &&
                rateLimitRetries < 3
            ) {
                rateLimitRetries += 1;

                showResponderAlert(
                    'GPS position received. Waiting briefly before retrying the server save…'
                );

                const previousTimer = gpsRetryTimers.get(id);

                if (previousTimer) {
                    clearTimeout(previousTimer);
                }

                gpsRetryTimers.set(
                    id,
                    setTimeout(() => {
                        gpsRetryTimers.delete(id);

                        if (
                            activeWatches.has(id) &&
                            latestPosition
                        ) {
                            sendPosition(latestPosition);
                        }
                    }, 5200)
                );

            } else if (!firstLocationSaved) {
                stopFailedStart(
                    error.message ||
                    'EMRS could not save the GPS position. Sharing was not enabled.'
                );

            } else {
                showResponderAlert(
                    `GPS update could not be saved: ${error.message}`
                );
            }

        } finally {
            requestInFlight = false;
        }
    };

    try {
        watchId = navigator.geolocation.watchPosition(
            position => {
                latestPosition = position;

                /*
                 * Update the map immediately using the device's GPS.
                 * The existing server-save confirmation workflow remains unchanged.
                 */

                updateResponderMapPosition(
                    id,
                    position.coords.latitude,
                    position.coords.longitude
                );

                sendPosition(position);
            },

            error => {
                const message = error.code === 1
                    ? 'GPS permission was denied. Enable location access in browser settings.'
                    : 'GPS location is temporarily unavailable. Check the device location signal.';

                if (!firstLocationSaved) {
                    stopFailedStart(message);
                } else {
                    showResponderAlert(message);
                }
            },

            {
                enableHighAccuracy: true,
                timeout: 20000,
                maximumAge: 0
            }
        );

        activeWatches.set(id, watchId);

        syncResponderGpsButton(id);

    } catch (error) {
        stopFailedStart(
            error.message || 'Unable to start GPS location sharing.'
        );

        return;
    }
}


/* ============================== STOP GPS SHARING ============================== */

function stopResponderLocation(
    assignmentId,
    preservePreference = false
) {
    const id = Number(assignmentId);

    const watchId = activeWatches.get(id);

    if (watchId !== undefined) {
        navigator.geolocation?.clearWatch(watchId);
    }

    activeWatches.delete(id);
    pendingGpsStarts.delete(id);
    gpsLastSentAt.delete(id);

    const timer = gpsRetryTimers.get(id);

    if (timer) {
        clearTimeout(timer);
    }

    gpsRetryTimers.delete(id);

    if (!preservePreference) {
        saveGpsAssignment(id, false);
    }

    clearResponderMapPosition(id);

    syncResponderGpsButton(id);
}


/* ============================== ASSIGNMENT RENDER SIGNATURE ============================== */

function getResponderRenderSignature(assignments) {
    return JSON.stringify(
        assignments.map(item => ({
            id: item.dispatch_responder_id,
            dispatch: item.dispatch_id,
            status: item.assignment_status,
            alertStatus: item.alert_status,
            unitStatus: item.unit_dispatch_status,
            reference: item.reference_number,
            emergency: item.emergency_type,
            unit: item.unit_code,
            lead: item.is_lead,
            assigned: item.assigned_at,
            latitude: item.latitude,
            longitude: item.longitude,
            lastLatitude: item.last_latitude,
            lastLongitude: item.last_longitude,
            locationUpdated: item.location_updated_at
        }))
    );
}


/* ============================== ASSIGNMENT RENDERING ============================== */

async function loadResponderCommunication(assignment, container) {
    const assignmentId = Number(assignment.dispatch_responder_id);
    if (!Number.isInteger(assignmentId) || loadingResponderCommunication.has(assignmentId)) return;
    loadingResponderCommunication.add(assignmentId);
    container.textContent = 'Loading field updates and Personnel instructions...';

    try {
        const [reportData, instructionData] = await Promise.all([
            responderRequest(`/api/responder/assignments/${assignmentId}/field-reports`),
            responderRequest(`/api/responder/assignments/${assignmentId}/instructions`)
        ]);
        if (!container.isConnected || !openResponderCommunication.has(assignmentId)) return;
        container.replaceChildren();

        const instructions = Array.isArray(instructionData.instructions) ? instructionData.instructions : [];
        const reports = Array.isArray(reportData.reports) ? reportData.reports : [];

        const instructionHeading = document.createElement('h4');
        instructionHeading.textContent = 'Personnel instructions';
        container.appendChild(instructionHeading);
        if (!instructions.length) {
            const empty = document.createElement('p');
            empty.textContent = 'No instructions have been sent for this deployment.';
            container.appendChild(empty);
        }
        instructions.forEach(instruction => {
            const entry = document.createElement('article');
            entry.className = 'responder-instruction-entry';
            const heading = document.createElement('strong');
            heading.textContent = `${instruction.sender_name || 'Personnel'} · ${instruction.is_read ? 'Read' : 'New instruction'}`;
            const body = document.createElement('p');
            body.textContent = instruction.instruction_text;
            const time = document.createElement('small');
            time.textContent = new Date(instruction.created_at).toLocaleString();
            entry.append(heading, body, time);
            if (!instruction.is_read) {
                const readButton = document.createElement('button');
                readButton.type = 'button';
                readButton.textContent = 'Mark as Read';
                readButton.addEventListener('click', async () => {
                    readButton.disabled = true;
                    try {
                        await responderRequest(`/api/responder/instructions/${instruction.instruction_id}/read`, { method: 'PATCH' });
                        instruction.is_read = true;
                        heading.textContent = `${instruction.sender_name || 'Personnel'} · Read`;
                        readButton.remove();
                    } catch (error) {
                        showResponderAlert(error.message);
                        readButton.disabled = false;
                    }
                });
                entry.appendChild(readButton);
            }
            container.appendChild(entry);
        });

        const reportHeading = document.createElement('h4');
        reportHeading.textContent = 'Field updates';
        container.appendChild(reportHeading);
        if (!reports.length) {
            const empty = document.createElement('p');
            empty.textContent = 'No field updates have been recorded yet.';
            container.appendChild(empty);
        }
        reports.forEach(report => {
            const entry = document.createElement('article');
            const heading = document.createElement('strong');
            heading.textContent = `${report.author_name || 'EMRS Staff'} · ${report.report_type}`;
            const body = document.createElement('p');
            body.textContent = report.report_text;
            const time = document.createElement('small');
            time.textContent = new Date(report.created_at).toLocaleString();
            entry.append(heading, body, time);
            container.appendChild(entry);
        });
    } catch (error) {
        if (container.isConnected) container.textContent = error.message || 'Unable to load field communication.';
    } finally {
        loadingResponderCommunication.delete(assignmentId);
    }
}

function renderResponderAssignments() {
    const target = document.getElementById(
        'responderAssignments'
    );

    if (!target) return;

    const activeLocationAssignments = new Set(
        responderAssignments
            .filter(item =>
                [
                    'Acknowledged',
                    'En Route',
                    'On Scene'
                ].includes(item.assignment_status)
            )
            .map(item => Number(item.dispatch_responder_id))
    );

    activeWatches.forEach((watchId, assignmentId) => {
        if (
            !activeLocationAssignments.has(
                Number(assignmentId)
            )
        ) {
            stopResponderLocation(assignmentId);
        }
    });

    const nextSignature = getResponderRenderSignature(
        responderAssignments
    );

    /*
     * Avoid rebuilding the Leaflet map every 10 seconds
     * when the assignment information has not changed.
     */

    if (nextSignature === responderRenderSignature) {
        responderAssignments.forEach(assignment => {
            syncResponderGpsButton(
                assignment.dispatch_responder_id
            );
        });

        return;
    }

    responderRenderSignature = nextSignature;

    clearResponderMaps();

    target.replaceChildren();

    if (!responderAssignments.length) {
        const empty = document.createElement('article');

        empty.className = 'responder-empty';

        const icon = document.createElement('span');
        icon.className = 'responder-empty-icon';
        icon.textContent = '✓';

        const heading = document.createElement('strong');
        heading.textContent = 'No active deployments';

        const description = document.createElement('p');
        description.textContent =
            'You have no active deployments. New assignments will appear here.';

        empty.append(icon, heading, description);

        target.appendChild(empty);

        activeWatches.forEach((watchId, id) => {
            stopResponderLocation(id);
        });

        return;
    }

    responderAssignments.forEach(assignment => {
        const assignmentId = Number(
            assignment.dispatch_responder_id
        );

        const card = document.createElement('article');

        card.className = 'responder-card';

        /* ============================== ASSIGNMENT INFORMATION ============================== */

        const title = document.createElement('h2');

        title.textContent =
            assignment.reference_number ||
            `Deployment #${assignment.dispatch_id}`;

        const description = document.createElement('p');

        description.textContent =
            `${assignment.emergency_type || 'Emergency'}` +
            `${assignment.category_description ? ` · ${assignment.category_description}` : ''}` +
            ` · ${assignment.unit_code || 'Assigned Unit'}` +
            ` · ${assignment.unit_type || 'Response Unit'}` +
            ` · ${assignment.is_lead ? 'Lead Responder' : 'Supporting Responder'}` +
            `${assignment.organization_name ? ` · ${assignment.organization_name}` : ''}`;

        const meta = document.createElement('div');

        meta.className = 'responder-meta';

        [
            assignment.assignment_status,
            assignment.alert_status ||
                assignment.unit_dispatch_status ||
                'Active',
            `Assigned ${new Date(
                assignment.assigned_at
            ).toLocaleString()}`
        ].forEach(value => {
            const tag = document.createElement('span');

            tag.textContent = value;

            meta.appendChild(tag);
        });

        card.append(title, description, meta);


        /* ============================== CALLER NAVIGATION LINK ============================== */

        const caller = getCallerCoordinates(assignment);

        if (caller) {
            const navigation = document.createElement('a');

            navigation.className = 'responder-navigation-link';

            navigation.href =
                'https://www.google.com/maps/dir/?api=1' +
                `&destination=${encodeURIComponent(
                    `${caller.latitude},${caller.longitude}`
                )}` +
                '&travelmode=driving';

            navigation.target = '_blank';
            navigation.rel = 'noopener noreferrer';

            navigation.textContent =
                assignment.incident_address
                    ? `Open directions · ${assignment.incident_address}`
                    : 'Open directions to reported emergency location';

            card.appendChild(navigation);
        }


        /* ============================== LIVE MAP PANEL ============================== */

        const mapPanel = document.createElement('section');

        mapPanel.className = 'responder-map-panel';

        const mapHeading = document.createElement('div');

        mapHeading.className = 'responder-map-heading';

        const mapHeadingText = document.createElement('div');

        const mapTitle = document.createElement('h3');

        mapTitle.textContent = 'Live Emergency Location';

        const mapDescription = document.createElement('p');

        mapDescription.textContent =
            'Caller location and your current GPS position';

        mapHeadingText.append(mapTitle, mapDescription);

        const liveLabel = document.createElement('span');

        liveLabel.className = 'responder-map-live';

        liveLabel.textContent = 'LOCATION MAP';

        mapHeading.append(mapHeadingText, liveLabel);


        const mapCanvas = document.createElement('div');

        mapCanvas.className = 'responder-map-canvas';

        mapCanvas.id = `responderMap-${assignmentId}`;

        mapCanvas.setAttribute(
            'aria-label',
            'Map showing the emergency caller location and responder GPS position'
        );


        const mapStatus = document.createElement('div');

        mapStatus.className = 'responder-map-status';

        mapStatus.id = `responderMapStatus-${assignmentId}`;

        mapStatus.textContent = caller
            ? 'Preparing emergency location map...'
            : 'Caller GPS coordinates are not currently available.';


        const mapLegend = document.createElement('div');

        mapLegend.className = 'responder-map-legend';

        const callerLegend = document.createElement('span');

        callerLegend.className = 'responder-map-legend-item';

        const callerDot = document.createElement('span');

        callerDot.className =
            'responder-map-legend-dot caller';

        callerLegend.append(
            callerDot,
            document.createTextNode('Resident / Guest')
        );

        const responderLegend = document.createElement('span');

        responderLegend.className =
            'responder-map-legend-item';

        const responderDot = document.createElement('span');

        responderDot.className =
            'responder-map-legend-dot responder';

        responderLegend.append(
            responderDot,
            document.createTextNode('Your GPS Position')
        );

        const routeLegend = document.createElement('span');

        routeLegend.className =
            'responder-map-legend-item';

        const routeLine = document.createElement('span');

        routeLine.className =
            'responder-map-legend-line';

        routeLegend.append(
            routeLine,
            document.createTextNode('Road Route')
        );

        mapLegend.append(
            callerLegend,
            responderLegend,
            routeLegend
        );


        const mapActions = document.createElement('div');

        mapActions.className = 'responder-map-actions';

        const focusButton = document.createElement('button');

        focusButton.type = 'button';
        focusButton.id = `responderMapFocus-${assignmentId}`;
        focusButton.textContent = 'Center on Caller';

        const navigationButton = document.createElement('button');

        navigationButton.type = 'button';
        navigationButton.id = `responderMapNavigate-${assignmentId}`;
        navigationButton.textContent = 'Open Google Maps';

        mapActions.append(
            focusButton,
            navigationButton
        );

        mapPanel.append(
            mapHeading,
            mapCanvas,
            mapStatus,
            mapLegend,
            mapActions
        );

        card.appendChild(mapPanel);


        /* ============================== DEPLOYMENT ACTIONS ============================== */

        const actions = document.createElement('div');

        actions.className = 'responder-actions';

        const addAction = (
            label,
            status,
            danger = false
        ) => {
            const button = document.createElement('button');

            button.type = 'button';
            button.textContent = label;

            if (danger) {
                button.className = 'danger';
            }

            button.addEventListener(
                'click',
                () => updateResponderStatus(
                    assignment.dispatch_responder_id,
                    status
                )
            );

            actions.appendChild(button);
        };

        if (assignment.assignment_status === 'Assigned') {
            addAction(
                'Acknowledge Deployment',
                'Acknowledged'
            );
        }

        if (assignment.assignment_status === 'Acknowledged') {
            addAction(
                'Start Travel · En Route',
                'En Route'
            );
        }

        if (assignment.assignment_status === 'En Route') {
            addAction(
                'Mark On Scene',
                'On Scene'
            );
        }

        if (assignment.assignment_status === 'On Scene') {
            const finishButton = document.createElement('button');
            finishButton.type = 'button';
            finishButton.textContent = assignment.is_lead
                ? 'Complete Field Operation'
                : 'Finish My Deployment';
            finishButton.className = 'primary';
            finishButton.addEventListener('click', () => completeResponderAssignment(assignment));
            actions.appendChild(finishButton);
        }

        if (
            [
                'Assigned',
                'Acknowledged'
            ].includes(assignment.assignment_status)
        ) {
            addAction(
                'Unable to Respond',
                'Unable to Respond',
                true
            );
        }

        if (
            [
                'Acknowledged',
                'En Route',
                'On Scene'
            ].includes(assignment.assignment_status)
        ) {
            const gps = document.createElement('button');

            gps.type = 'button';

            gps.setAttribute(
                'data-gps-assignment-id',
                String(assignmentId)
            );

            gps.textContent = pendingGpsStarts.has(assignmentId)
                ? 'GPS Starting…'
                : (
                    activeWatches.has(assignmentId)
                        ? 'Stop GPS Sharing'
                        : 'Enable GPS Sharing'
                );

            gps.disabled = pendingGpsStarts.has(assignmentId);

            gps.addEventListener('click', () => {
                if (activeWatches.has(assignmentId)) {
                    stopResponderLocation(assignmentId);
                } else {
                    startResponderLocation(assignmentId);
                }

                syncResponderGpsButton(assignmentId);
            });

            actions.appendChild(gps);
        }

        card.appendChild(actions);


        /* ============================== FIELD COMMUNICATION ============================== */

        const communicationDetails = document.createElement('details');

        communicationDetails.className =
            'responder-communication-details';

        const communicationSummary = document.createElement('summary');

        communicationSummary.textContent =
            'Field updates and Personnel instructions';

        const communicationList = document.createElement('div');

        communicationList.className =
            'responder-communication-list';

        communicationList.textContent =
            'Open to load the latest shared field updates.';

        communicationDetails.addEventListener('toggle', () => {
            const assignmentId = Number(assignment.dispatch_responder_id);
            if (communicationDetails.open) {
                openResponderCommunication.add(assignmentId);
                loadResponderCommunication(assignment, communicationList);
            } else {
                openResponderCommunication.delete(assignmentId);
            }
        });

        communicationDetails.append(
            communicationSummary,
            communicationList
        );

        communicationDetails.open = openResponderCommunication.has(Number(assignment.dispatch_responder_id));
        if (communicationDetails.open) {
            loadResponderCommunication(assignment, communicationList);
        }

        card.appendChild(communicationDetails);


        /* ============================== FIELD REPORT FORM ============================== */

        if (
            [
                'Acknowledged',
                'En Route',
                'On Scene'
            ].includes(assignment.assignment_status)
        ) {
            const reportForm = document.createElement('form');

            reportForm.className = 'responder-report-form';

            const reportType = document.createElement('select');

            reportType.setAttribute(
                'aria-label',
                'Field report type'
            );

            [
                'Operational Update',
                'Delay',
                'Obstacle',
                'Arrival',
                'Completion'
            ].forEach(type => {
                const option = document.createElement('option');

                option.value = type;
                option.textContent = type;

                reportType.appendChild(option);
            });

            const reportText = document.createElement('textarea');

            reportText.rows = 3;
            reportText.maxLength = 2000;
            reportText.required = true;

            reportText.placeholder =
                'Share a field update with Personnel...';

            const reportButton = document.createElement('button');

            reportButton.type = 'submit';
            reportButton.textContent = 'Send Field Update';

            reportForm.append(
                reportType,
                reportText,
                reportButton
            );

            reportForm.addEventListener(
                'submit',
                async event => {
                    event.preventDefault();

                    if (!reportText.value.trim()) return;

                    reportButton.disabled = true;

                    try {
                        const result = await responderRequest(
                            `/api/responder/assignments/${assignment.dispatch_responder_id}/field-reports`,
                            {
                                method: 'POST',
                                body: JSON.stringify({
                                    reportType: reportType.value,
                                    reportText: reportText.value.trim()
                                })
                            }
                        );

                        showResponderAlert(
                            result.message || 'Field update sent.'
                        );

                        reportText.value = '';

                    } catch (error) {
                        showResponderAlert(error.message);

                    } finally {
                        reportButton.disabled = false;
                    }
                }
            );

            card.appendChild(reportForm);
        }


        /* ============================== ADD CARD AND INITIALIZE MAP ============================== */

        target.appendChild(card);

        createResponderMap(assignment);
    });
}


/* ============================== RESPONDER RESPONSE HISTORY ============================== */

async function loadResponderHistory() {
    const container = document.getElementById('responderHistoryList');
    if (!container) return;
    try {
        const result = await responderRequest('/api/responder/history?limit=50');
        const history = Array.isArray(result.history) ? result.history : [];
        container.replaceChildren();
        if (!history.length) {
            const empty = document.createElement('p');
            empty.className = 'responder-empty';
            empty.textContent = 'No past response assignments are recorded for your account yet.';
            container.appendChild(empty);
            return;
        }
        history.forEach(item => {
            const card = document.createElement('article');
            card.className = 'responder-history-card';
            const title = document.createElement('strong');
            title.textContent = `${item.reference_number || `Dispatch ${item.dispatch_id}`} · ${item.emergency_type || 'Emergency'}`;
            const meta = document.createElement('small');
            const completedAt = item.completed_at || item.dispatch_completed_at || item.assigned_at;
            meta.textContent = `${item.unit_code || 'Response unit'} · ${completedAt ? new Date(completedAt).toLocaleString() : 'Date unavailable'}`;
            const status = document.createElement('span');
            status.className = 'responder-history-status';
            status.textContent = item.assignment_status;
            const details = document.createElement('p');
            details.textContent = item.responder_notes || item.description || 'No additional field notes.';
            card.append(title, meta, status, details);
            container.appendChild(card);
        });
    } catch (error) {
        container.textContent = error.message || 'Unable to load response history.';
    }
}

/* ============================== LOAD RESPONDER ASSIGNMENTS ============================== */

async function loadResponderAssignments() {
    try {
        const result = await responderRequest(
            '/api/responder/assignments'
        );

        responderAssignments = result.assignments || [];

        document.getElementById('connectionStatus').textContent =
            'Connected · Updates every 10 seconds';

        renderResponderAssignments();

        const saved = new Set(
            getSavedGpsAssignments()
        );

        const activeIds = new Set(
            responderAssignments
                .filter(item =>
                    [
                        'Acknowledged',
                        'En Route',
                        'On Scene'
                    ].includes(item.assignment_status)
                )
                .map(item =>
                    Number(item.dispatch_responder_id)
                )
        );

        saved.forEach(id => {
            if (!activeIds.has(id)) {
                saveGpsAssignment(id, false);
            }
        });

        const active = responderAssignments.filter(
            item =>
                activeIds.has(
                    Number(item.dispatch_responder_id)
                ) &&
                saved.has(
                    Number(item.dispatch_responder_id)
                ) &&
                !activeWatches.has(
                    Number(item.dispatch_responder_id)
                )
        );

        if (
            active.length &&
            navigator.permissions?.query
        ) {
            try {
                const permission = await navigator.permissions.query({
                    name: 'geolocation'
                });

                if (permission.state === 'granted') {
                    active.forEach(item => {
                        startResponderLocation(
                            Number(item.dispatch_responder_id)
                        );
                    });
                }

            } catch (_) {
                /*
                 * User can re-enable GPS manually if
                 * permission state cannot be checked.
                 */
            }
        }

    } catch (error) {
        document.getElementById('connectionStatus').textContent =
            'Connection issue';

        showResponderAlert(error.message);
    }
}

/* ============================== RESPONDER LOGOUT ============================== */

async function logoutResponder() {
    if (responderLogoutInProgress) return;

    responderLogoutInProgress = true;

    const button = document.getElementById('responderLogoutButton');

    if (button) {
        button.disabled = true;
    }

    try {
        // End the authenticated server session.
        await responderRequest('/api/session/logout', {
            method: 'POST'
        });

        // Clear the shared CSRF token.
        sessionStorage.removeItem('emrs.csrfToken');
        responderCsrfToken = '';

        // Stop dashboard polling.
        if (responderPollTimer !== null) {
            clearInterval(responderPollTimer);
            responderPollTimer = null;
        }

        // Stop active GPS tracking.
        [...activeWatches.keys()].forEach(id => {
            stopResponderLocation(id);
        });

        // Stop pending GPS starts.
        [...pendingGpsStarts].forEach(id => {
            stopResponderLocation(id);
        });

        // Clear remaining GPS retry timers.
        gpsRetryTimers.forEach(timer => {
            clearTimeout(timer);
        });

        gpsRetryTimers.clear();

        // Clear saved GPS preferences for this session.
        sessionStorage.removeItem(RESPONDER_GPS_STORAGE_KEY);

        // Close all Responder maps.
        clearResponderMaps();

        // Return to the EMRS landing page.
        window.location.href = '../Landing/index.html';

    } catch (error) {
        responderLogoutInProgress = false;

        if (button) {
            button.disabled = false;
        }

        showResponderAlert(
            error.message || 'Unable to log out. Please try again.'
        );
    }
}


/* ============================== WORKSPACE INITIALIZATION ============================== */

document.getElementById('refreshResponderHistory')
    ?.addEventListener('click', loadResponderHistory);

document.getElementById('responderLogoutButton')
    ?.addEventListener('click', logoutResponder);

loadResponderAssignments();
loadResponderHistory();

responderPollTimer = setInterval(
    loadResponderAssignments,
    10000
);

window.addEventListener('beforeunload', () => {
    activeWatches.forEach((watchId, id) => {
        stopResponderLocation(id, true);
    });
});