/* ============================== IMPORT DEPENDENCIES ============================== */

const pool = require('../config/db');
const { hashCredential, verifyCredential } = require('./authService');

/* ============================== CHANGE STAFF PASSWORD ============================== */

async function changePassword(userId, currentPassword, newPassword) {
    if (typeof currentPassword !== 'string' ||
        typeof newPassword !== 'string' ||
        newPassword.length < 12 || newPassword.length > 128 ||
        !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
        return { success: false, reason: 'invalid_password' };
    }
    const account = await pool.query(
        `SELECT password_hash FROM public.users
         WHERE user_id = $1 AND role_id IN (2, 3, 4, 5, 6) AND account_status = 'Active'`,
        [userId]
    );
    if (!account.rowCount || !account.rows[0].password_hash) return { success: false, reason: 'not_found' };
    const valid = await verifyCredential(account.rows[0].password_hash, currentPassword);
    if (!valid) return { success: false, reason: 'incorrect_current_password' };
    if (await verifyCredential(account.rows[0].password_hash, newPassword)) return { success: false, reason: 'same_password' };
    const newHash = await hashCredential(newPassword);
    await pool.query(
        `UPDATE public.users SET password_hash = $1, updated_at = NOW()
         WHERE user_id = $2`,
        [newHash, userId]
    );
    await pool.query(
        `INSERT INTO public.activity_logs (actor_user_id, activity_type, description)
         VALUES ($1, 'Account', 'Staff password changed.')`,
        [userId]
    );
    return { success: true };
}

module.exports = { changePassword };
