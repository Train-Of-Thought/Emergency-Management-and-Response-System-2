/* ============================== UNCONFIRMED SOS ESCALATION ============================== */
const pool = require('../config/db');

async function processPendingConfirmations() {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const lock = await client.query('SELECT pg_try_advisory_xact_lock(20261129, 1) AS locked');
        if (!lock.rows[0]?.locked) {
            await client.query('ROLLBACK');
            return { success: true, processed: 0, skipped: true };
        }
        const result = await client.query(
            `WITH pending AS (
                SELECT a.alert_id, a.reference_number,
                       MAX(d.completion_requested_at) AS requested_at
                FROM public.sos_alerts a
                JOIN public.dispatches d ON d.sos_alert_id = a.alert_id
                    AND d.dispatch_status = 'Awaiting Confirmation'
                WHERE a.alert_status = 'Awaiting Confirmation'
                GROUP BY a.alert_id, a.reference_number
            ), due AS (
                SELECT alert_id, reference_number,
                       FLOOR(EXTRACT(EPOCH FROM (NOW() - requested_at)) / 60)::integer AS wait_minutes,
                       CASE
                           WHEN NOW() - requested_at >= INTERVAL '15 minutes' THEN 3
                           WHEN NOW() - requested_at >= INTERVAL '10 minutes' THEN 2
                           WHEN NOW() - requested_at >= INTERVAL '5 minutes' THEN 1
                           ELSE NULL
                       END AS escalation_level
                FROM pending WHERE requested_at IS NOT NULL
            ), inserted AS (
                INSERT INTO public.sos_escalation_events(alert_id, escalation_level, wait_minutes)
                SELECT alert_id, escalation_level, wait_minutes
                FROM due WHERE escalation_level IS NOT NULL
                ON CONFLICT (alert_id, escalation_level) DO NOTHING
                RETURNING alert_id, escalation_level, wait_minutes
            )
            INSERT INTO public.notifications(user_id, report_id, message, channel)
            SELECT u.user_id, NULL,
                   CONCAT('SOS ', a.reference_number, ' is still awaiting Guest/Resident confirmation for ', i.wait_minutes, ' minute(s). Escalation level ', i.escalation_level, '.'),
                   'In-App'
            FROM inserted i
            JOIN public.sos_alerts a ON a.alert_id = i.alert_id
            JOIN public.users u ON u.account_status = 'Active'
            WHERE u.role_id = 3 OR (u.role_id = 4 AND i.escalation_level >= 2)
            RETURNING notification_id`,
            []
        );
        await client.query('COMMIT');
        return { success: true, processed: result.rowCount || 0 };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally { client.release(); }
}

module.exports = { processPendingConfirmations };
