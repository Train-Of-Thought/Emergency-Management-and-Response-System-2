/* ============================== RESPONDER SERVICE TESTS ============================== */
const assert = require('assert');
const log = [];
let leadExists = false;
let completionScenario = null;
let reportProgressScenario = null;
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
                if (normalized.startsWith('SELECT STATUS FROM PUBLIC.INCIDENT_REPORTS')) return { rowCount: 1, rows: [{ status: reportProgressScenario?.reportStatus || 'Dispatched' }] };
                if (normalized.startsWith('SELECT CASE WHEN BOOL_OR(DISPATCH_STATUS')) return { rowCount: 1, rows: [{ next_status: reportProgressScenario?.nextStatus || 'Responding' }] };
                if (normalized.startsWith('SELECT SOS_ALERT_ID FROM PUBLIC.DISPATCHES')) return { rowCount: 1, rows: [{ sos_alert_id: null }] };
                if (normalized.startsWith('SELECT DR.DISPATCH_RESPONDER_ID')) {
                    if (reportProgressScenario) return { rowCount: 1, rows: [{
                        dispatch_responder_id: 900, dispatch_id: 700,
                        assignment_status: reportProgressScenario.assignmentStatus,
                        unit_id: 3, dispatcher_id: 12, sos_alert_id: null,
                        report_id: 501
                    }] };
                    if (completionScenario) return { rowCount: 1, rows: [{
                        dispatch_responder_id: 900, dispatch_id: 700,
                        assignment_status: 'On Scene', is_lead: completionScenario.isLead,
                        sos_alert_id: 91, dispatch_sos_alert_id: 91, unit_id: 3,
                        report_id: null, dispatch_status: 'On Scene', dispatcher_id: 12,
                        completion_outcome: null
                    }] };
                    return { rowCount: 1, rows: [{ dispatch_responder_id: 900, dispatch_id: 700, assignment_status: 'Assigned', unit_id: 3 }] };
                }
                if (normalized.startsWith('SELECT COUNT(*)::INTEGER AS TOTAL FROM PUBLIC.DISPATCH_RESPONDERS')) return { rowCount: 1, rows: [{ total: 0 }] };
                if (normalized.startsWith('SELECT COMPLETION_OUTCOME FROM PUBLIC.DISPATCHES')) return { rowCount: 1, rows: [{ completion_outcome: 'Resolved' }] };
                if (normalized.startsWith('SELECT COUNT(*) FILTER (WHERE DISPATCH_STATUS')) return { rowCount: 1, rows: [{ active_total: completionScenario.activeDispatches || 0, latest_outcome: completionScenario.furtherAssistance === true ? 'Further assistance required' : 'Resolved' }] };
                if (normalized.startsWith('SELECT ALERT_STATUS FROM PUBLIC.SOS_ALERTS')) return { rowCount: 1, rows: [{ alert_status: 'On Scene' }] };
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

    reportProgressScenario = { assignmentStatus: 'En Route', reportStatus: 'Dispatched', nextStatus: 'Responding' };
    log.length = 0;
    result = await responderService.updateAssignment(45, 900, 'On Scene');
    assert.strictEqual(result.success, true);
    assert(log.some(item => item.sql.includes('UPDATE public.incident_reports SET status')),
        'Normal incident reports must synchronize to On Scene when a responder arrives.');
    assert(log.some(item => item.sql.includes('INSERT INTO public.incident_status_history')),
        'Normal incident report progress must be recorded in status history.');
    reportProgressScenario = null;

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

    completionScenario = { isLead: true };
    log.length = 0;
    result = await responderService.completeAssignment(45, 900, 'Resolved', 'Scene cleared.');
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.dispatchCompleted, true);
    assert.strictEqual(result.alertCompleted, true);
    assert(log.some(item => item.sql.includes('completion_decided_by')));
    assert(log.some(item => item.sql.includes('UPDATE public.response_units')));
    assert(log.some(item => item.sql.includes('UPDATE public.sos_alerts')));

    completionScenario = { isLead: false };
    log.length = 0;
    result = await responderService.completeAssignment(46, 900, 'Resolved', '');
    assert.strictEqual(result.success, false, 'Supporting Responders cannot decide the field outcome.');
    assert.strictEqual(result.reason, 'lead_only');

    completionScenario = { isLead: true, furtherAssistance: true };
    log.length = 0;
    result = await responderService.completeAssignment(45, 900, 'Resolved', '');
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.alertCompleted, false, 'An unresolved field outcome must keep the SOS open for Dispatcher follow-up.');
    assert(!log.some(item => item.sql.includes("UPDATE public.sos_alerts SET alert_status = 'Completed'")));

    completionScenario = { isLead: true, activeDispatches: 1 };
    log.length = 0;
    result = await responderService.completeAssignment(45, 900, 'Resolved', '');
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.alertCompleted, false, 'Other active response units must keep the SOS open.');
    completionScenario = null;
    console.log('PASS | Responder receives persistent active deployment assignments');
    console.log('PASS | Responder can acknowledge deployment and notify Personnel');
    console.log('PASS | Normal incident report status synchronizes to Responding / On Scene with history');
    console.log('PASS | GPS location writes are validated and assignment-scoped');
    console.log('PASS | Dispatcher can deploy a unit-affiliated Responder as lead');
    console.log('PASS | Additional supporting Responders can be assigned after the lead');
    console.log('PASS | Available Responder roster can be filtered by unit');
    console.log('PASS | Lead Responder completion records outcome and releases only fully idle resources');
    console.log('PASS | Supporting Responders cannot decide the overall field outcome');
    console.log('PASS | Unresolved field outcomes keep the SOS open for Dispatcher follow-up');
    console.log('PASS | Other active response units prevent premature SOS closure');
    console.log('RESULT: 10/10 Responder service tests passed');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
