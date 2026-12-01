/* ============================== IMPORT DEPENDENCIES ============================== */

const pool = require('../config/db');
const { normalizeMobileNumber } = require('../util/mobileNumber');
const { requestOTP } = require('./otpWorkflowService');
const { verifyOTP } = require('./otpService');
const { hashCredential } = require('./authService');

/* ============================== REQUEST RESIDENT MPIN RESET ============================== */

async function requestMpinReset(mobileNumber) {
    const normalized = normalizeMobileNumber(mobileNumber);
    if (!normalized) return { success: false, reason: 'invalid_mobile' };

    // Send the same generic OTP flow for any valid number so the endpoint
    // does not reveal whether a resident account exists for that number.
    const otp = await requestOTP(normalized);
    if (!otp.success) return otp;
    return { success: true, verificationId: otp.verificationId };
}

/* ============================== COMPLETE RESIDENT MPIN RESET ============================== */

async function completeMpinReset(mobileNumber, verificationId, otp, newMpin) {
    const normalized = normalizeMobileNumber(mobileNumber);
    if (!normalized || !/^\d{6}$/.test(otp || '') || !/^\d{4}$/.test(newMpin || '')) {
        return { success: false, reason: 'invalid_input' };
    }
    if (/^(\d)\1{3}$/.test(newMpin) || ['1234', '4321'].includes(newMpin)) {
        return { success: false, reason: 'weak_mpin' };
    }

    const verified = await verifyOTP(normalized, verificationId, otp);
    if (!verified.success) return { success: false, reason: verified.reason };

    const mpinHash = await hashCredential(newMpin);
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const code = await client.query(
            `SELECT verification_id FROM public.mobile_verification_codes
             WHERE verification_id = $1 AND mobile_number = $2
               AND verified_at IS NOT NULL AND invalidated_at IS NULL
               AND consumed_at IS NULL AND expires_at > statement_timestamp()
             FOR UPDATE`,
            [Number(verificationId), normalized]
        );
        if (!code.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'verification_expired' };
        }
        const account = await client.query(
            `UPDATE public.users
             SET mpin_hash = $1, failed_login_attempts = 0,
                 locked_until = NULL, last_failed_login_at = NULL, updated_at = NOW()
             WHERE mobile_number = $2 AND role_id = 1
               AND mobile_verified = TRUE AND account_status = 'Active'
             RETURNING user_id`,
            [mpinHash, normalized]
        );
        if (!account.rowCount) {
            await client.query('ROLLBACK');
            return { success: false, reason: 'account_unavailable' };
        }
        await client.query(
            `UPDATE public.mobile_verification_codes
             SET consumed_at = statement_timestamp()
             WHERE verification_id = $1`,
            [Number(verificationId)]
        );
        await client.query(
            `INSERT INTO public.activity_logs (actor_user_id, activity_type, description)
             VALUES ($1, 'Account', 'Resident MPIN reset using mobile verification.')`,
            [account.rows[0].user_id]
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

module.exports = { requestMpinReset, completeMpinReset };
