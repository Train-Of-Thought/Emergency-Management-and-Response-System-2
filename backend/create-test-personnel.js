/* ============================== EMRS DEVELOPMENT TEST PERSONNEL ACCOUNT ============================== */

require('dotenv').config();
const readline = require('readline');
const pool = require('./config/db');
const { hashCredential } = require('./services/authService');
const { normalizeMobileNumber } = require('./util/mobileNumber');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

function ask(prompt) {
    return new Promise(resolve => rl.question(prompt, answer => resolve(answer.trim())));
}

async function main() {
    console.log('\n=== Create EMRS Development Test Personnel ===\n');

    const fullName = await ask('Test personnel name: ');
    const mobileInput = await ask('Mobile number (09XXXXXXXXX): ');
    const mobileNumber = normalizeMobileNumber(mobileInput);
    const password = await ask('Password (12+ chars, letters and numbers): ');

    if (
        !fullName ||
        fullName.length > 160 ||
        !mobileNumber ||
        password.length < 12 ||
        password.length > 128 ||
        !/[A-Za-z]/.test(password) ||
        !/\d/.test(password)
    ) {
        console.error(
            '\nInvalid input. Name is required (max 160), use a valid PH mobile number, and a password of 12–128 characters containing letters and numbers.'
        );
        process.exitCode = 1;
        return;
    }

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const existing = await client.query(
            'SELECT user_id FROM public.users WHERE mobile_number = $1',
            [mobileNumber]
        );

        if (existing.rowCount) {
            await client.query('ROLLBACK');
            console.error('\nThat mobile number is already registered in EMRS. No changes were made.');
            process.exitCode = 1;
            return;
        }

        const passwordHash = await hashCredential(password);

        const user = await client.query(
            `INSERT INTO public.users
                (role_id, mobile_number, mpin_hash, password_hash, mobile_verified, account_status)
             VALUES (2, $1, NULL, $2, TRUE, 'Active')
             RETURNING user_id`,
            [mobileNumber, passwordHash]
        );

        const userId = user.rows[0].user_id;

        await client.query(
            `INSERT INTO public.staff_profiles
                (user_id, unit_id, staff_type, shift)
             VALUES ($1, NULL, 'Development Test Personnel', 'Test')`,
            [userId]
        );

        await client.query('COMMIT');

        console.log('\nTest Personnel account created successfully.');
        console.log(`User ID: ${userId}`);
        console.log(`Mobile: ${mobileNumber}`);
        console.log('Role: Personnel (role_id 2)');
        console.log('Response unit: None (test account will not see unit assignments)');
        console.log('\nUse the mobile number and password you entered on Staff Sign In.');

    } catch (error) {
        await client.query('ROLLBACK');
        console.error('\nAccount creation failed:', error.message);
        process.exitCode = 1;
    } finally {
        client.release();
        rl.close();
        await pool.end();
    }
}

main().catch(async error => {
    console.error(error.message);
    rl.close();
    await pool.end();
    process.exit(1);
});