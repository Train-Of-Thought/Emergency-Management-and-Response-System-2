/* ============================== REAL NEON GUEST SOS INTEGRATION TEST ============================== */

require('dotenv').config();

const assert = require('node:assert/strict');
const crypto = require('crypto');
const pool = require('./config/db');
const sosService = require('./services/sosService');

/* ============================== TEST SAFETY ============================== */

const requestId = crypto.randomUUID();
let databaseVerified = false;

async function verifyTestingDatabase() {
    if (!process.env.DATABASE_URL) {
        throw new Error('DATABASE_URL is missing. Refusing to run.');
    }

    const databaseUrl = new URL(process.env.DATABASE_URL);

    if (!databaseUrl.hostname.includes('ep-soft-scene-biplg8jp-pooler')) {
        throw new Error(
            'Safety stop: this test is restricted to the known emrs-testing Neon endpoint.'
        );
    }

    const result = await pool.query(
        'SELECT current_database(), current_user'
    );

    console.log(`Database: ${result.rows[0].current_database}`);
    console.log(`Database role: ${result.rows[0].current_user}`);

    assert.equal(
        result.rows[0].current_database,
        'neondb',
        'Unexpected database name.'
    );

    assert.equal(
        result.rows[0].current_user,
        'neondb_owner',
        'Unexpected database role.'
    );

    // Cleanup is permitted only after both database identity checks pass.
    databaseVerified = true;
}

/* ============================== CLEANUP TEST RECORDS ============================== */

async function cleanupTestAlert() {
    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        await client.query(
            `DELETE FROM public.sos_status_history
             WHERE alert_id IN (
                 SELECT alert_id
                 FROM public.sos_alerts
                 WHERE request_id = $1
                   AND resident_id IS NULL
             )`,
            [requestId]
        );

        const deleted = await client.query(
            `DELETE FROM public.sos_alerts
             WHERE request_id = $1
               AND resident_id IS NULL
             RETURNING alert_id`,
            [requestId]
        );

        await client.query('COMMIT');

        return deleted.rowCount;
    } catch (error) {
        await client.query('ROLLBACK');
        throw error;
    } finally {
        client.release();
    }
}

/* ============================== RUN LIVE GUEST SOS TEST ============================== */

/* ============================== RUN LIVE GUEST SOS TEST ============================== */

async function run() {
    try {
        await verifyTestingDatabase();

        console.log('\nStarting real Guest SOS creation test...');

        const result = await sosService.createGuestSOSAlert({
            requestId,
            latitude: null,
            longitude: null,
            locationStatus: 'Unavailable'
        });

        assert.equal(result.success, true, 'Guest SOS creation failed.');
        assert.ok(result.alert.alert_id, 'No alert ID returned.');
        assert.ok(result.guestAccessToken, 'No Guest access token returned.');

        console.log('PASS | Guest SOS service created a real database record');

        const databaseResult = await pool.query(
            `SELECT alert_id, resident_id, request_id, reference_number,
                    alert_status, location_status, guest_access_token_hash
             FROM public.sos_alerts
             WHERE request_id = $1
               AND resident_id IS NULL`,
            [requestId]
        );

        assert.equal(databaseResult.rowCount, 1);

        const alert = databaseResult.rows[0];
        const expectedHash = crypto
            .createHash('sha256')
            .update(result.guestAccessToken, 'utf8')
            .digest('hex');

        assert.equal(alert.alert_id, result.alert.alert_id);
        assert.equal(alert.alert_status, 'Pending');
        assert.equal(alert.location_status, 'Unavailable');
        assert.equal(alert.guest_access_token_hash, expectedHash);
        assert.notEqual(alert.guest_access_token_hash, result.guestAccessToken);

        console.log('PASS | Guest SOS persisted with a SHA-256 token hash');
        console.log('PASS | Plaintext access token was not stored');

        const historyResult = await pool.query(
            `SELECT previous_status, new_status, notes
             FROM public.sos_status_history
             WHERE alert_id = $1
             ORDER BY history_id`,
            [alert.alert_id]
        );

        assert.equal(historyResult.rowCount, 1);
        assert.equal(historyResult.rows[0].previous_status, null);
        assert.equal(historyResult.rows[0].new_status, 'Pending');
        assert.equal(
            historyResult.rows[0].notes,
            'Guest SOS received by EMRS.'
        );

        console.log('PASS | Initial Pending status history persisted');

        console.log(`Test reference: ${alert.reference_number}`);
        console.log('\nGUEST SOS DATABASE INTEGRATION: PASS');

    } finally {
        if (databaseVerified) {
            console.log('\nCleaning up the temporary test alert...');

            const deletedCount = await cleanupTestAlert();

            assert.ok(
                deletedCount <= 1,
                'Cleanup unexpectedly deleted more than one test alert.'
            );

            console.log(
                deletedCount === 1
                    ? 'PASS | Temporary Guest SOS and its history deleted'
                    : 'INFO | No temporary alert remained to clean up'
            );

            console.log('TEST RECORD CLEANUP: PASS');
        } else {
            console.log(
                '\nSAFETY | Database not verified. Cleanup query skipped.'
            );
        }
    }
}

run()
    .catch(error => {
        console.error('\nGUEST SOS DATABASE INTEGRATION: FAIL');
        console.error(error.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        await pool.end();
    });
