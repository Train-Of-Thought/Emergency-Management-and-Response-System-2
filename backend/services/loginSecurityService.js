
/* ============================== LOGIN SECURITY SERVICE ============================== */

const pool = require('../config/db');

/* ============================== LOCKOUT CONFIGURATION ============================== */

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MINUTES = 5;

/* ============================== VALIDATE USER ID ============================== */

function validateUserId(userId) {
    if (!Number.isInteger(userId) || userId <= 0) {
        throw new Error('A valid user ID is required.');
    }
}

/* ============================== CHECK ACCOUNT LOCK ============================== */

async function checkAccountLock(userId) {
    validateUserId(userId);

    const result = await pool.query(
        `SELECT
            user_id,
            locked_until,
            failed_login_attempts,
            (locked_until IS NOT NULL AND locked_until > NOW()) AS is_locked
         FROM public.users
         WHERE user_id = $1`,
        [userId]
    );

    if (result.rows.length === 0) {
        return {
            exists: false,
            isLocked: false,
            lockedUntil: null,
            failedAttempts: 0
        };
    }

    const account = result.rows[0];

    return {
        exists: true,
        isLocked: account.is_locked,
        lockedUntil: account.locked_until,
        failedAttempts: account.failed_login_attempts
    };
}

/* ============================== RECORD FAILED LOGIN ============================== */

async function recordFailedLogin(userId) {
    validateUserId(userId);

    const result = await pool.query(
        `UPDATE public.users
         SET
            failed_login_attempts = CASE
                WHEN locked_until IS NOT NULL
                     AND locked_until <= NOW()
                THEN 1
                ELSE failed_login_attempts + 1
            END,

            locked_until = CASE
                WHEN CASE
                    WHEN locked_until IS NOT NULL
                         AND locked_until <= NOW()
                    THEN 1
                    ELSE failed_login_attempts + 1
                END >= $2
                THEN NOW() + ($3 * INTERVAL '1 minute')
                ELSE NULL
            END,

            last_failed_login_at = NOW()

         WHERE user_id = $1
           AND (
                locked_until IS NULL
                OR locked_until <= NOW()
           )

         RETURNING
            user_id,
            failed_login_attempts,
            locked_until,
            last_failed_login_at`,
        [
            userId,
            MAX_FAILED_ATTEMPTS,
            LOCKOUT_DURATION_MINUTES
        ]
    );

    if (result.rows.length === 0) {
        const account = await checkAccountLock(userId);

        if (!account.exists) {
            return {
                exists: false,
                isLocked: false,
                failedAttempts: 0,
                lockedUntil: null
            };
        }

        return {
            exists: true,
            isLocked: account.isLocked,
            failedAttempts: account.failedAttempts,
            lockedUntil: account.lockedUntil
        };
    }

    const account = result.rows[0];

    return {
        exists: true,
        isLocked: account.locked_until !== null,
        failedAttempts: account.failed_login_attempts,
        lockedUntil: account.locked_until,
        lastFailedLoginAt: account.last_failed_login_at
    };
}

/* ============================== RESET FAILED LOGIN ATTEMPTS ============================== */

async function resetFailedLoginAttempts(userId) {
    validateUserId(userId);

    const result = await pool.query(
        `UPDATE public.users
         SET
            failed_login_attempts = 0,
            locked_until = NULL
         WHERE user_id = $1
         RETURNING user_id`,
        [userId]
    );

    return result.rows.length > 0;
}

/* ============================== EXPORT FUNCTIONS ============================== */

module.exports = {
    checkAccountLock,
    recordFailedLogin,
    resetFailedLoginAttempts
};
