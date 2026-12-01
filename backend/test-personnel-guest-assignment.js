/* ============================== PERSONNEL GUEST SOS ASSIGNMENT TEST ============================== */

const assert = require('assert');
const queryLog = [];
const fakePool = {
    async query(sql, values = []) {
        queryLog.push({ sql, values });
        if (sql.includes('FROM public.staff_profiles sp') && sql.includes('incident_reports r')) {
            return { rowCount: 0, rows: [] };
        }
        if (sql.includes('FROM public.staff_profiles sp') && sql.includes('sos_alerts a')) {
            return { rowCount: 1, rows: [{ dispatch_id: 88, is_sos: true, alert_id: 19, report_id: -19, reference_number: 'EMRS-SOS-GUEST', resident_mobile_number: null, description: 'Guest submitted an emergency SOS alert.' }] };
        }
        throw new Error(`Unexpected Personnel query: ${sql}`);
    }
};
const dbPath = require.resolve('./config/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakePool };
const personnelService = require('./services/personnelService');

async function run() {
    const assignments = await personnelService.listAssignedIncidents(32);
    assert.strictEqual(assignments.length, 1);
    assert.strictEqual(assignments[0].is_sos, true);
    assert.strictEqual(assignments[0].resident_mobile_number, null);
    const sosQuery = queryLog.find(entry => entry.sql.includes('sos_alerts a')).sql;
    assert(sosQuery.includes('LEFT JOIN public.users'), 'Guest assignments must not require a users row.');
    assert(sosQuery.includes('LEFT JOIN public.resident_profiles'), 'Guest assignments must not require a resident profile.');
    assert(sosQuery.includes('JOIN public.sos_alerts a'), 'Query must retrieve SOS assignments from the SOS source table.');
    console.log('PASS | Assigned Personnel can retrieve guest-originated SOS assignments');
    console.log('PASS | Guest SOS assignment does not require a resident account or profile');
    console.log('RESULT: 2/2 Personnel guest assignment tests passed');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
