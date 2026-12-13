
/* ============================== API CONFIGURATION ============================== */

const API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
const reportListElement = document.getElementById('reportList');
const reportDetailElement = document.getElementById('reportDetailContent');
const dispatcherMessage = document.getElementById('dispatcherMessage');
let csrfToken = sessionStorage.getItem('emrs.csrfToken');
let reports = [];
let selectedReportId = null;
let units = [];
let dispatcherSOSMap = null;
let dispatcherSOSCategories = [];
let dispatcherSOSLayer = null;

const dispatcherMap = window.EMRSIncidentMap?.create({
    containerId: 'dispatcherIncidentMap',
    statusId: 'dispatcherMapStatus',
    onMarkerClick: item => selectReport(item.report_id)
});

/* ============================== API REQUESTS ============================== */

async function apiRequest(path, options = {}) {
    const headers = { ...(options.headers || {}) };

    if (options.body) headers['Content-Type'] = 'application/json';
    if (options.method && options.method !== 'GET') {
        headers['X-CSRF-Token'] = csrfToken;
    }

    const response = await fetch(`${API_BASE_URL}${path}`, {
        ...options,
        headers,
        credentials: 'include'
    });

    const data = await response.json().catch(() => ({}));

    if (response.status === 401) {
        window.location.href = '../Authentication/Staff/staff-login.html';
    }

    if (!response.ok) {
        throw new Error(data.message || 'Request failed.');
    }

    return data;
}

/* ============================== LOAD DASHBOARD DATA ============================== */

async function loadDashboard() {
    dispatcherMessage.textContent = '';

    try {
        const [summaryData, reportData, unitData, sosData] = await Promise.all([
            apiRequest('/api/dispatcher/summary'),
            apiRequest('/api/dispatcher/reports'),
            apiRequest('/api/dispatcher/units'),
            apiRequest('/api/dispatcher/sos-alerts')
        ]);

        document.getElementById('totalReports').textContent =
            summaryData.summary.total_reports;

        document.getElementById('pendingReports').textContent =
            summaryData.summary.pending_reports;

        document.getElementById('activeAssessments').textContent =
            summaryData.summary.active_assessments;

        document.getElementById('dispatchedReports').textContent =
            summaryData.summary.dispatched_reports;

        document.getElementById('resolvedReports').textContent =
            summaryData.summary.resolved_reports;

        reports = reportData.reports;
        units = unitData.units;

        renderSOSAlerts(sosData.alerts);
        updateDispatcherSOSMap(sosData.alerts);
        dispatcherMap?.update(reports);

        document.getElementById('dispatcherStatus').textContent =
            'Authenticated dispatcher';

        renderReports();

        if (selectedReportId) {
            await selectReport(selectedReportId);
        }

    } catch (error) {
        dispatcherMessage.textContent = error.message;
        reportListElement.innerHTML =
            '<p class="empty-state">Unable to load the report queue.</p>';
    }
}

/* ============================== RENDER REPORT QUEUE ============================== */

function renderReports() {
    const statusFilter = document.getElementById('statusFilter').value;

    const visibleReports = reports.filter(function (report) {
        return !statusFilter || report.status === statusFilter;
    });

    reportListElement.replaceChildren();

    if (!visibleReports.length) {
        reportListElement.innerHTML =
            '<p class="empty-state">No reports match this filter.</p>';
        return;
    }

    visibleReports.forEach(function (report) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className =
            `report-item${selectedReportId === report.report_id ? ' selected' : ''}`;

        const top = document.createElement('div');
        top.className = 'report-item-top';

        const title = document.createElement('strong');
        title.textContent =
            `${report.reference_number} · ${report.category_name}`;

        const status = document.createElement('span');
        status.className = 'status-pill';
        status.textContent = report.status;

        top.append(title, status);

        const meta = document.createElement('small');
        meta.textContent =
            `${report.report_source} report · ${report.barangay_name} · ${new Date(report.reported_at).toLocaleString()}`;

        const description = document.createElement('p');
        description.textContent = report.description;

        button.append(top, meta, description);

        button.addEventListener('click', function () {
            selectReport(report.report_id);
        });

        reportListElement.appendChild(button);
    });
}

/* ============================== VIEW REPORT DETAILS ============================== */

async function selectReport(reportId) {
    selectedReportId = reportId;
    dispatcherMap?.focus(reportId);
    renderReports();

    try {
        const data = await apiRequest(`/api/dispatcher/reports/${reportId}`);
        const report = data.report;

        reportDetailElement.replaceChildren();

        const details = document.createElement('div');
        details.className = 'detail-section';

        const heading = document.createElement('h3');
        heading.textContent =
            `${report.reference_number} · ${report.category_name}`;

        details.appendChild(heading);

        [
            `Status: ${report.status}`,
            `Source: ${report.report_source}`,
            `Reporter: ${report.report_source === 'Resident'
                ? `${[report.first_name, report.middle_name, report.surname].filter(Boolean).join(' ')}`
                : 'Guest reporter'}`,
            ...(report.report_source === 'Resident' && report.reporter_mobile_number
                ? [`Resident mobile: ${report.reporter_mobile_number}`]
                : []),
            `Location: ${report.address}, ${report.barangay_name}`,
            `Landmark: ${report.landmark || 'Not provided'}`,
            `Description: ${report.description}`,
            `Severity: ${report.severity}`,
            `Reported: ${new Date(report.reported_at).toLocaleString()}`
        ].forEach(function (line) {
            const paragraph = document.createElement('p');
            paragraph.textContent = line;
            details.appendChild(paragraph);
        });

        reportDetailElement.appendChild(details);

        /* ============================== STATUS HISTORY ============================== */

        const history = document.createElement('div');
        history.className = 'detail-section';

        const historyTitle = document.createElement('h3');
        historyTitle.textContent = 'Status History';

        history.appendChild(historyTitle);

        report.history.forEach(function (entry) {
            const paragraph = document.createElement('p');

            paragraph.textContent =
                `${entry.new_status} · ${new Date(entry.changed_at).toLocaleString()}${entry.remarks ? ` — ${entry.remarks}` : ''}`;

            history.appendChild(paragraph);
        });

        reportDetailElement.appendChild(history);

        /* ============================== RESPONSE UNIT ASSIGNMENTS ============================== */

        if (report.dispatches && report.dispatches.length) {
            const dispatchHistory = document.createElement('div');
            dispatchHistory.className = 'detail-section';

            dispatchHistory.appendChild(
                Object.assign(document.createElement('h3'), {
                    textContent: 'Response Unit Assignments'
                })
            );

            report.dispatches.forEach(function (dispatch) {
                const paragraph = document.createElement('p');

                const outcomeText = dispatch.completion_outcome
                    ? ` · Lead outcome: ${dispatch.completion_outcome}`
                    : '';

                paragraph.textContent =
                    `${dispatch.unit_code} · ${dispatch.unit_type} · ${dispatch.dispatch_status}${outcomeText}`;

                dispatchHistory.appendChild(paragraph);

                /* ============================== RESPONDER DEPLOYMENT ============================== */

                if (!['Assigned', 'Acknowledged', 'En Route', 'On Scene'].includes(dispatch.dispatch_status)) {
                    return;
                }

                const responderDetails = document.createElement('details');
                responderDetails.className = 'sos-reassignment-details';

                const responderSummary = document.createElement('summary');
                responderSummary.textContent =
                    `Deploy Responders · ${dispatch.unit_code}`;

                const responderControls = document.createElement('div');
                responderControls.className = 'sos-assignment-controls';

                const responderSelect = document.createElement('select');
                responderSelect.setAttribute(
                    'aria-label',
                    `Responder for ${dispatch.unit_code}`
                );

                const prompt = document.createElement('option');
                prompt.value = '';
                prompt.textContent = 'Load available Responders';

                responderSelect.appendChild(prompt);

                const leadLabel = document.createElement('label');
                const leadCheckbox = document.createElement('input');

                leadCheckbox.type = 'checkbox';
                leadCheckbox.checked = !Boolean(dispatch.has_lead_responder);

                leadLabel.append(
                    leadCheckbox,
                    document.createTextNode('Designate as incident lead Responder')
                );

                const deploy = document.createElement('button');
                deploy.type = 'button';
                deploy.textContent = 'Deploy Responder';
                deploy.disabled = true;

                responderDetails.addEventListener('toggle', async () => {
                    if (!responderDetails.open ||
                        responderSelect.dataset.loaded === 'true') {
                        return;
                    }

                    try {
                        const roster = await apiRequest(
                            `/api/dispatcher/responders/available?unitId=${dispatch.unit_id}`
                        );

                        const availableResponders =
                            Array.isArray(roster.responders)
                                ? roster.responders
                                : [];

                        responderSelect.replaceChildren();

                        const empty = document.createElement('option');
                        empty.value = '';
                        empty.textContent = availableResponders.length
                            ? 'Select a Responder'
                            : 'No available Responders';

                        responderSelect.appendChild(empty);

                        availableResponders.forEach(person => {
                            const option = document.createElement('option');

                            option.value = person.user_id;
                            option.textContent =
                                `${person.full_name || `Responder #${person.user_id}`} · ${person.affiliation}${person.qualifications ? ` · ${person.qualifications}` : ''}`;

                            responderSelect.appendChild(option);
                        });

                        responderSelect.dataset.loaded = 'true';

                    } catch (error) {
                        prompt.textContent = error.message;
                    }
                });

                responderSelect.addEventListener('change', () => {
                    deploy.disabled = !responderSelect.value;
                });

                deploy.addEventListener('click', async () => {
                    if (!responderSelect.value) return;

                    deploy.disabled = true;

                    try {
                        await apiRequest(
                            `/api/dispatcher/dispatches/${dispatch.dispatch_id}/responders`,
                            {
                                method: 'POST',
                                body: JSON.stringify({
                                    responderUserId: Number(responderSelect.value),
                                    isLead: leadCheckbox.checked
                                })
                            }
                        );

                        dispatcherMessage.textContent =
                            `Responder deployed to ${dispatch.unit_code}.`;

                        await selectReport(reportId);

                    } catch (error) {
                        dispatcherMessage.textContent = error.message;
                        deploy.disabled = false;
                    }
                });

                responderControls.append(
                    responderSelect,
                    leadLabel,
                    deploy
                );

                responderDetails.append(
                    responderSummary,
                    responderControls
                );

                dispatchHistory.appendChild(responderDetails);
            });

            reportDetailElement.appendChild(dispatchHistory);
        }

        /* ============================== DISPATCHER ACTIONS ============================== */

        const form = document.createElement('form');
        form.className = 'detail-form';

        form.innerHTML = `
            <h3>Dispatcher Actions</h3>
            <label for="reportStatusUpdate">Update report status</label>
            <select id="reportStatusUpdate"></select>
            <label for="statusRemarks">Remarks</label>
            <textarea id="statusRemarks" rows="2" maxlength="1000"></textarea>
            <button type="submit" id="saveReportStatusButton">Save Status</button>
        `;

        reportDetailElement.appendChild(form);

        const statusSelect = form.querySelector('#reportStatusUpdate');

        const transitions = {
            Pending: ['Under Assessment', 'Rejected', 'False Alarm'],
            'Under Assessment': ['Verified', 'Rejected', 'False Alarm', 'Resolved'],
            Verified: ['Resolved', 'False Alarm'],
            Dispatched: ['Resolved'],
            Responding: ['Resolved'],
            'On Scene': ['Resolved']
        }[report.status] || [];

        transitions.forEach(function (statusOption) {
            const option = document.createElement('option');
            option.value = statusOption;
            option.textContent = statusOption;
            statusSelect.appendChild(option);
        });

        if (!transitions.length) {
            const option = document.createElement('option');
            option.value = '';
            option.textContent =
                'Status is managed by the assigned response unit';

            statusSelect.appendChild(option);
            statusSelect.disabled = true;

            form.querySelector('#saveReportStatusButton').disabled = true;
        }

        form.addEventListener('submit', async function (event) {
            event.preventDefault();

            try {
                await apiRequest(
                    `/api/dispatcher/reports/${reportId}/status`,
                    {
                        method: 'PATCH',
                        body: JSON.stringify({
                            status: statusSelect.value,
                            remarks: form.querySelector('#statusRemarks').value
                        })
                    }
                );

                dispatcherMessage.textContent = 'Report status saved.';
                await loadDashboard();

            } catch (error) {
                dispatcherMessage.textContent = error.message;
            }
        });

        /* ============================== UNIT ASSIGNMENT ACCESS CONTROL ============================== */

        const terminalStatuses = [
            'Resolved',
            'False Alarm',
            'Rejected'
        ];

        const canAssignUnit = !terminalStatuses.includes(report.status);

        if (canAssignUnit) {
            const assignmentSection = document.createElement('div');
            assignmentSection.className = 'detail-section';

            assignmentSection.innerHTML = `
                <h3>Assign Available Response Unit</h3>
                <label for="responseUnit">Response Unit</label>
                <select id="responseUnit">
                    <option value="">Select available unit</option>
                </select>
                <label for="dispatchNotes">Dispatch notes</label>
                <textarea id="dispatchNotes" rows="2" maxlength="1000"></textarea>
                <button type="button" id="assignUnitButton">Assign Unit</button>
            `;

            reportDetailElement.appendChild(assignmentSection);

            const unitSelect =
                assignmentSection.querySelector('#responseUnit');

            if (!units.length) {
                unitSelect.options[0].textContent =
                    'No eligible unit with active Personnel';
            }

            units
                .filter(unit => unit.availability_status === 'Available')
                .forEach(function (unit) {
                    const option = document.createElement('option');

                    option.value = unit.unit_id;
                    option.textContent =
                        `${unit.unit_code} · ${unit.unit_type}`;

                    unitSelect.appendChild(option);
                });

            assignmentSection
                .querySelector('#assignUnitButton')
                .addEventListener('click', async function () {
                    const unitId = unitSelect.value;

                    if (!unitId) {
                        dispatcherMessage.textContent =
                            'Select an available response unit.';
                        return;
                    }

                    const assignButton =
                        assignmentSection.querySelector('#assignUnitButton');

                    assignButton.disabled = true;

                    try {
                        await apiRequest(
                            `/api/dispatcher/reports/${reportId}/assign`,
                            {
                                method: 'POST',
                                body: JSON.stringify({
                                    unitId,
                                    notes: assignmentSection
                                        .querySelector('#dispatchNotes').value
                                })
                            }
                        );

                        dispatcherMessage.textContent =
                            'Response unit assigned.';

                        await loadDashboard();

                    } catch (error) {
                        dispatcherMessage.textContent = error.message;
                        assignButton.disabled = false;
                    }
                });
        }

    } catch (error) {
        dispatcherMessage.textContent = error.message;
    }
}

/* ============================== SOS EMERGENCY CATEGORY OPTIONS ============================== */

async function loadDispatcherSOSCategories() {
    try {
        const data = await apiRequest(
            '/api/emergency-reports/sos-categories'
        );

        dispatcherSOSCategories = data.categories || [];

    } catch (error) {
        console.warn('SOS categories unavailable:', error.message);
    }
}

/* ============================== SOS AND RESPONDER LOCATION MAP ============================== */

function initializeDispatcherSOSMap() {
    const container = document.getElementById('dispatcherSOSMap');

    if (!container || !window.L || dispatcherSOSMap) return;

    dispatcherSOSMap = L.map(container).setView(
        [10.2447, 123.7967],
        13
    );

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors'
    }).addTo(dispatcherSOSMap);

    dispatcherSOSLayer = L.layerGroup().addTo(dispatcherSOSMap);
}

function createDispatcherMapPopup(lines) {
    const container = document.createElement('div');

    lines.filter(Boolean).forEach(line => {
        const paragraph = document.createElement('p');
        paragraph.textContent = line;
        container.appendChild(paragraph);
    });

    return container;
}

function updateDispatcherSOSMap(alerts) {
    initializeDispatcherSOSMap();

    if (!dispatcherSOSLayer) return;

    dispatcherSOSLayer.clearLayers();

    const bounds = [];

    alerts.forEach(alert => {
        if (
            alert.latitude !== null &&
            alert.latitude !== undefined &&
            alert.longitude !== null &&
            alert.longitude !== undefined
        ) {
            const point = [
                Number(alert.latitude),
                Number(alert.longitude)
            ];

            const reporterFresh =
                alert.location_status === 'Available' &&
                alert.reporter_location_updated_at &&
                Date.now() -
                    new Date(alert.reporter_location_updated_at).getTime()
                    <= 60000;

            const reporterLabel = reporterFresh
                ? 'Current reporter GPS'
                : 'Last known reporter position (stale or unavailable)';

            L.circleMarker(point, {
                radius: 10,
                color: '#ffffff',
                weight: 3,
                fillColor: reporterFresh ? '#d94755' : '#8996a3',
                fillOpacity: 1
            })
                .bindPopup(createDispatcherMapPopup([
                    `${alert.reporter_type || 'Resident'} SOS · ${alert.reference_number}`,
                    reporterLabel
                ]))
                .addTo(dispatcherSOSLayer);

            bounds.push(point);
        }

        const resources = Array.isArray(alert.response_resources)
            ? alert.response_resources
            : [];

        if (resources.length) {
            resources.forEach(resource => {
                if (
                    resource.latitude !== null &&
                    resource.latitude !== undefined &&
                    Number.isFinite(Number(resource.latitude)) &&
                    Number.isFinite(Number(resource.longitude))
                ) {
                    const point = [
                        Number(resource.latitude),
                        Number(resource.longitude)
                    ];

                    const fresh = resource.location_updated_at &&
                        Date.now() -
                            new Date(resource.location_updated_at).getTime()
                            <= 60000;

                    const active = ![
                        'Completed',
                        'Cancelled',
                        'Unable to Respond'
                    ].includes(resource.dispatch_status);

                    L.circleMarker(point, {
                        radius: 8,
                        color: '#ffffff',
                        weight: 2,
                        fillColor: active && fresh ? '#2877b8' : '#8996a3',
                        fillOpacity: 1
                    })
                        .bindPopup(createDispatcherMapPopup([
                            `${resource.unit_code || 'Response unit'} · ${resource.dispatch_status}`,
                            active && fresh ? 'Current GPS' : 'Last known GPS'
                        ]))
                        .addTo(dispatcherSOSLayer);

                    bounds.push(point);
                }

                (resource.responders || []).forEach(person => {
                    if (
                        person.latitude === null ||
                        person.latitude === undefined ||
                        !Number.isFinite(Number(person.latitude)) ||
                        !Number.isFinite(Number(person.longitude))
                    ) {
                        return;
                    }

                    const point = [
                        Number(person.latitude),
                        Number(person.longitude)
                    ];

                    const fresh = person.location_updated_at &&
                        Date.now() -
                            new Date(person.location_updated_at).getTime()
                            <= 60000;

                    const active = ![
                        'Completed',
                        'Unable to Respond'
                    ].includes(person.status);

                    L.circleMarker(point, {
                        radius: person.is_lead ? 10 : 7,
                        color: '#ffffff',
                        weight: 3,
                        fillColor: active && fresh
                            ? (person.is_lead ? '#174f86' : '#398c9c')
                            : '#8996a3',
                        fillOpacity: 1
                    })
                        .bindPopup(createDispatcherMapPopup([
                            `${person.is_lead ? 'Lead' : 'Supporting'} Responder · ${person.display_name || 'Responder'}`,
                            `${person.status} · ${active && fresh ? 'Current GPS' : 'Last known GPS'}`
                        ]))
                        .addTo(dispatcherSOSLayer);

                    bounds.push(point);
                });
            });

        } else if (
            ['Assigned', 'Acknowledged', 'En Route', 'On Scene'].includes(alert.dispatch_status) &&
            alert.unit_latitude !== null &&
            alert.unit_latitude !== undefined &&
            alert.unit_longitude !== null &&
            alert.unit_longitude !== undefined
        ) {
            const point = [
                Number(alert.unit_latitude),
                Number(alert.unit_longitude)
            ];

            const unitFresh = alert.unit_location_updated_at &&
                Date.now() -
                    new Date(alert.unit_location_updated_at).getTime()
                    <= 60000;

            L.circleMarker(point, {
                radius: 9,
                color: '#ffffff',
                weight: 3,
                fillColor: unitFresh ? '#2877b8' : '#8996a3',
                fillOpacity: 1
            })
                .bindPopup(createDispatcherMapPopup([
                    `Response unit · ${alert.unit_code || 'Response unit'} · ${alert.dispatch_status || 'Assigned'}`,
                    unitFresh ? 'Current GPS' : 'Last known GPS'
                ]))
                .addTo(dispatcherSOSLayer);

            bounds.push(point);
        }
    });

    document.getElementById('dispatcherSOSMapStatus').textContent =
        bounds.length
            ? `Displaying ${bounds.length} reporter and responder marker(s). Grey markers indicate last known or stale positions, not live GPS.`
            : 'No SOS coordinates or active responder GPS positions are currently available.';

    if (bounds.length > 1) {
        dispatcherSOSMap.fitBounds(bounds, {
            padding: [35, 35],
            maxZoom: 16
        });
    } else if (bounds.length === 1) {
        dispatcherSOSMap.setView(bounds[0], 16);
    } else {
        dispatcherSOSMap.setView([10.2447, 123.7967], 13);
    }

    window.setTimeout(() => dispatcherSOSMap.invalidateSize(), 100);
}

/* ============================== RESIDENT SOS ALERTS ============================== */

function renderSOSAlerts(alerts) {
    const list = document.getElementById('sosAlertList');
    list.replaceChildren();

    if (!alerts.length) {
        const empty = document.createElement('p');
        empty.className = 'empty-state';
        empty.textContent = 'No SOS alerts have been recorded.';
        list.appendChild(empty);
        return;
    }

    alerts.forEach(function (alert) {
        const item = document.createElement('article');

        item.className =
            `sos-alert-item${alert.alert_status === 'Acknowledged' ? ' acknowledged' : ''}`;

        const information = document.createElement('div');
        information.className = 'sos-alert-information';

        const title = document.createElement('strong');
        title.textContent =
            `${alert.reference_number} · ${alert.reporter_name || 'Guest Reporter'}`;

        const meta = document.createElement('small');

        const confirmationWait = alert.confirmation_requested_at
            ? ` · Awaiting confirmation since ${new Date(alert.confirmation_requested_at).toLocaleString()}${alert.escalation_level ? ` · Escalation ${alert.escalation_level}` : ''}`
            : '';

        meta.textContent =
            `${alert.emergency_type || 'Emergency type not specified'}${alert.category_description ? `: ${alert.category_description}` : ''} · ${alert.reporter_type || 'Resident'}${alert.mobile_number ? ` · ${alert.mobile_number}` : ''} · ${alert.barangay_name || 'Barangay not available'} · ${new Date(alert.created_at).toLocaleString()} · ${alert.alert_status}${confirmationWait}`;

        const location = document.createElement('p');

        location.textContent =
            alert.location_status === 'Available'
                ? `Reported GPS: ${Number(alert.latitude).toFixed(6)}, ${Number(alert.longitude).toFixed(6)}`
                : `Reported GPS: ${alert.location_status}`;

        information.append(title, meta, location);
        item.appendChild(information);

        (Array.isArray(alert.response_resources)
            ? alert.response_resources
            : []
        ).forEach(resource => {
            (resource.responders || []).forEach(person => {
                const responderLine = document.createElement('small');

                responderLine.className = 'sos-assignment-status';

                responderLine.textContent =
                    `${person.is_lead ? 'Lead Responder' : 'Supporting Responder'}: ${person.display_name || 'Responder'} · ${person.status}${person.location_updated_at ? ` · GPS ${new Date(person.location_updated_at).toLocaleTimeString()}` : ' · GPS not shared'}`;

                item.appendChild(responderLine);
            });
        });

        /* ============================== SOS CATEGORY RECLASSIFICATION ============================== */

        if (!['Completed', 'Closed'].includes(alert.alert_status)) {
            const categoryDetails = document.createElement('details');
            categoryDetails.className = 'sos-reassignment-details';

            const categorySummary = document.createElement('summary');
            categorySummary.textContent = 'Reclassify emergency type';

            const categoryControls = document.createElement('div');
            categoryControls.className = 'sos-assignment-controls';

            const categorySelect = document.createElement('select');
            categorySelect.setAttribute('aria-label', 'Emergency type');

            const prompt = document.createElement('option');
            prompt.value = '';
            prompt.textContent = 'Select emergency type';

            categorySelect.appendChild(prompt);

            dispatcherSOSCategories.forEach(category => {
                const option = document.createElement('option');

                option.value = category.category_id;
                option.textContent = category.category_name;

                if (Number(alert.category_id) === Number(category.category_id)) {
                    option.selected = true;
                }

                categorySelect.appendChild(option);
            });

            const categoryDescription = document.createElement('textarea');
            categoryDescription.rows = 2;
            categoryDescription.maxLength = 500;
            categoryDescription.placeholder =
                'Brief description (required for Other)';
            categoryDescription.value = alert.category_description || '';

            const reason = document.createElement('textarea');
            reason.rows = 2;
            reason.maxLength = 1000;
            reason.placeholder =
                'Reason for reclassification (required)';

            const save = document.createElement('button');
            save.type = 'button';
            save.textContent = 'Save Emergency Type';

            const sync = () => {
                categoryDescription.hidden =
                    categorySelect.selectedOptions[0]
                        ?.textContent?.trim().toLowerCase() !== 'other';
            };

            categorySelect.addEventListener('change', sync);
            sync();

            save.addEventListener('click', async () => {
                if (!categorySelect.value || reason.value.trim().length < 5) {
                    dispatcherMessage.textContent =
                        'Choose an emergency type and provide a reclassification reason.';
                    return;
                }

                if (
                    categorySelect.selectedOptions[0]
                        ?.textContent?.trim().toLowerCase() === 'other' &&
                    !categoryDescription.value.trim()
                ) {
                    dispatcherMessage.textContent =
                        'Provide a brief description for Other.';
                    return;
                }

                save.disabled = true;

                try {
                    const result = await apiRequest(
                        `/api/dispatcher/sos-alerts/${alert.alert_id}/category`,
                        {
                            method: 'PATCH',
                            body: JSON.stringify({
                                categoryId: Number(categorySelect.value),
                                categoryDescription: categoryDescription.value,
                                reason: reason.value
                            })
                        }
                    );

                    dispatcherMessage.textContent = result.message;
                    await loadDashboard();

                } catch (error) {
                    dispatcherMessage.textContent = error.message;
                    save.disabled = false;
                }
            });

            categoryControls.append(
                categorySelect,
                categoryDescription,
                reason,
                save
            );

            categoryDetails.append(
                categorySummary,
                categoryControls
            );

            item.appendChild(categoryDetails);
        }

        /* ============================== SOS RESPONSE UNIT INFORMATION ============================== */

        if (alert.unit_code) {
            const assignment = document.createElement('p');
            assignment.className = 'sos-assignment-status';

            assignment.textContent =
                `${alert.dispatch_status === 'Unable to Respond' ? 'Previous unit' : 'Response unit'}: ${alert.unit_code} · ${alert.unit_type || 'Response unit'} · ${alert.dispatch_status || alert.alert_status}`;

            item.appendChild(assignment);

            if (
                alert.dispatch_status === 'Unable to Respond' &&
                alert.dispatch_notes
            ) {
                const unableReason = document.createElement('small');
                unableReason.textContent =
                    `Personnel update: ${alert.dispatch_notes}`;

                item.appendChild(unableReason);
            }

            if (
                alert.unit_latitude !== null &&
                alert.unit_latitude !== undefined
            ) {
                const unitLocation = document.createElement('small');

                const activeLocation = [
                    'Acknowledged',
                    'En Route',
                    'On Scene'
                ].includes(alert.dispatch_status);

                const gpsUpdatedAt = alert.unit_location_updated_at
                    ? new Date(alert.unit_location_updated_at)
                    : null;

                const gpsIsStale = gpsUpdatedAt &&
                    Date.now() - gpsUpdatedAt.getTime() > 30000;

                unitLocation.textContent =
                    `${activeLocation ? 'Latest unit GPS' : 'Last recorded unit GPS'}: ${Number(alert.unit_latitude).toFixed(6)}, ${Number(alert.unit_longitude).toFixed(6)}${gpsUpdatedAt ? ` · ${gpsUpdatedAt.toLocaleTimeString()}` : ''}${activeLocation && gpsIsStale ? ' · May be stale' : ''}`;

                item.appendChild(unitLocation);
            }
        }

        /* ============================== SOS ACKNOWLEDGEMENT ============================== */

        if (alert.alert_status === 'Pending') {
            const acknowledgeButton = document.createElement('button');
            acknowledgeButton.type = 'button';
            acknowledgeButton.textContent = 'Acknowledge';

            acknowledgeButton.addEventListener('click', async function () {
                acknowledgeButton.disabled = true;

                try {
                    await apiRequest(
                        `/api/dispatcher/sos-alerts/${alert.alert_id}/acknowledge`,
                        { method: 'PATCH' }
                    );

                    dispatcherMessage.textContent =
                        `SOS alert ${alert.reference_number} acknowledged.`;

                    await loadDashboard();

                } catch (error) {
                    dispatcherMessage.textContent = error.message;
                    acknowledgeButton.disabled = false;
                }
            });

            item.appendChild(acknowledgeButton);
        }

        /* ============================== SOS UNIT ASSIGNMENT ============================== */

        if ([
            'Acknowledged',
            'Assigned',
            'En Route',
            'On Scene'
        ].includes(alert.alert_status)) {
            const assignmentControls = document.createElement('div');
            assignmentControls.className = 'sos-assignment-controls';

            const unitSelect = document.createElement('select');
            unitSelect.setAttribute(
                'aria-label',
                `Response unit for ${alert.reference_number}`
            );

            const placeholder = document.createElement('option');
            placeholder.value = '';
            placeholder.textContent = units.length
                ? 'Select available response unit'
                : 'No eligible unit with active Personnel';

            unitSelect.appendChild(placeholder);

            units
                .filter(unit => unit.availability_status === 'Available')
                .forEach(function (unit) {
                    const option = document.createElement('option');

                    option.value = unit.unit_id;
                    option.textContent =
                        `${unit.unit_code} · ${unit.unit_type}`;

                    unitSelect.appendChild(option);
                });

            const notes = document.createElement('input');
            notes.type = 'text';
            notes.maxLength = 1000;
            notes.placeholder = 'Dispatch instructions (optional)';
            notes.setAttribute(
                'aria-label',
                'Dispatch instructions'
            );

            const assignButton = document.createElement('button');
            assignButton.type = 'button';

            assignButton.textContent =
                alert.alert_status === 'Acknowledged'
                    ? 'Assign Response Unit'
                    : 'Deploy Additional Response Unit';

            assignButton.disabled = unitSelect.options.length < 2;

            assignButton.addEventListener('click', async function () {
                if (!unitSelect.value) {
                    dispatcherMessage.textContent =
                        'Select an available response unit.';
                    return;
                }

                assignButton.disabled = true;

                try {
                    await apiRequest(
                        `/api/dispatcher/sos-alerts/${alert.alert_id}/assign`,
                        {
                            method: 'POST',
                            body: JSON.stringify({
                                unitId: unitSelect.value,
                                notes: notes.value
                            })
                        }
                    );

                    dispatcherMessage.textContent =
                        `Response unit assigned to ${alert.reference_number}.`;

                    await loadDashboard();

                } catch (error) {
                    dispatcherMessage.textContent = error.message;
                    assignButton.disabled = false;
                }
            });

            assignmentControls.append(
                unitSelect,
                notes,
                assignButton
            );

            item.appendChild(assignmentControls);
        }

        /* ============================== SOS RESPONDER DEPLOYMENT ============================== */

        const activeResources = (
            Array.isArray(alert.response_resources)
                ? alert.response_resources
                : []
        ).filter(resource =>
            ['Assigned', 'Acknowledged', 'En Route', 'On Scene']
                .includes(resource.dispatch_status)
        );

        activeResources.forEach(resource => {
            const responderDetails = document.createElement('details');
            responderDetails.className = 'sos-reassignment-details';

            const responderSummary = document.createElement('summary');
            responderSummary.textContent =
                `Deploy Responders · ${resource.unit_code}`;

            const responderControls = document.createElement('div');
            responderControls.className = 'sos-assignment-controls';

            const responderSelect = document.createElement('select');
            responderSelect.setAttribute(
                'aria-label',
                `Responder for ${resource.unit_code}`
            );

            const prompt = document.createElement('option');
            prompt.value = '';
            prompt.textContent = 'Load available Responders';

            responderSelect.appendChild(prompt);

            const leadLabel = document.createElement('label');
            const leadCheckbox = document.createElement('input');

            leadCheckbox.type = 'checkbox';
            leadCheckbox.checked = !Boolean(alert.has_lead_responder);

            leadLabel.append(
                leadCheckbox,
                document.createTextNode('Designate as incident lead Responder')
            );

            const deploy = document.createElement('button');
            deploy.type = 'button';
            deploy.textContent = 'Deploy Responder';
            deploy.disabled = true;

            responderDetails.addEventListener('toggle', async () => {
                if (
                    !responderDetails.open ||
                    responderSelect.dataset.loaded === 'true'
                ) {
                    return;
                }

                try {
                    const roster = await apiRequest(
                        `/api/dispatcher/responders/available?unitId=${resource.unit_id}`
                    );

                    responderSelect.replaceChildren();

                    const empty = document.createElement('option');
                    empty.value = '';
                    empty.textContent = roster.responders.length
                        ? 'Select a Responder'
                        : 'No available Responders';

                    responderSelect.appendChild(empty);

                    roster.responders.forEach(person => {
                        const option = document.createElement('option');

                        option.value = person.user_id;
                        option.textContent =
                            `${person.full_name || `Responder #${person.user_id}`} · ${person.affiliation}${person.qualifications ? ` · ${person.qualifications}` : ''}`;

                        responderSelect.appendChild(option);
                    });

                    responderSelect.dataset.loaded = 'true';
                    deploy.disabled = !roster.responders.length;

                } catch (error) {
                    prompt.textContent = error.message;
                }
            });

            responderSelect.addEventListener('change', () => {
                deploy.disabled = !responderSelect.value;
            });

            deploy.addEventListener('click', async () => {
                if (!responderSelect.value) return;

                deploy.disabled = true;

                try {
                    await apiRequest(
                        `/api/dispatcher/dispatches/${resource.dispatch_id}/responders`,
                        {
                            method: 'POST',
                            body: JSON.stringify({
                                responderUserId: Number(responderSelect.value),
                                isLead: leadCheckbox.checked
                            })
                        }
                    );

                    dispatcherMessage.textContent =
                        `Responder deployed to ${resource.unit_code}.`;

                    await loadDashboard();

                } catch (error) {
                    dispatcherMessage.textContent = error.message;
                    deploy.disabled = false;
                }
            });

            responderControls.append(
                responderSelect,
                leadLabel,
                deploy
            );

            responderDetails.append(
                responderSummary,
                responderControls
            );

            item.appendChild(responderDetails);
        });

        /* ============================== SOS EXCEPTIONAL CLOSURE ============================== */

        if (alert.alert_status === 'Awaiting Confirmation') {
            const exceptionDetails = document.createElement('details');
            exceptionDetails.className = 'sos-reassignment-details';

            const summary = document.createElement('summary');
            summary.textContent =
                'Authorized exceptional closure (caller unavailable / incapacitated)';

            const reason = document.createElement('textarea');
            reason.rows = 2;
            reason.maxLength = 1000;
            reason.placeholder = 'Required reason and circumstances';

            const closeException = document.createElement('button');
            closeException.type = 'button';
            closeException.textContent = 'Record Exceptional Closure';

            closeException.addEventListener('click', async () => {
                if (!reason.value.trim()) {
                    dispatcherMessage.textContent =
                        'A detailed exceptional-closure reason is required.';
                    return;
                }

                if (!window.confirm(
                    'This will record an authorized exception, NOT a Guest/Resident confirmation. Continue?'
                )) {
                    return;
                }

                closeException.disabled = true;

                try {
                    await apiRequest(
                        `/api/dispatcher/sos-alerts/${alert.alert_id}/exceptional-close`,
                        {
                            method: 'PATCH',
                            body: JSON.stringify({
                                reason: reason.value.trim()
                            })
                        }
                    );

                    dispatcherMessage.textContent =
                        'Exceptional closure recorded with an audit reason.';

                    await loadDashboard();

                } catch (error) {
                    dispatcherMessage.textContent = error.message;
                    closeException.disabled = false;
                }
            });

            exceptionDetails.append(
                summary,
                reason,
                closeException
            );

            item.appendChild(exceptionDetails);
        }

        /* ============================== CLOSE COMPLETED SOS ALERT ============================== */

        if (alert.alert_status === 'Completed') {
            const closeButton = document.createElement('button');
            closeButton.type = 'button';
            closeButton.textContent = 'Close SOS Alert';

            closeButton.addEventListener('click', async function () {
                closeButton.disabled = true;

                try {
                    await apiRequest(
                        `/api/dispatcher/sos-alerts/${alert.alert_id}/close`,
                        { method: 'PATCH' }
                    );

                    dispatcherMessage.textContent =
                        `${alert.reference_number} closed.`;

                    await loadDashboard();

                } catch (error) {
                    dispatcherMessage.textContent = error.message;
                    closeButton.disabled = false;
                }
            });

            item.appendChild(closeButton);
        }

        list.appendChild(item);
    });
}

/* ============================== LOAD SOS ALERTS ============================== */

async function loadSOSAlerts() {
    try {
        const [data, unitData] = await Promise.all([
            apiRequest('/api/dispatcher/sos-alerts'),
            apiRequest('/api/dispatcher/units')
        ]);

        units = unitData.units || [];

        renderSOSAlerts(data.alerts);
        updateDispatcherSOSMap(data.alerts);

    } catch (error) {
        document.getElementById('sosAlertList').textContent =
            error.message;
    }
}

/* ============================== DISPATCHER INCIDENT HISTORY ============================== */

async function loadDispatcherHistory() {
    const list = document.getElementById('dispatcherHistoryList');
    const count = document.getElementById('dispatcherHistoryCount');
    const type = document.getElementById('historyTypeFilter')?.value || '';
    if (!list || !count) return;

    list.replaceChildren();
    const loading = document.createElement('p');
    loading.className = 'empty-state';
    loading.textContent = 'Loading incident history...';
    list.appendChild(loading);

    try {
        const query = new URLSearchParams({ limit: '200' });
        if (type) query.set('type', type);
        const result = await apiRequest(`/api/dispatcher/history?${query.toString()}`);
        const history = Array.isArray(result.history) ? result.history : [];

        count.textContent = `${history.length} recorded ${history.length === 1 ? 'event' : 'events'}`;
        list.replaceChildren();

        if (!history.length) {
            const empty = document.createElement('p');
            empty.className = 'empty-state';
            empty.textContent = 'No history records match this filter.';
            list.appendChild(empty);
            return;
        }

        history.forEach(record => {
            const card = document.createElement('article');
            card.className = 'dispatcher-history-card';

            const top = document.createElement('div');
            top.className = 'dispatcher-history-card-top';

            const heading = document.createElement('div');
            const reference = document.createElement('strong');
            reference.textContent = record.reference_number || 'Unreferenced record';
            const typeLabel = document.createElement('span');
            typeLabel.className = 'dispatcher-history-type';
            typeLabel.textContent = record.record_type || 'Activity';
            heading.append(reference, typeLabel);

            const timestamp = document.createElement('time');
            timestamp.className = 'dispatcher-history-time';
            if (record.changed_at) {
                const date = new Date(record.changed_at);
                timestamp.dateTime = date.toISOString();
                timestamp.textContent = date.toLocaleString();
            } else {
                timestamp.textContent = 'Date unavailable';
            }
            top.append(heading, timestamp);

            const description = document.createElement('p');
            description.className = 'dispatcher-history-description';
            description.textContent = `${record.emergency_type || 'Emergency'} · ${record.previous_status || 'Initial'} → ${record.new_status || 'Updated'}`;

            const meta = document.createElement('p');
            meta.className = 'dispatcher-history-meta';
            const actor = record.changed_by || 'System / Unavailable';
            const unit = record.unit_code ? ` · Unit ${record.unit_code}` : '';
            meta.textContent = `Updated by ${actor}${unit}`;

            card.append(top, description, meta);
            if (record.notes) {
                const notes = document.createElement('p');
                notes.className = 'dispatcher-history-notes';
                notes.textContent = record.notes;
                card.appendChild(notes);
            }
            list.appendChild(card);
        });
    } catch (error) {
        count.textContent = 'History unavailable';
        list.replaceChildren();
        const message = document.createElement('p');
        message.className = 'empty-state';
        message.textContent = error.message || 'Unable to load incident history.';
        list.appendChild(message);
    }
}

/* ============================== DASHBOARD EVENTS ============================== */

document.getElementById('refreshButton')
    .addEventListener('click', loadDashboard);

document.getElementById('refreshMapButton')
    .addEventListener('click', loadDashboard);

document.getElementById('refreshSOSButton')
    .addEventListener('click', loadSOSAlerts);

document.getElementById('refreshSOSMapButton')
    .addEventListener('click', loadSOSAlerts);

document.getElementById('refreshHistoryButton')
    .addEventListener('click', loadDispatcherHistory);

document.getElementById('historyTypeFilter')
    .addEventListener('change', loadDispatcherHistory);

document.getElementById('statusFilter')
    .addEventListener('change', renderReports);

document.getElementById('logoutButton')
    .addEventListener('click', async function () {
        try {
            await apiRequest('/api/session/logout', {
                method: 'POST'
            });

            sessionStorage.removeItem('emrs.csrfToken');

            window.location.href = '../Landing/index.html';

        } catch (error) {
            dispatcherMessage.textContent = error.message;
        }
    });

/* ============================== INITIALIZE DISPATCHER DASHBOARD ============================== */

loadDispatcherSOSCategories().then(loadDashboard);
loadDispatcherHistory();

window.setInterval(loadSOSAlerts, 10000);
