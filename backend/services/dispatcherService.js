/* ============================== IMPORT DEPENDENCIES ============================== */

const pool = require('../config/db');

const REPORT_TRANSITIONS = Object.freeze({
    Pending: ['Under Assessment', 'Rejected', 'False Alarm'],
    'Under Assessment': ['Verified', 'Rejected', 'False Alarm', 'Resolved'],
    Verified: ['Resolved', 'False Alarm'],
    Dispatched: ['Resolved'],
    Responding: ['Resolved'],
    'On Scene': ['Resolved']
});

/* ============================== REPORT QUEUE ============================== */

async function listReports({ status, limit = 50, offset = 0 } = {}) {
    const values = [];
    let filter = '';
    if (status) {
        values.push(status);
        filter = `WHERE r.status = $${values.length}`;
    }
    values.push(limit, offset);

    const result = await pool.query(
        `SELECT r.report_id, r.reference_number, r.report_source, r.description,
                r.severity, r.status, r.incident_datetime, r.reported_at,
                c.category_name, b.barangay_name, l.address, l.landmark,
                l.latitude, l.longitude,
                rp.first_name, rp.middle_name, rp.surname
         FROM public.incident_reports r
         JOIN public.incident_categories c ON c.category_id = r.category_id
         JOIN public.incident_locations l ON l.report_id = r.report_id
         JOIN public.barangays b ON b.barangay_id = l.barangay_id
         LEFT JOIN public.resident_profiles rp ON rp.user_id = r.reporter_id
         ${filter}
         ORDER BY CASE WHEN r.status = 'Pending' THEN 0 ELSE 1 END, r.reported_at DESC
         LIMIT $${values.length - 1} OFFSET $${values.length}`,
        values
    );
    return result.rows;
}

/* ============================== REPORT DETAIL ============================== */

async function getReportDetail(reportId) {
    const result = await pool.query(
        `SELECT r.*, c.category_name, b.barangay_name, l.address, l.landmark,
                l.latitude, l.longitude, rp.first_name, rp.middle_name, rp.surname,
                reporter.mobile_number AS reporter_mobile_number
         FROM public.incident_reports r
         JOIN public.incident_categories c ON c.category_id = r.category_id
         JOIN public.incident_locations l ON l.report_id = r.report_id
         JOIN public.barangays b ON b.barangay_id = l.barangay_id
         LEFT JOIN public.resident_profiles rp ON rp.user_id = r.reporter_id
         LEFT JOIN public.users reporter ON reporter.user_id = r.reporter_id
         WHERE r.report_id = $1`,
        [reportId]
    );
    if (!result.rowCount) return null;

    const [history, dispatches] = await Promise.all([
        pool.query(
            `SELECT h.previous_status, h.new_status, h.remarks, h.changed_at,
                    u.mobile_number, rp.first_name, rp.surname
             FROM public.incident_status_history h
             LEFT JOIN public.users u ON u.user_id = h.changed_by
             LEFT JOIN public.resident_profiles rp ON rp.user_id = h.changed_by
             WHERE h.report_id = $1 ORDER BY h.changed_at`,
            [reportId]
        ),
        pool.query(
            `SELECT d.dispatch_id, d.unit_id, d.dispatch_status, d.assigned_at, d.dispatched_at,
                    d.arrived_at, d.completed_at, d.notes, d.completion_outcome,
                    d.completion_decided_at, ru.unit_code, ru.unit_type,
                    ru.availability_status,
                    EXISTS (
                        SELECT 1 FROM public.dispatch_responders dr
                        WHERE dr.dispatch_id = d.dispatch_id
                          AND dr.is_lead = TRUE
                          AND dr.assignment_status NOT IN ('Completed', 'Unable to Respond')
                    ) AS has_lead_responder
             FROM public.dispatches d JOIN public.response_units ru ON ru.unit_id = d.unit_id
             WHERE d.report_id = $1 ORDER BY d.assigned_at DESC`,
            [reportId]
        )
    ]);
    return { ...result.rows[0], history: history.rows, dispatches: dispatches.rows };
}

/* ============================== UPDATE REPORT STATUS ============================== */

async function updateReportStatus(reportId, dispatcherId, status, remarks) {
    if (typeof status !== 'string') return { success: false, reason: 'invalid_status' };
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const current = await client.query(
            'SELECT status FROM public.incident_reports WHERE report_id = $1 FOR UPDATE',
            [reportId]
        );
        if (!current.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'not_found' };
        }
        if (current.rows[0].status === status) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'unchanged' };
        }
        const allowedTransitions = REPORT_TRANSITIONS[current.rows[0].status] || [];
        if (!allowedTransitions.includes(status)) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'invalid_transition' };
        }
        if (['Resolved', 'Rejected', 'False Alarm'].includes(status)) {
            const activeDispatches = await client.query(
                `SELECT 1 FROM public.dispatches
                 WHERE report_id = $1 AND dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
                 LIMIT 1`,
                [reportId]
            );
            if (activeDispatches.rowCount) {
                await client.query('ROLLBACK');
                return { success: false, reason: 'active_dispatch' };
            }
        }
        await client.query(
            'UPDATE public.incident_reports SET status = $1 WHERE report_id = $2',
            [status, reportId]
        );
        await client.query(
            `INSERT INTO public.incident_status_history
                (report_id, changed_by, previous_status, new_status, remarks)
             VALUES ($1, $2, $3, $4, $5)`,
            [reportId, dispatcherId, current.rows[0].status, status,
                typeof remarks === 'string' ? remarks.trim().slice(0, 1000) || null : null]
        );
        await client.query('COMMIT');
        return { success: true };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

/* ============================== RESPONSE UNITS ============================== */

async function listResponseUnits() {
    const result = await pool.query(
        `SELECT ru.unit_id, ru.unit_code, ru.unit_type, ru.availability_status,
                COUNT(DISTINCT sp.user_id)::integer AS personnel_count
         FROM public.response_units ru
         JOIN public.staff_profiles sp ON sp.unit_id = ru.unit_id
         JOIN public.users u ON u.user_id = sp.user_id
             AND u.role_id = 2 AND u.account_status = 'Active'
         WHERE ru.is_active = TRUE
           AND ru.availability_status = 'Available'
         GROUP BY ru.unit_id
         HAVING COUNT(DISTINCT sp.user_id) > 0
         ORDER BY ru.unit_code`
    );
    return result.rows;
}

/* ============================== ASSIGN RESPONSE UNIT ============================== */

async function assignResponseUnit(reportId, unitId, dispatcherId, notes) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const report = await client.query(
            'SELECT report_id, status FROM public.incident_reports WHERE report_id = $1 FOR UPDATE',
            [reportId]
        );
        if (!report.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'report_not_found' };
        }
        if (['Resolved', 'Rejected', 'False Alarm'].includes(report.rows[0].status)) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'report_closed' };
        }
        const unit = await client.query(
            'SELECT unit_id, availability_status, is_active FROM public.response_units WHERE unit_id = $1 FOR UPDATE',
            [unitId]
        );
        if (!unit.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'unit_not_found' };
        }
        if (!unit.rows[0].is_active || unit.rows[0].availability_status !== 'Available') {
            await client.query('ROLLBACK');
            return { success: false, reason: 'unit_unavailable' };
        }
        const personnel = await client.query(
            `SELECT 1 FROM public.staff_profiles sp
             JOIN public.users u ON u.user_id = sp.user_id
             WHERE sp.unit_id = $1 AND u.role_id = 2 AND u.account_status = 'Active'
             LIMIT 1`,
            [unitId]
        );
        if (!personnel.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'unit_without_personnel' };
        }
        const duplicate = await client.query(
            `SELECT 1 FROM public.dispatches
             WHERE report_id = $1 AND unit_id = $2
               AND dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')`,
            [reportId, unitId]
        );
        if (duplicate.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'already_assigned' };
        }
        const dispatch = await client.query(
            `INSERT INTO public.dispatches
                (report_id, unit_id, dispatcher_id, dispatch_status, notes)
             VALUES ($1, $2, $3, 'Assigned', $4) RETURNING dispatch_id`,
            [reportId, unitId, dispatcherId, typeof notes === 'string' ? notes.trim().slice(0, 1000) || null : null]
        );
        await client.query(
            `INSERT INTO public.dispatch_status_history
                (dispatch_id, changed_by, previous_status, new_status, notes)
             VALUES ($1, $2, NULL, 'Assigned', $3)`,
            [dispatch.rows[0].dispatch_id, dispatcherId, typeof notes === 'string' ? notes.trim().slice(0, 1000) || null : null]
        );
        await client.query(
            `INSERT INTO public.notifications (user_id, report_id, message, channel)
             SELECT sp.user_id, $2, $3, 'In-App'
             FROM public.staff_profiles sp
             JOIN public.users u ON u.user_id = sp.user_id
             WHERE sp.unit_id = $1 AND u.role_id = 2 AND u.account_status = 'Active'`,
            [unitId, reportId, `New emergency assignment: report ${reportId} has been assigned to your response unit.`]
        );
        await client.query(
            `UPDATE public.response_units SET availability_status = 'Deployed' WHERE unit_id = $1`,
            [unitId]
        );
        if (['Pending', 'Under Assessment', 'Verified'].includes(report.rows[0].status)) {
            await client.query(
                `UPDATE public.incident_reports SET status = 'Dispatched' WHERE report_id = $1`,
                [reportId]
            );
            await client.query(
                `INSERT INTO public.incident_status_history
                    (report_id, changed_by, previous_status, new_status, remarks)
                 VALUES ($1, $2, $3, 'Dispatched', 'Response unit assigned')`,
                [reportId, dispatcherId, report.rows[0].status]
            );
        }
        await client.query('COMMIT');
        return { success: true, dispatchId: dispatch.rows[0].dispatch_id };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

/* ============================== DISPATCHER SUMMARY ============================== */

async function getDispatcherSummary() {
    const result = await pool.query(
        `SELECT
            COUNT(*)::integer AS total_reports,
            COUNT(*) FILTER (WHERE status = 'Pending')::integer AS pending_reports,
            COUNT(*) FILTER (WHERE status IN ('Under Assessment', 'Verified'))::integer AS active_assessments,
            COUNT(*) FILTER (WHERE status = 'Dispatched')::integer AS dispatched_reports,
            COUNT(*) FILTER (WHERE status = 'Resolved')::integer AS resolved_reports
         FROM public.incident_reports`
    );
    return result.rows[0];
}

module.exports = {
    REPORT_TRANSITIONS, listReports, getReportDetail, updateReportStatus,
    listResponseUnits, assignResponseUnit, getDispatcherSummary
};
