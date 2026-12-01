
/* ============================== MFA SERVICE ============================== */

const pool = require('../config/db');
const crypto = require('crypto');
const qrcode = require('qrcode');
const {
    generateSecret,
    generateURI,
    verifySync
} = require('otplib');

const {
    encrypt,
    decrypt
} = require('../util/encryption');

/* ============================== MFA CONFIGURATION ============================== */

const MFA_ISSUER = 'Emergency Management and Response System';
const MFA_PERIOD_SECONDS = 30;
const MFA_DIGITS = 6;
const MFA_ALGORITHM = 'sha1';

/* ============================== VALIDATE USER ID ============================== */

function validateUserId(userId) {
    return (
        Number.isInteger(Number(userId)) &&
        Number(userId) > 0
    );
}

/* ============================== VERIFY TOTP ============================== */

function verifyAuthenticatorCode(secret, code) {
    if (
        typeof code !== 'string' ||
        !/^\d{6}$/.test(code)
    ) {
        return null;
    }

    const result = verifySync({
        secret,
        token: code,
        strategy: 'totp',
        algorithm: MFA_ALGORITHM,
        digits: MFA_DIGITS,
        period: MFA_PERIOD_SECONDS,

        // Accept the current or immediately previous time step.
        // Future time steps are not accepted.
        epochTolerance: [MFA_PERIOD_SECONDS, 0]
    });

    if (!result.valid || !Number.isSafeInteger(result.timeStep)) {
        return null;
    }

    return result.timeStep;
}

/* ============================== BEGIN MFA ENROLLMENT ============================== */

async function beginEnrollment(userId, accountLabel) {
    if (!validateUserId(userId)) {
        return {
            success: false,
            reason: 'INVALID_USER'
        };
    }

    if (
        typeof accountLabel !== 'string' ||
        accountLabel.trim().length === 0 ||
        accountLabel.length > 255
    ) {
        return {
            success: false,
            reason: 'INVALID_ACCOUNT_LABEL'
        };
    }

    const client = await pool.connect();

    let transactionStarted = false;

    try {
        await client.query('BEGIN');
        transactionStarted = true;

        // Lock the account to prevent concurrent enrollment changes.
        const userResult = await client.query(
            `SELECT user_id
             FROM public.users
             WHERE user_id = $1
             FOR UPDATE`,
            [Number(userId)]
        );

        if (userResult.rows.length === 0) {
            await client.query('ROLLBACK');
            transactionStarted = false;

            return {
                success: false,
                reason: 'USER_NOT_FOUND'
            };
        }

        const existingResult = await client.query(
            `SELECT is_enabled
             FROM public.user_mfa
             WHERE user_id = $1
             FOR UPDATE`,
            [Number(userId)]
        );

        if (
            existingResult.rows.length > 0 &&
            existingResult.rows[0].is_enabled
        ) {
            await client.query('ROLLBACK');
            transactionStarted = false;

            return {
                success: false,
                reason: 'MFA_ALREADY_ENABLED'
            };
        }

        const secret = generateSecret();

        const uri = generateURI({
            strategy: 'totp',
            issuer: MFA_ISSUER,
            label: accountLabel.trim(),
            secret,
            algorithm: MFA_ALGORITHM,
            digits: MFA_DIGITS,
            period: MFA_PERIOD_SECONDS
        });

        const qrCodeDataURL = await qrcode.toDataURL(uri);

        const encryptedSecret = encrypt(secret);

        await client.query(
            `INSERT INTO public.user_mfa (
                user_id,
                mfa_secret_encrypted,
                is_enabled,
                confirmed_at,
                created_at,
                last_used_step
             )
             VALUES ($1, $2, FALSE, NULL, CURRENT_TIMESTAMP, NULL)
             ON CONFLICT (user_id)
             DO UPDATE SET
                mfa_secret_encrypted = EXCLUDED.mfa_secret_encrypted,
                is_enabled = FALSE,
                confirmed_at = NULL,
                created_at = CURRENT_TIMESTAMP,
                last_used_step = NULL
             WHERE public.user_mfa.is_enabled = FALSE`,
            [
                Number(userId),
                encryptedSecret
            ]
        );

        await client.query('COMMIT');
        transactionStarted = false;

        return {
            success: true,
            qrCodeDataURL,
            manualEntryKey: secret
        };

    } catch (error) {
        if (transactionStarted) {
            try {
                await client.query('ROLLBACK');
            } catch (rollbackError) {
                console.error(
                    'MFA enrollment rollback failed:',
                    rollbackError.message
                );
            }
        }

        throw error;

    } finally {
        client.release();
    }
}

/* ============================== CONFIRM MFA ENROLLMENT ============================== */

async function confirmEnrollment(userId, code) {
    if (!validateUserId(userId)) {
        return {
            success: false,
            reason: 'INVALID_USER'
        };
    }

    const client = await pool.connect();

    let transactionStarted = false;

    try {
        await client.query('BEGIN');
        transactionStarted = true;

        const result = await client.query(
            `SELECT
                mfa_secret_encrypted,
                is_enabled,
                last_used_step
             FROM public.user_mfa
             WHERE user_id = $1
             FOR UPDATE`,
            [Number(userId)]
        );

        if (result.rows.length === 0) {
            await client.query('COMMIT');
            transactionStarted = false;

            return {
                success: false,
                reason: 'MFA_ENROLLMENT_NOT_FOUND'
            };
        }

        const record = result.rows[0];

        if (record.is_enabled) {
            await client.query('COMMIT');
            transactionStarted = false;

            return {
                success: false,
                reason: 'MFA_ALREADY_ENABLED'
            };
        }

        const secret = decrypt(record.mfa_secret_encrypted);
        const timeStep = verifyAuthenticatorCode(secret, code);

        if (timeStep === null) {
            await client.query('COMMIT');
            transactionStarted = false;

            return {
                success: false,
                reason: 'INVALID_AUTHENTICATOR_CODE'
            };
        }

        await client.query(
            `UPDATE public.user_mfa
             SET
                is_enabled = TRUE,
                confirmed_at = CURRENT_TIMESTAMP,
                last_used_step = $2
             WHERE user_id = $1`,
            [
                Number(userId),
                timeStep
            ]
        );

        await client.query('COMMIT');
        transactionStarted = false;

        return {
            success: true,
            reason: 'MFA_ENABLED'
        };

    } catch (error) {
        if (transactionStarted) {
            try {
                await client.query('ROLLBACK');
            } catch (rollbackError) {
                console.error(
                    'MFA confirmation rollback failed:',
                    rollbackError.message
                );
            }
        }

        throw error;

    } finally {
        client.release();
    }
}

/* ============================== VERIFY MFA LOGIN ============================== */

async function verifyMFA(userId, code) {
    if (!validateUserId(userId)) {
        return {
            success: false,
            reason: 'INVALID_USER'
        };
    }

    const client = await pool.connect();

    let transactionStarted = false;

    try {
        await client.query('BEGIN');
        transactionStarted = true;

        const result = await client.query(
            `SELECT
                mfa_secret_encrypted,
                is_enabled,
                confirmed_at,
                last_used_step
             FROM public.user_mfa
             WHERE user_id = $1
             FOR UPDATE`,
            [Number(userId)]
        );

        if (result.rows.length === 0) {
            await client.query('COMMIT');
            transactionStarted = false;

            return {
                success: false,
                reason: 'MFA_NOT_CONFIGURED'
            };
        }

        const record = result.rows[0];

        if (!record.is_enabled || record.confirmed_at === null) {
            await client.query('COMMIT');
            transactionStarted = false;

            return {
                success: false,
                reason: 'MFA_NOT_ENABLED'
            };
        }

        const secret = decrypt(record.mfa_secret_encrypted);
        const timeStep = verifyAuthenticatorCode(secret, code);

        if (timeStep === null) {
            await client.query('COMMIT');
            transactionStarted = false;

            return {
                success: false,
                reason: 'INVALID_AUTHENTICATOR_CODE'
            };
        }

        // Reject a code from a time step already accepted.
        if (
            record.last_used_step !== null &&
            BigInt(timeStep) <= BigInt(record.last_used_step)
        ) {
            await client.query('COMMIT');
            transactionStarted = false;

            return {
                success: false,
                reason: 'AUTHENTICATOR_CODE_ALREADY_USED'
            };
        }

        const updateResult = await client.query(
            `UPDATE public.user_mfa
             SET last_used_step = $2
             WHERE user_id = $1
             AND (
                last_used_step IS NULL
                OR last_used_step < $2
             )`,
            [
                Number(userId),
                timeStep
            ]
        );

        if (updateResult.rowCount !== 1) {
            await client.query('ROLLBACK');
            transactionStarted = false;

            return {
                success: false,
                reason: 'AUTHENTICATOR_CODE_ALREADY_USED'
            };
        }

        await client.query('COMMIT');
        transactionStarted = false;

        return {
            success: true,
            reason: 'MFA_VERIFIED'
        };

    } catch (error) {
        if (transactionStarted) {
            try {
                await client.query('ROLLBACK');
            } catch (rollbackError) {
                console.error(
                    'MFA verification rollback failed:',
                    rollbackError.message
                );
            }
        }

        throw error;

    } finally {
        client.release();
    }
}

/* ============================== CHECK MFA STATUS ============================== */

async function getMFAStatus(userId) {
    if (!validateUserId(userId)) {
        return {
            success: false,
            reason: 'INVALID_USER'
        };
    }

    const result = await pool.query(
        `SELECT
            is_enabled,
            confirmed_at
         FROM public.user_mfa
         WHERE user_id = $1`,
        [Number(userId)]
    );

    if (result.rows.length === 0) {
        return {
            success: true,
            configured: false,
            enabled: false
        };
    }

    return {
        success: true,
        configured: result.rows[0].confirmed_at !== null,
        enabled: result.rows[0].is_enabled
    };
}

/* ============================== EXPORT FUNCTIONS ============================== */

module.exports = {
    beginEnrollment,
    confirmEnrollment,
    verifyMFA,
    getMFAStatus
};
