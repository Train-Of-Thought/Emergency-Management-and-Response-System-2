/* ============================== IMPORT DEPENDENCIES ============================== */

const crypto = require('crypto');
const pool = require('../config/db');

/* ============================== INPUT HELPERS ============================== */

function cleanText(value, maximumLength) {
    if (typeof value !== 'string') return null;
    const cleaned = value.trim();
    if (!cleaned || cleaned.length > maximumLength) return null;
    return cleaned;
}

function validCoordinate(value, minimum, maximum) {
    if (value === undefined || value === null || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) && number >= minimum && number <= maximum
        ? number
        : undefined;
}

function createReferenceNumber() {
    const date = new Date();
    const datePart = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('');
    return `EMRS-${datePart}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

/* ============================== PUBLIC REFERENCE DATA ============================== */

async function getReportFormData() {
    const [categories, barangays] = await Promise.all([
        pool.query('SELECT category_id, category_name, description FROM public.incident_categories WHERE is_active = TRUE ORDER BY category_name'),
        pool.query('SELECT barangay_id, barangay_name FROM public.barangays ORDER BY barangay_name')
    ]);

    return {
        categories: categories.rows,
        barangays: barangays.rows
    };
}

/* ============================== CREATE EMERGENCY REPORT ============================== */

async function createEmergencyReport(input, reporterId = null) {
    const categoryId = Number(input.categoryId);
    const barangayId = Number(input.barangayId);
    const description = cleanText(input.description, 5000);
    const address = cleanText(input.address, 255);
    const landmark = input.landmark === undefined || input.landmark === ''
        ? null
        : cleanText(input.landmark, 255);
    const latitude = validCoordinate(input.latitude, -90, 90);
    const longitude = validCoordinate(input.longitude, -180, 180);

    const incidentDateTime = input.incidentDateTime ? new Date(input.incidentDateTime) : null;
    if (incidentDateTime && Number.isNaN(incidentDateTime.getTime())) {
        return { success: false, reason: 'invalid_input' };
    }

    if (!Number.isInteger(categoryId) || categoryId <= 0 ||
        !Number.isInteger(barangayId) || barangayId <= 0 ||
        !description || !address ||
        (input.landmark && !landmark) || latitude === undefined || longitude === undefined ||
        ((latitude === null) !== (longitude === null))) {
        return { success: false, reason: 'invalid_input' };
    }

    const client = await pool.connect();
    let reportId;
    const referenceNumber = createReferenceNumber();

    try {
        await client.query('BEGIN');

        const category = await client.query(
            'SELECT category_id FROM public.incident_categories WHERE category_id = $1 AND is_active = TRUE',
            [categoryId]
        );
        const barangay = await client.query(
            'SELECT barangay_id FROM public.barangays WHERE barangay_id = $1',
            [barangayId]
        );

        if (!category.rowCount || !barangay.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'invalid_reference' };
        }

        const report = await client.query(
            `INSERT INTO public.incident_reports
                (reporter_id, category_id, reference_number, report_source, description, severity, status, incident_datetime)
             VALUES ($1, $2, $3, $4, $5, 'Unassessed', 'Pending', $6)
             RETURNING report_id, reference_number, status, reported_at`,
            [reporterId, categoryId, referenceNumber, reporterId ? 'Resident' : 'Guest', description,
                incidentDateTime]
        );
        reportId = report.rows[0].report_id;

        await client.query(
            `INSERT INTO public.incident_locations
                (report_id, barangay_id, address, landmark, latitude, longitude)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [reportId, barangayId, address, landmark, latitude, longitude]
        );

        await client.query(
            `INSERT INTO public.incident_status_history
                (report_id, changed_by, previous_status, new_status, remarks)
             VALUES ($1, $2, NULL, 'Pending', 'Emergency report submitted')`,
            [reportId, reporterId]
        );

        await client.query('COMMIT');
        return { success: true, report: report.rows[0] };
    } catch (error) {
        await client.query('ROLLBACK');
        if (error.code === '23505') {
            return createEmergencyReport(input, reporterId);
        }
        throw error;
    } finally {
        client.release();
    }
}

/* ============================== RESIDENT PROFILE ============================== */

async function getResidentProfile(userId) {
    const result = await pool.query(
        `SELECT u.mobile_number, u.account_status, u.mobile_verified,
                rp.first_name, rp.middle_name, rp.surname,
                rp.complete_address, b.barangay_name,
                iv.verification_status
         FROM public.users u
         JOIN public.resident_profiles rp ON rp.user_id = u.user_id
         JOIN public.barangays b ON b.barangay_id = rp.barangay_id
         LEFT JOIN LATERAL (
             SELECT iv2.verification_status
             FROM public.identity_verifications iv2
             WHERE iv2.user_id = u.user_id
             ORDER BY iv2.submitted_at DESC LIMIT 1
         ) iv ON TRUE
         WHERE u.user_id = $1`,
        [userId]
    );
    return result.rows[0] || null;
}

/* ============================== RESIDENT NOTIFICATIONS ============================== */

async function getResidentNotifications(userId) {
    const result = await pool.query(
        `SELECT notification_id, message, channel, is_read, created_at
         FROM public.notifications
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 50`,
        [userId]
    );
    return result.rows;
}

async function markResidentNotificationRead(userId, notificationId) {
    const result = await pool.query(
        `UPDATE public.notifications
         SET is_read = TRUE, read_at = NOW()
         WHERE notification_id = $1 AND user_id = $2
         RETURNING notification_id`,
        [notificationId, userId]
    );
    return result.rowCount > 0;
}

/* ============================== RESIDENT REPORT HISTORY ============================== */

async function getResidentReports(userId) {
    const result = await pool.query(
        `SELECT r.report_id, r.reference_number, r.description, r.severity, r.status,
                r.reported_at, c.category_name, b.barangay_name, l.address
         FROM public.incident_reports r
         JOIN public.incident_categories c ON c.category_id = r.category_id
         JOIN public.incident_locations l ON l.report_id = r.report_id
         JOIN public.barangays b ON b.barangay_id = l.barangay_id
         WHERE r.reporter_id = $1
         ORDER BY r.reported_at DESC`,
        [userId]
    );
    return result.rows;
}

module.exports = { getReportFormData, createEmergencyReport, getResidentProfile, getResidentReports, getResidentNotifications, markResidentNotificationRead };
