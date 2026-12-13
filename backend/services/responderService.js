
/* ============================== RESPONDER WORKSPACE SERVICES ============================== */

const pool = require('../config/db');

async function listAssignments(userId) {
    const result = await pool.query(
        `SELECT dr.dispatch_responder_id, dr.dispatch_id, dr.assignment_status,
                dr.is_lead, dr.assigned_at, dr.acknowledged_at, dr.en_route_at,
                dr.arrived_at, rp.organization_name, rp.qualifications, d.dispatch_status AS unit_dispatch_status,
                d.sos_alert_id, d.report_id, d.unit_id, ru.unit_code, ru.unit_type,
                COALESCE(a.reference_number, r.reference_number) AS reference_number,
                COALESCE(ic.category_name, c.category_name) AS emergency_type, a.category_description,
                COALESCE(a.alert_status, r.status) AS alert_status,
                COALESCE(a.latitude, il.latitude) AS latitude, COALESCE(a.longitude, il.longitude) AS longitude,
                il.address AS incident_address,
                COALESCE(a.created_at, r.reported_at) AS incident_created_at,
                COALESCE(NULLIF(rr.full_name, ''), 'Guest / Resident') AS reporter_name,
                latest.latitude AS last_latitude, latest.longitude AS last_longitude,
                latest.recorded_at AS location_updated_at
         FROM public.dispatch_responders dr
         JOIN public.responder_profiles rp ON rp.user_id = dr.responder_user_id
         JOIN public.dispatches d ON d.dispatch_id = dr.dispatch_id
         JOIN public.response_units ru ON ru.unit_id = d.unit_id
         LEFT JOIN public.sos_alerts a ON a.alert_id = d.sos_alert_id
         LEFT JOIN public.incident_reports r ON r.report_id = d.report_id
         LEFT JOIN public.incident_categories ic ON ic.category_id = a.category_id
         LEFT JOIN public.incident_categories c ON c.category_id = r.category_id
         LEFT JOIN public.incident_locations il ON il.report_id = r.report_id
         LEFT JOIN LATERAL (
             SELECT full_name FROM public.registration_requests
             WHERE user_id = COALESCE(a.resident_id, r.reporter_id)
             ORDER BY submitted_at DESC LIMIT 1
         ) rr ON TRUE
         LEFT JOIN LATERAL (
             SELECT latitude, longitude, recorded_at
             FROM public.responder_locations
             WHERE dispatch_responder_id = dr.dispatch_responder_id
             ORDER BY recorded_at DESC LIMIT 1
         ) latest ON TRUE
         WHERE dr.responder_user_id = $1
           AND dr.assignment_status NOT IN ('Completed', 'Unable to Respond')
         ORDER BY dr.assigned_at DESC`,
        [userId]
    );

    return result.rows;
}

/* ============================== RESPONDER COMPLETED RESPONSE HISTORY ============================== */

async function listResponderHistory(userId, limit = 50) {
    const result = await pool.query(
        `SELECT dr.dispatch_responder_id, dr.dispatch_id, dr.assignment_status,
                dr.is_lead, dr.assigned_at, dr.completed_at, dr.notes AS responder_notes,
                d.dispatch_status, d.completed_at AS dispatch_completed_at,
                d.completion_outcome, ru.unit_code, ru.unit_type,
                COALESCE(a.reference_number, r.reference_number) AS reference_number,
                COALESCE(ic.category_name, c.category_name, 'Emergency') AS emergency_type,
                COALESCE(a.category_description, r.description, 'Emergency response') AS description,
                COALESCE(a.alert_status, r.status) AS emergency_status,
                COALESCE(a.created_at, r.reported_at) AS reported_at,
                COALESCE(a.latitude, il.latitude) AS latitude,
                COALESCE(a.longitude, il.longitude) AS longitude,
                il.address AS incident_address
         FROM public.dispatch_responders dr
         JOIN public.dispatches d ON d.dispatch_id = dr.dispatch_id
         JOIN public.response_units ru ON ru.unit_id = d.unit_id
         LEFT JOIN public.sos_alerts a ON a.alert_id = d.sos_alert_id
         LEFT JOIN public.incident_reports r ON r.report_id = d.report_id
         LEFT JOIN public.incident_categories ic ON ic.category_id = a.category_id
         LEFT JOIN public.incident_categories c ON c.category_id = r.category_id
         LEFT JOIN public.incident_locations il ON il.report_id = r.report_id
         WHERE dr.responder_user_id = $1
           AND dr.assignment_status IN ('Completed', 'Unable to Respond')
         ORDER BY COALESCE(dr.completed_at, d.completed_at, dr.assigned_at) DESC
         LIMIT $2`,
        [userId, Math.min(Math.max(Number(limit) || 50, 1), 100)]
    );
    return result.rows;
}

async function updateAssignment(userId, assignmentId, status, notes = '') {
    const transitions = {
        Assigned: ['Acknowledged', 'Unable to Respond'],
        Acknowledged: ['En Route', 'Unable to Respond'],
        'En Route': ['On Scene'],
        'On Scene': []
    };

    const allowed = ['Acknowledged', 'En Route', 'On Scene', 'Unable to Respond'];

    if (!allowed.includes(status)) {
        return { success: false, reason: 'invalid_status' };
    }

    const note = typeof notes === 'string' ? notes.trim().slice(0, 1000) : '';

    if (status === 'Unable to Respond' && !note) {
        return { success: false, reason: 'reason_required' };
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const current = await client.query(
            `SELECT dr.dispatch_responder_id, dr.dispatch_id, dr.assignment_status,
                    d.unit_id, d.dispatcher_id, d.sos_alert_id, d.report_id
             FROM public.dispatch_responders dr
             JOIN public.dispatches d ON d.dispatch_id = dr.dispatch_id
             WHERE dr.dispatch_responder_id = $1
               AND dr.responder_user_id = $2
             FOR UPDATE OF dr`,
            [assignmentId, userId]
        );

        if (!current.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'not_found' };
        }

        const previous = current.rows[0].assignment_status;

        if (!(transitions[previous] || []).includes(status)) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'invalid_transition' };
        }

        const timestamp = {
            Acknowledged: 'acknowledged_at',
            'En Route': 'en_route_at',
            'On Scene': 'arrived_at',
            'Unable to Respond': 'completed_at'
        }[status];

        await client.query(
            `UPDATE public.dispatch_responders
             SET assignment_status = $1,
                 ${timestamp} = NOW(),
                 notes = CASE
                     WHEN $2 = '' THEN notes
                     ELSE CONCAT_WS(E'\\n', notes, $2)
                 END
             WHERE dispatch_responder_id = $3`,
            [status, note, assignmentId]
        );

        await client.query(
            `INSERT INTO public.dispatch_status_history
                (dispatch_id, changed_by, previous_status, new_status, notes)
             VALUES ($1, $2, $3, $4, $5)`,
            [
                current.rows[0].dispatch_id,
                userId,
                `Responder: ${previous}`,
                `Responder: ${status}`,
                note || null
            ]
        );

        if (status === 'En Route' || status === 'On Scene') {
            /*
             * Use separate, explicitly typed parameters here.
             * This avoids PostgreSQL inferring conflicting types
             * when the same placeholder is used in multiple expressions.
             */
            await client.query(
                `UPDATE public.dispatches
                 SET dispatch_status = $1::varchar(30),
                     dispatched_at = CASE
                         WHEN $2::text = 'En Route'
                         THEN COALESCE(dispatched_at, NOW())
                         ELSE dispatched_at
                     END,
                     arrived_at = CASE
                         WHEN $3::text = 'On Scene'
                         THEN COALESCE(arrived_at, NOW())
                         ELSE arrived_at
                     END
                 WHERE dispatch_id = $4::integer
                   AND dispatch_status NOT IN (
                       'Awaiting Confirmation',
                       'Completed',
                       'Cancelled'
                   )`,
                [
                    status,
                    status,
                    status,
                    current.rows[0].dispatch_id
                ]
            );

            // Synchronize normal incident-report progress without closing the incident.
            // The lead Responder's completion outcome remains a separate operational decision;
            // Dispatcher retains authority to finalize the incident report.
            if (current.rows[0].report_id) {
                const report = await client.query(
                    `SELECT status FROM public.incident_reports
                     WHERE report_id = $1 FOR UPDATE`,
                    [current.rows[0].report_id]
                );
                if (report.rowCount && ['Dispatched', 'Responding', 'On Scene'].includes(report.rows[0].status)) {
                    const aggregate = await client.query(
                        `SELECT CASE
                            WHEN BOOL_OR(dispatch_status = 'On Scene') THEN 'On Scene'
                            WHEN BOOL_OR(dispatch_status = 'En Route') THEN 'Responding'
                            ELSE NULL
                         END AS next_status
                         FROM public.dispatches
                         WHERE report_id = $1`,
                        [current.rows[0].report_id]
                    );
                    const nextReportStatus = aggregate.rows[0]?.next_status;
                    if (nextReportStatus && report.rows[0].status !== nextReportStatus) {
                        await client.query(
                            `UPDATE public.incident_reports SET status = $1 WHERE report_id = $2`,
                            [nextReportStatus, current.rows[0].report_id]
                        );
                        await client.query(
                            `INSERT INTO public.incident_status_history
                                (report_id, changed_by, previous_status, new_status, remarks)
                             VALUES ($1, $2, $3, $4, $5)`,
                            [current.rows[0].report_id, userId, report.rows[0].status, nextReportStatus,
                             `Responder deployment progress synchronized: ${status}.`]
                        );
                    }
                }
            }

            const sos = await client.query(
                `SELECT sos_alert_id
                 FROM public.dispatches
                 WHERE dispatch_id = $1`,
                [current.rows[0].dispatch_id]
            );

            if (sos.rowCount && sos.rows[0].sos_alert_id) {
                const aggregate = await client.query(
                    `SELECT CASE
                        WHEN BOOL_OR(dispatch_status = 'On Scene') THEN 'On Scene'
                        WHEN BOOL_OR(dispatch_status = 'En Route') THEN 'En Route'
                        WHEN BOOL_OR(dispatch_status IN ('Assigned', 'Acknowledged')) THEN 'Assigned'
                        WHEN BOOL_OR(dispatch_status = 'Awaiting Confirmation') THEN 'Awaiting Confirmation'
                        ELSE 'Acknowledged'
                     END AS next_status
                     FROM public.dispatches
                     WHERE sos_alert_id = $1`,
                    [sos.rows[0].sos_alert_id]
                );

                const nextStatus = aggregate.rows[0]?.next_status;

                const prior = await client.query(
                    `SELECT alert_status
                     FROM public.sos_alerts
                     WHERE alert_id = $1
                     FOR UPDATE`,
                    [sos.rows[0].sos_alert_id]
                );

                const previousAlertStatus = prior.rows[0]?.alert_status;

                const rank = {
                    Pending: 0,
                    Acknowledged: 1,
                    Assigned: 2,
                    'En Route': 3,
                    'On Scene': 4,
                    'Awaiting Confirmation': 5,
                    Completed: 6,
                    Closed: 7
                };

                if (
                    nextStatus &&
                    previousAlertStatus &&
                    (rank[nextStatus] ?? -1) > (rank[previousAlertStatus] ?? -1)
                ) {
                    await client.query(
                        `UPDATE public.sos_alerts
                         SET alert_status = $1
                         WHERE alert_id = $2`,
                        [nextStatus, sos.rows[0].sos_alert_id]
                    );

                    await client.query(
                        `INSERT INTO public.sos_status_history
                            (alert_id, changed_by, previous_status, new_status, notes)
                         VALUES ($1, $2, $3, $4, $5)`,
                        [
                            sos.rows[0].sos_alert_id,
                            userId,
                            previousAlertStatus,
                            nextStatus,
                            `Responder updated field status to ${status}.`
                        ]
                    );
                }
            }
        }

        const responderUpdateMessage =
            `Responder #${userId} updated deployment ${current.rows[0].dispatch_id} to ${status}.${note ? ` ${note}` : ''}`;

        await client.query(
            `INSERT INTO public.notifications(user_id, report_id, message, channel)
             SELECT sp.user_id, NULL, $2, 'In-App'
             FROM public.staff_profiles sp
             JOIN public.users u ON u.user_id = sp.user_id
             WHERE sp.unit_id = $1
               AND u.role_id = 2
               AND u.account_status = 'Active'`,
            [current.rows[0].unit_id, responderUpdateMessage]
        );

        if (current.rows[0].dispatcher_id) {
            await client.query(
                `INSERT INTO public.notifications(user_id, report_id, message, channel)
                 VALUES ($1, NULL, $2, 'In-App')`,
                [current.rows[0].dispatcher_id, responderUpdateMessage]
            );
        }

        if (status === 'Unable to Respond') {
            await client.query(
                `UPDATE public.responder_profiles rp
                 SET availability_status = CASE
                     WHEN EXISTS (
                         SELECT 1
                         FROM public.dispatch_responders active
                         JOIN public.dispatches d ON d.dispatch_id = active.dispatch_id
                         WHERE active.responder_user_id = rp.user_id
                           AND active.assignment_status NOT IN ('Completed', 'Unable to Respond')
                           AND d.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
                     ) THEN 'Deployed'
                     ELSE 'Available'
                 END,
                 updated_at = NOW()
                 WHERE rp.user_id = $1`,
                [userId]
            );

            await client.query(
                `INSERT INTO public.notifications(user_id, report_id, message, channel)
                 SELECT DISTINCT sp.user_id, NULL, $2, 'In-App'
                 FROM public.staff_profiles sp
                 JOIN public.dispatches d ON d.unit_id = sp.unit_id
                 WHERE d.dispatch_id = $1`,
                [
                    current.rows[0].dispatch_id,
                    `A Responder cannot accept deployment ${current.rows[0].dispatch_id}: ${note}`
                ]
            );
        }

        await client.query('COMMIT');

        return { success: true, status };

    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

async function recordLocation(userId, assignmentId, input = {}) {
    const latitude = Number(input.latitude);
    const longitude = Number(input.longitude);

    if (
        !Number.isFinite(latitude) ||
        latitude < -90 ||
        latitude > 90 ||
        !Number.isFinite(longitude) ||
        longitude < -180 ||
        longitude > 180
    ) {
        return { success: false, reason: 'invalid_location' };
    }

    const result = await pool.query(
        `INSERT INTO public.responder_locations
            (dispatch_responder_id, latitude, longitude)
         SELECT dr.dispatch_responder_id, $3, $4
         FROM public.dispatch_responders dr
         JOIN public.dispatches d ON d.dispatch_id = dr.dispatch_id
         WHERE dr.dispatch_responder_id = $1
           AND dr.responder_user_id = $2
           AND dr.assignment_status IN ('Acknowledged', 'En Route', 'On Scene')
           AND d.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
           AND NOT EXISTS (
               SELECT 1
               FROM public.responder_locations recent
               WHERE recent.dispatch_responder_id = dr.dispatch_responder_id
                 AND recent.recorded_at > NOW() - INTERVAL '5 seconds'
           )
         RETURNING location_id, recorded_at`,
        [assignmentId, userId, latitude, longitude]
    );

    if (!result.rowCount) {
        return { success: false, reason: 'not_found_or_rate_limited' };
    }

    return { success: true, location: result.rows[0] };
}

async function assignResponder(dispatchId, responderUserId, dispatcherId, isLead = false) {
    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const dispatch = await client.query(
            `SELECT dispatch_id, unit_id, sos_alert_id, dispatch_status
             FROM public.dispatches
             WHERE dispatch_id = $1
               AND dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
             FOR UPDATE`,
            [dispatchId]
        );

        if (!dispatch.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'dispatch_not_active' };
        }

        if (dispatch.rows[0].sos_alert_id) {
            await client.query(
                `SELECT alert_id
                 FROM public.sos_alerts
                 WHERE alert_id = $1
                 FOR UPDATE`,
                [dispatch.rows[0].sos_alert_id]
            );
        }

        const responder = await client.query(
            `SELECT rp.user_id, rp.unit_id, rp.is_independent, rp.availability_status
             FROM public.responder_profiles rp
             JOIN public.users u ON u.user_id = rp.user_id
             WHERE rp.user_id = $1
               AND u.role_id = 5
               AND u.account_status = 'Active'
             FOR UPDATE OF rp`,
            [responderUserId]
        );

        if (!responder.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'responder_not_found' };
        }

        const profile = responder.rows[0];

        if (profile.availability_status !== 'Available') {
            await client.query('ROLLBACK');
            return { success: false, reason: 'responder_unavailable' };
        }

        if (
            profile.unit_id &&
            Number(profile.unit_id) !== Number(dispatch.rows[0].unit_id)
        ) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'unit_mismatch' };
        }

        const existing = await client.query(
            `SELECT dispatch_responder_id
             FROM public.dispatch_responders
             WHERE dispatch_id = $1
               AND responder_user_id = $2`,
            [dispatchId, responderUserId]
        );

        if (existing.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'already_assigned' };
        }

        const currentLead = await client.query(
            `SELECT dispatch_responder_id
             FROM public.dispatch_responders
             WHERE ${dispatch.rows[0].sos_alert_id
                 ? 'sos_alert_id = $1'
                 : 'dispatch_id = $1'}
               AND is_lead = TRUE
               AND assignment_status NOT IN ('Completed', 'Unable to Respond')
             LIMIT 1`,
            [dispatch.rows[0].sos_alert_id || dispatchId]
        );

        if (!currentLead.rowCount && !isLead) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'lead_required' };
        }

        if (isLead) {
            if (dispatch.rows[0].sos_alert_id) {
                await client.query(
                    `UPDATE public.dispatch_responders
                     SET is_lead = FALSE
                     WHERE sos_alert_id = $1`,
                    [dispatch.rows[0].sos_alert_id]
                );
            } else {
                await client.query(
                    `UPDATE public.dispatch_responders
                     SET is_lead = FALSE
                     WHERE dispatch_id = $1`,
                    [dispatchId]
                );
            }
        }

        const inserted = await client.query(
            `INSERT INTO public.dispatch_responders
                (dispatch_id, responder_user_id, assigned_by, is_lead, sos_alert_id)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING dispatch_responder_id`,
            [
                dispatchId,
                responderUserId,
                dispatcherId,
                Boolean(isLead),
                dispatch.rows[0].sos_alert_id
            ]
        );

        await client.query(
            `UPDATE public.responder_profiles
             SET availability_status = 'Deployed', updated_at = NOW()
             WHERE user_id = $1`,
            [responderUserId]
        );

        await client.query(
            `INSERT INTO public.notifications(user_id, report_id, message, channel)
             VALUES ($1, NULL, $2, 'In-App')`,
            [
                responderUserId,
                `You have been assigned to emergency deployment ${dispatchId}. Please review and acknowledge it.`
            ]
        );

        await client.query('COMMIT');

        return { success: true, assignmentId: inserted.rows[0].dispatch_responder_id };

    } catch (error) {
        await client.query('ROLLBACK');

        if (error.code === '23505') {
            return { success: false, reason: 'already_assigned' };
        }

        throw error;
    } finally {
        client.release();
    }
}

async function listAvailableResponders(unitId = null) {
    const result = await pool.query(
        `SELECT rp.user_id, rp.unit_id, rp.organization_name, rp.qualifications,
                rr.full_name,
                CASE
                    WHEN rp.unit_id IS NULL THEN 'Independent'
                    ELSE 'Unit-affiliated'
                END AS affiliation
         FROM public.responder_profiles rp
         JOIN public.users u
           ON u.user_id = rp.user_id
          AND u.role_id = 5
          AND u.account_status = 'Active'
         LEFT JOIN LATERAL (
             SELECT full_name
             FROM public.registration_requests
             WHERE user_id = rp.user_id
             ORDER BY submitted_at DESC
             LIMIT 1
         ) rr ON TRUE
         WHERE rp.availability_status = 'Available'
           AND ($1::integer IS NULL OR rp.unit_id = $1 OR rp.is_independent = TRUE)
         ORDER BY rp.unit_id NULLS LAST, rr.full_name`,
        [unitId]
    );

    return result.rows;
}

/* ============================== LEAD RESPONDER FIELD COMPLETION ============================== */

async function completeAssignment(userId, assignmentId, outcome, notes = '') {
    const allowedOutcomes = [
        'Resolved',
        'Stabilized and transferred',
        'Further assistance required',
        'Unable to resolve'
    ];

    const note = typeof notes === 'string' ? notes.trim().slice(0, 1000) : '';

    if (outcome !== undefined && outcome !== null && !allowedOutcomes.includes(outcome)) {
        return { success: false, reason: 'invalid_outcome' };
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const selected = await client.query(
            `SELECT dr.dispatch_responder_id, dr.dispatch_id, dr.assignment_status,
                    dr.is_lead, dr.sos_alert_id, d.unit_id, d.report_id,
                    d.sos_alert_id AS dispatch_sos_alert_id, d.dispatch_status,
                    d.dispatcher_id, d.completion_outcome
             FROM public.dispatch_responders dr
             JOIN public.dispatches d ON d.dispatch_id = dr.dispatch_id
             WHERE dr.dispatch_responder_id = $1 AND dr.responder_user_id = $2
             FOR UPDATE OF dr, d`,
            [assignmentId, userId]
        );

        if (!selected.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'not_found' };
        }

        const item = selected.rows[0];

        if (!['On Scene', 'Completed'].includes(item.assignment_status) ||
            !['On Scene', 'Awaiting Confirmation', 'Completed'].includes(item.dispatch_status)) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'not_ready' };
        }

        if (item.is_lead && !outcome && !item.completion_outcome) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'outcome_required' };
        }

        if (!item.is_lead && outcome) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'lead_only' };
        }

        if (item.is_lead && item.completion_outcome && outcome && item.completion_outcome !== outcome) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'decision_already_recorded' };
        }

        if (item.is_lead && outcome && !item.completion_outcome) {
            await client.query(
                `UPDATE public.dispatches
                 SET completion_outcome = $1,
                     completion_decided_by = $2,
                     completion_decided_at = NOW(),
                     notes = CASE WHEN $3 = '' THEN notes
                                  WHEN notes IS NULL OR notes = '' THEN $3
                                  ELSE notes || E'\\n' || $3 END
                 WHERE dispatch_id = $4`,
                [outcome, userId, note, item.dispatch_id]
            );
        }

        if (item.assignment_status !== 'Completed') {
            await client.query(
                `UPDATE public.dispatch_responders
                 SET assignment_status = 'Completed', completed_at = COALESCE(completed_at, NOW()),
                     notes = CASE WHEN $1 = '' THEN notes
                                  WHEN notes IS NULL OR notes = '' THEN $1
                                  ELSE notes || E'\\n' || $1 END
                 WHERE dispatch_responder_id = $2`,
                [note, assignmentId]
            );

            await client.query(
                `INSERT INTO public.dispatch_status_history
                    (dispatch_id, changed_by, previous_status, new_status, notes)
                 VALUES ($1, $2, $3, 'Responder Completed', $4)`,
                [item.dispatch_id, userId, item.assignment_status, note || (item.is_lead ? `Lead responder outcome: ${outcome || item.completion_outcome}` : 'Responder finished field deployment.')]
            );
        }

        const remainingResponders = await client.query(
            `SELECT COUNT(*)::integer AS total
             FROM public.dispatch_responders
             WHERE dispatch_id = $1
               AND assignment_status NOT IN ('Completed', 'Unable to Respond')`,
            [item.dispatch_id]
        );

        const leadDecision = await client.query(
            `SELECT completion_outcome FROM public.dispatches WHERE dispatch_id = $1 FOR UPDATE`,
            [item.dispatch_id]
        );

        const canCloseDispatch = Number(remainingResponders.rows[0].total) === 0 &&
            Boolean(leadDecision.rows[0]?.completion_outcome);

        if (canCloseDispatch && item.dispatch_status !== 'Completed') {
            await client.query(
                `UPDATE public.dispatches
                 SET dispatch_status = 'Completed', completed_at = COALESCE(completed_at, NOW())
                 WHERE dispatch_id = $1`,
                [item.dispatch_id]
            );

            await client.query(
                `INSERT INTO public.dispatch_status_history
                    (dispatch_id, changed_by, previous_status, new_status, notes)
                 VALUES ($1, $2, $3, 'Completed', $4)`,
                [item.dispatch_id, userId, item.dispatch_status, `Lead responder recorded: ${leadDecision.rows[0].completion_outcome}. All assigned responders have finished.`]
            );

            // Release each responder only when they have no other active deployment.
            await client.query(
                `UPDATE public.responder_profiles rp
                 SET availability_status = CASE WHEN EXISTS (
                         SELECT 1 FROM public.dispatch_responders active
                         JOIN public.dispatches active_dispatch ON active_dispatch.dispatch_id = active.dispatch_id
                         WHERE active.responder_user_id = rp.user_id
                           AND active.assignment_status NOT IN ('Completed', 'Unable to Respond')
                           AND active_dispatch.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
                     ) THEN 'Deployed' ELSE 'Available' END,
                     updated_at = NOW()
                 WHERE EXISTS (SELECT 1 FROM public.dispatch_responders team
                               WHERE team.dispatch_id = $1 AND team.responder_user_id = rp.user_id)`,
                [item.dispatch_id]
            );

            await client.query(
                `UPDATE public.response_units ru
                 SET availability_status = CASE
                     WHEN EXISTS (SELECT 1 FROM public.dispatches active
                                  WHERE active.unit_id = ru.unit_id
                                    AND active.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond'))
                     THEN 'Deployed'
                     WHEN ru.availability_status = 'Deployed' THEN 'Available'
                     ELSE ru.availability_status END
                 WHERE ru.unit_id = $1`,
                [item.unit_id]
            );
        }

        let alertCompleted = false;
        const alertId = item.dispatch_sos_alert_id || item.sos_alert_id;

        if (alertId && canCloseDispatch) {
            const activeDispatches = await client.query(
                `SELECT COUNT(*) FILTER (WHERE dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond'))::integer AS active_total,
                        (SELECT completion_outcome FROM public.dispatches completed
                         WHERE completed.sos_alert_id = $1 AND completed.completion_outcome IS NOT NULL
                         ORDER BY completed.completion_decided_at DESC NULLS LAST, completed.assigned_at DESC
                         LIMIT 1) AS latest_outcome
                 FROM public.dispatches
                 WHERE sos_alert_id = $1`,
                [alertId]
            );

            if (Number(activeDispatches.rows[0].active_total) === 0) {
                // Field resources can be released even when the underlying emergency still needs Dispatcher action.
                const hasUnresolvedOutcome = ['Further assistance required', 'Unable to resolve'].includes(activeDispatches.rows[0].latest_outcome);
                const nextAlertStatus = hasUnresolvedOutcome ? 'On Scene' : 'Completed';

                const alert = await client.query(
                    `SELECT alert_status FROM public.sos_alerts WHERE alert_id = $1 FOR UPDATE`,
                    [alertId]
                );

                if (alert.rowCount && alert.rows[0].alert_status !== nextAlertStatus) {
                    await client.query(
                        `UPDATE public.sos_alerts SET alert_status = $1 WHERE alert_id = $2`,
                        [nextAlertStatus, alertId]
                    );

                    await client.query(
                        `INSERT INTO public.sos_status_history
                            (alert_id, changed_by, previous_status, new_status, notes)
                         VALUES ($1, $2, $3, $4, $5)`,
                        [alertId, userId, alert.rows[0].alert_status, nextAlertStatus,
                         hasUnresolvedOutcome
                            ? 'Field deployments have ended, but the lead Responder recorded that further assistance is required. The SOS remains open for Dispatcher follow-up.'
                            : 'Lead Responders recorded resolved or stabilized-and-transferred outcomes. All field deployments have ended.']
                    );

                    alertCompleted = nextAlertStatus === 'Completed';
                }
            }
        }

        const message = `Responder field completion update for dispatch ${item.dispatch_id}.`;

        // FIX: Explicitly cast NULL to INTEGER for notifications.report_id.
        await client.query(
            `INSERT INTO public.notifications(user_id, report_id, message, channel)
             SELECT DISTINCT sp.user_id, NULL::INTEGER, $2, 'In-App'
             FROM public.staff_profiles sp WHERE sp.unit_id = $1`,
            [item.unit_id, `${message} ${canCloseDispatch ? 'The response unit is now released if no other deployment remains.' : 'Other responders or the lead decision are still pending.'}`]
        );

        if (item.dispatcher_id) {
            // FIX: Explicitly cast NULL to INTEGER for notifications.report_id.
            await client.query(
                `INSERT INTO public.notifications(user_id, report_id, message, channel)
                 VALUES ($1, NULL::INTEGER, $2, 'In-App')`,
                [item.dispatcher_id, `${message} ${alertCompleted ? 'The SOS operation is completed.' : 'Check the remaining active deployments or continue Dispatcher follow-up if further assistance is required.'}`]
            );
        }

        await client.query('COMMIT');

        return {
            success: true,
            dispatchCompleted: canCloseDispatch,
            alertCompleted,
            remainingResponders: Number(remainingResponders.rows[0].total),
            outcome: leadDecision.rows[0]?.completion_outcome || null
        };

    } catch (error) {
        await client.query('ROLLBACK');
        throw error;

    } finally {
        client.release();
    }
}

async function listFieldReports(userId, assignmentId) {
    const result = await pool.query(
        `SELECT fr.field_report_id, fr.user_id, fr.report_type, fr.report_text, fr.created_at,
                COALESCE(NULLIF(rr.full_name, ''), 'EMRS Staff') AS author_name
         FROM public.dispatch_field_reports fr
         JOIN public.dispatch_responders dr ON dr.dispatch_id = fr.dispatch_id
         LEFT JOIN LATERAL (
             SELECT full_name
             FROM public.registration_requests
             WHERE user_id = fr.user_id
             ORDER BY submitted_at DESC
             LIMIT 1
         ) rr ON TRUE
         WHERE dr.dispatch_responder_id = $1
           AND dr.responder_user_id = $2
         ORDER BY fr.created_at DESC`,
        [assignmentId, userId]
    );

    return result.rows;
}

async function createFieldReport(userId, assignmentId, reportType, reportText) {
    const allowedTypes = [
        'Operational Update',
        'Delay',
        'Obstacle',
        'Arrival',
        'Completion'
    ];

    const text = typeof reportText === 'string' ? reportText.trim() : '';

    if (
        !allowedTypes.includes(reportType) ||
        text.length < 1 ||
        text.length > 2000
    ) {
        return { success: false, reason: 'invalid_input' };
    }

    const result = await pool.query(
        `INSERT INTO public.dispatch_field_reports
            (dispatch_id, user_id, report_type, report_text)
         SELECT dr.dispatch_id, $2, $3, $4
         FROM public.dispatch_responders dr
         JOIN public.dispatches d ON d.dispatch_id = dr.dispatch_id
         WHERE dr.dispatch_responder_id = $1
           AND dr.responder_user_id = $2
           AND dr.assignment_status IN ('Acknowledged', 'En Route', 'On Scene')
           AND d.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
         RETURNING field_report_id, report_type, report_text, created_at`,
        [assignmentId, userId, reportType, text]
    );

    if (!result.rowCount) {
        return { success: false, reason: 'not_found_or_inactive' };
    }

    await pool.query(
        `INSERT INTO public.notifications(user_id, report_id, message, channel)
         SELECT sp.user_id, NULL, $2, 'In-App'
         FROM public.dispatch_responders dr
         JOIN public.dispatches d ON d.dispatch_id = dr.dispatch_id
         JOIN public.staff_profiles sp ON sp.unit_id = d.unit_id
         JOIN public.users u
           ON u.user_id = sp.user_id
          AND u.role_id = 2
          AND u.account_status = 'Active'
         WHERE dr.dispatch_responder_id = $1`,
        [assignmentId, `New field report from Responder #${userId}: ${reportType}.`]
    );

    return { success: true, fieldReport: result.rows[0] };
}

/* ============================== PERSONNEL INSTRUCTIONS ============================== */

async function listResponderInstructions(userId, assignmentId) {
    const result = await pool.query(
        `SELECT i.instruction_id, i.dispatch_id, i.dispatch_responder_id,
                i.instruction_text, i.is_read, i.read_at, i.created_at,
                i.sender_user_id,
                COALESCE(NULLIF(rr.full_name, ''), 'Personnel') AS sender_name
         FROM public.dispatch_responder_instructions i
         JOIN public.dispatch_responders dr
           ON dr.dispatch_responder_id = i.dispatch_responder_id
         LEFT JOIN LATERAL (
             SELECT full_name FROM public.registration_requests
             WHERE user_id = i.sender_user_id
             ORDER BY submitted_at DESC LIMIT 1
         ) rr ON TRUE
         WHERE i.dispatch_responder_id = $1
           AND dr.responder_user_id = $2
         ORDER BY i.created_at DESC`,
        [assignmentId, userId]
    );
    return result.rows;
}

async function markResponderInstructionRead(userId, instructionId) {
    const result = await pool.query(
        `UPDATE public.dispatch_responder_instructions i
         SET is_read = TRUE, read_at = COALESCE(i.read_at, CURRENT_TIMESTAMP)
         FROM public.dispatch_responders dr
         WHERE i.instruction_id = $1
           AND dr.dispatch_responder_id = i.dispatch_responder_id
           AND dr.responder_user_id = $2
         RETURNING i.instruction_id, i.is_read, i.read_at`,
        [instructionId, userId]
    );
    return result.rows[0] || null;
}

module.exports = {
    listAssignments,
    listResponderHistory,
    updateAssignment,
    completeAssignment,
    recordLocation,
    assignResponder,
    listAvailableResponders,
    listFieldReports,
    createFieldReport,
    listResponderInstructions,
    markResponderInstructionRead
};
