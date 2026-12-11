/* ============================== RESIDENT IDENTITY APPROVAL ACCESS TESTS ============================== */

const assert = require('assert');
let identityStatus = 'Pending';
const sessionCalls = [];

function mockModule(relativePath, exportsValue) {
    const id = require.resolve(relativePath);
    require.cache[id] = { id, filename: id, loaded: true, exports: exportsValue };
}

mockModule('./config/db', {
    async query() {
        return {
            rowCount: 1,
            rows: [{
                user_id: 501,
                role_id: 1,
                mobile_number: '+639171234567',
                mpin_hash: 'test-hash',
                mobile_verified: true,
                account_status: 'Active',
                identity_status: identityStatus
            }]
        };
    }
});
mockModule('./services/authService', {
    verifyCredential: async () => true
});
mockModule('./services/loginSecurityService', {
    checkAccountLock: async () => ({ isLocked: false }),
    recordFailedLogin: async () => ({ isLocked: false }),
    resetFailedLoginAttempts: async () => ({ success: true })
});
mockModule('./services/mfaService', { getMFAStatus: async () => ({ success: true, enabled: true, configured: true }) });
mockModule('./services/sessionService', {
    RESIDENT_SESSION_POLICY: {},
    createAuthenticatedSession: async (req, account) => {
        sessionCalls.push(account.user_id);
        return {
            success: true,
            userId: account.user_id,
            roleId: account.role_id,
            csrfToken: 'c'.repeat(64)
        };
    }
});

const loginService = require('./services/loginService');

async function run() {
    let result = await loginService.loginResident({ session: {} }, '09171234567', '1234');
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.reason, loginService.LOGIN_RESULTS.IDENTITY_NOT_APPROVED);
    assert.strictEqual(result.identityStatus, 'Pending');
    assert.strictEqual(sessionCalls.length, 0, 'Pending identity verification must not create a Resident session.');
    console.log('PASS | Pending identity verification cannot create a Resident session');

    identityStatus = 'Rejected';
    result = await loginService.loginResident({ session: {} }, '09171234567', '1234');
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.reason, loginService.LOGIN_RESULTS.IDENTITY_NOT_APPROVED);
    assert.strictEqual(sessionCalls.length, 0, 'Rejected identity verification must not create a Resident session.');
    console.log('PASS | Rejected identity verification cannot create a Resident session');

    identityStatus = null;
    result = await loginService.loginResident({ session: {} }, '09171234567', '1234');
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.reason, loginService.LOGIN_RESULTS.IDENTITY_NOT_APPROVED);
    assert.strictEqual(sessionCalls.length, 0, 'Missing identity verification must fail closed.');
    console.log('PASS | Missing identity verification fails closed');

    identityStatus = 'Approved';
    result = await loginService.loginResident({ session: {} }, '09171234567', '1234');
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.userId, 501);
    assert.deepStrictEqual(sessionCalls, [501], 'Approved identity verification should create the Resident session.');
    console.log('PASS | Approved identity verification permits Resident login');

    console.log('RESULT: 4/4 resident identity approval tests passed');
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
