/* ============================== IMPORT DEPENDENCIES ============================== */

const pool = require('../config/db');

/* ============================== PERSONNEL ASSIGNMENTS ============================== */

async function listAssignedIncidents(userId) {
    const [reportAssignments, sosAssignments] = await Promise.all([
        pool.query(
            `SELECT d.dispatch_id, d.dispatch_status, d.assigned_at, d.dispatched_at,
                    d.arrived_at, d.completed_at, d.notes,
                    r.report_id, NULL::integer AS alert_id, FALSE AS is_sos,
                    r.reference_number, r.description, r.severity,
                    r.status AS report_status, r.reported_at,
                    c.category_name, b.barangay_name, l.address, l.landmark,
                    l.latitude, l.longitude, ru.unit_code, ru.unit_type,
                    COALESCE((SELECT json_agg(json_build_object(
                        'dispatch_responder_id', dr.dispatch_responder_id,
                        'user_id', dr.responder_user_id,
                        'display_name', COALESCE(NULLIF(rr.full_name, ''), 'Responder'),
                        'status', dr.assignment_status,
                        'is_lead', dr.is_lead,
                        'latitude', rl.latitude,
                        'longitude', rl.longitude,
                        'location_updated_at', rl.recorded_at
                    ) ORDER BY dr.is_lead DESC, dr.assigned_at ASC)
                    FROM public.dispatch_responders dr
                    LEFT JOIN LATERAL (
                        SELECT full_name FROM public.registration_requests
                        WHERE user_id = dr.responder_user_id
                        ORDER BY submitted_at DESC LIMIT 1
                    ) rr ON TRUE
                    LEFT JOIN LATERAL (
                        SELECT latitude, longitude, recorded_at FROM public.responder_locations
                        WHERE dispatch_responder_id = dr.dispatch_responder_id
                        ORDER BY recorded_at DESC LIMIT 1
                    ) rl ON TRUE
                    WHERE dr.dispatch_id = d.dispatch_id), '[]'::json) AS responders,
                    NULL::varchar AS resident_mobile_number
             FROM public.staff_profiles sp
             JOIN public.dispatches d ON d.unit_id = sp.unit_id
             JOIN public.incident_reports r ON r.report_id = d.report_id
             JOIN public.incident_categories c ON c.category_id = r.category_id
             JOIN public.incident_locations l ON l.report_id = r.report_id
             JOIN public.barangays b ON b.barangay_id = l.barangay_id
             JOIN public.response_units ru ON ru.unit_id = sp.unit_id
             WHERE sp.user_id = $1
               AND d.sos_alert_id IS NULL
               AND d.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
             ORDER BY d.assigned_at DESC`,
            [userId]
        ),
        pool.query(
            `SELECT d.dispatch_id, d.dispatch_status, d.assigned_at, d.dispatched_at,
                    d.arrived_at, d.completed_at, d.notes,
                    -a.alert_id AS report_id, a.alert_id, TRUE AS is_sos,
                    a.reference_number, 'Resident activated the emergency SOS alert.' AS description,
                    'Critical' AS severity, a.alert_status AS report_status, a.created_at AS reported_at,
                    COALESCE(ic.category_name, 'Emergency SOS') AS category_name, a.category_description, COALESCE(a.category_description, 'Emergency SOS report') AS description, b.barangay_name,
                    NULL::text AS address, NULL::text AS landmark,
                    a.latitude, a.longitude, ru.unit_code, ru.unit_type,
                    COALESCE((SELECT json_agg(json_build_object('dispatch_responder_id', dr.dispatch_responder_id, 'user_id', dr.responder_user_id, 'display_name', COALESCE(NULLIF(rr.full_name, ''), 'Responder'), 'status', dr.assignment_status, 'is_lead', dr.is_lead, 'latitude', rl.latitude, 'longitude', rl.longitude, 'location_updated_at', rl.recorded_at) ORDER BY dr.is_lead DESC, dr.assigned_at ASC)
                     FROM public.dispatch_responders dr
                     LEFT JOIN LATERAL (SELECT full_name FROM public.registration_requests WHERE user_id = dr.responder_user_id ORDER BY submitted_at DESC LIMIT 1) rr ON TRUE
                     LEFT JOIN LATERAL (SELECT latitude, longitude, recorded_at FROM public.responder_locations WHERE dispatch_responder_id = dr.dispatch_responder_id ORDER BY recorded_at DESC LIMIT 1) rl ON TRUE
                     WHERE dr.dispatch_id = d.dispatch_id), '[]'::json) AS responders,
                    u.mobile_number AS resident_mobile_number
             FROM public.staff_profiles sp
             JOIN public.dispatches d ON d.unit_id = sp.unit_id
             JOIN public.sos_alerts a ON a.alert_id = d.sos_alert_id
             LEFT JOIN public.users u ON u.user_id = a.resident_id
             LEFT JOIN public.resident_profiles rp ON rp.user_id = a.resident_id
             LEFT JOIN public.incident_categories ic ON ic.category_id = a.category_id
             LEFT JOIN public.barangays b ON b.barangay_id = rp.barangay_id
             JOIN public.response_units ru ON ru.unit_id = sp.unit_id
             WHERE sp.user_id = $1
               AND d.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
             ORDER BY d.assigned_at DESC`,
            [userId]
        )
    ]);
    return [...reportAssignments.rows, ...sosAssignments.rows]
        .sort((a, b) => new Date(b.assigned_at) - new Date(a.assigned_at));
}

/* ============================== UPDATE ASSIGNMENT PROGRESS ============================== */

async function updateAssignmentProgress(userId, dispatchId, status, notes) {
    const allowedStatuses = ['Acknowledged', 'En Route', 'On Scene', 'Completed', 'Unable to Respond'];
    if (!allowedStatuses.includes(status)) return { success: false, reason: 'invalid_status' };

    const note = typeof notes === 'string' ? notes.trim().slice(0, 1000) : '';
    if (status === 'Unable to Respond' && !note) {
        return { success: false, reason: 'reason_required' };
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const assignment = await client.query(
            `SELECT d.dispatch_id, d.report_id, d.sos_alert_id, d.unit_id,
                    d.dispatch_status, d.notes, d.dispatcher_id
             FROM public.dispatches d
             JOIN public.staff_profiles sp ON sp.unit_id = d.unit_id
             WHERE d.dispatch_id = $1 AND sp.user_id = $2
             FOR UPDATE OF d`,
            [dispatchId, userId]
        );
        if (!assignment.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'not_found' };
        }

        const current = assignment.rows[0];
        const requestedStatus = status;
        /* SOS field completion is controlled by the designated lead Responder, not Personnel or caller confirmation. */
        if (status === 'Completed' && current.sos_alert_id) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'responder_completion_required' };
        }
        const allowedNext = {
            Assigned: ['Acknowledged', 'Unable to Respond'],
            Acknowledged: ['En Route', 'Unable to Respond'],
            'En Route': ['On Scene'],
            'On Scene': ['Completed']
        };
        if (!(allowedNext[current.dispatch_status] || []).includes(status)) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'invalid_transition' };
        }

        const timestampColumn = {
            'En Route': 'dispatched_at',
            'On Scene': 'arrived_at',
            Completed: 'completed_at',
            'Awaiting Confirmation': 'completion_requested_at'
        }[status];

        await client.query(
            `UPDATE public.dispatches
             SET dispatch_status = $1,
                 ${timestampColumn ? `${timestampColumn} = COALESCE(${timestampColumn}, NOW()),` : ''}
                 notes = CASE WHEN $2::text IS NULL OR $2::text = '' THEN notes
                              WHEN notes IS NULL OR notes = '' THEN $2
                              ELSE notes || E'\\n' || $2 END
             WHERE dispatch_id = $3`,
            [status, note || null, dispatchId]
        );

        await client.query(
            `INSERT INTO public.dispatch_status_history
                (dispatch_id, changed_by, previous_status, new_status, notes)
             VALUES ($1, $2, $3, $4, $5)`,
            [dispatchId, userId, current.dispatch_status, status, note || null]
        );

        if (status === 'Unable to Respond' || status === 'Completed') {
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
                [current.unit_id]
            );
        }
        if (status === 'Unable to Respond' && current.sos_alert_id) {
            await client.query(
                `UPDATE public.dispatch_responders SET assignment_status = 'Unable to Respond', completed_at = NOW()
                 WHERE dispatch_id = $1 AND assignment_status NOT IN ('Completed', 'Unable to Respond')`, [dispatchId]
            );
            await client.query(
                `UPDATE public.responder_profiles rp SET availability_status = 'Available', updated_at = NOW()
                 WHERE EXISTS (SELECT 1 FROM public.dispatch_responders dr WHERE dr.dispatch_id = $1 AND dr.responder_user_id = rp.user_id)
                   AND NOT EXISTS (SELECT 1 FROM public.dispatch_responders dr JOIN public.dispatches d ON d.dispatch_id = dr.dispatch_id
                     WHERE dr.responder_user_id = rp.user_id AND dr.assignment_status NOT IN ('Completed', 'Unable to Respond')
                       AND d.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond'))`, [dispatchId]
            );
        }

        if (current.dispatcher_id) {
            await client.query(
                `INSERT INTO public.notifications (user_id, report_id, message, channel)
                 VALUES ($1, $2, $3, 'In-App')`,
                [current.dispatcher_id, current.report_id,
                    `Response unit ${current.unit_id} updated dispatch ${dispatchId} to ${status}.${status === 'Unable to Respond' ? ` Reason: ${note}` : ''}`]
            );
        }

        if (current.sos_alert_id) {
            const aggregate = await client.query(
                `SELECT CASE
                    WHEN BOOL_OR(dispatch_status = 'On Scene') THEN 'On Scene'
                    WHEN BOOL_OR(dispatch_status = 'En Route') THEN 'En Route'
                    WHEN BOOL_OR(dispatch_status IN ('Assigned', 'Acknowledged')) THEN 'Assigned'
                    WHEN BOOL_OR(dispatch_status = 'Awaiting Confirmation') THEN 'Awaiting Confirmation'
                    ELSE 'Acknowledged'
                 END AS next_status
                 FROM public.dispatches WHERE sos_alert_id = $1`, [current.sos_alert_id]
            );
            const nextAlertStatus = aggregate.rows[0]?.next_status;
            if (nextAlertStatus) {
                const prior = await client.query(`SELECT alert_status FROM public.sos_alerts WHERE alert_id = $1 FOR UPDATE`, [current.sos_alert_id]);
                const previousAlertStatus = prior.rows[0]?.alert_status;
                const updated = await client.query(`UPDATE public.sos_alerts SET alert_status = $1 WHERE alert_id = $2 AND alert_status <> $1 RETURNING alert_status`, [nextAlertStatus, current.sos_alert_id]);
                if (updated.rowCount) {
                    await client.query(
                        `INSERT INTO public.sos_status_history(alert_id, changed_by, previous_status, new_status, notes)
                         VALUES ($1, $2, $3, $4, $5)`,
                        [current.sos_alert_id, userId, previousAlertStatus, nextAlertStatus,
                            status === 'Awaiting Confirmation' ? 'Personnel requested completion; awaiting Guest/Resident confirmation.' : `Combined response progress updated to ${nextAlertStatus}.`]
                    );
                }
            }
        }

        if (current.report_id) {
            const report = await client.query(
                'SELECT status FROM public.incident_reports WHERE report_id = $1 FOR UPDATE',
                [current.report_id]
            );
            let nextReportStatus = status === 'En Route'
                ? (report.rows[0]?.status === 'On Scene' ? 'On Scene' : 'Responding')
                : status === 'On Scene' ? 'On Scene' : report.rows[0]?.status;

            if (status === 'Completed') {
                const remaining = await client.query(
                    `SELECT 1 FROM public.dispatches
                     WHERE report_id = $1
                       AND dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
                     LIMIT 1`,
                    [current.report_id]
                );
                nextReportStatus = remaining.rowCount ? report.rows[0].status : 'Resolved';
            }
            if (report.rowCount && nextReportStatus && report.rows[0].status !== nextReportStatus) {
                await client.query(
                    'UPDATE public.incident_reports SET status = $1 WHERE report_id = $2',
                    [nextReportStatus, current.report_id]
                );
                await client.query(
                    `INSERT INTO public.incident_status_history
                        (report_id, changed_by, previous_status, new_status, remarks)
                     VALUES ($1, $2, $3, $4, $5)`,
                    [current.report_id, userId, report.rows[0].status, nextReportStatus,
                        `Assigned response unit updated progress to ${status}.`]
                );
            }
        }

        await client.query('COMMIT');
        return { success: true, status, requestedStatus };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

/* ============================== RESPONSE UNIT GPS SHARING ============================== */

async function recordResponseUnitLocation(userId, dispatchId, input = {}) {
    const latitude = Number(input.latitude);
    const longitude = Number(input.longitude);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
        !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
        return { success: false, reason: 'invalid_location' };
    }

    const result = await pool.query(
        `INSERT INTO public.response_unit_locations
            (unit_id, dispatch_id, recorded_by, latitude, longitude)
         SELECT d.unit_id, d.dispatch_id, $1, $3, $4
         FROM public.dispatches d
         JOIN public.staff_profiles sp ON sp.unit_id = d.unit_id
         WHERE d.dispatch_id = $2
           AND sp.user_id = $1
           AND d.dispatch_status IN ('Acknowledged', 'En Route', 'On Scene', 'Awaiting Confirmation')
           AND NOT EXISTS (
               SELECT 1 FROM public.response_unit_locations recent
               WHERE recent.dispatch_id = d.dispatch_id
                 AND recent.recorded_at > CURRENT_TIMESTAMP - INTERVAL '5 seconds'
           )
         RETURNING location_id, recorded_at`,
        [userId, dispatchId, latitude, longitude]
    );
    if (!result.rowCount) {
        const active = await pool.query(
            `SELECT 1
             FROM public.dispatches d
             JOIN public.staff_profiles sp ON sp.unit_id = d.unit_id
             WHERE d.dispatch_id = $1 AND sp.user_id = $2
               AND d.dispatch_status IN ('Acknowledged', 'En Route', 'On Scene', 'Awaiting Confirmation')
             LIMIT 1`,
            [dispatchId, userId]
        );
        return { success: false, reason: active.rowCount ? 'rate_limited' : 'not_found_or_inactive' };
    }
    return { success: true, location: result.rows[0] };
}



/* ============================== PERSONNEL OVERVIEW ============================== */

async function getPersonnelOverview(userId) {
    const result = await pool.query(
        `SELECT u.user_id, u.mobile_number, sp.staff_type, sp.shift, sp.unit_id,
                ru.unit_code, ru.unit_type, ru.availability_status, ru.is_active,
                (SELECT COUNT(*)::integer FROM public.dispatches d
                 WHERE d.unit_id = sp.unit_id
                   AND d.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')) AS active_assignments,
                (SELECT COUNT(*)::integer FROM public.dispatches d
                 WHERE d.unit_id = sp.unit_id AND d.dispatch_status = 'Completed') AS completed_responses,
                COALESCE(staff.full_name, 'Personnel #' || u.user_id) AS full_name
         FROM public.users u
         JOIN public.staff_profiles sp ON sp.user_id = u.user_id
         LEFT JOIN public.response_units ru ON ru.unit_id = sp.unit_id
         LEFT JOIN LATERAL (
             SELECT rr.full_name FROM public.registration_requests rr
             WHERE rr.user_id = u.user_id ORDER BY rr.submitted_at DESC LIMIT 1
         ) staff ON TRUE
         WHERE u.user_id = $1 AND u.role_id = 2 AND u.account_status = 'Active'`,
        [userId]
    );
    return result.rows[0] || null;
}

/* ============================== COMPLETED RESPONSE HISTORY ============================== */

async function listCompletedIncidents(userId, limit = 50) {
    const result = await pool.query(
        `SELECT d.dispatch_id, d.dispatch_status, d.assigned_at, d.dispatched_at,
                d.arrived_at, d.completed_at, d.notes,
                r.report_id, NULL::integer AS alert_id, FALSE AS is_sos,
                r.reference_number, r.description, r.severity, r.status AS report_status,
                r.reported_at, c.category_name, b.barangay_name, l.address, l.landmark,
                l.latitude, l.longitude, ru.unit_code, ru.unit_type
         FROM public.staff_profiles sp
         JOIN public.dispatches d ON d.unit_id = sp.unit_id
         JOIN public.incident_reports r ON r.report_id = d.report_id
         JOIN public.incident_categories c ON c.category_id = r.category_id
         JOIN public.incident_locations l ON l.report_id = r.report_id
         JOIN public.barangays b ON b.barangay_id = l.barangay_id
         JOIN public.response_units ru ON ru.unit_id = sp.unit_id
         WHERE sp.user_id = $1 AND d.dispatch_status = 'Completed'
         UNION ALL
         SELECT d.dispatch_id, d.dispatch_status, d.assigned_at, d.dispatched_at,
                d.arrived_at, d.completed_at, d.notes,
                -a.alert_id AS report_id, a.alert_id, TRUE AS is_sos,
                a.reference_number, 'Emergency SOS response completed.' AS description,
                'Critical' AS severity, a.alert_status AS report_status,
                a.created_at AS reported_at, 'Emergency SOS' AS category_name,
                b.barangay_name, NULL::text AS address, NULL::text AS landmark,
                a.latitude, a.longitude, ru.unit_code, ru.unit_type
         FROM public.staff_profiles sp
         JOIN public.dispatches d ON d.unit_id = sp.unit_id
         JOIN public.sos_alerts a ON a.alert_id = d.sos_alert_id
         LEFT JOIN public.resident_profiles rp ON rp.user_id = a.resident_id
         LEFT JOIN public.barangays b ON b.barangay_id = rp.barangay_id
         JOIN public.response_units ru ON ru.unit_id = sp.unit_id
         WHERE sp.user_id = $1 AND d.dispatch_status = 'Completed'
         ORDER BY completed_at DESC NULLS LAST
         LIMIT $2`,
        [userId, Math.min(Math.max(Number(limit) || 50, 1), 100)]
    );
    return result.rows;
}

/* ============================== PERSONNEL FIELD REPORTS ============================== */

const FIELD_REPORT_TYPES = ['Operational Update', 'Delay', 'Obstacle', 'Arrival', 'Completion'];

async function createFieldReport(userId, dispatchId, reportType, reportText) {
    const text = typeof reportText === 'string' ? reportText.trim() : '';
    if (!FIELD_REPORT_TYPES.includes(reportType) || !text || text.length > 2000) {
        return { success: false, reason: 'invalid_input' };
    }
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const result = await client.query(
            `INSERT INTO public.dispatch_field_reports (dispatch_id, user_id, report_type, report_text)
             SELECT d.dispatch_id, $2, $3, $4
             FROM public.dispatches d
             JOIN public.staff_profiles sp ON sp.unit_id = d.unit_id
             WHERE d.dispatch_id = $1 AND sp.user_id = $2
               AND d.dispatch_status NOT IN ('Cancelled', 'Unable to Respond')
             RETURNING field_report_id, dispatch_id, report_type, report_text, created_at`,
            [dispatchId, userId, reportType, text]
        );
        if (!result.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'not_found' };
        }

        await client.query(
            `INSERT INTO public.notifications (user_id, report_id, message, channel)
             SELECT d.dispatcher_id, d.report_id, $2, 'In-App'
             FROM public.dispatches d WHERE d.dispatch_id = $1`,
            [dispatchId, `Personnel submitted a ${reportType.toLowerCase()} for dispatch ${dispatchId}: ${text.slice(0, 180)}`]
        );
        await client.query(
            `INSERT INTO public.notifications (user_id, report_id, message, channel)
             SELECT dr.responder_user_id, NULL, $2, 'In-App'
             FROM public.dispatch_responders dr
             WHERE dr.dispatch_id = $1 AND dr.assignment_status NOT IN ('Completed', 'Unable to Respond')`,
            [dispatchId, `Personnel shared a ${reportType.toLowerCase()} for your deployment: ${text.slice(0, 180)}`]
        );
        await client.query('COMMIT');
        return { success: true, fieldReport: result.rows[0] };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

async function listFieldReports(userId, dispatchId) {
    const result = await pool.query(
        `SELECT fr.field_report_id, fr.dispatch_id, fr.report_type, fr.report_text, fr.created_at,
                fr.user_id
         FROM public.dispatch_field_reports fr
         JOIN public.dispatches d ON d.dispatch_id = fr.dispatch_id
         JOIN public.staff_profiles sp ON sp.unit_id = d.unit_id
         WHERE fr.dispatch_id = $1 AND sp.user_id = $2
         ORDER BY fr.created_at DESC`,
        [dispatchId, userId]
    );
    return result.rows;
}

/* ============================== RESPONDER INSTRUCTIONS ============================== */

async function sendResponderInstruction(userId, dispatchId, dispatchResponderId, instructionText) {
    const text = typeof instructionText === 'string' ? instructionText.trim() : '';
    if (!text || text.length > 2000) return { success: false, reason: 'invalid_input' };

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const assignment = await client.query(
            `SELECT d.dispatch_id, dr.dispatch_responder_id, dr.responder_user_id
             FROM public.dispatches d
             JOIN public.staff_profiles sp ON sp.unit_id = d.unit_id AND sp.user_id = $1
             JOIN public.dispatch_responders dr ON dr.dispatch_id = d.dispatch_id
             JOIN public.users responder ON responder.user_id = dr.responder_user_id
             WHERE d.dispatch_id = $2
               AND dr.dispatch_responder_id = $3
               AND responder.role_id = 5
               AND responder.account_status = 'Active'
               AND dr.assignment_status NOT IN ('Completed', 'Unable to Respond')
               AND d.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
             FOR UPDATE OF d, dr`,
            [userId, dispatchId, dispatchResponderId]
        );
        if (!assignment.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'not_found_or_inactive' };
        }

        const inserted = await client.query(
            `INSERT INTO public.dispatch_responder_instructions
                (dispatch_id, dispatch_responder_id, sender_user_id, instruction_text)
             VALUES ($1, $2, $3, $4)
             RETURNING instruction_id, dispatch_id, dispatch_responder_id, instruction_text, is_read, created_at`,
            [dispatchId, dispatchResponderId, userId, text]
        );

        await client.query(
            `INSERT INTO public.notifications (user_id, report_id, message, channel)
             VALUES ($1, NULL, $2, 'In-App')`,
            [assignment.rows[0].responder_user_id, `New instruction from Personnel for dispatch ${dispatchId}: ${text.slice(0, 180)}`]
        );

        await client.query('COMMIT');
        return { success: true, instruction: inserted.rows[0] };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

/* ============================== PERSONNEL NOTIFICATIONS ============================== */

async function listPersonnelNotifications(userId) {
    const result = await pool.query(
        `SELECT notification_id, report_id, message, channel, is_read, created_at
         FROM public.notifications
         WHERE user_id = $1
         ORDER BY created_at DESC LIMIT 50`,
        [userId]
    );
    return result.rows;
}

async function markPersonnelNotificationRead(userId, notificationId) {
    const result = await pool.query(
        `UPDATE public.notifications
         SET is_read = TRUE, read_at = CURRENT_TIMESTAMP
         WHERE notification_id = $1 AND user_id = $2
         RETURNING notification_id`,
        [notificationId, userId]
    );
    return result.rowCount > 0;
}

module.exports = {
    listAssignedIncidents,
    updateAssignmentProgress,
    recordResponseUnitLocation, getPersonnelOverview, listCompletedIncidents,
    createFieldReport, listFieldReports, sendResponderInstruction, listPersonnelNotifications, markPersonnelNotificationRead
};
