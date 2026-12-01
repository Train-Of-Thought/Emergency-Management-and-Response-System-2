/* ============================== STAFF MFA LOGIN GATE TESTS ============================== */

const assert = require('assert');
let scenario = 'dispatcher-enabled';
const calls = [];

function mockModule(relativePath, exportsValue) {
    const id = require.resolve(relativePath);
    require.cache[id] = { id, filename: id, loaded: true, exports: exportsValue };
}

mockModule('./config/db', {
    async query() {
        const roleId = scenario === 'personnel' ? 2 : scenario === 'responder' ? 5 : scenario === 'official-publisher' ? 6 : scenario === 'administrator-disabled' ? 4 : 3;
        return { rowCount: 1, rows: [{ user_id: 81, role_id: roleId, mobile_number: '+639171234567', password_hash: 'test-hash', mobile_verified: true, account_status: 'Active' }] };
    }
});
mockModule('./services/authService', { verifyCredential: async () => true });
mockModule('./services/loginSecurityService', {
    checkAccountLock: async () => ({ isLocked: false }),
    resetFailedLoginAttempts: async () => ({ success: true }),
    recordFailedLogin: async () => ({ isLocked: false })
});
mockModule('./services/mfaService', {
    getMFAStatus: async () => ({ success: true, enabled: scenario !== 'administrator-disabled', configured: scenario !== 'administrator-disabled' })
});
mockModule('./services/sessionService', {
    RESIDENT_SESSION_POLICY: {},
    createPendingMFASession: async (req, userId, roleId) => { calls.push(['pending', userId, roleId]); return { success: true, csrfToken: 'a'.repeat(64) }; },
    createAuthenticatedSession: async (req, account) => { calls.push(['authenticated', account.user_id, account.role_id]); return { success: true, userId: account.user_id, roleId: account.role_id, csrfToken: 'b'.repeat(64) }; }
});

const loginService = require('./services/loginService');

async function run() {
    let req = { session: {} };
    scenario = 'dispatcher-enabled';
    calls.length = 0;
    let result = await loginService.loginStaff(req, '09171234567', 'ValidPassword123!', 3);
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.mfaRequired, true);
    assert.deepStrictEqual(calls, [['pending', 81, 3]], 'Dispatcher must receive a pending MFA session, not an authenticated session.');

    scenario = 'administrator-disabled';
    calls.length = 0;
    req = { session: {} };
    result = await loginService.loginStaff(req, '09171234567', 'ValidPassword123!', 4);
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.reason, loginService.LOGIN_RESULTS.MFA_SETUP_REQUIRED);
    assert.strictEqual(calls.length, 0, 'Unenrolled privileged account must not receive a session.');

    scenario = 'personnel';
    calls.length = 0;
    req = { session: {} };
    result = await loginService.loginStaff(req, '09171234567', 'ValidPassword123!', 2);
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.roleId, 2);
    assert.deepStrictEqual(calls, [['pending', 81, 2]], 'Personnel must complete MFA before receiving an authenticated session.');

    scenario = 'responder';
    calls.length = 0;
    req = { session: {} };
    result = await loginService.loginStaff(req, '09171234567', 'ValidPassword123!', 5);
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.mfaRequired, true);
    assert.deepStrictEqual(calls, [['pending', 81, 5]], 'Responders must complete MFA before receiving an authenticated session.');

    console.log('PASS | Dispatcher password success creates a pending MFA session only');
    console.log('PASS | Administrator without confirmed MFA is denied login');
    console.log('PASS | Personnel password login requires MFA');
    console.log('PASS | Responder password login requires MFA');

    scenario = 'official-publisher';
    calls.length = 0;
    req = { session: {} };
    result = await loginService.loginStaff(req, '09171234567', 'ValidPassword123!', 6);
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.mfaRequired, true);
    assert.deepStrictEqual(calls, [['pending', 81, 6]], 'Official publishers must complete MFA before receiving an authenticated session.');
    console.log('PASS | Official Publisher password login requires MFA');

    req = { session: { pendingMfa: { userId: 81, roleId: 3 } } };
    result = await loginService.loginStaff(req, '09171234567', 'ValidPassword123!', 3);
    assert.strictEqual(result.reason, loginService.LOGIN_RESULTS.MFA_IN_PROGRESS);
    result = await loginService.loginResident(req, '09171234567', '1234');
    assert.strictEqual(result.reason, loginService.LOGIN_RESULTS.MFA_IN_PROGRESS);
    console.log('PASS | Pending MFA sessions cannot start a second account login');
    console.log('RESULT: 6/6 staff MFA gate tests passed');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
