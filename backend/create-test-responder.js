/* ============================== LOCAL DEVELOPMENT TEST RESPONDER ============================== */
/*
 * Creates one Responder (role_id 5) account for local EMRS demonstration only.
 * Uses a synthetic mobile-number identifier; no SMS or phone verification occurs.
 * Do not use this script against a hosted, shared, or production database.
 */

require('dotenv').config();
const crypto = require('crypto');
const readline = require('readline');
const pool = require('./config/db');
const { hashCredential } = require('./services/authService');
const { normalizeMobileNumber } = require('./util/mobileNumber');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = prompt => new Promise(resolve => rl.question(prompt, answer => resolve(answer.trim())));
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '::ffff:127.0.0.1']);
const TEST_MOBILE_INPUT = '09000000000';

async function main() {
    const dbHost = String(process.env.DB_HOST || '').toLowerCase();
    const dbName = String(process.env.DB_NAME || '');

    if (process.env.NODE_ENV === 'production' || !LOCAL_HOSTS.has(dbHost) || dbName !== 'emrs_db') {
        throw new Error('Safety check failed. This script is restricted to a local database named emrs_db and cannot run in production.');
    }

    console.log('\n=== EMRS Local Development Test Responder ===\n');
    console.log('This creates a Responder account using a synthetic mobile identifier.');
    console.log('No SMS is sent and no real phone number is verified.');
    console.log(`Test login mobile: ${TEST_MOBILE_INPUT}`);
    console.log('Use this account only on your local development system.\n');

    const confirmation = await ask('Type CREATE LOCAL RESPONDER to continue: ');
    if (confirmation !== 'CREATE LOCAL RESPONDER') {
        console.log('Cancelled. No database changes were made.');
        return;
    }

    const adminId = Number(await ask('Your existing Administrator user ID: '));
    const fullName = await ask('Test Responder full name/label: ');
    if (!Number.isInteger(adminId) || adminId <= 0 || !fullName || fullName.length > 160) {
        throw new Error('Enter a valid Administrator user ID and a name/label of 1–160 characters.');
    }

    const client = await pool.connect();
    try {
        const admin = await client.query(
            `SELECT user_id FROM public.users
             WHERE user_id = $1 AND role_id = 4 AND account_status = 'Active'`,
            [adminId]
        );
        if (!admin.rowCount) throw new Error('The supplied user ID is not an active Administrator account.');

        const units = await client.query(
            `SELECT unit_id, unit_code, unit_type, availability_status
             FROM public.response_units
             WHERE is_active = TRUE AND availability_status <> 'Deployed'
             ORDER BY unit_code`
        );
        if (!units.rowCount) throw new Error('No active, non-deployed response units are available.');

        console.log('\nAvailable response units:');
        for (const unit of units.rows) {
            console.log(`  ${unit.unit_id}. ${unit.unit_code} — ${unit.unit_type} (${unit.availability_status})`);
        }
        const unitId = Number(await ask('\nEnter the response unit ID for this test Responder: '));
        const selectedUnit = units.rows.find(unit => unit.unit_id === unitId);
        if (!selectedUnit) throw new Error('Select one of the listed active response units.');

        const organizationName = await ask('Organization/agency name (or press Enter to use unit type): ');
        const password = crypto.randomBytes(18).toString('base64url');
        const passwordHash = await hashCredential(password);
        const mobileNumber = normalizeMobileNumber(TEST_MOBILE_INPUT);

        await client.query('BEGIN');
        const duplicate = await client.query(
            'SELECT user_id FROM public.users WHERE mobile_number = $1',
            [mobileNumber]
        );
        if (duplicate.rowCount) throw new Error(`The local test identifier ${TEST_MOBILE_INPUT} is already in use. No account was created.`);

        const created = await client.query(
            `INSERT INTO public.users
                (role_id, mobile_number, mpin_hash, password_hash, mobile_verified, account_status)
             VALUES (5, $1, NULL, $2, TRUE, 'Active')
             RETURNING user_id`,
            [mobileNumber, passwordHash]
        );
        const userId = created.rows[0].user_id;

        await client.query(
            `INSERT INTO public.responder_profiles
                (user_id, unit_id, organization_name, qualifications, is_independent)
             VALUES ($1, $2, $3, $4, FALSE)`,
            [userId, unitId, organizationName || selectedUnit.unit_type, 'LOCAL DEVELOPMENT TEST ACCOUNT']
        );

        await client.query(
            `INSERT INTO public.registration_requests
                (user_id, requested_role_id, reviewed_by, request_type, full_name,
                 mobile_number, details, request_status, reviewed_at)
             VALUES ($1, 5, $2, 'Local Development Test', $3, $4, $5, 'Approved', NOW())`,
            [userId, adminId, fullName, mobileNumber, `Local-only test account. Synthetic mobile identifier; no SMS verification. Affiliated unit: ${selectedUnit.unit_code}.`]
        );

        await client.query(
            `INSERT INTO public.activity_logs (actor_user_id, activity_type, description)
             VALUES ($1, 'Account', $2)`,
            [adminId, `Created local development test Responder account ${userId}, affiliated with unit ${selectedUnit.unit_code}.`]
        );

        await client.query('COMMIT');
        console.log('\nTest Responder account created successfully.');
        console.log(`User ID: ${userId}`);
        console.log('Role: Responder (role_id 5)');
        console.log(`Login mobile: ${TEST_MOBILE_INPUT}`);
        console.log(`Temporary password: ${password}`);
        console.log(`Response unit: ${selectedUnit.unit_code} (${selectedUnit.unit_type})`);
        console.log('\nSave the temporary password securely. Next, enroll MFA using: npm run mfa:setup');
        console.log('When prompted, enter the new Responder user ID.');
    } catch (error) {
        try { await client.query('ROLLBACK'); } catch (_) {}
        throw error;
    } finally {
        client.release();
    }
}

main().catch(error => {
    console.error(`\nResponder test-account creation failed: ${error.message}`);
    process.exitCode = 1;
}).finally(async () => {
    rl.close();
    await pool.end();
});
