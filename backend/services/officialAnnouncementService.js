/* ============================== IMPORT DEPENDENCIES ============================== */
const pool = require('../config/db');

/* ============================== OFFICIAL PUBLISHER MANAGEMENT ============================== */
async function searchEligibleResidents(search = '') {
    const term = String(search || '').trim().slice(0, 100);
    if (term.length < 2) return [];
    const result = await pool.query(
        `SELECT u.user_id, u.mobile_number, u.account_status, u.mobile_verified,
                rp.first_name, rp.middle_name, rp.surname, rp.barangay_id, b.barangay_name
         FROM public.users u
         JOIN public.resident_profiles rp ON rp.user_id = u.user_id
         JOIN public.barangays b ON b.barangay_id = rp.barangay_id
         WHERE u.role_id = 1 AND u.account_status = 'Active' AND u.mobile_verified = TRUE
           AND (u.mobile_number ILIKE $1 OR CAST(u.user_id AS TEXT) = $2
                OR CONCAT_WS(' ', rp.first_name, rp.middle_name, rp.surname) ILIKE $1)
         ORDER BY rp.surname, rp.first_name LIMIT 20`, [`%${term}%`, term]
    );
    return result.rows;
}

async function createOfficialPublisher(input, administratorId) {
    const userId = Number(input.userId);
    const officialType = String(input.officialType || '').trim();
    const scopeType = String(input.scopeType || '').trim();
    const organizationName = typeof input.organizationName === 'string' ? input.organizationName.trim().slice(0, 180) : null;
    const barangayId = input.barangayId === '' || input.barangayId === null || input.barangayId === undefined ? null : Number(input.barangayId);
    if (!Number.isInteger(userId) || userId <= 0 || !['Barangay Captain', 'Mayor / Municipal Official', 'Emergency Agency'].includes(officialType) ||
        !['Municipality', 'Barangay'].includes(scopeType) ||
        (scopeType === 'Barangay' && (!Number.isInteger(barangayId) || barangayId <= 0)) ||
        (scopeType === 'Municipality' && barangayId !== null) ||
        (officialType === 'Barangay Captain' && scopeType !== 'Barangay') ||
        (officialType === 'Mayor / Municipal Official' && scopeType !== 'Municipality') ||
        (officialType === 'Emergency Agency' && !organizationName)) return { success: false, reason: 'invalid_input' };

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const resident = await client.query(
            `SELECT u.user_id FROM public.users u
             JOIN public.resident_profiles rp ON rp.user_id = u.user_id
             WHERE u.user_id = $1 AND u.role_id = 1 AND u.account_status = 'Active' AND u.mobile_verified = TRUE
             FOR UPDATE OF u`, [userId]
        );
        if (!resident.rowCount) { await client.query('ROLLBACK'); return { success: false, reason: 'resident_not_eligible' }; }
        if (scopeType === 'Barangay') {
            const barangay = await client.query('SELECT barangay_id FROM public.barangays WHERE barangay_id = $1', [barangayId]);
            if (!barangay.rowCount) { await client.query('ROLLBACK'); return { success: false, reason: 'invalid_barangay' }; }
        }
        const existing = await client.query('SELECT user_id FROM public.emrs_official_publishers WHERE user_id = $1 FOR UPDATE', [userId]);
        if (existing.rowCount) { await client.query('ROLLBACK'); return { success: false, reason: 'appointment_exists' }; }
        await client.query(
            `INSERT INTO public.emrs_official_publishers
             (user_id, official_type, organization_name, scope_type, barangay_id, created_by)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [userId, officialType, organizationName || null, scopeType, barangayId, administratorId]
        );
        await client.query(
            `INSERT INTO public.activity_logs (actor_user_id, activity_type, description)
             VALUES ($1, 'Official Appointment', $2)`, [administratorId, `Created pending ${officialType} appointment for Resident account ${userId}.`]
        );
        await client.query('COMMIT');
        return { success: true, userId, appointmentStatus: 'Pending' };
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally { client.release(); }
}

async function listOfficialPublishers() {
    const result = await pool.query(
        `SELECT p.user_id, CONCAT_WS(' ', rp.first_name, rp.middle_name, rp.surname) AS full_name,
                u.mobile_number, u.account_status, p.official_type, p.organization_name,
                p.scope_type, p.barangay_id, b.barangay_name, p.appointment_status,
                p.created_at, p.approved_at, approver.mobile_number AS approved_by_mobile
         FROM public.emrs_official_publishers p
         JOIN public.users u ON u.user_id = p.user_id
         LEFT JOIN public.resident_profiles rp ON rp.user_id = p.user_id
         LEFT JOIN public.barangays b ON b.barangay_id = p.barangay_id
         LEFT JOIN public.users approver ON approver.user_id = p.approved_by
         ORDER BY CASE p.appointment_status WHEN 'Pending' THEN 0 ELSE 1 END, p.created_at DESC`
    );
    return result.rows;
}

async function reviewOfficialPublisher(userId, administratorId, decision, reason = '') {
    if (!Number.isInteger(userId) || userId <= 0 || !['Approved', 'Rejected', 'Suspended'].includes(decision)) return { success: false, reason: 'invalid_input' };
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const result = await client.query(
            `SELECT p.user_id, p.appointment_status, p.created_by FROM public.emrs_official_publishers p WHERE p.user_id = $1 FOR UPDATE`, [userId]
        );
        if (!result.rowCount) { await client.query('ROLLBACK'); return { success: false, reason: 'not_found' }; }
        const isSelfApproval = Number(result.rows[0].created_by) === Number(administratorId);
        const singleAdminApprovalEnabled = process.env.ALLOW_SINGLE_ADMIN_APPOINTMENT_APPROVAL === 'true';
        if (decision === 'Approved' && isSelfApproval && !singleAdminApprovalEnabled) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'self_approval' };
        }
        const currentStatus = result.rows[0].appointment_status;
        if ((['Approved', 'Rejected'].includes(decision) && currentStatus !== 'Pending') || (decision === 'Suspended' && currentStatus !== 'Approved')) { await client.query('ROLLBACK'); return { success: false, reason: 'invalid_transition' }; }
        // Keep the decision parameter in one typed SQL context only.
        // The previous query reused $1 in both the status assignment and CASE comparison,
        // which can cause PostgreSQL to infer conflicting parameter types.
        const approvedAtUpdate = decision === 'Approved' ? 'NOW()' : 'approved_at';
        await client.query(
            `UPDATE public.emrs_official_publishers
             SET appointment_status = $1,
                 approved_by = $2,
                 approved_at = ${approvedAtUpdate},
                 updated_at = NOW()
             WHERE user_id = $3`,
            [decision, administratorId, userId]
        );
        const approvalModeNote = decision === 'Approved' && isSelfApproval
            ? ' Single-Administrator approval override was enabled.'
            : '';
        await client.query(
            `INSERT INTO public.activity_logs (actor_user_id, activity_type, description) VALUES ($1, 'Official Appointment', $2)`,
            [administratorId, `${decision} official publisher appointment for account ${userId}.${approvalModeNote} ${reason || ''}`]
        );
        await client.query(`INSERT INTO public.notifications (user_id, message, channel) VALUES ($1, $2, 'In-App')`, [userId, decision === 'Approved' ? 'Your official EMRS publishing appointment has been approved. Your Resident account remains unchanged.' : `Your official EMRS publisher appointment was ${decision.toLowerCase()}.${reason ? ` Reason: ${reason}` : ''}`]);
        await client.query('COMMIT');
        return { success: true };
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
}

/* ============================== ANNOUNCEMENT WORKFLOW ============================== */
async function getPublisherProfile(userId) {
    const result = await pool.query(
        `SELECT p.*, b.barangay_name FROM public.emrs_official_publishers p
         JOIN public.users u ON u.user_id = p.user_id
         LEFT JOIN public.barangays b ON b.barangay_id = p.barangay_id
         WHERE p.user_id = $1 AND p.appointment_status = 'Approved'
           AND u.account_status = 'Active' AND u.role_id IN (1, 6)`, [userId]
    );
    return result.rows[0] || null;
}

async function listPublisherAnnouncements(userId) {
    const result = await pool.query(
        `SELECT announcement_id, title, body, category, priority, audience, barangay_id,
                publication_status, created_at, approved_at, published_at, expires_at
         FROM public.emrs_announcements WHERE created_by = $1
         ORDER BY created_at DESC LIMIT 100`, [userId]
    );
    return result.rows;
}

async function submitAnnouncement(userId, input) {
    const title = typeof input.title === 'string' ? input.title.trim() : '';
    const body = typeof input.body === 'string' ? input.body.trim() : '';
    const category = typeof input.category === 'string' ? input.category.trim() : '';
    const priority = input.priority || 'Normal';
    if (!title || title.length > 180 || !body || body.length > 12000 || !category || category.length > 60 || !['Normal', 'Important', 'Urgent', 'Critical'].includes(priority)) return { success: false, reason: 'invalid_input' };
    const profile = await getPublisherProfile(userId);
    if (!profile) return { success: false, reason: 'not_authorized' };
    const audience = profile.scope_type === 'Barangay' ? 'Barangay' : 'Public';
    const barangayId = profile.scope_type === 'Barangay' ? profile.barangay_id : null;
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    if (expiresAt && (!Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date())) return { success: false, reason: 'invalid_expiry' };
    const result = await pool.query(
        `INSERT INTO public.emrs_announcements
         (title, body, category, priority, audience, barangay_id, publication_status, created_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'PendingApproval', $7, $8)
         RETURNING announcement_id, title, publication_status, created_at`,
        [title, body, category, priority, audience, barangayId, userId, expiresAt]
    );
    return { success: true, announcement: result.rows[0] };
}

async function listPendingAnnouncements() {
    const result = await pool.query(
        `SELECT a.announcement_id, a.title, a.body, a.category, a.priority, a.audience,
                a.barangay_id, b.barangay_name, a.created_by, a.created_at,
                p.official_type, p.organization_name, COALESCE(CONCAT_WS(' ', rp.first_name, rp.middle_name, rp.surname), rr.full_name) AS full_name
         FROM public.emrs_announcements a
         LEFT JOIN public.barangays b ON b.barangay_id = a.barangay_id
         LEFT JOIN public.emrs_official_publishers p ON p.user_id = a.created_by
         LEFT JOIN public.resident_profiles rp ON rp.user_id = a.created_by
         LEFT JOIN LATERAL (SELECT full_name FROM public.registration_requests r WHERE r.user_id = a.created_by ORDER BY submitted_at DESC LIMIT 1) rr ON TRUE
         WHERE a.publication_status = 'PendingApproval'
         ORDER BY a.created_at ASC`
    );
    return result.rows;
}

async function reviewAnnouncement(announcementId, administratorId, decision, reason = '') {
    if (!Number.isInteger(announcementId) || announcementId <= 0 || !['Publish', 'Reject'].includes(decision)) return { success: false, reason: 'invalid_input' };
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const selected = await client.query(`SELECT * FROM public.emrs_announcements WHERE announcement_id = $1 FOR UPDATE`, [announcementId]);
        if (!selected.rowCount || selected.rows[0].publication_status !== 'PendingApproval') { await client.query('ROLLBACK'); return { success: false, reason: 'not_pending' }; }
        const item = selected.rows[0];
        if (decision === 'Publish') {
            await client.query(
                `UPDATE public.emrs_announcements SET publication_status = 'Published', approved_by = $1, approved_at = NOW(), published_at = NOW(), updated_at = NOW() WHERE announcement_id = $2`,
                [administratorId, announcementId]
            );
        } else {
            await client.query(
                `UPDATE public.emrs_announcements SET publication_status = 'Archived', approved_by = $1, approved_at = NOW(), updated_at = NOW() WHERE announcement_id = $2`,
                [administratorId, announcementId]
            );
        }
        await client.query(`INSERT INTO public.activity_logs (actor_user_id, activity_type, description) VALUES ($1, 'Announcement', $2)`, [administratorId, `${decision === 'Publish' ? 'Published' : 'Rejected'} announcement ${announcementId}. ${reason || ''}`]);
        await client.query(`INSERT INTO public.notifications (user_id, message, channel) VALUES ($1, $2, 'In-App')`, [item.created_by, decision === 'Publish' ? `Your announcement "${item.title}" has been approved and published.` : `Your announcement "${item.title}" was not approved.${reason ? ` Reason: ${reason}` : ''}`]);
        await client.query('COMMIT');
        return { success: true };
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
}

module.exports = { searchEligibleResidents, createOfficialPublisher, listOfficialPublishers, reviewOfficialPublisher, getPublisherProfile, listPublisherAnnouncements, submitAnnouncement, listPendingAnnouncements, reviewAnnouncement };
