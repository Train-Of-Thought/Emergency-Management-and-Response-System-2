/* ============================== INITIAL ADMINISTRATOR BOOTSTRAP ============================== */

require('dotenv').config();

const pool = require('./config/db');
const { hashCredential } = require('./services/authService');
const { normalizeMobileNumber } = require('./util/mobileNumber');

async function createInitialAdministrator() {
    if (process.env.ALLOW_INITIAL_ADMIN_BOOTSTRAP !== 'true') {
        throw new Error('Set ALLOW_INITIAL_ADMIN_BOOTSTRAP=true temporarily in .env to run this one-time setup utility.');
    }

    const fullName = (process.env.ADMIN_FULL_NAME || '').trim();
    const mobileNumber = normalizeMobileNumber(process.env.ADMIN_MOBILE_NUMBER);
    const password = process.env.ADMIN_PASSWORD || '';

    if (!fullName || fullName.length > 160 || !mobileNumber ||
        password.length < 12 || password.length > 128 ||
        !/[A-Za-z]/.test(password) || !/\d/.test(password) ||
        process.env.ADMIN_MOBILE_VERIFIED !== 'true') {
        throw new Error('Set ADMIN_FULL_NAME, ADMIN_MOBILE_NUMBER, a strong ADMIN_PASSWORD, and ADMIN_MOBILE_VERIFIED=true.');
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const existingAdmin = await client.query(
            'SELECT user_id FROM public.users WHERE role_id = 4 LIMIT 1'
        );
        if (existingAdmin.rowCount) {
            await client.query('ROLLBACK');
            throw new Error('An Administrator account already exists. This utility can only create the first one.');
        }
        const passwordHash = await hashCredential(password);
        const user = await client.query(
            `INSERT INTO public.users
                (role_id, mobile_number, mpin_hash, password_hash, mobile_verified, account_status)
             VALUES (4, $1, NULL, $2, TRUE, 'Active')
             RETURNING user_id`,
            [mobileNumber, passwordHash]
        );
        const userId = user.rows[0].user_id;
        await client.query(
            `INSERT INTO public.registration_requests
                (user_id, requested_role_id, request_type, full_name, mobile_number,
                 details, request_status, reviewed_at)
             VALUES ($1, 4, 'Initial Admin Provisioning', $2, $3,
                     'Initial Administrator account created through the local setup utility.',
                     'Approved', NOW())`,
            [userId, fullName, mobileNumber]
        );
        await client.query(
            `INSERT INTO public.activity_logs (actor_user_id, activity_type, description)
             VALUES ($1, 'Account', 'Initial Administrator account provisioned.')`,
            [userId]
        );
        await client.query('COMMIT');
        console.log(`Initial Administrator account created. User ID: ${userId}`);
        console.log('Remove the temporary ADMIN_* and ALLOW_INITIAL_ADMIN_BOOTSTRAP entries from .env.');
    } catch (error) {
        try { await client.query('ROLLBACK'); } catch (_) {}
        throw error;
    } finally {
        client.release();
    }
}

createInitialAdministrator()
    .catch(error => {
        console.error('Administrator bootstrap failed:', error.message);
        process.exitCode = 1;
    })
    .finally(async () => pool.end());
