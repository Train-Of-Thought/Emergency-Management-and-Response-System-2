
/* ============================== OTP SERVICE ============================== */

const crypto = require('crypto');
const pool = require('../config/db');

const {
    normalizeMobileNumber
} = require('../util/mobileNumber');

/* ============================== OTP CONFIGURATION ============================== */

const OTP_LENGTH = 6;
const OTP_EXPIRATION_MINUTES = 5;
const MAX_OTP_ATTEMPTS = 5;

const OTP_RESEND_COOLDOWN_SECONDS = 60;
const OTP_MAX_REQUESTS_PER_HOUR = 5;
const OTP_MAX_REQUESTS_PER_DAY = 10;

const OTP_HMAC_SECRET = process.env.OTP_HMAC_SECRET;

if (!OTP_HMAC_SECRET || !/^[a-fA-F0-9]{64}$/.test(OTP_HMAC_SECRET)) {
    throw new Error('A valid 32-byte OTP_HMAC_SECRET is required.');
}

/* ============================== GENERATE OTP ============================== */

function generateOTP() {
    return crypto.randomInt(0, 1000000)
        .toString()
        .padStart(OTP_LENGTH, '0');
}

/* ============================== HASH OTP ============================== */

function hashOTP(otp) {
    if (
        typeof otp !== 'string' ||
        !/^\d{6}$/.test(otp)
    ) {
        throw new Error('A valid six-digit OTP is required.');
    }

    return crypto
        .createHmac('sha256', OTP_HMAC_SECRET)
        .update(otp)
        .digest('hex');
}

/* ============================== COMPARE OTP HASHES ============================== */

function compareOTP(enteredOTP, storedHash) {
    if (
        typeof enteredOTP !== 'string' ||
        !/^\d{6}$/.test(enteredOTP) ||
        typeof storedHash !== 'string' ||
        !/^[a-fA-F0-9]{64}$/.test(storedHash)
    ) {
        return false;
    }

    const enteredHash = Buffer.from(
        hashOTP(enteredOTP),
        'hex'
    );

    const originalHash = Buffer.from(
        storedHash,
        'hex'
    );

    return crypto.timingSafeEqual(
        enteredHash,
        originalHash
    );
}

/* ============================== CREATE OTP ============================== */

async function createOTP(mobileNumber) {
    const normalizedMobileNumber = normalizeMobileNumber(mobileNumber);

    if (!normalizedMobileNumber) {
        throw new Error('A valid mobile number is required.');
    }

    const otp = generateOTP();
    const otpHash = hashOTP(otp);

    const client = await pool.connect();

    let transactionStarted = false;

    try {
        await client.query('BEGIN');
        transactionStarted = true;

        /* ============================== MOBILE NUMBER LOCK ============================== */

        await client.query(
            'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
            [normalizedMobileNumber]
        );

        /* ============================== CHECK OTP REQUEST LIMITS ============================== */

        const rateLimitResult = await client.query(
            `WITH request_time AS (
                SELECT statement_timestamp() AS checked_at
             )
             SELECT
                MAX(c.created_at) AS latest_request_at,

                COUNT(*) FILTER (
                    WHERE c.created_at >=
                    t.checked_at - INTERVAL '1 hour'
                )::INTEGER AS hourly_count,

                COUNT(*) FILTER (
                    WHERE c.created_at >=
                    t.checked_at - INTERVAL '24 hours'
                )::INTEGER AS daily_count,

                COALESCE(
                    GREATEST(
                        0,
                        CEIL(
                            EXTRACT(
                                EPOCH FROM (
                                    MAX(c.created_at)
                                    + ($2 * INTERVAL '1 second')
                                    - t.checked_at
                                )
                            )
                        )::INTEGER
                    ),
                    0
                ) AS retry_after_seconds

             FROM request_time t

             LEFT JOIN public.mobile_verification_codes c
                ON c.mobile_number = $1
                AND c.created_at >=
                    t.checked_at - INTERVAL '24 hours'

             GROUP BY t.checked_at`,
            [
                normalizedMobileNumber,
                OTP_RESEND_COOLDOWN_SECONDS
            ]
        );

        const rateLimit = rateLimitResult.rows[0];

        /* ============================== ENFORCE RESEND COOLDOWN ============================== */

        if (
            rateLimit.latest_request_at !== null &&
            rateLimit.retry_after_seconds > 0
        ) {
            await client.query('COMMIT');
            transactionStarted = false;

            return {
                success: false,
                reason: 'OTP_COOLDOWN',
                retryAfterSeconds: rateLimit.retry_after_seconds
            };
        }

        /* ============================== ENFORCE HOURLY AND DAILY LIMITS ============================== */

        if (
            rateLimit.hourly_count >= OTP_MAX_REQUESTS_PER_HOUR ||
            rateLimit.daily_count >= OTP_MAX_REQUESTS_PER_DAY
        ) {
            await client.query('COMMIT');
            transactionStarted = false;

            return {
                success: false,
                reason: 'OTP_RATE_LIMITED'
            };
        }

        /* ============================== INVALIDATE PREVIOUS OTP ============================== */

        await client.query(
            `UPDATE public.mobile_verification_codes
             SET invalidated_at = CURRENT_TIMESTAMP
             WHERE mobile_number = $1
             AND verified_at IS NULL
             AND invalidated_at IS NULL`,
            [normalizedMobileNumber]
        );

        /* ============================== INSERT NEW OTP ============================== */

        const result = await client.query(
            `INSERT INTO public.mobile_verification_codes (
                mobile_number,
                otp_hash,
                expires_at,
                created_at
             )
             VALUES (
                $1,
                $2,
                statement_timestamp() +
                    ($3 * INTERVAL '1 minute'),
                statement_timestamp()
             )
             RETURNING verification_id, expires_at`,
            [
                normalizedMobileNumber,
                otpHash,
                OTP_EXPIRATION_MINUTES
            ]
        );

        await client.query('COMMIT');
        transactionStarted = false;

        return {
            success: true,
            verificationId: result.rows[0].verification_id,
            otp,
            expiresAt: result.rows[0].expires_at
        };

    } catch (error) {
        if (transactionStarted) {
            try {
                await client.query('ROLLBACK');
            } catch (rollbackError) {
                console.error(
                    'OTP transaction rollback failed:',
                    rollbackError.message
                );
            }
        }

        throw error;

    } finally {
        client.release();
    }
}

/* ============================== VERIFY OTP ============================== */

async function verifyOTP(mobileNumber, verificationId, enteredOTP) {
    const normalizedMobileNumber = normalizeMobileNumber(mobileNumber);

    if (!normalizedMobileNumber) {
        return {
            success: false,
            reason: 'INVALID_MOBILE_NUMBER'
        };
    }

    if (
        !Number.isInteger(Number(verificationId)) ||
        Number(verificationId) <= 0
    ) {
        return {
            success: false,
            reason: 'INVALID_VERIFICATION_ID'
        };
    }

    if (
        typeof enteredOTP !== 'string' ||
        !/^\d{6}$/.test(enteredOTP)
    ) {
        return {
            success: false,
            reason: 'INVALID_OTP_FORMAT'
        };
    }

    const client = await pool.connect();

    let transactionStarted = false;

    try {
        await client.query('BEGIN');
        transactionStarted = true;

        const result = await client.query(
            `SELECT
                verification_id,
                otp_hash,
                expires_at,
                attempts,
                verified_at,
                invalidated_at
             FROM public.mobile_verification_codes
             WHERE verification_id = $1
             AND mobile_number = $2
             FOR UPDATE`,
            [
                Number(verificationId),
                normalizedMobileNumber
            ]
        );

        if (result.rows.length === 0) {
            await client.query('COMMIT');
            transactionStarted = false;

            return {
                success: false,
                reason: 'VERIFICATION_NOT_FOUND'
            };
        }

        const record = result.rows[0];

        if (record.verified_at !== null) {
            await client.query('COMMIT');
            transactionStarted = false;

            return {
                success: false,
                reason: 'OTP_ALREADY_VERIFIED'
            };
        }

        if (record.invalidated_at !== null) {
            await client.query('COMMIT');
            transactionStarted = false;

            return {
                success: false,
                reason: 'OTP_INVALIDATED'
            };
        }

        if (record.expires_at <= new Date()) {
            await client.query(
                `UPDATE public.mobile_verification_codes
                 SET invalidated_at = CURRENT_TIMESTAMP
                 WHERE verification_id = $1`,
                [verificationId]
            );

            await client.query('COMMIT');
            transactionStarted = false;

            return {
                success: false,
                reason: 'OTP_EXPIRED'
            };
        }

        if (record.attempts >= MAX_OTP_ATTEMPTS) {
            await client.query(
                `UPDATE public.mobile_verification_codes
                 SET invalidated_at = CURRENT_TIMESTAMP
                 WHERE verification_id = $1`,
                [verificationId]
            );

            await client.query('COMMIT');
            transactionStarted = false;

            return {
                success: false,
                reason: 'MAX_ATTEMPTS_REACHED'
            };
        }

        if (!compareOTP(enteredOTP, record.otp_hash)) {
            const updateResult = await client.query(
                `UPDATE public.mobile_verification_codes
                 SET
                    attempts = attempts + 1,
                    invalidated_at = CASE
                        WHEN attempts + 1 >= $2
                        THEN CURRENT_TIMESTAMP
                        ELSE NULL
                    END
                 WHERE verification_id = $1
                 RETURNING attempts`,
                [
                    verificationId,
                    MAX_OTP_ATTEMPTS
                ]
            );

            const attempts = updateResult.rows[0].attempts;

            await client.query('COMMIT');
            transactionStarted = false;

            return {
                success: false,
                reason: attempts >= MAX_OTP_ATTEMPTS
                    ? 'MAX_ATTEMPTS_REACHED'
                    : 'INCORRECT_OTP',
                attemptsRemaining: Math.max(
                    0,
                    MAX_OTP_ATTEMPTS - attempts
                )
            };
        }

        await client.query(
            `UPDATE public.mobile_verification_codes
             SET verified_at = CURRENT_TIMESTAMP
             WHERE verification_id = $1`,
            [verificationId]
        );

        await client.query('COMMIT');
        transactionStarted = false;

        return {
            success: true,
            reason: 'OTP_VERIFIED'
        };

    } catch (error) {
        if (transactionStarted) {
            try {
                await client.query('ROLLBACK');
            } catch (rollbackError) {
                console.error(
                    'OTP verification rollback failed:',
                    rollbackError.message
                );
            }
        }

        throw error;

    } finally {
        client.release();
    }
}

/* ============================== EXPORT FUNCTIONS ============================== */

module.exports = {
    generateOTP,
    hashOTP,
    compareOTP,
    createOTP,
    verifyOTP,
    OTP_EXPIRATION_MINUTES,
    MAX_OTP_ATTEMPTS,
    OTP_RESEND_COOLDOWN_SECONDS,
    OTP_MAX_REQUESTS_PER_HOUR,
    OTP_MAX_REQUESTS_PER_DAY
};
