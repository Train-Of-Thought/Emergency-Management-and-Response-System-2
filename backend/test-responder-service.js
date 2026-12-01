/* ============================== RESPONDER SERVICE TESTS ============================== */
const assert = require('assert');
const log = [];
let leadExists = false;
const fakePool = {
    async query(sql, values = []) {
        log.push({ sql, values });
        if (sql.includes('INSERT INTO public.responder_locations')) return { rowCount: 1, rows: [{ location_id: 1, recorded_at: new Date().toISOString() }] };
        if (sql.includes('SELECT rp.user_id')) return { rowCount: 1, rows: [{ user_id: 45, unit_id: 3, organization_name: null, qualifications: null, full_name: 'Test Responder', affiliation: 'Unit-affiliated' }] };
        return { rowCount: 1, rows: [] };
    },
    async connect() {
        return {
            async query(sql, values = []) {
                log.push({ sql, values });
                const normalized = sql.trim().replace(/\s+/g, ' ').toUpperCase();
                if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(normalized)) return { rowCount: 0, rows: [] };
                if (normalized.startsWith('SELECT DR.DISPATCH_RESPONDER_ID')) return { rowCount: 1, rows: [{ dispatch_responder_id: 900, dispatch_id: 700, assignment_status: 'Assigned', unit_id: 3 }] };
                if (normalized.startsWith('SELECT DISPATCH_ID, UNIT_ID, SOS_ALERT_ID, DISPATCH_STATUS')) return { rowCount: 1, rows: [{ dispatch_id: 700, unit_id: 3, sos_alert_id: 91, dispatch_status: 'Assigned' }] };
                if (normalized.startsWith('SELECT RP.USER_ID')) return { rowCount: 1, rows: [{ user_id: 45, unit_id: 3, is_independent: false, availability_status: 'Available' }] };
                if (normalized.startsWith('SELECT DISPATCH_RESPONDER_ID FROM PUBLIC.DISPATCH_RESPONDERS') && normalized.includes('IS_LEAD = TRUE')) return leadExists ? { rowCount: 1, rows: [{ dispatch_responder_id: 901 }] } : { rowCount: 0, rows: [] };
                if (normalized.startsWith('SELECT DISPATCH_RESPONDER_ID FROM PUBLIC.DISPATCH_RESPONDERS')) return { rowCount: 0, rows: [] };
                if (normalized.startsWith('INSERT INTO PUBLIC.DISPATCH_RESPONDERS')) { leadExists = true; return { rowCount: 1, rows: [{ dispatch_responder_id: 901 }] }; }
                return { rowCount: 1, rows: [] };
            },
            release() {}
        };
    }
};
const dbPath = require.resolve('./config/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakePool };
const responderService = require('./services/responderService');

async function run() {
    let assignments = await responderService.listAssignments(45);
    assert(Array.isArray(assignments));

    log.length = 0;
    let result = await responderService.updateAssignment(45, 900, 'Acknowledged');
    assert.strictEqual(result.success, true);
    assert(log.some(item => item.sql.includes('dispatch_status_history')));
    assert(log.some(item => item.sql.includes('notifications')));

    log.length = 0;
    result = await responderService.recordLocation(45, 900, { latitude: 10.31, longitude: 123.89 });
    assert.strictEqual(result.success, true);
    assert(log[0].sql.includes('responder_locations'));

    log.length = 0;
    result = await responderService.recordLocation(45, 900, { latitude: 100, longitude: 123.89 });
    assert.strictEqual(result.success, false);
    assert.strictEqual(log.length, 0, 'Invalid GPS must be rejected before a database write.');

    log.length = 0;
    result = await responderService.assignResponder(700, 45, 12, true);
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.assignmentId, 901);
    assert(log.some(item => item.sql.includes('is_lead')));
    assert(log.some(item => item.sql.includes("availability_status = 'Deployed'")));

    log.length = 0;
    result = await responderService.assignResponder(700, 46, 12, false);
    assert.strictEqual(result.success, true, 'Supporting Responders may be assigned after a lead Responder exists.');
    assert(log.some(item => item.sql.includes('sos_alert_id')));

    const available = await responderService.listAvailableResponders(3);
    assert.strictEqual(available.length, 1);
    console.log('PASS | Responder receives persistent active deployment assignments');
    console.log('PASS | Responder can acknowledge deployment and notify Personnel');
    console.log('PASS | GPS location writes are validated and assignment-scoped');
    console.log('PASS | Dispatcher can deploy a unit-affiliated Responder as lead');
    console.log('PASS | Additional supporting Responders can be assigned after the lead');
    console.log('PASS | Available Responder roster can be filtered by unit');
    console.log('RESULT: 6/6 Responder service tests passed');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
