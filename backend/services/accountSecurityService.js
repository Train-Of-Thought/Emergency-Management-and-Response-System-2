
/* ============================== ACCOUNT SECURITY SERVICE ============================== */

/* ============================== IMPORT DEPENDENCIES ============================== */

const pool = require('../config/db');

/* ============================== ACCOUNT STATUS DEFINITIONS ============================== */

const ACCOUNT_STATUSES = Object.freeze({
    PENDING: 'Pending',
    ACTIVE: 'Active',
    SUSPENDED: 'Suspended'
});

/* ============================== ACCOUNT STATUS CHECK ============================== */

async function getAccountStatus(userId) {
    if (!Number.isInteger(Number(userId)) || Number(userId) <= 0) {
        throw new Error('A valid user ID is required.');
    }

    const result = await pool.query(
        `SELECT u.user_id, u.role_id, u.account_status,
                iv_latest.identity_status
         FROM public.users u
         LEFT JOIN LATERAL (
             SELECT iv.verification_status AS identity_status
             FROM public.identity_verifications iv
             WHERE iv.user_id = u.user_id
             ORDER BY iv.submitted_at DESC, iv.verification_id DESC
             LIMIT 1
         ) iv_latest ON TRUE
         WHERE u.user_id = $1`,
        [Number(userId)]
    );

    if (result.rowCount === 0) {
        return null;
    }

    return result.rows[0];
}

/* ============================== RESIDENT IDENTITY APPROVAL CHECK ============================== */

async function getResidentIdentityStatus(userId) {
    if (!Number.isInteger(Number(userId)) || Number(userId) <= 0) {
        throw new Error('A valid user ID is required.');
    }

    const result = await pool.query(
        `SELECT verification_status
         FROM public.identity_verifications
         WHERE user_id = $1
         ORDER BY submitted_at DESC, verification_id DESC
         LIMIT 1`,
        [Number(userId)]
    );

    return result.rowCount ? result.rows[0].verification_status : null;
}

async function isResidentIdentityApproved(userId) {
    return (await getResidentIdentityStatus(userId)) === 'Approved';
}

/* ============================== ACCOUNT ACCESS CHECK ============================== */

async function isAccountActive(userId) {
    const account = await getAccountStatus(userId);

    return Boolean(
        account &&
        account.account_status === ACCOUNT_STATUSES.ACTIVE
    );
}


/* ============================== ACCOUNT SUSPENSION ============================== */

async function suspendAccount(userId) {
    if (!Number.isInteger(Number(userId)) || Number(userId) <= 0) {
        throw new Error('A valid user ID is required.');
    }

    const client = await pool.connect();

    let transactionStarted = false;

    try {
        /* ============================== BEGIN TRANSACTION ============================== */

        await client.query('BEGIN');
        transactionStarted = true;

        /* ============================== LOCK ACCOUNT RECORD ============================== */

        const accountResult = await client.query(
            `SELECT user_id, account_status
             FROM public.users
             WHERE user_id = $1
             FOR UPDATE`,
            [Number(userId)]
        );

        if (accountResult.rowCount === 0) {
            await client.query('ROLLBACK');
            transactionStarted = false;

            return {
                success: false,
                reason: 'account_not_found'
            };
        }

        const previousStatus =
            accountResult.rows[0].account_status;

        /* ============================== UPDATE ACCOUNT STATUS ============================== */

        await client.query(
            `UPDATE public.users
             SET account_status = $1,
                 updated_at = NOW()
             WHERE user_id = $2`,
            [
                ACCOUNT_STATUSES.SUSPENDED,
                Number(userId)
            ]
        );

        /* ============================== REVOKE EXISTING SESSIONS ============================== */

        const sessionResult = await client.query(
            `DELETE FROM public.user_sessions
             WHERE sess ->> 'userId' = $1`,
            [String(userId)]
        );

        /* ============================== COMMIT TRANSACTION ============================== */

        await client.query('COMMIT');
        transactionStarted = false;

        return {
            success: true,
            userId: Number(userId),
            previousStatus,
            accountStatus: ACCOUNT_STATUSES.SUSPENDED,
            revokedSessions: sessionResult.rowCount
        };

    } catch (error) {
        /* ============================== ROLLBACK ON FAILURE ============================== */

        if (transactionStarted) {
            try {
                await client.query('ROLLBACK');
            } catch (rollbackError) {
                console.error(
                    'Account suspension rollback failed:',
                    rollbackError.message
                );
            }
        }

        throw error;

    } finally {
        /* ============================== RELEASE DATABASE CONNECTION ============================== */

        client.release();
    }
}


/* ============================== EXPORT ACCOUNT SECURITY FUNCTIONS ============================== */

module.exports = {
    ACCOUNT_STATUSES,
    getAccountStatus,
    getResidentIdentityStatus,
    isResidentIdentityApproved,
    isAccountActive,
    suspendAccount
};
