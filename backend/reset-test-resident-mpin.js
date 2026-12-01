/* ============================== DEVELOPMENT-ONLY MPIN RESET ============================== */

require('dotenv').config();

const pool = require('./config/db');
const { hashCredential } = require('./services/authService');

async function resetTestResidentMPIN() {
    if (process.env.NODE_ENV === 'production') {
        throw new Error('This development utility cannot run in production.');
    }

    const userId = Number(process.env.TEST_RESIDENT_USER_ID);
    const newMpin = process.env.TEST_RESIDENT_NEW_MPIN;

    if (!Number.isSafeInteger(userId) || userId <= 0 || !/^\d{4}$/.test(newMpin || '')) {
        throw new Error('Set TEST_RESIDENT_USER_ID and TEST_RESIDENT_NEW_MPIN in your local .env before running this utility.');
    }

    const account = await pool.query(
        `SELECT user_id FROM public.users
         WHERE user_id = $1 AND role_id = 1 AND account_status = 'Active'`,
        [userId]
    );
    if (!account.rowCount) throw new Error('The specified active resident account was not found.');

    const mpinHash = await hashCredential(newMpin);
    await pool.query(
        `UPDATE public.users
         SET mpin_hash = $1, updated_at = NOW(), failed_login_attempts = 0,
             locked_until = NULL, last_failed_login_at = NULL
         WHERE user_id = $2 AND role_id = 1`,
        [mpinHash, userId]
    );

    console.log(`Development MPIN reset completed for resident account ${userId}.`);
}

resetTestResidentMPIN()
    .catch(error => {
        console.error('Development MPIN reset failed:', error.message);
        process.exitCode = 1;
    })
    .finally(async () => pool.end());
