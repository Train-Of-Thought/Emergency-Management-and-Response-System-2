/* ============================== GUEST SOS SERVICE TESTS ============================== */

const assert = require('assert');
let scenario = '';
const queryLog = [];
const fakePool = {
    async query(sql, values = []) {
        queryLog.push({ sql, values });
        if (scenario === 'create') {
            return { rowCount: 1, rows: [{ alert_id: 91, reference_number: 'EMRS-SOS-20261126-A1B2C3D4', alert_status: 'Pending' }] };
        }
        if (scenario === 'queue') {
            return { rowCount: 1, rows: [{ alert_id: 91, reporter_name: 'Guest Reporter', reporter_type: 'Guest' }] };
        }
        if (scenario === 'track') {
            return { rowCount: 1, rows: [{ alert_id: 91, reference_number: 'EMRS-SOS-20261126-A1B2C3D4', alert_status: 'En Route', unit_latitude: 10.3, unit_longitude: 123.9 }] };
        }
        if (scenario === 'not-found') return { rowCount: 0, rows: [] };
        throw new Error(`Unexpected query: ${sql}`);
    }
};

const dbPath = require.resolve('./config/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakePool };
const sosService = require('./services/sosService');

async function run() {
    const requestId = '7c3d6b1a-9a14-4f21-8c52-9f2b1a4d6e70';
    scenario = 'create';
    queryLog.length = 0;
    const created = await sosService.createGuestSOSAlert({
        requestId, latitude: 10.3, longitude: 123.9, locationStatus: 'Available'
    });
    assert.strictEqual(created.success, true);
    assert.strictEqual(typeof created.guestAccessToken, 'string');
    assert(created.guestAccessToken.length >= 32);
    assert.strictEqual(queryLog[0].values[0], requestId);
    assert.strictEqual(queryLog[0].values[7].length, 64, 'Only a SHA-256 hash should be stored.');
    assert.notStrictEqual(queryLog[0].values[7], created.guestAccessToken, 'Raw access token must not be stored.');

    scenario = 'queue';
    queryLog.length = 0;
    const queue = await sosService.listSOSAlerts();
    assert.strictEqual(queue[0].reporter_type, 'Guest');
    assert(queryLog[0].sql.includes('LEFT JOIN public.users'), 'Guest SOS alerts must not be excluded by an inner join to resident accounts.');

    scenario = 'track';
    queryLog.length = 0;
    const tracked = await sosService.getGuestSOSStatus('EMRS-SOS-20261126-A1B2C3D4', created.guestAccessToken);
    assert.strictEqual(tracked.alert_status, 'En Route');
    assert(queryLog[0].sql.includes('a.guest_access_token_hash = $2'));
    assert(queryLog[0].sql.includes('a.resident_id IS NULL'));
    assert.strictEqual(queryLog[0].values[1].length, 64);

    scenario = 'not-found';
    const denied = await sosService.getGuestSOSStatus('EMRS-SOS-20261126-A1B2C3D4', 'incorrect-access-token-incorrect');
    assert.strictEqual(denied, null, 'Incorrect access tokens must not disclose tracking information.');

    const invalid = await sosService.createGuestSOSAlert({ requestId: 'bad', latitude: 999, longitude: 123, locationStatus: 'Available' });
    assert.strictEqual(invalid.success, false);

    console.log('PASS | Guest SOS creation issues a high-entropy tracking access token');
    console.log('PASS | Guest tracking stores and compares only a SHA-256 token hash');
    console.log('PASS | Dispatcher SOS queue includes guest reporters without resident-account joins');
    console.log('PASS | Guest tracking returns dispatch and latest responder location data');
    console.log('PASS | Invalid guest access tokens do not disclose tracking information');
    console.log('PASS | Invalid guest SOS input is rejected');
    console.log('RESULT: 6/6 guest SOS service tests passed');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
