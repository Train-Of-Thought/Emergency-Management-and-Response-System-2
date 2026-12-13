/* ============================== API CONFIGURATION ============================== */

const API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
const queueList = document.getElementById('queueList');
const demoToast = document.getElementById('demoToast');
const reportSearch = document.getElementById('reportSearch');
let csrfToken = sessionStorage.getItem('emrs.csrfToken');
let assignments = [];
let personnelOverview = null;
let lastAssignmentSnapshot = '';
let personnelNotifications = [];
let toastTimeout = null;
let newestFirst = false;
let statusFilter = 'All';
const gpsSharingDispatches = new Set();
const PERSONNEL_GPS_STORAGE_KEY = 'emrs.personnelGpsDispatches';
function getSavedPersonnelGpsDispatches() { try { const values = JSON.parse(sessionStorage.getItem(PERSONNEL_GPS_STORAGE_KEY) || '[]'); return Array.isArray(values) ? values.map(Number).filter(Number.isInteger) : []; } catch (_) { return []; } }
function savePersonnelGpsDispatch(dispatchId, enabled) { const values = new Set(getSavedPersonnelGpsDispatches()); if (enabled) values.add(Number(dispatchId)); else values.delete(Number(dispatchId)); sessionStorage.setItem(PERSONNEL_GPS_STORAGE_KEY, JSON.stringify([...values])); }
let gpsWatchId = null;
const gpsLastSentAt = new Map();
let gpsErrorShown = false;

const incidentMap = window.EMRSIncidentMap?.create({
    containerId: 'incidentMapCanvas',
    statusId: 'incidentMapStatus',
    onMarkerClick: item => {
        const card = queueList.querySelector(`[data-dispatch-id="${item.dispatch_id}"]`);
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
});

/* ============================== DISPLAY MESSAGE ============================== */

function showToast(message) {
    demoToast.textContent = message;
    demoToast.classList.add('visible');
    clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => demoToast.classList.remove('visible'), 3500);
}


/* ============================== API REQUEST ============================== */

async function personnelRequest(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body) headers['Content-Type'] = 'application/json';
    if (options.method && options.method !== 'GET') headers['X-CSRF-Token'] = csrfToken;
    const response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers, credentials: 'include' });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401 || response.status === 403) window.location.href = '../Authentication/Staff/staff-login.html';
    if (!response.ok) throw new Error(data.message || 'Unable to load personnel information.');
    return data;
}


/* ============================== LOAD ASSIGNED INCIDENTS ============================== */

async function loadAssignments(forceRender = false) {
    try {
        if (!csrfToken) {
            const securityResponse = await fetch(`${API_BASE_URL}/api/csrf/token`, { credentials: 'include' });
            const security = await securityResponse.json();
            if (!securityResponse.ok) throw new Error(security.message || 'Please sign in again.');
            csrfToken = security.csrfToken;
            sessionStorage.setItem('emrs.csrfToken', csrfToken);
        }
        const result = await personnelRequest('/api/personnel/assignments');
        const nextAssignments = Array.isArray(result.assignments) ? result.assignments : [];
        const nextSnapshot = JSON.stringify(nextAssignments.map(item => ({
            dispatch_id: item.dispatch_id,
            dispatch_status: item.dispatch_status,
            assigned_at: item.assigned_at,
            reference_number: item.reference_number,
            report_status: item.report_status,
            notes: item.notes,
            responders: Array.isArray(item.responders) ? item.responders.map(responder => ({
                user_id: responder.user_id,
                status: responder.status,
                location_updated_at: responder.location_updated_at,
                latitude: responder.latitude,
                longitude: responder.longitude
            })) : []
        })));
        const assignmentsChanged = nextSnapshot !== lastAssignmentSnapshot;
        assignments = nextAssignments;
        const activeDispatchIds = new Set(assignments
            .filter(item => ['Acknowledged', 'En Route', 'On Scene', 'Awaiting Confirmation'].includes(item.dispatch_status))
            .map(item => item.dispatch_id));
        gpsSharingDispatches.forEach(dispatchId => {
            if (!activeDispatchIds.has(dispatchId)) {
                gpsSharingDispatches.delete(dispatchId);
                gpsLastSentAt.delete(dispatchId);
                savePersonnelGpsDispatch(dispatchId, false);
            }
        });
        const savedGpsDispatches = getSavedPersonnelGpsDispatches();
        savedGpsDispatches.forEach(dispatchId => { if (!activeDispatchIds.has(dispatchId)) savePersonnelGpsDispatch(dispatchId, false); });
        const resumableGpsDispatches = savedGpsDispatches.filter(dispatchId => activeDispatchIds.has(dispatchId) && !gpsSharingDispatches.has(dispatchId));
        if (resumableGpsDispatches.length && navigator.permissions?.query) {
            try {
                const permission = await navigator.permissions.query({ name: 'geolocation' });
                if (permission.state === 'granted') {
                    resumableGpsDispatches.forEach(dispatchId => gpsSharingDispatches.add(dispatchId));
                    startPersonnelGPSWatcher();
                }
            } catch (_) { /* The Personnel member can manually re-enable GPS if permission state is unavailable. */ }
        }
        if (!gpsSharingDispatches.size && gpsWatchId !== null && navigator.geolocation) {
            navigator.geolocation.clearWatch(gpsWatchId);
            gpsWatchId = null;
        }
        if (assignmentsChanged || forceRender) {
            lastAssignmentSnapshot = nextSnapshot;
            renderAssignments();
            incidentMap?.update(assignments);
            updateSummary();
        }
        document.getElementById('personnelSubtitle').textContent = `${assignments.length} active assignment(s) · Minglanilla, Cebu`;
        document.querySelector('.system-status p').textContent = 'Assignment data is connected to the EMRS database.';
        document.querySelector('.system-status small').textContent = 'Live account session';
        const unitInfo = assignments[0];
        if (unitInfo?.unit_code) document.getElementById('personnelUnitAvailability').textContent = `Response unit: ${unitInfo.unit_code} · ${unitInfo.unit_type || 'Assigned unit'}`;
        else document.getElementById('personnelUnitAvailability').textContent = 'No active unit assignment information available.';
    } catch (error) {
        showToast(error.message);
        queueList.textContent = 'Unable to load assigned incidents.';
        document.querySelector('.system-status p').textContent = 'Assignment data could not be loaded.';
        document.querySelector('.system-status small').textContent = 'Connection issue';
    }
}


/* ============================== SUMMARY CARDS ============================== */

function updateSummary() {
    const summaryValues = document.querySelectorAll('.summary-information > strong');
    const summaryLabels = document.querySelectorAll('.summary-information p');
    const summaryNotes = document.querySelectorAll('.summary-information small');
    const counts = {
        total: assignments.length,
        completed: Number(personnelOverview?.completed_responses || 0),
        enRoute: assignments.filter(item => item.dispatch_status === 'En Route').length,
        onScene: assignments.filter(item => item.dispatch_status === 'On Scene').length
    };
    const values = [counts.total, counts.completed, counts.enRoute, counts.onScene];
    const labels = ['Active assignments', 'Completed responses', 'En route', 'On scene'];
    const notes = ['Assigned to your response unit', 'Your unit response history', 'Responding to incidents', 'Currently at incident locations'];
    values.forEach((value, index) => { if (summaryValues[index]) summaryValues[index].textContent = value; });
    labels.forEach((value, index) => { if (summaryLabels[index]) summaryLabels[index].textContent = value; });
    notes.forEach((value, index) => { if (summaryNotes[index]) summaryNotes[index].textContent = value; });
    const countBadge = document.querySelector('.queue-count');
    if (countBadge) countBadge.textContent = counts.total;
}


/* ============================== FILTER CONTROLS ============================== */

function createStatusFilter() {
    if (document.getElementById('assignmentStatusFilter')) return;
    const filter = document.createElement('select');
    filter.id = 'assignmentStatusFilter';
    filter.className = 'assignment-status-filter';
    filter.setAttribute('aria-label', 'Filter assignments by status');
    ['All', 'Assigned', 'Acknowledged', 'En Route', 'On Scene', 'Awaiting Confirmation'].forEach(value => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = value === 'All' ? 'All assignment statuses' : value;
        filter.appendChild(option);
    });
    filter.addEventListener('change', () => { statusFilter = filter.value; renderAssignments(); });
    const heading = document.querySelector('.queue-heading');
    if (heading) heading.insertAdjacentElement('afterend', filter);
}


/* ============================== RENDER ASSIGNMENT QUEUE ============================== */

function renderAssignments() {
    const term = reportSearch.value.trim().toLowerCase();
    const filtered = assignments
        .filter(item => statusFilter === 'All' || item.dispatch_status === statusFilter)
        .filter(item => `${item.reference_number || ''} ${item.category_name || ''} ${item.barangay_name || ''} ${item.address || ''} ${item.description || ''} ${item.unit_code || ''}`.toLowerCase().includes(term))
        .sort((a, b) => newestFirst ? new Date(b.assigned_at) - new Date(a.assigned_at) : new Date(a.assigned_at) - new Date(b.assigned_at));
    queueList.replaceChildren();
    if (!filtered.length) {
        const empty = document.createElement('p');
        empty.className = 'empty-state';
        empty.textContent = assignments.length ? 'No assignments match the selected search or filter.' : 'You have no active incidents assigned right now.';
        queueList.appendChild(empty);
        return;
    }

    filtered.forEach(item => {
        const card = document.createElement('article');
        card.className = `incident-card personnel-assignment-card${item.is_sos ? ' personnel-sos-assignment' : ''}`;
        card.dataset.dispatchId = item.dispatch_id;
        card.dataset.reportId = item.report_id;

        const top = document.createElement('div');
        top.className = 'incident-top-row';
        const icon = document.createElement('div');
        icon.className = `incident-type-icon ${getIncidentIconClass(item.category_name)}`;
        icon.textContent = getIncidentIcon(item.category_name);

        const information = document.createElement('div');
        information.className = 'incident-information';
        const title = document.createElement('strong');
        title.textContent = `${item.is_sos ? 'SOS · ' : ''}${item.reference_number || `Report #${item.report_id}`}`;
        const meta = document.createElement('small');
        meta.textContent = `${item.barangay_name || 'Barangay unavailable'} · Assigned ${formatDate(item.assigned_at)}`;
        information.append(title, meta);

        const status = document.createElement('span');
        status.className = `incident-status ${getDispatchStatusClass(item.dispatch_status)}`;
        status.textContent = item.dispatch_status || 'Status unknown';
        top.append(icon, information, status);

        const details = document.createElement('div');
        details.className = 'incident-meta';
        const category = document.createElement('span');
        category.textContent = item.category_name || 'Emergency';
        const severity = document.createElement('span');
        severity.className = `personnel-severity severity-${String(item.severity || 'unknown').toLowerCase()}`;
        severity.textContent = item.severity ? `Severity: ${item.severity}` : 'Severity: N/A';
        const location = document.createElement('small');
        location.textContent = item.address
            ? `${item.address}${item.landmark ? ` · Near ${item.landmark}` : ''}`
            : item.latitude !== null && item.latitude !== undefined
                ? `GPS ${Number(item.latitude).toFixed(6)}, ${Number(item.longitude).toFixed(6)}`
                : 'Location details unavailable';
        details.append(category, severity, location);

        const description = document.createElement('p');
        description.className = 'assignment-description';
        description.textContent = item.description || 'No additional incident description.';

        const detailsDisclosure = document.createElement('details');
        detailsDisclosure.className = 'personnel-assignment-details';
        const summary = document.createElement('summary');
        summary.textContent = 'Additional incident information';
        const detailsContent = document.createElement('div');
        detailsContent.className = 'personnel-assignment-details-content';
        const reportDate = document.createElement('p');
        reportDate.textContent = `Reported: ${formatDate(item.reported_at)}`;
        const unitLine = document.createElement('p');
        unitLine.textContent = `Unit: ${item.unit_code || 'Not specified'}${item.unit_type ? ` (${item.unit_type})` : ''}`;
        detailsContent.append(reportDate, unitLine);
        if (Array.isArray(item.responders) && item.responders.length) {
            const heading = document.createElement('strong'); heading.textContent = 'Deployed Responders'; detailsContent.appendChild(heading);
            item.responders.forEach(responder => {
                const line = document.createElement('p');
                const gps = responder.location_updated_at ? ` · GPS ${formatDate(responder.location_updated_at)}` : ' · GPS not shared yet';
                line.textContent = `${responder.display_name || 'Responder'}${responder.is_lead ? ' · Lead Responder' : ''} — ${responder.status}${gps}`;
                detailsContent.appendChild(line);
            });
        }
        if (item.is_sos && item.resident_mobile_number) {
            const contact = document.createElement('p');
            contact.textContent = `Resident contact: ${item.resident_mobile_number}`;
            detailsContent.appendChild(contact);
        }
        if (item.notes) {
            const existingNotes = document.createElement('p');
            existingNotes.textContent = `Operational notes: ${item.notes}`;
            detailsContent.appendChild(existingNotes);
        }
        detailsDisclosure.append(summary, detailsContent);

        const responderInstructions = document.createElement('details');
        responderInstructions.className = 'personnel-field-report-details';
        const responderInstructionsSummary = document.createElement('summary');
        responderInstructionsSummary.textContent = 'Instructions to deployed Responders';
        const responderInstructionsContent = document.createElement('div');
        responderInstructionsContent.className = 'personnel-field-report-content';
        if (Array.isArray(item.responders) && item.responders.length) {
            item.responders.forEach(responder => {
                const responderBlock = document.createElement('section');
                responderBlock.className = 'personnel-responder-instruction';
                const responderLabel = document.createElement('strong');
                responderLabel.textContent = `${responder.display_name || 'Responder'}${responder.is_lead ? ' · Lead Responder' : ''}`;
                const instructionText = document.createElement('textarea');
                instructionText.rows = 2;
                instructionText.maxLength = 2000;
                instructionText.placeholder = 'Write an operational instruction for this Responder (max 2,000 characters).';
                instructionText.setAttribute('aria-label', `Instruction for ${responder.display_name || 'Responder'}`);
                const sendInstructionButton = document.createElement('button');
                sendInstructionButton.type = 'button';
                sendInstructionButton.className = 'secondary-button';
                sendInstructionButton.textContent = 'Send Instruction';
                sendInstructionButton.disabled = !responder.dispatch_responder_id;
                sendInstructionButton.addEventListener('click', async () => {
                    if (!instructionText.value.trim()) { showToast('Enter an instruction before sending.'); instructionText.focus(); return; }
                    sendInstructionButton.disabled = true;
                    try {
                        await personnelRequest(`/api/personnel/assignments/${item.dispatch_id}/responders/${responder.dispatch_responder_id}/instructions`, {
                            method: 'POST',
                            body: JSON.stringify({ instructionText: instructionText.value.trim() })
                        });
                        instructionText.value = '';
                        showToast(`Instruction sent to ${responder.display_name || 'Responder'}.`);
                    } catch (error) { showToast(error.message); }
                    finally { sendInstructionButton.disabled = false; }
                });
                responderBlock.append(responderLabel, instructionText, sendInstructionButton);
                responderInstructionsContent.appendChild(responderBlock);
            });
        } else {
            responderInstructionsContent.textContent = 'No deployed Responders are assigned to this incident.';
        }
        responderInstructions.append(responderInstructionsSummary, responderInstructionsContent);

        const actions = document.createElement('div');
        actions.className = 'incident-actions personnel-assignment-actions';
        const reporterLatitude = Number(item.latitude);
        const reporterLongitude = Number(item.longitude);
        if (item.latitude !== null && item.latitude !== undefined && item.longitude !== null && item.longitude !== undefined &&
            Number.isFinite(reporterLatitude) && reporterLatitude >= -90 && reporterLatitude <= 90 &&
            Number.isFinite(reporterLongitude) && reporterLongitude >= -180 && reporterLongitude <= 180) {
            const navigationLink = document.createElement('a');
            navigationLink.className = 'secondary-button personnel-navigation-link';
            navigationLink.href = `https://www.google.com/maps/dir/?api=1&destination=${reporterLatitude},${reporterLongitude}&travelmode=driving`;
            navigationLink.target = '_blank';
            navigationLink.rel = 'noopener noreferrer';
            navigationLink.textContent = 'Navigate to emergency';
            actions.appendChild(navigationLink);
        }
        const notesField = document.createElement('textarea');
        notesField.className = 'personnel-update-note';
        notesField.rows = 2;
        notesField.maxLength = 1000;
        notesField.placeholder = item.dispatch_status === 'Assigned'
            ? 'Add a reason if your unit cannot respond.'
            : 'Optional operational update (max 1,000 characters)';
        notesField.setAttribute('aria-label', 'Operational note');

        const nextStatus = item.dispatch_status === 'Assigned'
            ? 'Acknowledged'
            : item.dispatch_status === 'Acknowledged'
                ? 'En Route'
                : item.dispatch_status === 'En Route'
                    ? 'On Scene'
                    : item.dispatch_status === 'On Scene' && !item.is_sos
                        ? 'Completed'
                        : null;

        if (item.is_sos && item.dispatch_status === 'On Scene') {
            const completionNotice = document.createElement('p');
            completionNotice.className = 'personnel-completion-notice';
            completionNotice.textContent = 'The designated lead Responder records the field outcome and completes the SOS operation. This response unit remains deployed until all assigned Responders finish.';
            actions.appendChild(completionNotice);
        }

        if (nextStatus) {
            const action = document.createElement('button');
            action.type = 'button';
            action.className = 'dispatch-button personnel-status-action';
            action.textContent = ({
                Acknowledged: 'Acknowledge Assignment',
                'En Route': 'Mark En Route',
                'On Scene': 'Mark On Scene',
                Completed: 'Complete Assignment'
            })[nextStatus];
            action.addEventListener('click', () => updateAssignment(item.dispatch_id, nextStatus, notesField.value, action));
            actions.append(notesField, action);
        }

        if (['Assigned', 'Acknowledged'].includes(item.dispatch_status)) {
            const unableButton = document.createElement('button');
            unableButton.type = 'button';
            unableButton.className = 'unable-response-button';
            unableButton.textContent = 'Unable to Respond';
            unableButton.addEventListener('click', () => {
                if (!notesField.value.trim()) {
                    showToast('Please explain why your unit cannot respond.');
                    notesField.focus();
                    return;
                }
                updateAssignment(item.dispatch_id, 'Unable to Respond', notesField.value, unableButton);
            });
            actions.append(unableButton);
        }

        if (['Acknowledged', 'En Route', 'On Scene', 'Awaiting Confirmation'].includes(item.dispatch_status)) {
            const gpsButton = document.createElement('button');
            gpsButton.type = 'button';
            gpsButton.className = 'gps-sharing-button';
            gpsButton.title = 'Shares this response unit GPS position with the Dispatcher and, for SOS alerts, the Resident or Guest reporter.';
            const isGPSActive = gpsSharingDispatches.has(item.dispatch_id);
            gpsButton.textContent = isGPSActive ? 'Stop GPS Sharing' : 'Enable GPS Sharing';
            gpsButton.classList.toggle('gps-sharing-active', isGPSActive);
            gpsButton.addEventListener('click', () => isGPSActive
                ? stopGPSSharing(item.dispatch_id)
                : enableGPSSharing(item.dispatch_id, gpsButton));
            actions.append(gpsButton);
        }

        const fieldReportDetails = document.createElement('details');
        fieldReportDetails.className = 'personnel-field-report-details';
        const fieldReportSummary = document.createElement('summary');
        fieldReportSummary.textContent = 'Field reports and operational updates';
        const fieldReportContent = document.createElement('div');
        fieldReportContent.className = 'personnel-field-report-content';
        const fieldReportType = document.createElement('select');
        fieldReportType.setAttribute('aria-label', 'Field report type');
        ['Operational Update', 'Delay', 'Obstacle', 'Arrival', 'Completion'].forEach(value => {
            const option = document.createElement('option');
            option.value = value;
            option.textContent = value;
            fieldReportType.appendChild(option);
        });
        const fieldReportText = document.createElement('textarea');
        fieldReportText.rows = 2;
        fieldReportText.maxLength = 2000;
        fieldReportText.placeholder = 'Record an operational update (max 2,000 characters).';
        fieldReportText.setAttribute('aria-label', 'Field report description');
        const fieldReportButton = document.createElement('button');
        fieldReportButton.type = 'button';
        fieldReportButton.className = 'secondary-button';
        fieldReportButton.textContent = 'Submit Field Report';
        fieldReportButton.addEventListener('click', async () => {
            if (!fieldReportText.value.trim()) { showToast('Enter a field report before submitting.'); fieldReportText.focus(); return; }
            fieldReportButton.disabled = true;
            try {
                await personnelRequest(`/api/personnel/assignments/${item.dispatch_id}/field-reports`, {
                    method: 'POST',
                    body: JSON.stringify({ reportType: fieldReportType.value, reportText: fieldReportText.value })
                });
                fieldReportText.value = '';
                showToast('Field report submitted to the Dispatcher.');
                await loadFieldReports(item.dispatch_id, fieldReportList);
            } catch (error) { showToast(error.message); }
            finally { fieldReportButton.disabled = false; }
        });
        const fieldReportList = document.createElement('div');
        fieldReportList.className = 'personnel-field-report-list';
        fieldReportList.textContent = 'Open this section to load saved field reports.';
        fieldReportDetails.addEventListener('toggle', () => {
            if (fieldReportDetails.open) loadFieldReports(item.dispatch_id, fieldReportList);
        });
        fieldReportContent.append(fieldReportType, fieldReportText, fieldReportButton, fieldReportList);
        fieldReportDetails.append(fieldReportSummary, fieldReportContent);

        card.append(top, details, description, detailsDisclosure, responderInstructions, actions, fieldReportDetails);
        queueList.appendChild(card);
    });
}

/* ============================== RENDER HELPERS ============================== */

function formatDate(value) {
    if (!value) return 'Not available';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Not available' : date.toLocaleString();
}

function getIncidentIcon(category = '') {
    const value = category.toLowerCase();
    if (value.includes('medical')) return '✚';
    if (value.includes('fire')) return '♨';
    if (value.includes('police') || value.includes('crime')) return '⚑';
    if (value.includes('flood')) return '≈';
    if (value.includes('landslide')) return '▲';
    return '⚠';
}
function getIncidentIconClass(category = '') {
    const value = category.toLowerCase();
    if (value.includes('medical')) return 'medical-icon';
    if (value.includes('fire')) return 'fire-icon';
    if (value.includes('police') || value.includes('crime')) return 'police-icon';
    if (value.includes('flood') || value.includes('landslide')) return 'disaster-icon';
    return '';
}
function getDispatchStatusClass(status = '') {
    const value = status.toLowerCase();
    if (value === 'assigned') return 'status-pending';
    if (value === 'acknowledged') return 'status-review';
    if (value === 'en route') return 'status-enroute';
    if (value === 'on scene') return 'status-onscene';
    if (value === 'completed') return 'status-completed';
    return 'status-review';
}


/* ============================== UPDATE ASSIGNMENT ============================== */

async function updateAssignment(dispatchId, status, notes = '', button = null) {
    if (button) button.disabled = true;
    let gpsPermissionPromise = null;
    if (status === 'Acknowledged' && navigator.geolocation) {
        gpsPermissionPromise = new Promise((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, {
                enableHighAccuracy: true,
                timeout: 15000,
                maximumAge: 5000
            });
        }).then(position => ({ position }), error => ({ error }));
    }
    try {
        const updateResult = await personnelRequest(`/api/personnel/assignments/${dispatchId}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status, notes: notes.trim() || undefined })
        });
        const effectiveStatus = updateResult.status || status;
        let gpsEnabled = false;
        if (status === 'Acknowledged' && gpsPermissionPromise) {
            try {
                const gpsResult = await gpsPermissionPromise;
                if (gpsResult.error) throw gpsResult.error;
                const position = gpsResult.position;
                await personnelRequest(`/api/personnel/assignments/${dispatchId}/location`, {
                    method: 'POST',
                    body: JSON.stringify({ latitude: position.coords.latitude, longitude: position.coords.longitude })
                });
                gpsSharingDispatches.add(dispatchId);
                gpsLastSentAt.set(dispatchId, Date.now());
                startPersonnelGPSWatcher();
                gpsEnabled = true;
            } catch (gpsError) {
                showToast('Assignment acknowledged. GPS sharing was not enabled; use Enable GPS Sharing if location permission is available.');
            }
        }
        if (['Completed', 'Unable to Respond'].includes(effectiveStatus)) {
            gpsSharingDispatches.delete(dispatchId);
            if (!gpsSharingDispatches.size && gpsWatchId !== null && navigator.geolocation) {
                navigator.geolocation.clearWatch(gpsWatchId);
                gpsWatchId = null;
            }
            gpsLastSentAt.delete(dispatchId);
        }
        if (status === 'Acknowledged' && gpsEnabled) {
            showToast('Assignment acknowledged and GPS sharing enabled for this active response.');
        } else if (status === 'Acknowledged' && !navigator.geolocation) {
            showToast('Assignment acknowledged. This browser does not support GPS sharing.');
        } else if (effectiveStatus === 'Awaiting Confirmation') {
            showToast('This is a legacy pending-confirmation record. New SOS field completion is controlled by the lead Responder.');
        } else if (effectiveStatus !== 'Acknowledged') {
            showToast(`Assignment progress updated to ${effectiveStatus}.`);
        }
        await loadAssignments();
        await loadPersonnelOverview();
        await loadPersonnelHistory();
    } catch (error) {
        showToast(error.message);
        if (button) button.disabled = false;
    }
}


/* ============================== RESPONSE UNIT GPS SHARING ============================== */

async function sendGPSForAssignment(dispatchId, coords) {
    try {
        await personnelRequest(`/api/personnel/assignments/${dispatchId}/location`, {
            method: 'POST',
            body: JSON.stringify({ latitude: coords.latitude, longitude: coords.longitude })
        });
    } catch (error) {
        if (!gpsErrorShown && !/wait before sending another GPS update/i.test(error.message)) {
            gpsErrorShown = true;
            showToast(error.message);
        }
        if (/no longer|not available|active assignment/i.test(error.message)) {
            gpsSharingDispatches.delete(dispatchId);
            gpsLastSentAt.delete(dispatchId);
            savePersonnelGpsDispatch(dispatchId, false);
            if (!gpsSharingDispatches.size && gpsWatchId !== null && navigator.geolocation) {
                navigator.geolocation.clearWatch(gpsWatchId);
                gpsWatchId = null;
            }
        }
    }
}

function startPersonnelGPSWatcher() {
    if (gpsWatchId !== null || !navigator.geolocation) return;
    gpsWatchId = navigator.geolocation.watchPosition(position => {
        const now = Date.now();
        gpsSharingDispatches.forEach(dispatchId => {
            if (now - (gpsLastSentAt.get(dispatchId) || 0) < 6500) return;
            gpsLastSentAt.set(dispatchId, now);
            sendGPSForAssignment(dispatchId, {
                latitude: position.coords.latitude,
                longitude: position.coords.longitude
            });
        });
    }, error => {
        if (!gpsErrorShown) {
            gpsErrorShown = true;
            showToast(error.code === error.PERMISSION_DENIED
                ? 'Location permission was denied. Enable browser location access to share your response unit GPS.'
                : 'The browser could not obtain a current GPS position. Location sharing will retry when GPS becomes available.');
        }
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
}

function stopGPSSharing(dispatchId) {
    gpsSharingDispatches.delete(dispatchId);
    savePersonnelGpsDispatch(dispatchId, false);
    gpsLastSentAt.delete(dispatchId);
    if (!gpsSharingDispatches.size && gpsWatchId !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(gpsWatchId);
        gpsWatchId = null;
    }
    showToast('GPS sharing stopped for this assignment.');
    renderAssignments();
}

function enableGPSSharing(dispatchId, button) {
    if (!navigator.geolocation) {
        showToast('This browser does not support GPS location sharing.');
        return;
    }
    button.disabled = true;
    navigator.geolocation.getCurrentPosition(async position => {
        try {
            await personnelRequest(`/api/personnel/assignments/${dispatchId}/location`, {
                method: 'POST',
                body: JSON.stringify({
                    latitude: position.coords.latitude,
                    longitude: position.coords.longitude
                })
            });
            gpsSharingDispatches.add(dispatchId);
            savePersonnelGpsDispatch(dispatchId, true);
            gpsLastSentAt.set(dispatchId, Date.now());
            startPersonnelGPSWatcher();
            showToast('Live GPS sharing enabled for this active response.');
            renderAssignments();
        } catch (error) {
            showToast(error.message);
            button.disabled = false;
        }
    }, error => {
        showToast(error.code === error.PERMISSION_DENIED
            ? 'Location permission was denied. Allow location access in your browser settings.'
            : 'Unable to read your current GPS position.');
        button.disabled = false;
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 });
}

window.addEventListener('pagehide', () => {
    if (gpsWatchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(gpsWatchId);
    gpsWatchId = null;
});


/* ============================== PERSONNEL PROFILE AND RESPONSE HISTORY ============================== */

async function loadPersonnelOverview() {
    try {
        const data = await personnelRequest('/api/personnel/overview');
        personnelOverview = data.overview;
        const container = document.getElementById('personnelProfileDetails');
        container.replaceChildren();
        const values = [
            ['Name', personnelOverview.full_name],
            ['Department / Staff type', personnelOverview.staff_type],
            ['Shift', personnelOverview.shift || 'Not set'],
            ['Response unit', personnelOverview.unit_code ? `${personnelOverview.unit_code} · ${personnelOverview.unit_type}` : 'No unit assigned'],
            ['Unit availability', personnelOverview.availability_status || 'Not available'],
            ['Active assignments', personnelOverview.active_assignments]
        ];
        values.forEach(([label, value]) => {
            const row = document.createElement('div');
            row.className = 'personnel-profile-row';
            const term = document.createElement('span');
            term.textContent = label;
            const detail = document.createElement('strong');
            detail.textContent = value === null || value === undefined ? 'Not available' : String(value);
            row.append(term, detail);
            container.appendChild(row);
        });
        updateSummary();
        if (personnelOverview.unit_code) {
            document.getElementById('personnelUnitAvailability').textContent = `Response unit: ${personnelOverview.unit_code} · ${personnelOverview.availability_status}`;
        } else {
            document.getElementById('personnelUnitAvailability').textContent = 'No response unit is assigned to your Personnel account.';
        }
    } catch (error) {
        document.getElementById('personnelProfileDetails').textContent = error.message;
    }
}

async function loadPersonnelHistory() {
    try {
        const data = await personnelRequest('/api/personnel/history?limit=50');
        const container = document.getElementById('personnelHistoryList');
        container.replaceChildren();
        if (!data.history.length) {
            const empty = document.createElement('p');
            empty.className = 'empty-state';
            empty.textContent = 'No completed response history is available for your unit yet.';
            container.appendChild(empty);
            return;
        }
        data.history.forEach(item => {
            const card = document.createElement('article');
            card.className = 'personnel-history-item';
            const title = document.createElement('strong');
            title.textContent = `${item.is_sos ? 'SOS · ' : ''}${item.reference_number || `Report #${item.report_id}`} · ${item.category_name || 'Emergency'}`;
            const meta = document.createElement('small');
            meta.textContent = `${item.unit_code || 'Unit'} · ${item.barangay_name || 'Location unavailable'} · Completed ${formatDate(item.completed_at)}`;
            const note = document.createElement('p');
            note.textContent = item.notes || 'No operational notes were recorded.';
            card.append(title, meta, note);
            container.appendChild(card);
        });
    } catch (error) {
        document.getElementById('personnelHistoryList').textContent = error.message;
    }
}

async function loadFieldReports(dispatchId, container) {
    try {
        const data = await personnelRequest(`/api/personnel/assignments/${dispatchId}/field-reports`);
        container.replaceChildren();
        if (!data.reports.length) {
            const empty = document.createElement('p');
            empty.className = 'empty-state';
            empty.textContent = 'No field reports have been submitted for this assignment.';
            container.appendChild(empty);
            return;
        }
        data.reports.forEach(report => {
            const row = document.createElement('article');
            row.className = 'personnel-field-report-item';
            const title = document.createElement('strong');
            title.textContent = report.report_type;
            const time = document.createElement('small');
            time.textContent = formatDate(report.created_at);
            const text = document.createElement('p');
            text.textContent = report.report_text;
            row.append(title, time, text);
            container.appendChild(row);
        });
    } catch (error) { container.textContent = error.message; }
}

async function loadPersonnelNotifications() {
    try {
        const data = await personnelRequest('/api/personnel/notifications');
        personnelNotifications = data.notifications || [];
        const unread = personnelNotifications.filter(item => !item.is_read).length;
        const dot = document.querySelector('#notificationButton .notification-dot');
        if (dot) dot.hidden = unread === 0;
        document.getElementById('notificationButton').title = unread ? `${unread} unread notification(s)` : 'No unread notifications';
        const container = document.getElementById('personnelNotificationList');
        container.replaceChildren();
        if (!personnelNotifications.length) {
            const empty = document.createElement('p');
            empty.className = 'empty-state';
            empty.textContent = 'No Personnel notifications yet.';
            container.appendChild(empty);
            return;
        }
        personnelNotifications.forEach(notification => {
            const item = document.createElement('article');
            item.className = `personnel-notification-item${notification.is_read ? '' : ' is-unread'}`;
            const message = document.createElement('p');
            message.textContent = notification.message;
            const time = document.createElement('small');
            time.textContent = formatDate(notification.created_at);
            item.append(message, time);
            if (!notification.is_read) {
                const markRead = document.createElement('button');
                markRead.type = 'button';
                markRead.textContent = 'Mark read';
                markRead.addEventListener('click', async () => {
                    try {
                        await personnelRequest(`/api/personnel/notifications/${notification.notification_id}/read`, { method: 'PATCH' });
                        await loadPersonnelNotifications();
                    } catch (error) { showToast(error.message); }
                });
                item.appendChild(markRead);
            }
            container.appendChild(item);
        });
    } catch (error) { showToast(error.message); }
}


/* ============================== SEARCH AND SORT ============================== */

reportSearch.addEventListener('input', renderAssignments);
document.getElementById('searchForm').addEventListener('submit', event => { event.preventDefault(); renderAssignments(); });
document.getElementById('sortQueueButton').addEventListener('click', function () {
    newestFirst = !newestFirst;
    this.textContent = newestFirst ? 'Newest first ↑' : 'Oldest first ↓';
    renderAssignments();
});


/* ============================== INTERFACE ACTIONS ============================== */

document.getElementById('notificationButton').addEventListener('click', async () => {
    const panel = document.getElementById('personnelNotificationPanel');
    panel.hidden = !panel.hidden;
    if (!panel.hidden) await loadPersonnelNotifications();
});
document.getElementById('closePersonnelNotifications').addEventListener('click', () => { document.getElementById('personnelNotificationPanel').hidden = true; });
document.getElementById('refreshPersonnelHistory').addEventListener('click', loadPersonnelHistory);
document.getElementById('mapViewButton').addEventListener('click', () => loadAssignments(true));
document.getElementById('zoomIn').addEventListener('click', () => incidentMap?.zoomIn());
document.getElementById('zoomOut').addEventListener('click', () => incidentMap?.zoomOut());
document.getElementById('viewAllReportsButton').addEventListener('click', () => showToast('Personnel can view only incidents assigned to their response unit.'));
document.getElementById('personnelLogoutButton').addEventListener('click', async function () {
    this.disabled = true;
    try {
        await personnelRequest('/api/session/logout', { method: 'POST' });
        sessionStorage.removeItem('emrs.csrfToken');
        window.location.href = '../Landing/index.html';
    } catch (error) {
        showToast(error.message);
        this.disabled = false;
    }
});


/* ============================== INITIALIZE DASHBOARD ============================== */

createStatusFilter();
loadAssignments(true);
loadPersonnelOverview();
loadPersonnelHistory();
loadPersonnelNotifications();
window.setInterval(() => {
    loadAssignments();
    if (!document.getElementById('personnelNotificationPanel').hidden) loadPersonnelNotifications();
}, 10000);
window.setInterval(loadPersonnelOverview, 30000);
window.setInterval(loadPersonnelNotifications, 30000);
