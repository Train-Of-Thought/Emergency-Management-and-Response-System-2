/* ============================== RESIDENT IDENTITY APPROVAL ACCESS TESTS ============================== */
/* Active Residents may use EMRS while identity verification is Pending or Approved. */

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
mockModule('./services/authService', { verifyCredential: async () => true });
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
        return { success: true, userId: account.user_id, roleId: account.role_id, csrfToken: 'c'.repeat(64) };
    }
});

const loginService = require('./services/loginService');

async function run() {
    let result = await loginService.loginResident({ session: {} }, '09171234567', '1234');
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.userId, 501);
    assert.strictEqual(result.roleId, 1);
    assert.deepStrictEqual(sessionCalls, [501]);
    console.log('PASS | Active Resident with Pending identity verification can log in');

    identityStatus = 'Approved';
    result = await loginService.loginResident({ session: {} }, '09171234567', '1234');
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.userId, 501);
    assert.deepStrictEqual(sessionCalls, [501, 501]);
    console.log('PASS | Active Resident with Approved identity verification can log in');

    console.log('RESULT: 2/2 resident login identity tests passed');
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
