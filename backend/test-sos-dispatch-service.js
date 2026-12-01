/* ============================== TEST SETUP ============================== */

const assert = require('assert');

let scenario = '';
const queryLog = [];

const fakePool = {
    async query(sql, values = []) {
        queryLog.push({ sql, values });
        if (scenario === 'resident-status') {
            return { rowCount: 1, rows: [{ alert_id: 19, reference_number: 'EMRS-SOS-TEST', alert_status: 'En Route' }] };
        }
        if (scenario === 'gps-location') {
            return { rowCount: 1, rows: [{ location_id: 3, recorded_at: new Date().toISOString() }] };
        }
        throw new Error(`Unexpected pool query in scenario ${scenario}: ${sql}`);
    },
    async connect() {
        return {
            async query(sql, values = []) {
                queryLog.push({ sql, values });
                const normalized = sql.trim().replace(/\s+/g, ' ').toUpperCase();

                if (normalized === 'BEGIN' || normalized === 'COMMIT' || normalized === 'ROLLBACK') {
                    return { rowCount: 0, rows: [] };
                }

                if (scenario === 'assign-sos' || scenario === 'assign-sos-second-unit') {
                    if (normalized.startsWith('SELECT ALERT_ID, ALERT_STATUS')) {
                        return { rowCount: 1, rows: [{ alert_id: 19, alert_status: scenario === 'assign-sos-second-unit' ? 'On Scene' : 'Acknowledged' }] };
                    }
                    if (normalized.startsWith('SELECT DISPATCH_ID FROM PUBLIC.DISPATCHES')) {
                        return { rowCount: 0, rows: [] };
                    }
                    if (normalized.startsWith('SELECT UNIT_ID, AVAILABILITY_STATUS')) {
                        return { rowCount: 1, rows: [{ unit_id: scenario === 'assign-sos-second-unit' ? 8 : 7, availability_status: 'Available', is_active: true }] };
                    }
                    if (normalized.startsWith('INSERT INTO PUBLIC.DISPATCHES')) {
                        return { rowCount: 1, rows: [{ dispatch_id: scenario === 'assign-sos-second-unit' ? 45 : 44 }] };
                    }
                    return { rowCount: 1, rows: [] };
                }

                if (scenario === 'unit-unavailable') {
                    if (normalized.startsWith('SELECT ALERT_ID, ALERT_STATUS')) {
                        return { rowCount: 1, rows: [{ alert_id: 19, alert_status: 'Acknowledged' }] };
                    }
                    if (normalized.startsWith('SELECT DISPATCH_ID FROM PUBLIC.DISPATCHES')) {
                        return { rowCount: 0, rows: [] };
                    }
                    if (normalized.startsWith('SELECT UNIT_ID, AVAILABILITY_STATUS')) {
                        return { rowCount: 1, rows: [{ unit_id: 7, availability_status: 'Assigned', is_active: true }] };
                    }
                    return { rowCount: 0, rows: [] };
                }

                if (scenario === 'personnel-acknowledge') {
                    if (normalized.startsWith('SELECT D.DISPATCH_ID')) return { rowCount: 1, rows: [{ dispatch_id: 44, report_id: null, sos_alert_id: 19, unit_id: 7, dispatcher_id: 3, dispatch_status: 'Assigned', notes: null }] };
                    if (normalized.startsWith('SELECT CASE')) return { rowCount: 1, rows: [{ next_status: 'Assigned' }] };
                    if (normalized.startsWith('SELECT ALERT_STATUS FROM PUBLIC.SOS_ALERTS')) return { rowCount: 1, rows: [{ alert_status: 'Acknowledged' }] };
                    return { rowCount: 1, rows: [] };
                }

                if (scenario === 'personnel-unable') {
                    if (normalized.startsWith('SELECT D.DISPATCH_ID')) {
                        return { rowCount: 1, rows: [{
                            dispatch_id: 44, report_id: null, sos_alert_id: 19, unit_id: 7,
                            dispatch_status: 'Acknowledged', notes: null
                        }] };
                    }
                    return { rowCount: 1, rows: [] };
                }

                if (scenario.startsWith('personnel-')) {
                    const priorStatus = {
                        'personnel-unable-valid': 'Acknowledged',
                        'personnel-enroute': 'Acknowledged',
                        'personnel-onscene': 'En Route',
                        'personnel-completed': 'On Scene',
                        'personnel-completed-no-lead': 'On Scene',
                        'personnel-multi-onscene': 'Assigned'
                    }[scenario];
                    if (normalized.startsWith('SELECT D.DISPATCH_ID')) {
                        return { rowCount: 1, rows: [{
                            dispatch_id: 44, report_id: null, sos_alert_id: 19, unit_id: 7, dispatcher_id: 3,
                            dispatch_status: priorStatus, notes: null
                        }] };
                    }
                    if (normalized.startsWith('SELECT COUNT(*) FILTER')) return { rowCount: 1, rows: [{ lead_count: 1, lead_on_scene_count: scenario === 'personnel-completed-no-lead' ? 0 : 1, pending_count: 0, on_scene_count: 1 }] };
                    if (normalized.startsWith('SELECT CASE')) {
                        const nextStatus = scenario === 'personnel-enroute' ? 'En Route' : scenario === 'personnel-onscene' ? 'On Scene' : scenario === 'personnel-completed' ? 'Awaiting Confirmation' : scenario === 'personnel-unable-valid' ? 'Acknowledged' : scenario === 'personnel-multi-onscene' ? 'On Scene' : 'Assigned';
                        return { rowCount: 1, rows: [{ next_status: nextStatus }] };
                    }
                    if (normalized.startsWith('SELECT ALERT_STATUS FROM PUBLIC.SOS_ALERTS')) {
                        const alertStatus = scenario === 'personnel-enroute' ? 'Assigned' : scenario === 'personnel-onscene' ? 'En Route' : scenario === 'personnel-completed' ? 'On Scene' : scenario === 'personnel-multi-onscene' ? 'On Scene' : 'Assigned';
                        return { rowCount: 1, rows: [{ alert_status: alertStatus }] };
                    }
                    return { rowCount: 1, rows: [] };
                }

                throw new Error(`Unexpected client query in scenario ${scenario}: ${sql}`);
            },
            release() {}
        };
    }
};

/* ============================== MOCK DATABASE BEFORE SERVICE IMPORTS ============================== */

const dbPath = require.resolve('./config/db');
require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: fakePool
};

const sosService = require('./services/sosService');
const personnelService = require('./services/personnelService');

/* ============================== TEST CASES ============================== */

async function run() {
    scenario = 'invalid-sos';
    let result = await sosService.createSOSAlert(10, {
        requestId: 'not-a-uuid',
        latitude: null,
        longitude: null,
        locationStatus: 'Unavailable'
    });
    assert.strictEqual(result.success, false, 'Invalid SOS input must be rejected.');

    scenario = 'resident-status';
    queryLog.length = 0;
    result = await sosService.getResidentSOSStatus(10, 19);
    assert.strictEqual(result.alert_status, 'En Route', 'Resident tracking should return the resident-owned SOS status.');
    assert(queryLog[0].sql.includes('WHERE a.resident_id = $1'), 'Resident SOS retrieval must be scoped to the authenticated Resident.');

    scenario = 'assign-sos';
    queryLog.length = 0;
    result = await sosService.assignSOSResponseUnit(19, 7, 2, 'Proceed to reported location.');
    assert.strictEqual(result.success, true, 'Dispatcher should assign an available unit to an acknowledged SOS.');
    assert.strictEqual(result.dispatchId, 44);
    assert(queryLog.some(entry => entry.sql.includes('INSERT INTO public.dispatch_status_history')), 'SOS assignment must be audited.');

    scenario = 'assign-sos-second-unit';
    queryLog.length = 0;
    result = await sosService.assignSOSResponseUnit(19, 8, 2, 'Additional support unit.');
    assert.strictEqual(result.success, true, 'A second response unit must be deployable to an active SOS.');
    assert.strictEqual(result.dispatchId, 45);
    const preservedStatus = queryLog.find(entry => entry.sql.includes('UPDATE public.sos_alerts'));
    assert.strictEqual(preservedStatus.values[0], 'On Scene', 'Assigning an additional unit must not reset the incident progress.');

    scenario = 'unit-unavailable';
    result = await sosService.assignSOSResponseUnit(19, 7, 2, '');
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.reason, 'unit_unavailable', 'Unavailable units must not be assigned.');

    scenario = 'personnel-acknowledge';
    queryLog.length = 0;
    result = await personnelService.updateAssignmentProgress(12, 44, 'Acknowledged', '');
    assert.strictEqual(result.success, true, 'Assigned Personnel must be able to acknowledge their unit assignment.');
    const alertUpdate = queryLog.find(entry => entry.sql.includes('UPDATE public.sos_alerts'));
    assert(alertUpdate, 'SOS alert lifecycle must be updated when Personnel acknowledges.');
    assert.strictEqual(alertUpdate.values[0], 'Assigned', 'Personnel acknowledgement must preserve the alert as Assigned.');

    scenario = 'personnel-multi-onscene';
    queryLog.length = 0;
    result = await personnelService.updateAssignmentProgress(12, 44, 'Acknowledged', '');
    assert.strictEqual(result.success, true);
    const aggregateUpdate = queryLog.find(entry => entry.sql.includes('UPDATE public.sos_alerts'));
    assert.strictEqual(aggregateUpdate.values[0], 'On Scene', 'A second resource acknowledgement must not downgrade an incident when another resource is already On Scene.');

    scenario = 'personnel-unable';
    result = await personnelService.updateAssignmentProgress(12, 44, 'Unable to Respond', '');
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.reason, 'reason_required', 'Unable to Respond must require an explanation.');

    scenario = 'personnel-unable-valid';
    queryLog.length = 0;
    result = await personnelService.updateAssignmentProgress(12, 44, 'Unable to Respond', 'Vehicle has a mechanical issue.');
    assert.strictEqual(result.success, true);
    assert(queryLog.some(entry => entry.sql.includes('UPDATE public.response_units') && entry.sql.includes('availability_status = CASE')), 'Unable-to-respond units must be released when no other active dispatch remains.');
    const unableAlertUpdate = queryLog.find(entry => entry.sql.includes('UPDATE public.sos_alerts'));
    assert.strictEqual(unableAlertUpdate.values[0], 'Acknowledged', 'The Dispatcher must be able to reassign after an unable-to-respond update.');

    scenario = 'personnel-enroute';
    queryLog.length = 0;
    result = await personnelService.updateAssignmentProgress(12, 44, 'En Route', '');
    assert.strictEqual(result.success, true);
    assert.strictEqual(queryLog.find(entry => entry.sql.includes('UPDATE public.sos_alerts')).values[0], 'En Route');

    scenario = 'personnel-onscene';
    queryLog.length = 0;
    result = await personnelService.updateAssignmentProgress(12, 44, 'On Scene', '');
    assert.strictEqual(result.success, true);
    assert.strictEqual(queryLog.find(entry => entry.sql.includes('UPDATE public.sos_alerts')).values[0], 'On Scene');

    scenario = 'personnel-completed';
    queryLog.length = 0;
    result = await personnelService.updateAssignmentProgress(12, 44, 'Completed', '');
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.status, 'Awaiting Confirmation', 'Personnel completion must become a caller-confirmation request for SOS incidents.');
    assert(queryLog.some(entry => entry.sql.includes('completion_requested_at')), 'Completion request timestamp must be persisted.');
    assert(!queryLog.some(entry => entry.sql.includes("availability_status = 'Available'")), 'Unit must remain deployed until caller confirmation.');
    assert.strictEqual(queryLog.find(entry => entry.sql.includes('UPDATE public.sos_alerts')).values[0], 'Awaiting Confirmation');

    scenario = 'personnel-completed-no-lead';
    queryLog.length = 0;
    result = await personnelService.updateAssignmentProgress(12, 44, 'Completed', 'Response finished.');
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.reason, 'responder_arrival_pending', 'Personnel must not request completion until the lead Responder is on scene.');
    assert(!queryLog.some(entry => entry.sql.includes('UPDATE public.dispatches SET dispatch_status')), 'Dispatch must remain active when the lead Responder has not arrived.');

    scenario = 'gps-location';
    queryLog.length = 0;
    result = await personnelService.recordResponseUnitLocation(12, 44, { latitude: 10.25, longitude: 123.8 });
    assert.strictEqual(result.success, true, 'Valid response-unit GPS coordinates should be recordable.');
    assert(queryLog[0].sql.includes('sp.user_id = $1'), 'GPS updates must be restricted to Personnel assigned to the response unit.');
    assert(queryLog[0].sql.includes("d.dispatch_status IN ('Acknowledged', 'En Route', 'On Scene', 'Awaiting Confirmation')"), 'GPS updates must require an active assignment.');

    queryLog.length = 0;
    result = await personnelService.recordResponseUnitLocation(12, 44, { latitude: 100, longitude: 123.8 });
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.reason, 'invalid_location');
    assert.strictEqual(queryLog.length, 0, 'Invalid coordinates must be rejected before a database write.');

    console.log('PASS | Invalid SOS request validation');
    console.log('PASS | Resident-owned SOS status retrieval');
    console.log('PASS | Dispatcher assignment to an available response unit');
    console.log('PASS | Multiple response units can be deployed without resetting incident progress');
    console.log('PASS | Assignment audit history insertion');
    console.log('PASS | Unavailable response units are rejected');
    console.log('PASS | Personnel acknowledgement preserves Assigned SOS lifecycle');
    console.log('PASS | Combined incident status does not regress when another resource is already On Scene');
    console.log('PASS | Unable to Respond requires a reason');
    console.log('PASS | Unable to Respond releases the unit for Dispatcher reassignment');
    console.log('PASS | En Route and On Scene update the Resident SOS lifecycle');
    console.log('PASS | Personnel completion requests caller confirmation without releasing deployed resources');
    console.log('PASS | Completion request is blocked until the lead Responder arrives');
    console.log('PASS | Response-unit GPS location persistence request');
    console.log('PASS | GPS updates are scoped to the assigned Personnel member and active dispatch');
    console.log('PASS | Invalid GPS coordinates are rejected before database writes');
    console.log('RESULT: 16/16 mocked service tests passed');
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
