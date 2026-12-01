/* ============================== SOS CALLER CONFIRMATION TESTS ============================== */
const assert = require('assert');
let scenario = 'resident-confirmed';
const queries = [];
const fakePool = {
    async query(sql, values = []) { queries.push({ sql, values }); return { rowCount: 0, rows: [] }; },
    async connect() {
        return {
            async query(sql, values = []) {
                queries.push({ sql, values });
                const normalized = sql.trim().replace(/\s+/g, ' ').toUpperCase();
                if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(normalized)) return { rowCount: 0, rows: [] };
                if (normalized.startsWith('SELECT ALERT_ID, ALERT_STATUS FROM PUBLIC.SOS_ALERTS')) {
                    return { rowCount: 1, rows: [{ alert_id: 91, alert_status: 'Awaiting Confirmation' }] };
                }
                if (normalized.startsWith('SELECT ALERT_ID, ALERT_STATUS, RESIDENT_ID')) {
                    return { rowCount: 1, rows: [{ alert_id: 91, alert_status: 'Awaiting Confirmation', resident_id: scenario === 'resident-confirmed' ? 22 : null }] };
                }
                if (normalized.startsWith('SELECT DISPATCH_ID, UNIT_ID FROM PUBLIC.DISPATCHES')) {
                    return { rowCount: 1, rows: [{ dispatch_id: 700, unit_id: 3 }] };
                }
                return { rowCount: 1, rows: [] };
            },
            release() {}
        };
    }
};
const dbPath = require.resolve('./config/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakePool };
const sosService = require('./services/sosService');

async function run() {
    let result = await sosService.confirmSOSAssistance({ alertId: 91, residentId: 22, assistanceReceived: 'yes' });
    assert.strictEqual(result.reason, 'invalid_input', 'Confirmation must require an explicit boolean.');

    result = await sosService.confirmSOSAssistance({ alertId: 91, residentId: 22, assistanceReceived: false, reason: 'I still need medical assistance.' });
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.alertStatus, 'On Scene');
    assert(queries.some(item => item.sql.includes('sos_resident_confirmations')));
    assert(queries.some(item => item.sql.includes("SET dispatch_status = 'On Scene'")));
    assert(queries.some(item => item.sql.includes('sos_status_history')));

    scenario = 'resident-confirmed';
    queries.length = 0;
    result = await sosService.confirmSOSAssistance({ alertId: 91, residentId: 22, assistanceReceived: true });
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.alertStatus, 'Completed');
    assert(queries.some(item => item.sql.includes("SET dispatch_status = 'Completed'")));
    assert(queries.some(item => item.sql.includes('UPDATE public.responder_profiles')));
    assert(queries.some(item => item.sql.includes('UPDATE public.response_units')));

    scenario = 'guest-needs-help';
    queries.length = 0;
    result = await sosService.confirmSOSAssistance({ alertId: 91, referenceNumber: 'EMRS-SOS-20261129-1234ABCD', guestAccessToken: 'a'.repeat(48), assistanceReceived: false });
    assert.strictEqual(result.reason, 'reason_required');

    queries.length = 0;
    result = await sosService.closeSOSAlertException(91, 12, 'Caller is unconscious and cannot provide confirmation.');
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.confirmationType, 'Authorized Exception');
    assert(queries.some(item => item.sql.includes("'Authorized Exception', FALSE")), 'Exceptional closure must never be recorded as caller confirmation.');
    assert(queries.some(item => Array.isArray(item.values) && item.values.some(value => typeof value === 'string' && value.includes('not a Guest/Resident confirmation'))));

    console.log('PASS | Confirmation requires explicit boolean input');
    console.log('PASS | Caller can report that more assistance is needed');
    console.log('PASS | Confirmed assistance completes dispatches and releases deployed resources');
    console.log('PASS | Guest confirmation requires a reason when assistance is still needed');
    console.log('PASS | Exceptional closure records an authorized exception, never caller confirmation');
    console.log('RESULT: 5/5 SOS confirmation tests passed');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
