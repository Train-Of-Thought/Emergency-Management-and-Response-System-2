
/* ============================== IMPORT DEPENDENCIES ============================== */

const pool = require('../config/db');
const accountSecurityService = require('./accountSecurityService');
const crypto = require('crypto');
const { hashCredential } = require('./authService');
const { normalizeMobileNumber } = require('../util/mobileNumber');

/* ============================== INCIDENT CATEGORY MANAGEMENT ============================== */

async function listIncidentCategories(includeInactive = true) {
    const result = await pool.query(
        `SELECT category_id, category_name, description, is_active
         FROM public.incident_categories
         WHERE ($1::boolean = TRUE OR is_active = TRUE)
         ORDER BY is_active DESC, category_name`,
        [Boolean(includeInactive)]
    );
    return result.rows;
}

async function createIncidentCategory(input = {}) {
    const name = typeof input.categoryName === 'string' ? input.categoryName.trim() : '';
    const description = typeof input.description === 'string' ? input.description.trim() : '';

    if (!name || name.length > 100 || description.length > 2000) {
        return { success: false, reason: 'invalid_input' };
    }

    try {
        const result = await pool.query(
            `INSERT INTO public.incident_categories
                (category_name, description, is_active)
             VALUES ($1, $2, TRUE)
             RETURNING category_id, category_name, description, is_active`,
            [name, description || null]
        );

        return { success: true, category: result.rows[0] };
    } catch (error) {
        if (error.code === '23505') {
            return { success: false, reason: 'duplicate_name' };
        }
        throw error;
    }
}

async function updateIncidentCategory(categoryId, input = {}) {
    const name = typeof input.categoryName === 'string' ? input.categoryName.trim() : '';
    const description = typeof input.description === 'string' ? input.description.trim() : '';

    if (
        !Number.isInteger(Number(categoryId)) ||
        Number(categoryId) <= 0 ||
        !name ||
        name.length > 100 ||
        description.length > 2000
    ) {
        return { success: false, reason: 'invalid_input' };
    }

    try {
        const existing = await pool.query(
            'SELECT category_name FROM public.incident_categories WHERE category_id = $1',
            [categoryId]
        );

        if (!existing.rowCount) {
            return { success: false, reason: 'not_found' };
        }

        if (
            existing.rows[0].category_name.toLowerCase() === 'other' &&
            name.toLowerCase() !== 'other'
        ) {
            return { success: false, reason: 'reserved_category' };
        }

        const result = await pool.query(
            `UPDATE public.incident_categories
             SET category_name = $1, description = $2
             WHERE category_id = $3
             RETURNING category_id, category_name, description, is_active`,
            [name, description || null, categoryId]
        );

        return { success: true, category: result.rows[0] };
    } catch (error) {
        if (error.code === '23505') {
            return { success: false, reason: 'duplicate_name' };
        }
        throw error;
    }
}

async function setIncidentCategoryActive(categoryId, isActive) {
    if (
        !Number.isInteger(Number(categoryId)) ||
        Number(categoryId) <= 0 ||
        typeof isActive !== 'boolean'
    ) {
        return { success: false, reason: 'invalid_input' };
    }

    const existing = await pool.query(
        'SELECT category_name FROM public.incident_categories WHERE category_id = $1',
        [categoryId]
    );

    if (!existing.rowCount) {
        return { success: false, reason: 'not_found' };
    }

    if (existing.rows[0].category_name.toLowerCase() === 'other' && !isActive) {
        return { success: false, reason: 'reserved_category' };
    }

    const result = await pool.query(
        `UPDATE public.incident_categories
         SET is_active = $1
         WHERE category_id = $2
         RETURNING category_id, category_name, is_active`,
        [isActive, categoryId]
    );

    return { success: true, category: result.rows[0] };
}

/* ============================== ADMINISTRATOR OVERVIEW ============================== */

async function getOverview() {
    const [accounts, verifications, requests, reportTotals, reportsByCategory] = await Promise.all([
        pool.query(
            `SELECT role_id, account_status, COUNT(*)::integer AS total
             FROM public.users
             GROUP BY role_id, account_status
             ORDER BY role_id, account_status`
        ),
        pool.query(
            `SELECT verification_status, COUNT(*)::integer AS total
             FROM public.identity_verifications
             GROUP BY verification_status`
        ),
        pool.query(
            `SELECT request_status, COUNT(*)::integer AS total
             FROM public.registration_requests
             GROUP BY request_status`
        ),
        pool.query(
            `SELECT COUNT(*)::integer AS total_reports,
                    COUNT(*) FILTER (
                        WHERE status NOT IN ('Resolved', 'Rejected', 'False Alarm')
                    )::integer AS active_reports,
                    COUNT(*) FILTER (
                        WHERE status = 'Resolved'
                    )::integer AS resolved_reports
             FROM public.incident_reports`
        ),
        pool.query(
            `SELECT c.category_name, COUNT(r.report_id)::integer AS total
             FROM public.incident_categories c
             LEFT JOIN public.incident_reports r
                 ON r.category_id = c.category_id
             GROUP BY c.category_id, c.category_name
             ORDER BY c.category_name`
        )
    ]);

    return {
        accounts: accounts.rows,
        identityVerifications: verifications.rows,
        registrationRequests: requests.rows,
        reportTotals: reportTotals.rows[0],
        reportsByCategory: reportsByCategory.rows
    };
}

/* ============================== ACCOUNT DIRECTORY ============================== */

async function listAccounts({ roleId, status, limit = 100, offset = 0 } = {}) {
    const values = [];
    const filters = [];

    if (roleId) {
        values.push(roleId);
        filters.push(`u.role_id = $${values.length}`);
    }

    if (status) {
        values.push(status);
        filters.push(`u.account_status = $${values.length}`);
    }

    values.push(limit, offset);

    const result = await pool.query(
        `SELECT u.user_id, u.role_id, ro.role_name, u.mobile_number,
                u.mobile_verified, u.account_status, u.created_at,
                rp.first_name, rp.middle_name, rp.surname,
                staff_request.full_name AS staff_full_name,
                iv.verification_status AS identity_status,
                sp.staff_type, sp.shift,
                COALESCE(sp.unit_id, responder.unit_id) AS unit_id,
                responder.organization_name, responder.qualifications
         FROM public.users u
         JOIN public.roles ro ON ro.role_id = u.role_id
         LEFT JOIN public.resident_profiles rp ON rp.user_id = u.user_id
         LEFT JOIN public.staff_profiles sp ON sp.user_id = u.user_id
         LEFT JOIN public.responder_profiles responder ON responder.user_id = u.user_id
         LEFT JOIN LATERAL (
             SELECT iv2.verification_status
             FROM public.identity_verifications iv2
             WHERE iv2.user_id = u.user_id
             ORDER BY iv2.submitted_at DESC
             LIMIT 1
         ) iv ON TRUE
         LEFT JOIN LATERAL (
             SELECT rr.full_name
             FROM public.registration_requests rr
             WHERE rr.user_id = u.user_id
             ORDER BY rr.submitted_at DESC
             LIMIT 1
         ) staff_request ON TRUE
         ${filters.length ? `WHERE ${filters.join(' AND ')}` : ''}
         ORDER BY u.created_at DESC
         LIMIT $${values.length - 1} OFFSET $${values.length}`,
        values
    );

    return result.rows;
}

/* ============================== DIRECT STAFF ACCOUNT CREATION ============================== */

async function createStaffAccount(input, adminId) {
    const roleId = Number(input.roleId);
    const fullName = typeof input.fullName === 'string' ? input.fullName.trim() : '';
    const mobileNumber = normalizeMobileNumber(input.mobileNumber);
    const staffType = typeof input.staffType === 'string' ? input.staffType.trim() : '';
    const shift = typeof input.shift === 'string' ? input.shift.trim() : null;

    const unitId =
        input.unitId === undefined || input.unitId === null || input.unitId === ''
            ? null
            : Number(input.unitId);

    if (
        ![2, 3, 5].includes(roleId) ||
        !fullName ||
        fullName.length > 160 ||
        !mobileNumber ||
        !staffType ||
        staffType.length > 50 ||
        (shift && shift.length > 50) ||
        (unitId !== null && (!Number.isInteger(unitId) || unitId <= 0)) ||
        input.mobileVerified !== true
    ) {
        return { success: false, reason: 'invalid_input' };
    }

    const temporaryPassword = crypto.randomBytes(12).toString('base64url');
    const passwordHash = await hashCredential(temporaryPassword);
    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        if (unitId !== null) {
            const unit = await client.query(
                `SELECT unit_id
                 FROM public.response_units
                 WHERE unit_id = $1
                   AND is_active = TRUE
                   AND availability_status <> 'Deployed'`,
                [unitId]
            );

            if (!unit.rowCount) {
                await client.query('ROLLBACK');
                return { success: false, reason: 'invalid_unit' };
            }
        }

        const user = await client.query(
            `INSERT INTO public.users
                (role_id, mobile_number, mpin_hash, password_hash,
                 mobile_verified, account_status)
             VALUES ($1, $2, NULL, $3, TRUE, 'Active')
             RETURNING user_id`,
            [roleId, mobileNumber, passwordHash]
        );

        const userId = user.rows[0].user_id;

        if (roleId === 5) {
            const organizationName =
                typeof input.organizationName === 'string'
                    ? input.organizationName.trim().slice(0, 160)
                    : '';

            const qualifications =
                typeof input.qualifications === 'string'
                    ? input.qualifications.trim().slice(0, 1000)
                    : '';

            await client.query(
                `INSERT INTO public.responder_profiles
                    (user_id, unit_id, organization_name, qualifications, is_independent)
                 VALUES ($1, $2, $3, $4, $5)`,
                [
                    userId,
                    unitId,
                    organizationName || null,
                    qualifications || null,
                    unitId === null
                ]
            );
        } else {
            await client.query(
                `INSERT INTO public.staff_profiles
                    (user_id, unit_id, staff_type, shift)
                 VALUES ($1, $2, $3, $4)`,
                [userId, roleId === 2 ? unitId : null, staffType, shift || null]
            );
        }

        await client.query(
            `INSERT INTO public.registration_requests
                (user_id, requested_role_id, reviewed_by, request_type, full_name,
                 mobile_number, details, request_status, reviewed_at)
             VALUES ($1, $2, $3, 'Direct Creation', $4, $5, $6, 'Approved', NOW())`,
            [
                userId,
                roleId,
                adminId,
                fullName,
                mobileNumber,
                `Created directly by Administrator. Staff type: ${staffType}. Shift: ${shift || 'Not specified'}.`
            ]
        );

        await client.query(
            `INSERT INTO public.activity_logs
                (actor_user_id, activity_type, description)
             VALUES ($1, 'Account', $2)`,
            [
                adminId,
                `Created ${roleId === 2 ? 'Personnel' : roleId === 3 ? 'Dispatcher' : 'Responder'} account ${userId}.`
            ]
        );

        await client.query('COMMIT');

        return { success: true, userId, mobileNumber, temporaryPassword };

    } catch (error) {
        await client.query('ROLLBACK');

        if (error.code === '23505') {
            return { success: false, reason: 'mobile_already_registered' };
        }

        throw error;
    } finally {
        client.release();
    }
}

/* ============================== IDENTITY VERIFICATION QUEUE ============================== */

async function listIdentityVerifications(status = 'Pending') {
    const result = await pool.query(
        `SELECT iv.verification_id, iv.user_id, iv.id_type,
                iv.id_document_path, iv.verification_status, iv.submitted_at,
                iv.reviewed_at, iv.remarks, u.mobile_number,
                rp.first_name, rp.middle_name, rp.surname,
                b.barangay_name, rp.complete_address
         FROM public.identity_verifications iv
         JOIN public.users u ON u.user_id = iv.user_id
         JOIN public.resident_profiles rp ON rp.user_id = iv.user_id
         JOIN public.barangays b ON b.barangay_id = rp.barangay_id
         WHERE iv.verification_status = $1
         ORDER BY iv.submitted_at ASC`,
        [status]
    );

    return result.rows;
}

async function reviewIdentityVerification(verificationId, adminId, status, remarks) {
    if (!['Approved', 'Rejected'].includes(status)) {
        return { success: false, reason: 'invalid_status' };
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const verification = await client.query(
            `SELECT verification_id, user_id, verification_status
             FROM public.identity_verifications
             WHERE verification_id = $1
             FOR UPDATE`,
            [verificationId]
        );

        if (!verification.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'not_found' };
        }

        if (verification.rows[0].verification_status !== 'Pending') {
            await client.query('ROLLBACK');
            return { success: false, reason: 'already_reviewed' };
        }

        await client.query(
            `UPDATE public.identity_verifications
             SET verification_status = $1,
                 reviewed_by = $2,
                 reviewed_at = NOW(),
                 remarks = $3
             WHERE verification_id = $4`,
            [
                status,
                adminId,
                typeof remarks === 'string' ? remarks.trim().slice(0, 1000) || null : null,
                verificationId
            ]
        );

        await client.query(
            `INSERT INTO public.notifications (user_id, message, channel)
             VALUES ($1, $2, 'In-App')`,
            [
                verification.rows[0].user_id,
                status === 'Approved'
                    ? 'Your identity verification has been approved.'
                    : 'Your identity verification was not approved. Please review the remarks and resubmit if permitted.'
            ]
        );

        await client.query(
            `INSERT INTO public.activity_logs
                (actor_user_id, activity_type, description)
             VALUES ($1, 'Verification', $2)`,
            [adminId, `Identity verification ${verificationId} marked ${status}.`]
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

/* ============================== IDENTITY DOCUMENT LOOKUP ============================== */

async function getIdentityDocumentPath(verificationId) {
    const result = await pool.query(
        `SELECT id_document_path
         FROM public.identity_verifications
         WHERE verification_id = $1`,
        [verificationId]
    );

    return result.rows[0]?.id_document_path || null;
}

/* ============================== STAFF REGISTRATION REQUESTS ============================== */

async function listRegistrationRequests(status = 'Pending') {
    const result = await pool.query(
        `SELECT rr.request_id, rr.user_id, rr.requested_role_id,
                ro.role_name AS requested_role, rr.request_type, rr.full_name,
                rr.mobile_number, rr.details, rr.request_status, rr.submitted_at
         FROM public.registration_requests rr
         JOIN public.roles ro ON ro.role_id = rr.requested_role_id
         WHERE rr.request_status = $1
           AND rr.requested_role_id IN (2, 3, 5)
         ORDER BY rr.submitted_at ASC`,
        [status]
    );

    return result.rows;
}

async function reviewRegistrationRequest(requestId, adminId, decision, mobileVerified = false) {
    if (!['Approved', 'Rejected'].includes(decision)) {
        return { success: false, reason: 'invalid_status' };
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const request = await client.query(
            `SELECT request_id, user_id, requested_role_id, request_status,
                    full_name, mobile_number, details
             FROM public.registration_requests
             WHERE request_id = $1
             FOR UPDATE`,
            [requestId]
        );

        if (
            !request.rowCount ||
            ![2, 3, 5].includes(Number(request.rows[0].requested_role_id))
        ) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'not_found' };
        }

        if (request.rows[0].request_status !== 'Pending') {
            await client.query('ROLLBACK');
            return { success: false, reason: 'already_reviewed' };
        }

        let createdAccount = null;

        if (decision === 'Approved' && !request.rows[0].user_id) {
            if (mobileVerified !== true) {
                await client.query('ROLLBACK');
                return { success: false, reason: 'mobile_not_verified' };
            }

            const temporaryPassword = crypto.randomBytes(12).toString('base64url');
            const passwordHash = await hashCredential(temporaryPassword);

            const user = await client.query(
                `INSERT INTO public.users
                    (role_id, mobile_number, mpin_hash, password_hash,
                     mobile_verified, account_status)
                 VALUES ($1, $2, NULL, $3, TRUE, 'Active')
                 RETURNING user_id`,
                [
                    request.rows[0].requested_role_id,
                    request.rows[0].mobile_number,
                    passwordHash
                ]
            );

            const userId = user.rows[0].user_id;
            const detailText = request.rows[0].details || '';

            const staffTypeMatch = detailText.match(/Staff type:\s*([^;]+)/i);
            const shiftMatch = detailText.match(/Shift:\s*([^;]+)/i);

            const staffType =
                staffTypeMatch?.[1]?.trim() ||
                (
                    Number(request.rows[0].requested_role_id) === 2
                        ? 'Emergency Personnel'
                        : Number(request.rows[0].requested_role_id) === 5
                            ? 'Field Responder'
                            : 'Dispatcher'
                );

            const shift = shiftMatch?.[1]?.trim();

            await client.query(
                `INSERT INTO public.staff_profiles
                    (user_id, unit_id, staff_type, shift)
                 VALUES ($1, NULL, $2, $3)`,
                [
                    userId,
                    staffType.slice(0, 50),
                    shift && shift !== 'Not specified' ? shift.slice(0, 50) : null
                ]
            );

            if (Number(request.rows[0].requested_role_id) === 5) {
                const organizationMatch = detailText.match(/Organization:\s*([^;]+)/i);
                const qualificationsMatch = detailText.match(/Qualifications:\s*([^;]+)/i);

                await client.query(
                    `INSERT INTO public.responder_profiles
                        (user_id, unit_id, organization_name, qualifications,
                         is_independent, availability_status)
                     VALUES ($1, NULL, $2, $3, TRUE, 'Available')`,
                    [
                        userId,
                        organizationMatch?.[1]?.trim().slice(0, 160) || null,
                        qualificationsMatch?.[1]?.trim().slice(0, 1000) || null
                    ]
                );
            }

            createdAccount = {
                userId,
                temporaryPassword,
                mobileNumber: request.rows[0].mobile_number
            };

            await client.query(
                `UPDATE public.registration_requests
                 SET user_id = $1,
                     request_status = 'Approved',
                     reviewed_by = $2,
                     reviewed_at = NOW()
                 WHERE request_id = $3`,
                [userId, adminId, requestId]
            );

        } else {
            await client.query(
                `UPDATE public.registration_requests
                 SET request_status = $1,
                     reviewed_by = $2,
                     reviewed_at = NOW()
                 WHERE request_id = $3`,
                [decision, adminId, requestId]
            );

            if (request.rows[0].user_id) {
                await client.query(
                    `UPDATE public.users
                     SET account_status = $1, updated_at = NOW()
                     WHERE user_id = $2
                       AND role_id = $3
                       AND account_status = 'Pending'`,
                    [
                        decision === 'Approved' ? 'Active' : 'Suspended',
                        request.rows[0].user_id,
                        request.rows[0].requested_role_id
                    ]
                );
            }
        }

        await client.query(
            `INSERT INTO public.activity_logs
                (actor_user_id, activity_type, description)
             VALUES ($1, 'Request', $2)`,
            [adminId, `Staff registration request ${requestId} marked ${decision}.`]
        );

        await client.query('COMMIT');

        return { success: true, account: createdAccount };

    } catch (error) {
        await client.query('ROLLBACK');

        if (error.code === '23505') {
            return { success: false, reason: 'mobile_already_registered' };
        }

        throw error;
    } finally {
        client.release();
    }
}

/* ============================== ACCOUNT STATUS MANAGEMENT ============================== */

async function updateAccountStatus(userId, status, adminId) {
    if (!['Active', 'Suspended'].includes(status)) {
        return { success: false, reason: 'invalid_status' };
    }

    const account = await pool.query(
        'SELECT user_id, role_id FROM public.users WHERE user_id = $1',
        [userId]
    );

    if (!account.rowCount || Number(account.rows[0].role_id) === 4) {
        return { success: false, reason: 'not_found' };
    }

    if (status === 'Suspended') {
        const result = await accountSecurityService.suspendAccount(userId);

        if (result.success) {
            await pool.query(
                `INSERT INTO public.activity_logs
                    (actor_user_id, activity_type, description)
                 VALUES ($1, 'Account', $2)`,
                [adminId, `Account ${userId} suspended.`]
            );
        }

        return result;
    }

    const result = await pool.query(
        `UPDATE public.users
         SET account_status = 'Active', updated_at = NOW()
         WHERE user_id = $1
           AND account_status = 'Suspended'
         RETURNING user_id`,
        [userId]
    );

    if (result.rowCount) {
        await pool.query(
            `INSERT INTO public.activity_logs
                (actor_user_id, activity_type, description)
             VALUES ($1, 'Account', $2)`,
            [adminId, `Account ${userId} reactivated.`]
        );
    }

    return {
        success: result.rowCount > 0,
        reason: result.rowCount ? null : 'unchanged'
    };
}

/* ============================== RESPONSE UNIT MANAGEMENT ============================== */

function normalizeUnitInput(input = {}) {
    const unitCode = typeof input.unitCode === 'string'
        ? input.unitCode.trim().toUpperCase()
        : '';

    const unitType = typeof input.unitType === 'string'
        ? input.unitType.trim()
        : '';

    if (
        !/^[A-Z0-9][A-Z0-9_-]{1,49}$/.test(unitCode) ||
        !unitType ||
        unitType.length > 80
    ) {
        return null;
    }

    return { unitCode, unitType };
}

async function getResponseUnitManagement() {
    const [units, personnel] = await Promise.all([
        pool.query(
            `SELECT ru.unit_id, ru.unit_code, ru.unit_type, ru.availability_status,
                    ru.is_active,
                    CASE WHEN EXISTS (
                        SELECT 1
                        FROM public.dispatches d
                        WHERE d.unit_id = ru.unit_id
                          AND d.dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
                    ) THEN 'Deployed' ELSE ru.availability_status END AS effective_status,
                    COUNT(DISTINCT account.user_id)::integer AS personnel_count,
                    COALESCE(
                        json_agg(DISTINCT jsonb_build_object(
                            'user_id', account.user_id,
                            'full_name', COALESCE(staff.full_name, 'Personnel #' || account.user_id),
                            'mobile_number', account.mobile_number,
                            'staff_type', sp.staff_type,
                            'shift', sp.shift
                        )) FILTER (WHERE account.user_id IS NOT NULL),
                        '[]'::json
                    ) AS personnel
             FROM public.response_units ru
             LEFT JOIN public.staff_profiles sp ON sp.unit_id = ru.unit_id
             LEFT JOIN public.users account ON account.user_id = sp.user_id
                 AND account.role_id = 2
                 AND account.account_status = 'Active'
             LEFT JOIN LATERAL (
                 SELECT rr.full_name
                 FROM public.registration_requests rr
                 WHERE rr.user_id = account.user_id
                 ORDER BY rr.submitted_at DESC
                 LIMIT 1
             ) staff ON TRUE
             GROUP BY ru.unit_id
             ORDER BY ru.unit_code`
        ),

        pool.query(
            `SELECT u.user_id, u.mobile_number, sp.staff_type, sp.shift,
                    COALESCE(sp.unit_id, responder.unit_id) AS unit_id,
                    responder.organization_name, responder.qualifications,
                    COALESCE(staff.full_name, 'Personnel #' || u.user_id) AS full_name
             FROM public.users u
             JOIN public.staff_profiles sp ON sp.user_id = u.user_id

             /* FIX: provide the responder alias referenced by the SELECT list */
             LEFT JOIN public.responder_profiles responder
                 ON responder.user_id = u.user_id

             LEFT JOIN LATERAL (
                 SELECT rr.full_name
                 FROM public.registration_requests rr
                 WHERE rr.user_id = u.user_id
                 ORDER BY rr.submitted_at DESC
                 LIMIT 1
             ) staff ON TRUE
             WHERE u.role_id = 2
               AND u.account_status = 'Active'
             ORDER BY full_name`
        )
    ]);

    return {
        units: units.rows,
        personnel: personnel.rows
    };
}

async function createResponseUnit(input, adminId) {
    const normalized = normalizeUnitInput(input);

    if (!normalized) {
        return { success: false, reason: 'invalid_input' };
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const result = await client.query(
            `INSERT INTO public.response_units
                (unit_code, unit_type, availability_status, is_active)
             VALUES ($1, $2, 'Available', TRUE)
             RETURNING unit_id, unit_code, unit_type, availability_status, is_active`,
            [normalized.unitCode, normalized.unitType]
        );

        await client.query(
            `INSERT INTO public.activity_logs
                (actor_user_id, activity_type, description)
             VALUES ($1, 'Account', $2)`,
            [adminId, `Created response unit ${normalized.unitCode} (${normalized.unitType}).`]
        );

        await client.query('COMMIT');

        return { success: true, unit: result.rows[0] };

    } catch (error) {
        await client.query('ROLLBACK');

        if (error.code === '23505') {
            return { success: false, reason: 'unit_code_exists' };
        }

        throw error;
    } finally {
        client.release();
    }
}

async function updateResponseUnit(unitId, input, adminId) {
    const normalized = normalizeUnitInput(input);
    const availabilityStatus = input.availabilityStatus;
    const isActive = input.isActive;

    if (
        !normalized ||
        !['Available', 'Offline'].includes(availabilityStatus) ||
        typeof isActive !== 'boolean'
    ) {
        return { success: false, reason: 'invalid_input' };
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const unit = await client.query(
            `SELECT unit_id, unit_code, availability_status, is_active
             FROM public.response_units
             WHERE unit_id = $1
             FOR UPDATE`,
            [unitId]
        );

        if (!unit.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'not_found' };
        }

        const activeDispatch = await client.query(
            `SELECT 1
             FROM public.dispatches
             WHERE unit_id = $1
               AND dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
             LIMIT 1`,
            [unitId]
        );

        if (activeDispatch.rowCount && (availabilityStatus !== 'Available' || !isActive)) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'active_dispatch' };
        }

        if (!isActive) {
            const assignedPersonnel = await client.query(
                `SELECT 1
                 FROM public.staff_profiles sp
                 JOIN public.users u ON u.user_id = sp.user_id
                 WHERE sp.unit_id = $1
                   AND u.role_id = 2
                   AND u.account_status = 'Active'
                 LIMIT 1`,
                [unitId]
            );

            if (assignedPersonnel.rowCount) {
                await client.query('ROLLBACK');
                return { success: false, reason: 'personnel_assigned' };
            }
        }

        const effectiveStatus = activeDispatch.rowCount
            ? 'Deployed'
            : availabilityStatus;

        const updated = await client.query(
            `UPDATE public.response_units
             SET unit_code = $1,
                 unit_type = $2,
                 availability_status = $3,
                 is_active = $4
             WHERE unit_id = $5
             RETURNING unit_id, unit_code, unit_type, availability_status, is_active`,
            [
                normalized.unitCode,
                normalized.unitType,
                effectiveStatus,
                isActive,
                unitId
            ]
        );

        await client.query(
            `INSERT INTO public.activity_logs
                (actor_user_id, activity_type, description)
             VALUES ($1, 'Account', $2)`,
            [adminId, `Updated response unit ${unit.rows[0].unit_code} (ID ${unitId}).`]
        );

        await client.query('COMMIT');

        return { success: true, unit: updated.rows[0] };

    } catch (error) {
        await client.query('ROLLBACK');

        if (error.code === '23505') {
            return { success: false, reason: 'unit_code_exists' };
        }

        throw error;
    } finally {
        client.release();
    }
}

async function assignPersonnelToUnit(userId, unitId, adminId) {
    if (
        !Number.isInteger(userId) ||
        userId <= 0 ||
        (unitId !== null && (!Number.isInteger(unitId) || unitId <= 0))
    ) {
        return { success: false, reason: 'invalid_input' };
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const personnel = await client.query(
            `SELECT u.user_id, u.account_status, sp.unit_id AS current_unit_id
             FROM public.users u
             JOIN public.staff_profiles sp ON sp.user_id = u.user_id
             WHERE u.user_id = $1
               AND u.role_id = 2
             FOR UPDATE OF u, sp`,
            [userId]
        );

        if (!personnel.rowCount || personnel.rows[0].account_status !== 'Active') {
            await client.query('ROLLBACK');
            return { success: false, reason: 'personnel_not_found' };
        }

        const currentUnitId = personnel.rows[0].current_unit_id;

        if (currentUnitId !== null && currentUnitId !== unitId) {
            const currentUnitActive = await client.query(
                `SELECT 1
                 FROM public.dispatches
                 WHERE unit_id = $1
                   AND dispatch_status NOT IN ('Completed', 'Cancelled', 'Unable to Respond')
                 LIMIT 1`,
                [currentUnitId]
            );

            if (currentUnitActive.rowCount) {
                await client.query('ROLLBACK');
                return { success: false, reason: 'personnel_unit_deployed' };
            }
        }

        if (unitId !== null) {
            const unit = await client.query(
                `SELECT unit_id, availability_status
                 FROM public.response_units
                 WHERE unit_id = $1
                   AND is_active = TRUE
                 FOR UPDATE`,
                [unitId]
            );

            if (!unit.rowCount) {
                await client.query('ROLLBACK');
                return { success: false, reason: 'unit_not_found' };
            }

            if (unit.rows[0].availability_status === 'Deployed') {
                await client.query('ROLLBACK');
                return { success: false, reason: 'unit_deployed' };
            }
        }

        await client.query(
            'UPDATE public.staff_profiles SET unit_id = $1 WHERE user_id = $2',
            [unitId, userId]
        );

        await client.query(
            `INSERT INTO public.activity_logs
                (actor_user_id, activity_type, description)
             VALUES ($1, 'Account', $2)`,
            [
                adminId,
                unitId === null
                    ? `Removed Personnel account ${userId} from its response unit.`
                    : `Assigned Personnel account ${userId} to response unit ${unitId}.`
            ]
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

/* ============================== ADMINISTRATIVE ACTIVITY LOGS ============================== */

async function listActivityLogs({ type, limit = 100 } = {}) {
    const values = [];
    let filter = '';

    if (type) {
        values.push(type);
        filter = `WHERE al.activity_type = $${values.length}`;
    }

    values.push(limit);

    const result = await pool.query(
        `SELECT al.log_id, al.activity_type, al.description, al.created_at,
                al.actor_user_id, u.mobile_number, ro.role_name
         FROM public.activity_logs al
         LEFT JOIN public.users u ON u.user_id = al.actor_user_id
         LEFT JOIN public.roles ro ON ro.role_id = u.role_id
         ${filter}
         ORDER BY al.created_at DESC
         LIMIT $${values.length}`,
        values
    );

    return result.rows;
}

module.exports = {
    listIncidentCategories,
    createIncidentCategory,
    updateIncidentCategory,
    setIncidentCategoryActive,
    getOverview,
    listAccounts,
    createStaffAccount,
    listIdentityVerifications,
    reviewIdentityVerification,
    getIdentityDocumentPath,
    listRegistrationRequests,
    reviewRegistrationRequest,
    updateAccountStatus,
    listActivityLogs,
    getResponseUnitManagement,
    createResponseUnit,
    updateResponseUnit,
    assignPersonnelToUnit
};
