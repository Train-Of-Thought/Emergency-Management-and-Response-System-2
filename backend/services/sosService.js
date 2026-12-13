
/* ============================== IMPORT DEPENDENCIES ============================== */

const crypto = require('crypto');
const pool = require('../config/db');

/* ============================== INPUT VALIDATION ============================== */

const LOCATION_STATUSES = ['Available', 'Unavailable', 'Permission Denied', 'Timed Out'];

function validCoordinate(value, minimum, maximum) {
    if (value === undefined || value === null || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= minimum && number <= maximum ? number : undefined;
}

function hashGuestAccessToken(token) {
    return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function createSOSReferenceNumber() {
    const date = new Date();
    const datePart = [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0')
    ].join('');
    return `EMRS-SOS-${datePart}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

/* ============================== SOS EMERGENCY CATEGORIES ============================== */

async function listSOSCategories() {
    const result = await pool.query(
        `SELECT category_id, category_name, description
         FROM public.incident_categories WHERE is_active = TRUE ORDER BY category_name`
    );
    return result.rows;
}

async function validateSOSCategory(categoryId, description) {
    const normalizedId = categoryId === undefined || categoryId === null || categoryId === '' ? null : Number(categoryId);
    const cleanDescription = typeof description === 'string' ? description.trim().slice(0, 500) : '';
    if (normalizedId !== null && (!Number.isInteger(normalizedId) || normalizedId <= 0)) return { valid: false };
    if (normalizedId === null) return { valid: !cleanDescription, categoryId: null, description: null };
    const category = await pool.query(
        `SELECT category_id, category_name FROM public.incident_categories WHERE category_id = $1 AND is_active = TRUE`, [normalizedId]
    );
    if (!category.rowCount) return { valid: false };
    if (category.rows[0].category_name.toLowerCase() === 'other' && !cleanDescription) return { valid: false, reason: 'other_description_required' };
    return { valid: true, categoryId: normalizedId, description: category.rows[0].category_name.toLowerCase() === 'other' ? cleanDescription : null };
}

/* ============================== CREATE RESIDENT SOS ALERT ============================== */

async function createSOSAlert(residentId, input = {}) {
    const requestId = typeof input.requestId === 'string' ? input.requestId.trim() : '';
    const latitude = validCoordinate(input.latitude, -90, 90);
    const longitude = validCoordinate(input.longitude, -180, 180);
    const locationStatus = LOCATION_STATUSES.includes(input.locationStatus) ? input.locationStatus : 'Unavailable';
    const category = await validateSOSCategory(input.categoryId, input.categoryDescription);

    if (!category.valid || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId) ||
        latitude === undefined || longitude === undefined ||
        ((latitude === null) !== (longitude === null)) ||
        (latitude === null && locationStatus === 'Available') ||
        (latitude !== null && locationStatus !== 'Available')) {
        return { success: false, reason: 'invalid_input' };
    }

    const result = await pool.query(
        `INSERT INTO public.sos_alerts
            (resident_id, request_id, reference_number, category_id, category_description, latitude, longitude, location_status, reporter_location_updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $6::numeric IS NOT NULL THEN CURRENT_TIMESTAMP END)
         ON CONFLICT (request_id) DO NOTHING
         RETURNING alert_id, reference_number, alert_status, category_id, category_description, location_status, created_at`,
        [residentId, requestId, createSOSReferenceNumber(), category.categoryId, category.description, latitude, longitude, locationStatus]
    );

    if (result.rowCount) {
        await pool.query(`INSERT INTO public.sos_status_history(alert_id, previous_status, new_status, notes) VALUES ($1, NULL, 'Pending', 'Resident SOS received by EMRS.')`, [result.rows[0].alert_id]);
        return { success: true, alert: result.rows[0], duplicate: false };
    }

    const existing = await pool.query(
        `SELECT alert_id, reference_number, alert_status, location_status, created_at
         FROM public.sos_alerts WHERE request_id = $1 AND resident_id = $2`,
        [requestId, residentId]
    );
    if (!existing.rowCount) return { success: false, reason: 'request_conflict' };
    return { success: true, alert: existing.rows[0], duplicate: true };
}

/* ============================== CREATE GUEST SOS ALERT ============================== */

async function createGuestSOSAlert(input = {}) {
    const requestId = typeof input.requestId === 'string' ? input.requestId.trim() : '';
    const latitude = validCoordinate(input.latitude, -90, 90);
    const longitude = validCoordinate(input.longitude, -180, 180);
    const locationStatus = LOCATION_STATUSES.includes(input.locationStatus) ? input.locationStatus : 'Unavailable';
    const category = await validateSOSCategory(input.categoryId, input.categoryDescription);

    if (!category.valid || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId) ||
        latitude === undefined || longitude === undefined ||
        ((latitude === null) !== (longitude === null)) ||
        (latitude === null && locationStatus === 'Available') ||
        (latitude !== null && locationStatus !== 'Available')) {
        return { success: false, reason: 'invalid_input' };
    }

    const guestAccessToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashGuestAccessToken(guestAccessToken);
    const result = await pool.query(
        `INSERT INTO public.sos_alerts
            (resident_id, request_id, reference_number, category_id, category_description, latitude, longitude, location_status, guest_access_token_hash, reporter_location_updated_at)
         VALUES (NULL, $1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $5::numeric IS NOT NULL THEN CURRENT_TIMESTAMP END)
         ON CONFLICT (request_id) DO NOTHING
         RETURNING alert_id, reference_number, alert_status, category_id, category_description, location_status, created_at`,
        [requestId, createSOSReferenceNumber(), category.categoryId, category.description, latitude, longitude, locationStatus, tokenHash]
    );

    if (!result.rowCount) return { success: false, reason: 'request_conflict' };
    await pool.query(`INSERT INTO public.sos_status_history(alert_id, previous_status, new_status, notes) VALUES ($1, NULL, 'Pending', 'Guest SOS received by EMRS.')`, [result.rows[0].alert_id]);
    return {
        success: true,
        alert: result.rows[0],
        guestAccessToken
    };
}

/* ============================== SECURE GUEST SOS TRACKING ============================== */

async function enrichSOSStatus(alert) {
    const [resources, timeline] = await Promise.all([
        pool.query(
            `SELECT d.dispatch_id, d.unit_id, d.dispatch_status, d.assigned_at, d.dispatched_at,
                    d.arrived_at, d.completion_requested_at, ru.unit_code, ru.unit_type,
                    latest.latitude, latest.longitude, latest.recorded_at AS location_updated_at,
                    COALESCE(responders.items, '[]'::json) AS responders
             FROM public.dispatches d
             JOIN public.response_units ru ON ru.unit_id = d.unit_id
             LEFT JOIN LATERAL (
                 SELECT latitude, longitude, recorded_at FROM public.response_unit_locations
                 WHERE dispatch_id = d.dispatch_id ORDER BY recorded_at DESC LIMIT 1
             ) latest ON TRUE
             LEFT JOIN LATERAL (
                 SELECT json_agg(json_build_object(
                     'user_id', dr.responder_user_id,
                     'display_name', COALESCE(NULLIF(rr.full_name, ''), 'Responder'),
                     'status', dr.assignment_status, 'assignment_status', dr.assignment_status, 'is_lead', dr.is_lead,
                     'latitude', loc.latitude, 'longitude', loc.longitude,
                     'location_updated_at', loc.recorded_at, 'recorded_at', loc.recorded_at
                 ) ORDER BY dr.is_lead DESC, dr.assigned_at ASC) AS items
                 FROM public.dispatch_responders dr
                 LEFT JOIN LATERAL (SELECT full_name FROM public.registration_requests WHERE user_id = dr.responder_user_id ORDER BY submitted_at DESC LIMIT 1) rr ON TRUE
                 LEFT JOIN LATERAL (SELECT latitude, longitude, recorded_at FROM public.responder_locations WHERE dispatch_responder_id = dr.dispatch_responder_id ORDER BY recorded_at DESC LIMIT 1) loc ON TRUE
                 WHERE dr.dispatch_id = d.dispatch_id
             ) responders ON TRUE
             WHERE d.sos_alert_id = $1 ORDER BY d.assigned_at ASC`, [alert.alert_id]
        ),
        pool.query(
            `SELECT previous_status, new_status, notes, changed_at FROM public.sos_status_history
             WHERE alert_id = $1 ORDER BY changed_at ASC`, [alert.alert_id]
        )
    ]);
    alert.response_resources = resources.rows;
    alert.timeline = timeline.rows;
    alert.status_history = timeline.rows.map(entry => ({ status: entry.new_status, changed_at: entry.changed_at, notes: entry.notes }));
    return alert;
}

/* ============================== RESIDENT SOS HISTORY ============================== */

async function getResidentSOSHistory(residentId) {
    const result = await pool.query(
        `SELECT a.alert_id, a.reference_number, a.alert_status, a.category_description,
                a.created_at, a.acknowledged_at, a.closed_at,
                COALESCE(ic.category_name, 'Emergency SOS') AS emergency_type,
                d.dispatch_id, d.dispatch_status, d.assigned_at, d.dispatched_at,
                d.arrived_at, d.completed_at, ru.unit_code, ru.unit_type,
                COALESCE(b.barangay_name, 'Location unavailable') AS barangay_name
         FROM public.sos_alerts a
         LEFT JOIN public.incident_categories ic ON ic.category_id = a.category_id
         LEFT JOIN public.resident_profiles rp ON rp.user_id = a.resident_id
         LEFT JOIN public.barangays b ON b.barangay_id = rp.barangay_id
         LEFT JOIN LATERAL (
             SELECT d1.dispatch_id, d1.dispatch_status, d1.assigned_at,
                    d1.dispatched_at, d1.arrived_at, d1.completed_at, d1.unit_id
             FROM public.dispatches d1
             WHERE d1.sos_alert_id = a.alert_id
             ORDER BY d1.assigned_at DESC
             LIMIT 1
         ) d ON TRUE
         LEFT JOIN public.response_units ru ON ru.unit_id = d.unit_id
         WHERE a.resident_id = $1
         ORDER BY a.created_at DESC
         LIMIT 100`,
        [residentId]
    );
    return result.rows;
}

async function getGuestSOSStatus(referenceNumber, guestAccessToken) {
    if (typeof referenceNumber !== 'string' || !/^EMRS-SOS-[0-9]{8}-[A-F0-9]{8}$/.test(referenceNumber) ||
        typeof guestAccessToken !== 'string' || guestAccessToken.length < 32 || guestAccessToken.length > 128) return null;
    const result = await pool.query(
        `SELECT a.alert_id, a.reference_number, a.alert_status, a.category_id, a.category_description,
                c.category_name AS emergency_type, a.location_status, a.latitude, a.longitude,
                a.reporter_location_updated_at, a.created_at, a.acknowledged_at, a.closed_at,
                d.dispatch_id, d.dispatch_status, d.notes AS dispatch_notes, d.assigned_at, d.dispatched_at,
                d.arrived_at, d.completed_at, ru.unit_code, ru.unit_type,
                personnel.members AS assigned_personnel,
                latest.latitude AS unit_latitude, latest.longitude AS unit_longitude,
                latest.recorded_at AS unit_location_updated_at
         FROM public.sos_alerts a
         LEFT JOIN public.incident_categories c ON c.category_id = a.category_id
         LEFT JOIN LATERAL (
             SELECT dispatch_id, unit_id, dispatch_status, notes, assigned_at, dispatched_at, arrived_at, completed_at
             FROM public.dispatches WHERE sos_alert_id = a.alert_id ORDER BY assigned_at DESC LIMIT 1
         ) d ON TRUE
         LEFT JOIN public.response_units ru ON ru.unit_id = d.unit_id
         LEFT JOIN LATERAL (
             SELECT COALESCE(json_agg(json_build_object('display_name', COALESCE(NULLIF(SPLIT_PART(staff.full_name, ' ', 1), ''), 'Personnel'), 'staff_type', sp.staff_type)), '[]'::json) AS members
             FROM public.staff_profiles sp JOIN public.users pu ON pu.user_id = sp.user_id AND pu.role_id = 2 AND pu.account_status = 'Active'
             LEFT JOIN LATERAL (SELECT rr.full_name FROM public.registration_requests rr WHERE rr.user_id = pu.user_id ORDER BY rr.submitted_at DESC LIMIT 1) staff ON TRUE
             WHERE sp.unit_id = d.unit_id
         ) personnel ON TRUE
         LEFT JOIN LATERAL (
             SELECT latitude, longitude, recorded_at FROM public.response_unit_locations
             WHERE dispatch_id = d.dispatch_id ORDER BY recorded_at DESC LIMIT 1
         ) latest ON TRUE
         WHERE a.reference_number = $1 AND a.guest_access_token_hash = $2 AND a.resident_id IS NULL LIMIT 1`,
        [referenceNumber, hashGuestAccessToken(guestAccessToken)]
    );
    if (!result.rowCount) return null;
    return enrichSOSStatus(result.rows[0]);
}

/* ============================== RESIDENT SOS TRACKING ============================== */

async function getResidentSOSStatus(residentId, alertId = null) {
    const values = [residentId];
    let alertFilter = '';
    if (alertId !== null) { values.push(alertId); alertFilter = 'AND a.alert_id = $2'; }
    const result = await pool.query(
        `SELECT a.alert_id, a.reference_number, a.alert_status, a.category_id, a.category_description,
                c.category_name AS emergency_type, a.location_status, a.latitude, a.longitude,
                a.reporter_location_updated_at, a.created_at, a.acknowledged_at, a.closed_at,
                d.dispatch_id, d.dispatch_status, d.notes AS dispatch_notes, d.assigned_at, d.dispatched_at,
                d.arrived_at, d.completed_at, ru.unit_code, ru.unit_type,
                personnel.members AS assigned_personnel,
                latest.latitude AS unit_latitude, latest.longitude AS unit_longitude,
                latest.recorded_at AS unit_location_updated_at
         FROM public.sos_alerts a
         LEFT JOIN public.incident_categories c ON c.category_id = a.category_id
         LEFT JOIN LATERAL (
             SELECT dispatch_id, unit_id, dispatch_status, notes, assigned_at, dispatched_at, arrived_at, completed_at
             FROM public.dispatches WHERE sos_alert_id = a.alert_id ORDER BY assigned_at DESC LIMIT 1
         ) d ON TRUE
         LEFT JOIN public.response_units ru ON ru.unit_id = d.unit_id
         LEFT JOIN LATERAL (
             SELECT COALESCE(json_agg(json_build_object('display_name', COALESCE(NULLIF(SPLIT_PART(staff.full_name, ' ', 1), ''), 'Personnel'), 'staff_type', sp.staff_type)), '[]'::json) AS members
             FROM public.staff_profiles sp JOIN public.users pu ON pu.user_id = sp.user_id AND pu.role_id = 2 AND pu.account_status = 'Active'
             LEFT JOIN LATERAL (SELECT rr.full_name FROM public.registration_requests rr WHERE rr.user_id = pu.user_id ORDER BY rr.submitted_at DESC LIMIT 1) staff ON TRUE
             WHERE sp.unit_id = d.unit_id
         ) personnel ON TRUE
         LEFT JOIN LATERAL (
             SELECT latitude, longitude, recorded_at FROM public.response_unit_locations
             WHERE dispatch_id = d.dispatch_id ORDER BY recorded_at DESC LIMIT 1
         ) latest ON TRUE
         WHERE a.resident_id = $1 ${alertFilter}
         ORDER BY a.created_at DESC LIMIT 1`, values
    );
    if (!result.rowCount) return null;
    return enrichSOSStatus(result.rows[0]);
}

/* ============================== REPORTER LIVE LOCATION UPDATES ============================== */

function validateReporterLocation(input = {}) {
    const latitude = validCoordinate(input.latitude, -90, 90);
    const longitude = validCoordinate(input.longitude, -180, 180);
    const locationStatus = LOCATION_STATUSES.includes(input.locationStatus)
        ? input.locationStatus
        : 'Unavailable';
    if (latitude === undefined || longitude === undefined ||
        ((latitude === null) !== (longitude === null)) ||
        (latitude === null && locationStatus === 'Available') ||
        (latitude !== null && locationStatus !== 'Available')) {
        return null;
    }
    return { latitude, longitude, locationStatus };
}

async function updateResidentReporterLocation(residentId, alertId, input = {}) {
    const location = validateReporterLocation(input);
    if (!location) return { success: false, reason: 'invalid_location' };
    const result = await pool.query(
        `UPDATE public.sos_alerts
         SET latitude = CASE WHEN $3 = 'Available' THEN $4 ELSE latitude END,
             longitude = CASE WHEN $3 = 'Available' THEN $5 ELSE longitude END,
             location_status = $3,
             reporter_location_updated_at = CASE WHEN $3 = 'Available' THEN CURRENT_TIMESTAMP ELSE reporter_location_updated_at END
         WHERE alert_id = $1 AND resident_id = $2
           AND alert_status NOT IN ('Completed', 'Closed')
         RETURNING reporter_location_updated_at, location_status`,
        [alertId, residentId, location.locationStatus, location.latitude, location.longitude]
    );
    return result.rowCount
        ? { success: true, location: result.rows[0] }
        : { success: false, reason: 'not_found_or_closed' };
}

async function updateGuestReporterLocation(referenceNumber, guestAccessToken, input = {}) {
    const location = validateReporterLocation(input);
    if (!location || typeof referenceNumber !== 'string' ||
        !/^EMRS-SOS-[0-9]{8}-[A-F0-9]{8}$/.test(referenceNumber) ||
        typeof guestAccessToken !== 'string' || guestAccessToken.length < 32 || guestAccessToken.length > 128) {
        return { success: false, reason: 'invalid_location' };
    }
    const tokenHash = hashGuestAccessToken(guestAccessToken);
    const result = await pool.query(
        `UPDATE public.sos_alerts
         SET latitude = CASE WHEN $3 = 'Available' THEN $4 ELSE latitude END,
             longitude = CASE WHEN $3 = 'Available' THEN $5 ELSE longitude END,
             location_status = $3,
             reporter_location_updated_at = CASE WHEN $3 = 'Available' THEN CURRENT_TIMESTAMP ELSE reporter_location_updated_at END
         WHERE reference_number = $1 AND guest_access_token_hash = $2
           AND resident_id IS NULL
           AND alert_status NOT IN ('Completed', 'Closed')
         RETURNING reporter_location_updated_at, location_status`,
        [referenceNumber, tokenHash, location.locationStatus, location.latitude, location.longitude]
    );
    return result.rowCount
        ? { success: true, location: result.rows[0] }
        : { success: false, reason: 'not_found_or_closed' };
}

/* ============================== DISPATCHER SOS ALERT QUEUE ============================== */

async function listSOSAlerts() {
    const result = await pool.query(
        `SELECT a.alert_id, a.reference_number, a.latitude, a.longitude, a.reporter_location_updated_at,
                a.location_status, a.alert_status, a.created_at, a.category_id, a.category_description,
                ic.category_name AS emergency_type, confirmation.confirmation_requested_at, escalation.escalation_level, lead.has_lead_responder,
                COALESCE(NULLIF(CONCAT_WS(' ', rp.first_name, rp.middle_name, rp.surname), ''), 'Guest Reporter') AS reporter_name,
                u.mobile_number, b.barangay_name,
                CASE WHEN a.resident_id IS NULL THEN 'Guest' ELSE 'Resident' END AS reporter_type,
                d.dispatch_id, d.unit_id, d.dispatch_status, d.notes AS dispatch_notes, ru.unit_code, ru.unit_type,
                latest.latitude AS unit_latitude, latest.longitude AS unit_longitude,
                latest.recorded_at AS unit_location_updated_at, resources.items AS response_resources
         FROM public.sos_alerts a
         LEFT JOIN public.incident_categories ic ON ic.category_id = a.category_id
         LEFT JOIN public.users u ON u.user_id = a.resident_id
         LEFT JOIN public.resident_profiles rp ON rp.user_id = a.resident_id
         LEFT JOIN public.barangays b ON b.barangay_id = rp.barangay_id
         LEFT JOIN LATERAL (
             SELECT MAX(completion_requested_at) AS confirmation_requested_at FROM public.dispatches
             WHERE sos_alert_id = a.alert_id AND dispatch_status = 'Awaiting Confirmation'
         ) confirmation ON TRUE
         LEFT JOIN LATERAL (
             SELECT MAX(escalation_level)::integer AS escalation_level FROM public.sos_escalation_events WHERE alert_id = a.alert_id
         ) escalation ON TRUE
         LEFT JOIN LATERAL (
             SELECT EXISTS(SELECT 1 FROM public.dispatch_responders dr WHERE dr.sos_alert_id = a.alert_id AND dr.is_lead = TRUE AND dr.assignment_status NOT IN ('Completed','Unable to Respond')) AS has_lead_responder
         ) lead ON TRUE
         LEFT JOIN LATERAL (
             SELECT dispatch_id, unit_id, dispatch_status, notes FROM public.dispatches
             WHERE sos_alert_id = a.alert_id ORDER BY assigned_at DESC LIMIT 1
         ) d ON TRUE
         LEFT JOIN public.response_units ru ON ru.unit_id = d.unit_id
         LEFT JOIN LATERAL (
             SELECT latitude, longitude, recorded_at FROM public.response_unit_locations
             WHERE dispatch_id = d.dispatch_id ORDER BY recorded_at DESC LIMIT 1
         ) latest ON TRUE
         LEFT JOIN LATERAL (
             SELECT json_agg(json_build_object(
                 'dispatch_id', d2.dispatch_id, 'unit_id', d2.unit_id, 'unit_code', ru2.unit_code,
                 'unit_type', ru2.unit_type, 'dispatch_status', d2.dispatch_status,
                 'latitude', loc.latitude, 'longitude', loc.longitude, 'location_updated_at', loc.recorded_at,
                 'responders', COALESCE(resp.items, '[]'::json)
             ) ORDER BY d2.assigned_at ASC) AS items
             FROM public.dispatches d2 JOIN public.response_units ru2 ON ru2.unit_id = d2.unit_id
             LEFT JOIN LATERAL (SELECT latitude, longitude, recorded_at FROM public.response_unit_locations
                 WHERE dispatch_id = d2.dispatch_id ORDER BY recorded_at DESC LIMIT 1) loc ON TRUE
             LEFT JOIN LATERAL (
                 SELECT json_agg(json_build_object('display_name', COALESCE(NULLIF(rr.full_name, ''), 'Responder'),
                     'status', dr.assignment_status, 'assignment_status', dr.assignment_status, 'is_lead', dr.is_lead, 'latitude', rl.latitude,
                     'longitude', rl.longitude, 'location_updated_at', rl.recorded_at, 'recorded_at', rl.recorded_at)
                     ORDER BY dr.is_lead DESC, dr.assigned_at ASC) AS items
                 FROM public.dispatch_responders dr
                 LEFT JOIN LATERAL (SELECT full_name FROM public.registration_requests WHERE user_id = dr.responder_user_id ORDER BY submitted_at DESC LIMIT 1) rr ON TRUE
                 LEFT JOIN LATERAL (SELECT latitude, longitude, recorded_at FROM public.responder_locations WHERE dispatch_responder_id = dr.dispatch_responder_id ORDER BY recorded_at DESC LIMIT 1) rl ON TRUE
                 WHERE dr.dispatch_id = d2.dispatch_id
             ) resp ON TRUE
             WHERE d2.sos_alert_id = a.alert_id
         ) resources ON TRUE
         WHERE a.alert_status <> 'Closed'
         ORDER BY CASE WHEN a.alert_status = 'Pending' THEN 0 WHEN a.alert_status = 'Awaiting Confirmation' THEN 1 WHEN a.alert_status = 'Acknowledged' THEN 2 ELSE 3 END,
                  a.created_at DESC LIMIT 100`
    );
    return result.rows;
}

/* ============================== ACKNOWLEDGE SOS ALERT ============================== */

async function acknowledgeSOSAlert(alertId, dispatcherId) {
    const result = await pool.query(
        `UPDATE public.sos_alerts
         SET alert_status = 'Acknowledged',
             acknowledged_by = $2,
             acknowledged_at = CURRENT_TIMESTAMP
         WHERE alert_id = $1 AND alert_status = 'Pending'
         RETURNING alert_id, reference_number, alert_status, acknowledged_at`,
        [alertId, dispatcherId]
    );
    if (result.rowCount) {
        await pool.query(`INSERT INTO public.sos_status_history(alert_id, changed_by, previous_status, new_status, notes) VALUES ($1, $2, 'Pending', 'Acknowledged', 'Dispatcher acknowledged the emergency.')`, [alertId, dispatcherId]);
        return { success: true, alert: result.rows[0] };
    }

    const existing = await pool.query(
        'SELECT alert_id, alert_status FROM public.sos_alerts WHERE alert_id = $1',
        [alertId]
    );
    return existing.rowCount
        ? { success: false, reason: 'already_acknowledged' }
        : { success: false, reason: 'not_found' };
}

/* ============================== DISPATCH SOS RESPONSE UNIT ============================== */

async function assignSOSResponseUnit(alertId, unitId, dispatcherId, notes) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const alert = await client.query(`SELECT alert_id, alert_status, reference_number FROM public.sos_alerts WHERE alert_id = $1 FOR UPDATE`, [alertId]);
        if (!alert.rowCount) { await client.query('ROLLBACK'); return { success: false, reason: 'alert_not_found' }; }
        if (!['Acknowledged', 'Assigned', 'En Route', 'On Scene'].includes(alert.rows[0].alert_status)) {
            await client.query('ROLLBACK'); return { success: false, reason: 'alert_not_ready' };
        }
        const duplicateUnit = await client.query(
            `SELECT dispatch_id FROM public.dispatches WHERE sos_alert_id = $1 AND unit_id = $2
             AND dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond') LIMIT 1`, [alertId, unitId]
        );
        if (duplicateUnit.rowCount) { await client.query('ROLLBACK'); return { success: false, reason: 'already_assigned' }; }
        const unit = await client.query(`SELECT unit_id, availability_status, is_active FROM public.response_units WHERE unit_id = $1 FOR UPDATE`, [unitId]);
        if (!unit.rowCount) { await client.query('ROLLBACK'); return { success: false, reason: 'unit_not_found' }; }
        if (!unit.rows[0].is_active || unit.rows[0].availability_status !== 'Available') { await client.query('ROLLBACK'); return { success: false, reason: 'unit_unavailable' }; }
        const personnel = await client.query(
            `SELECT 1 FROM public.staff_profiles sp JOIN public.users u ON u.user_id = sp.user_id
             WHERE sp.unit_id = $1 AND u.role_id = 2 AND u.account_status = 'Active' LIMIT 1`, [unitId]
        );
        if (!personnel.rowCount) { await client.query('ROLLBACK'); return { success: false, reason: 'unit_without_personnel' }; }
        const dispatch = await client.query(
            `INSERT INTO public.dispatches(report_id, sos_alert_id, unit_id, dispatcher_id, dispatch_status, notes)
             VALUES (NULL, $1, $2, $3, 'Assigned', $4) RETURNING dispatch_id`,
            [alertId, unitId, dispatcherId, typeof notes === 'string' ? notes.trim().slice(0, 1000) || null : null]
        );
        await client.query(`UPDATE public.response_units SET availability_status = 'Deployed' WHERE unit_id = $1`, [unitId]);
        const priorStatus = alert.rows[0].alert_status;
        const nextStatus = ['En Route', 'On Scene'].includes(priorStatus) ? priorStatus : 'Assigned';
        await client.query(`UPDATE public.sos_alerts SET alert_status = $1 WHERE alert_id = $2`, [nextStatus, alertId]);
        await client.query(
            `INSERT INTO public.dispatch_status_history(dispatch_id, changed_by, previous_status, new_status, notes)
             VALUES ($1, $2, NULL, 'Assigned', $3)`,
            [dispatch.rows[0].dispatch_id, dispatcherId, typeof notes === 'string' ? notes.trim().slice(0, 1000) || null : null]
        );
        if (nextStatus !== priorStatus) {
            await client.query(`INSERT INTO public.sos_status_history(alert_id, changed_by, previous_status, new_status, notes) VALUES ($1, $2, $3, $4, 'Dispatcher assigned an additional response unit.')`, [alertId, dispatcherId, priorStatus, nextStatus]);
        }
        await client.query(
            `INSERT INTO public.notifications(user_id, report_id, message, channel)
             SELECT sp.user_id, NULL, $2, 'In-App' FROM public.staff_profiles sp JOIN public.users u ON u.user_id = sp.user_id
             WHERE sp.unit_id = $1 AND u.role_id = 2 AND u.account_status = 'Active'`,
            [unitId, `New emergency SOS assignment: ${alert.rows[0].reference_number}. Please acknowledge the response.`]
        );
        await client.query('COMMIT');
        return { success: true, dispatchId: dispatch.rows[0].dispatch_id };
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
}

/* ============================== DISPATCHER SOS REASSIGNMENT ============================== */

async function reassignSOSResponseUnit(alertId, unitId, dispatcherId, reason) {
    const note = typeof reason === 'string' ? reason.trim().slice(0, 1000) : '';
    if (!Number.isInteger(Number(alertId)) || Number(alertId) <= 0 ||
        !Number.isInteger(Number(unitId)) || Number(unitId) <= 0 || !note) {
        return { success: false, reason: 'invalid_input' };
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const alert = await client.query(
            `SELECT alert_id, reference_number, alert_status
             FROM public.sos_alerts WHERE alert_id = $1 FOR UPDATE`,
            [alertId]
        );
        if (!alert.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'alert_not_found' };
        }
        if (!['Assigned', 'En Route', 'On Scene'].includes(alert.rows[0].alert_status)) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'alert_not_reassignable' };
        }

        const currentDispatch = await client.query(
            `SELECT dispatch_id, unit_id, dispatch_status
             FROM public.dispatches
             WHERE sos_alert_id = $1
               AND dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
             ORDER BY assigned_at DESC LIMIT 1 FOR UPDATE`,
            [alertId]
        );
        if (!currentDispatch.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'no_active_assignment' };
        }
        const previous = currentDispatch.rows[0];
        if (Number(previous.unit_id) === Number(unitId)) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'same_unit' };
        }

        const newUnit = await client.query(
            `SELECT unit_id, availability_status, is_active
             FROM public.response_units WHERE unit_id = $1 FOR UPDATE`,
            [unitId]
        );
        if (!newUnit.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'unit_not_found' };
        }
        if (!newUnit.rows[0].is_active || newUnit.rows[0].availability_status !== 'Available') {
            await client.query('ROLLBACK');
            return { success: false, reason: 'unit_unavailable' };
        }
        const eligiblePersonnel = await client.query(
            `SELECT 1 FROM public.staff_profiles sp
             JOIN public.users u ON u.user_id = sp.user_id
             WHERE sp.unit_id = $1 AND u.role_id = 2 AND u.account_status = 'Active'
             LIMIT 1`,
            [unitId]
        );
        if (!eligiblePersonnel.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'unit_without_personnel' };
        }

        await client.query(
            `UPDATE public.dispatches
             SET dispatch_status = 'Cancelled',
                 notes = CASE WHEN notes IS NULL OR notes = '' THEN $1 ELSE notes || E'\\n' || $1 END
             WHERE dispatch_id = $2`,
            [`Reassigned by Dispatcher. Reason: ${note}`, previous.dispatch_id]
        );
        await client.query(
            `INSERT INTO public.dispatch_status_history
                (dispatch_id, changed_by, previous_status, new_status, notes)
             VALUES ($1, $2, $3, 'Cancelled', $4)`,
            [previous.dispatch_id, dispatcherId, previous.dispatch_status, `Reassigned to unit ${unitId}. Reason: ${note}`]
        );
        await client.query(
            `UPDATE public.dispatch_responders SET assignment_status = 'Unable to Respond', completed_at = NOW(),
                notes = CONCAT_WS(E'\\n', notes, $2)
             WHERE dispatch_id = $1 AND assignment_status NOT IN ('Completed', 'Unable to Respond')`,
            [previous.dispatch_id, `Deployment cancelled due to reassignment: ${note}`]
        );
        await client.query(
            `UPDATE public.responder_profiles rp SET availability_status = 'Available', updated_at = NOW()
             WHERE EXISTS (SELECT 1 FROM public.dispatch_responders dr WHERE dr.dispatch_id = $1 AND dr.responder_user_id = rp.user_id)
               AND NOT EXISTS (SELECT 1 FROM public.dispatch_responders dr JOIN public.dispatches d ON d.dispatch_id = dr.dispatch_id
                 WHERE dr.responder_user_id = rp.user_id AND dr.assignment_status NOT IN ('Completed', 'Unable to Respond')
                   AND d.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond'))`,
            [previous.dispatch_id]
        );
        await client.query(
            `UPDATE public.response_units
             SET availability_status = CASE
                 WHEN EXISTS (
                     SELECT 1 FROM public.dispatches active
                     WHERE active.unit_id = $1
                       AND active.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
                 ) THEN 'Deployed'
                 WHEN availability_status = 'Deployed' THEN 'Available'
                 ELSE availability_status
             END
             WHERE unit_id = $1`,
            [previous.unit_id]
        );

        const nextDispatch = await client.query(
            `INSERT INTO public.dispatches (report_id, sos_alert_id, unit_id, dispatcher_id, dispatch_status, notes)
             VALUES (NULL, $1, $2, $3, 'Assigned', $4)
             RETURNING dispatch_id`,
            [alertId, unitId, dispatcherId, `Reassigned from unit ${previous.unit_id}. Reason: ${note}`]
        );
        await client.query(
            `INSERT INTO public.dispatch_status_history
                (dispatch_id, changed_by, previous_status, new_status, notes)
             VALUES ($1, $2, NULL, 'Assigned', $3)`,
            [nextDispatch.rows[0].dispatch_id, dispatcherId, `Reassigned response unit. Reason: ${note}`]
        );
        await client.query(
            `UPDATE public.response_units SET availability_status = 'Deployed' WHERE unit_id = $1`,
            [unitId]
        );
        await client.query(
            `UPDATE public.sos_alerts SET alert_status = CASE WHEN alert_status = 'Acknowledged' THEN 'Assigned' ELSE alert_status END WHERE alert_id = $1`,
            [alertId]
        );
        await client.query(
            `INSERT INTO public.notifications (user_id, report_id, message, channel)
             SELECT sp.user_id, NULL, $2, 'In-App'
             FROM public.staff_profiles sp
             JOIN public.users u ON u.user_id = sp.user_id
             WHERE sp.unit_id = $1 AND u.role_id = 2 AND u.account_status = 'Active'`,
            [previous.unit_id, `Your response to SOS ${alert.rows[0].reference_number} was reassigned. Reason: ${note}`]
        );
        await client.query(
            `INSERT INTO public.notifications (user_id, report_id, message, channel)
             SELECT sp.user_id, NULL, $2, 'In-App'
             FROM public.staff_profiles sp
             JOIN public.users u ON u.user_id = sp.user_id
             WHERE sp.unit_id = $1 AND u.role_id = 2 AND u.account_status = 'Active'`,
            [unitId, `New SOS assignment ${alert.rows[0].reference_number}. Please acknowledge the response.`]
        );

        await client.query('COMMIT');
        return { success: true, dispatchId: nextDispatch.rows[0].dispatch_id };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

/* ============================== CLOSE COMPLETED SOS ALERT ============================== */

async function closeSOSAlert(alertId, dispatcherId) {
    const result = await pool.query(
        `UPDATE public.sos_alerts a
         SET alert_status = 'Closed', closed_by = $2, closed_at = CURRENT_TIMESTAMP
         WHERE a.alert_id = $1
           AND a.alert_status = 'Completed'
           AND NOT EXISTS (
               SELECT 1 FROM public.dispatches d
               WHERE d.sos_alert_id = a.alert_id
                 AND d.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
           )
         RETURNING a.alert_id`,
        [alertId, dispatcherId]
    );
    if (result.rowCount) {
        await pool.query(`INSERT INTO public.sos_status_history(alert_id, changed_by, previous_status, new_status, notes) VALUES ($1, $2, 'Completed', 'Closed', 'Dispatcher closed the completed SOS record.')`, [alertId, dispatcherId]);
        return { success: true };
    }
    const existing = await pool.query('SELECT alert_status FROM public.sos_alerts WHERE alert_id = $1', [alertId]);
    return existing.rowCount
        ? { success: false, reason: 'not_ready' }
        : { success: false, reason: 'not_found' };
}

/* ============================== DISPATCHER SOS CATEGORY RECLASSIFICATION ============================== */

async function updateSOSCategory(alertId, dispatcherId, categoryId, description, reason) {
    const category = await validateSOSCategory(categoryId, description);
    const note = typeof reason === 'string' ? reason.trim().slice(0, 1000) : '';
    if (!category.valid || note.length < 5) return { success: false, reason: category.reason || 'invalid_input' };
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const current = await client.query(`SELECT alert_id, category_id, category_description FROM public.sos_alerts WHERE alert_id = $1 AND alert_status NOT IN ('Completed','Closed') FOR UPDATE`, [alertId]);
        if (!current.rowCount) { await client.query('ROLLBACK'); return { success: false, reason: 'not_found_or_closed' }; }
        await client.query(`UPDATE public.sos_alerts SET category_id = $1, category_description = $2 WHERE alert_id = $3`, [category.categoryId, category.description, alertId]);
        await client.query(
            `INSERT INTO public.sos_category_history(alert_id, changed_by, previous_category_id, new_category_id, previous_description, new_description, reason)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [alertId, dispatcherId, current.rows[0].category_id, category.categoryId, current.rows[0].category_description, category.description, note]
        );
        await client.query('COMMIT'); return { success: true };
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
}

/* ============================== CALLER CONFIRMATION AND EXCEPTIONAL CLOSURE ============================== */

async function confirmSOSAssistance({ alertId, residentId = null, referenceNumber = null, guestAccessToken = null, assistanceReceived, reason = '' }) {
    if (!Number.isInteger(Number(alertId)) || Number(alertId) <= 0 || typeof assistanceReceived !== 'boolean') {
        return { success: false, reason: 'invalid_input' };
    }
    const note = typeof reason === 'string' ? reason.trim().slice(0, 1000) : '';
    if (!assistanceReceived && !note) return { success: false, reason: 'reason_required' };
    const guest = residentId === null;
    if (guest && (typeof referenceNumber !== 'string' || !/^EMRS-SOS-[0-9]{8}-[A-F0-9]{8}$/.test(referenceNumber) || typeof guestAccessToken !== 'string' || guestAccessToken.length < 32 || guestAccessToken.length > 128)) {
        return { success: false, reason: 'invalid_access' };
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const alertResult = guest
            ? await client.query(`SELECT alert_id, alert_status, resident_id FROM public.sos_alerts WHERE alert_id = $1 AND reference_number = $2 AND guest_access_token_hash = $3 AND resident_id IS NULL FOR UPDATE`, [alertId, referenceNumber, hashGuestAccessToken(guestAccessToken)])
            : await client.query(`SELECT alert_id, alert_status, resident_id FROM public.sos_alerts WHERE alert_id = $1 AND resident_id = $2 FOR UPDATE`, [alertId, residentId]);
        if (!alertResult.rowCount) { await client.query('ROLLBACK'); return { success: false, reason: 'not_found' }; }
        const alert = alertResult.rows[0];
        if (alert.alert_status !== 'Awaiting Confirmation') { await client.query('ROLLBACK'); return { success: false, reason: 'not_awaiting_confirmation' }; }

        await client.query(
            `INSERT INTO public.sos_resident_confirmations(alert_id, confirmed_by, confirmation_type, assistance_received, reason)
             VALUES ($1, $2, $3, $4, $5)`,
            [alertId, residentId, guest ? 'Guest' : 'Resident', assistanceReceived, note || null]
        );

        if (assistanceReceived) {
            const activeDispatches = await client.query(
                `SELECT dispatch_id, unit_id FROM public.dispatches
                 WHERE sos_alert_id = $1 AND dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond') FOR UPDATE`, [alertId]
            );
            for (const dispatch of activeDispatches.rows) {
                await client.query(
                    `UPDATE public.dispatches SET dispatch_status = 'Completed', completed_at = COALESCE(completed_at, NOW()) WHERE dispatch_id = $1`, [dispatch.dispatch_id]
                );
                await client.query(
                    `INSERT INTO public.dispatch_status_history(dispatch_id, changed_by, previous_status, new_status, notes)
                     VALUES ($1, $2, $3, 'Completed', 'Guest/Resident confirmed assistance was received.')`,
                    [dispatch.dispatch_id, residentId, 'Awaiting Confirmation']
                );
                await client.query(
                    `UPDATE public.dispatch_responders SET assignment_status = 'Completed', completed_at = COALESCE(completed_at, NOW())
                     WHERE dispatch_id = $1 AND assignment_status NOT IN ('Completed', 'Unable to Respond')`, [dispatch.dispatch_id]
                );
                await client.query(
                    `UPDATE public.responder_profiles rp SET availability_status = 'Available', updated_at = NOW()
                     WHERE EXISTS (SELECT 1 FROM public.dispatch_responders dr WHERE dr.dispatch_id = $1 AND dr.responder_user_id = rp.user_id)
                       AND NOT EXISTS (SELECT 1 FROM public.dispatch_responders active JOIN public.dispatches d ON d.dispatch_id = active.dispatch_id
                         WHERE active.responder_user_id = rp.user_id AND active.assignment_status NOT IN ('Completed', 'Unable to Respond')
                           AND d.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond'))`, [dispatch.dispatch_id]
                );
                await client.query(
                    `UPDATE public.response_units ru SET availability_status = CASE
                        WHEN EXISTS (SELECT 1 FROM public.dispatches d WHERE d.unit_id = ru.unit_id AND d.dispatch_status NOT IN ('Completed','Cancelled','Unable to Respond')) THEN 'Deployed'
                        WHEN ru.availability_status = 'Deployed' THEN 'Available' ELSE ru.availability_status END
                     WHERE ru.unit_id = $1`, [dispatch.unit_id]
                );
            }
            await client.query(`UPDATE public.sos_alerts SET alert_status = 'Completed' WHERE alert_id = $1`, [alertId]);
            await client.query(
                `INSERT INTO public.sos_status_history(alert_id, changed_by, previous_status, new_status, notes)
                 VALUES ($1, $2, 'Awaiting Confirmation', 'Completed', 'Guest/Resident confirmed assistance was received.')`, [alertId, residentId]
            );
            await client.query(
                `UPDATE public.dispatches SET completion_requested_at = COALESCE(completion_requested_at, NOW())
                 WHERE sos_alert_id = $1 AND completion_requested_at IS NULL`, [alertId]
            );
            await client.query(
                `INSERT INTO public.notifications(user_id, report_id, message, channel)
                 SELECT DISTINCT sp.user_id, NULL, $2, 'In-App' FROM public.dispatches d
                 JOIN public.staff_profiles sp ON sp.unit_id = d.unit_id
                 WHERE d.sos_alert_id = $1`, [alertId, `SOS ${referenceNumber || alertId}: Guest/Resident confirmed that assistance was received. Response completed.`]
            );
            await client.query(
                `INSERT INTO public.notifications(user_id, report_id, message, channel)
                 SELECT DISTINCT dispatcher_id, NULL, $2, 'In-App' FROM public.dispatches
                 WHERE sos_alert_id = $1 AND dispatcher_id IS NOT NULL`,
                [alertId, `SOS ${referenceNumber || alertId}: Guest/Resident confirmed assistance was received. The incident is completed.`]
            );
            await client.query('COMMIT');
            return { success: true, alertStatus: 'Completed' };
        }

        await client.query(
            `INSERT INTO public.dispatch_status_history(dispatch_id, changed_by, previous_status, new_status, notes)
             SELECT dispatch_id, $2, 'Awaiting Confirmation', 'On Scene', $3 FROM public.dispatches
             WHERE sos_alert_id = $1 AND dispatch_status = 'Awaiting Confirmation'`, [alertId, residentId, `Caller reports assistance is still needed: ${note}`]
        );
        await client.query(
            `UPDATE public.dispatches SET dispatch_status = 'On Scene'
             WHERE sos_alert_id = $1 AND dispatch_status = 'Awaiting Confirmation'`, [alertId]
        );
        await client.query(`UPDATE public.sos_alerts SET alert_status = 'On Scene' WHERE alert_id = $1`, [alertId]);
        await client.query(
            `INSERT INTO public.sos_status_history(alert_id, changed_by, previous_status, new_status, notes)
             VALUES ($1, $2, 'Awaiting Confirmation', 'On Scene', $3)`, [alertId, residentId, `Caller reports assistance is still needed: ${note}`]
        );
        await client.query(
            `INSERT INTO public.notifications(user_id, report_id, message, channel)
             SELECT DISTINCT sp.user_id, NULL, $2, 'In-App' FROM public.dispatches d
             JOIN public.staff_profiles sp ON sp.unit_id = d.unit_id WHERE d.sos_alert_id = $1`,
            [alertId, `SOS ${referenceNumber || alertId}: The caller reports that assistance is still needed. Reason: ${note}`]
        );
        await client.query(
            `INSERT INTO public.notifications(user_id, report_id, message, channel)
             SELECT DISTINCT dispatcher_id, NULL, $2, 'In-App' FROM public.dispatches
             WHERE sos_alert_id = $1 AND dispatcher_id IS NOT NULL`,
            [alertId, `SOS ${referenceNumber || alertId}: The caller still needs assistance. Reason: ${note}`]
        );
        await client.query('COMMIT');
        return { success: true, alertStatus: 'On Scene', assistanceStillNeeded: true };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally { client.release(); }
}

/* ============================== DISPATCHER-AUTHORIZED EXCEPTIONAL CLOSURE ============================== */

async function closeSOSAlertException(alertId, dispatcherId, reason) {
    const note = typeof reason === 'string' ? reason.trim().slice(0, 1000) : '';
    if (note.length < 10) return { success: false, reason: 'reason_required' };

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const alert = await client.query(
            `SELECT alert_id, alert_status
             FROM public.sos_alerts
             WHERE alert_id = $1
             FOR UPDATE`,
            [alertId]
        );

        if (!alert.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'not_found' };
        }

        if (!['Awaiting Confirmation', 'On Scene'].includes(alert.rows[0].alert_status)) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'not_ready' };
        }

        // Record dispatcher-authorized exceptional closure.
        // This is NOT a Guest or Resident confirmation.
        await client.query(
            `INSERT INTO public.sos_resident_confirmations
                (alert_id, confirmed_by, confirmation_type, assistance_received, reason)
             VALUES ($1, $2, 'Authorized Exception', FALSE, $3)`,
            [
                alertId,
                dispatcherId,
                `Authorized exceptional closure; not a Guest/Resident confirmation. ${note}`
            ]
        );

        // Record dispatch completion history.
        await client.query(
            `INSERT INTO public.dispatch_status_history
                (dispatch_id, changed_by, previous_status, new_status, notes)
             SELECT
                dispatch_id,
                $2,
                dispatch_status,
                'Completed',
                'Authorized exceptional closure; not a Guest/Resident confirmation.'
             FROM public.dispatches
             WHERE sos_alert_id = $1
               AND dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')`,
            [alertId, dispatcherId]
        );

        // Complete active dispatches.
        await client.query(
            `UPDATE public.dispatches
             SET dispatch_status = 'Completed',
                 completed_at = COALESCE(completed_at, NOW())
             WHERE sos_alert_id = $1
               AND dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')`,
            [alertId]
        );

        // Complete responder assignments.
        await client.query(
            `UPDATE public.dispatch_responders
             SET assignment_status = 'Completed',
                 completed_at = COALESCE(completed_at, NOW())
             WHERE sos_alert_id = $1
               AND assignment_status NOT IN ('Completed', 'Unable to Respond')`,
            [alertId]
        );

        // Release responders who have no other active assignments.
        await client.query(
            `UPDATE public.responder_profiles rp
             SET availability_status = 'Available',
                 updated_at = NOW()
             WHERE EXISTS (
                 SELECT 1
                 FROM public.dispatch_responders dr
                 WHERE dr.sos_alert_id = $1
                   AND dr.responder_user_id = rp.user_id
             )
             AND NOT EXISTS (
                 SELECT 1
                 FROM public.dispatch_responders dr
                 JOIN public.dispatches d
                   ON d.dispatch_id = dr.dispatch_id
                 WHERE dr.responder_user_id = rp.user_id
                   AND dr.assignment_status NOT IN ('Completed', 'Unable to Respond')
                   AND d.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
             )`,
            [alertId]
        );

        // Release response units only when no other active dispatch remains.
        await client.query(
            `UPDATE public.response_units ru
             SET availability_status = CASE
                 WHEN EXISTS (
                     SELECT 1
                     FROM public.dispatches d
                     WHERE d.unit_id = ru.unit_id
                       AND d.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
                 ) THEN 'Deployed'
                 WHEN ru.availability_status = 'Deployed' THEN 'Available'
                 ELSE ru.availability_status
             END
             WHERE ru.unit_id IN (
                 SELECT unit_id
                 FROM public.dispatches
                 WHERE sos_alert_id = $1
             )`,
            [alertId]
        );

        // Complete the SOS alert.
        await client.query(
            `UPDATE public.sos_alerts
             SET alert_status = 'Completed'
             WHERE alert_id = $1`,
            [alertId]
        );

        // Record SOS status history.
        await client.query(
            `INSERT INTO public.sos_status_history
                (alert_id, changed_by, previous_status, new_status, notes)
             VALUES ($1, $2, $3, 'Completed', $4)`,
            [
                alertId,
                dispatcherId,
                alert.rows[0].alert_status,
                `Authorized exceptional closure; not a Guest/Resident confirmation. ${note}`
            ]
        );

        // Notify assigned unit personnel.
        // Explicit INTEGER cast fixes the PostgreSQL report_id type error.
        await client.query(
            `INSERT INTO public.notifications
                (user_id, report_id, message, channel)
             SELECT DISTINCT
                sp.user_id,
                NULL::INTEGER,
                $2,
                'In-App'
             FROM public.dispatches d
             JOIN public.staff_profiles sp
               ON sp.unit_id = d.unit_id
             WHERE d.sos_alert_id = $1`,
            [
                alertId,
                `SOS ${alertId}: Dispatcher recorded an authorized exceptional closure. This was not caller confirmation. Reason: ${note}`
            ]
        );

        // Notify assigned responders.
        // Explicit INTEGER cast fixes the same PostgreSQL report_id type error.
        await client.query(
            `INSERT INTO public.notifications
                (user_id, report_id, message, channel)
             SELECT DISTINCT
                dr.responder_user_id,
                NULL::INTEGER,
                $2,
                'In-App'
             FROM public.dispatch_responders dr
             WHERE dr.sos_alert_id = $1`,
            [
                alertId,
                `SOS ${alertId}: Dispatcher recorded an authorized exceptional closure. Stop deployment and GPS sharing.`
            ]
        );

        await client.query('COMMIT');

        return {
            success: true,
            confirmationType: 'Authorized Exception'
        };

    } catch (error) {
        await client.query('ROLLBACK');
        throw error;

    } finally {
        client.release();
    }
}

/* ============================== EXPORT SERVICE FUNCTIONS ============================== */

module.exports = {
    createSOSAlert,
    createGuestSOSAlert,
    getGuestSOSStatus,
    getResidentSOSStatus,
    getResidentSOSHistory,
    listSOSAlerts,
    acknowledgeSOSAlert,
    assignSOSResponseUnit,
    updateResidentReporterLocation, updateGuestReporterLocation,
    reassignSOSResponseUnit, closeSOSAlert, confirmSOSAssistance, closeSOSAlertException,
    listSOSCategories, updateSOSCategory
};
