
/* ============================== OTP WORKFLOW SERVICE ============================== */

const pool = require('../config/db');

const {
    createOTP
} = require('./otpService');

const {
    deliverOTP
} = require('./otpDeliveryService');

const {
    normalizeMobileNumber
} = require('../util/mobileNumber');

/* ============================== REQUEST OTP ============================== */

async function requestOTP(mobileNumber) {

    /* ============================== NORMALIZE MOBILE NUMBER ============================== */

    const normalizedMobileNumber = normalizeMobileNumber(mobileNumber);

    if (!normalizedMobileNumber) {
        throw new Error('A valid mobile number is required.');
    }

    /* ============================== CREATE OTP ============================== */

    const otpResult = await createOTP(normalizedMobileNumber);

        /* ============================== HANDLE OTP CREATION FAILURE ============================== */

    if (!otpResult || otpResult.success !== true) {
        return {
            success: false,
            reason: otpResult?.reason || 'OTP_CREATION_FAILED',
            ...(otpResult?.retryAfterSeconds !== undefined
                ? { retryAfterSeconds: otpResult.retryAfterSeconds }
                : {})
        };
    }

    /* ============================== DELIVER OTP ============================== */

    try {
        const deliveryResult = await deliverOTP(
            normalizedMobileNumber,
            otpResult.otp
        );

        if (
            !deliveryResult ||
            deliveryResult.success !== true
        ) {
            throw new Error('OTP delivery was unsuccessful.');
        }

        /* ============================== SUCCESS RESPONSE ============================== */

        return {
            success: true,
            verificationId: otpResult.verificationId,
            expiresAt: otpResult.expiresAt
        };

    } catch (deliveryError) {

        /* ============================== INVALIDATE UNDELIVERED OTP ============================== */

        try {
            const invalidationResult = await pool.query(
                `UPDATE public.mobile_verification_codes
                 SET invalidated_at = statement_timestamp()
                 WHERE verification_id = $1
                   AND verified_at IS NULL
                   AND invalidated_at IS NULL`,
                [
                    otpResult.verificationId
                ]
            );

            if (invalidationResult.rowCount !== 1) {
                throw new Error('OTP invalidation was unsuccessful.');
            }

        } catch (cleanupError) {
            throw new Error(
                'OTP delivery failed, and the OTP record could not be invalidated.'
            );
        }

        throw new Error(
            'OTP delivery failed. Please request a new code.'
        );
    }
}

/* ============================== EXPORT FUNCTIONS ============================== */

module.exports = {
    requestOTP
};
