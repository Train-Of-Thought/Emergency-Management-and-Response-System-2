
/* ============================== ADMINISTRATOR PASSWORD RECOVERY ============================== */

require('dotenv').config();

const readline = require('readline');
const pool = require('./config/db');
const { hashCredential, verifyCredential } = require('./services/authService');

const ADMIN_USER_ID = 12;

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

function ask(question) {
    return new Promise(resolve => rl.question(question, resolve));
}

/* ============================== RESET ADMINISTRATOR PASSWORD ============================== */

async function resetAdministratorPassword() {
    const newPassword = await ask('Enter new Administrator password: ');
    const confirmPassword = await ask('Confirm new Administrator password: ');

    if (newPassword !== confirmPassword) {
        throw new Error('The passwords do not match.');
    }

    if (
        newPassword.length < 12 ||
        newPassword.length > 128 ||
        !/[A-Za-z]/.test(newPassword) ||
        !/\d/.test(newPassword)
    ) {
        throw new Error('Password must be 12–128 characters and contain at least one letter and one number.');
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const account = await client.query(
            `SELECT user_id, password_hash
             FROM public.users
             WHERE user_id = $1
               AND role_id = 4
               AND account_status = 'Active'
             FOR UPDATE`,
            [ADMIN_USER_ID]
        );

        if (!account.rowCount) {
            throw new Error('Active Administrator account User ID 12 was not found.');
        }

        if (await verifyCredential(account.rows[0].password_hash, newPassword)) {
            throw new Error('Choose a password different from the current password.');
        }

        const passwordHash = await hashCredential(newPassword);

        await client.query(
            `UPDATE public.users
             SET password_hash = $1,
                 failed_login_attempts = 0,
                 locked_until = NULL,
                 updated_at = NOW()
             WHERE user_id = $2 AND role_id = 4`,
            [passwordHash, ADMIN_USER_ID]
        );

        await client.query(
            `INSERT INTO public.activity_logs
                (actor_user_id, activity_type, description)
             VALUES ($1, 'Account', 'Administrator password reset through local recovery utility.')`,
            [ADMIN_USER_ID]
        );

        await client.query('COMMIT');

        console.log('\nAdministrator password successfully reset.');
        console.log('Account ID: 12');
        console.log('MFA enrollment was not modified.');
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

resetAdministratorPassword()
    .catch(error => {
        console.error('\nPassword reset failed:', error.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        rl.close();
        await pool.end();
    });
