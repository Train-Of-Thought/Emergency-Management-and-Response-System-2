/* ============================== RESIDENT IDENTITY API ACCESS TESTS ============================== */

const assert = require('assert');
let identityStatus = 'Pending';
let destroyed = 0;
let nextCalled = 0;
let responseStatus = null;
let responseBody = null;

function mockModule(relativePath, exportsValue) {
    const id = require.resolve(relativePath);
    require.cache[id] = { id, filename: id, loaded: true, exports: exportsValue };
}

mockModule('./services/sessionService', {
    RESIDENT_SESSION_POLICY: {},
    getSessionStatus: () => ({ status: 'active' }),
    destroySession: async () => { destroyed += 1; }
});
mockModule('./services/accountSecurityService', {
    ACCOUNT_STATUSES: { ACTIVE: 'Active' },
    getAccountStatus: async () => ({ user_id: 601, role_id: 1, account_status: 'Active', identity_status: identityStatus })
});

const middleware = require('./middleware/sessionMiddleware');
const guard = middleware.requireAuthentication();

function response() {
    return {
        status(code) { responseStatus = code; return this; },
        json(body) { responseBody = body; return this; },
        clearCookie() { return this; }
    };
}

async function run() {
    destroyed = 0; nextCalled = 0; responseStatus = null; responseBody = null;
    await guard({ session: { isAuthenticated: true, userId: 601, roleId: 1 } }, response(), () => { nextCalled += 1; });
    assert.strictEqual(responseStatus, 401);
    assert.strictEqual(responseBody.reason, 'identity_verification_not_approved');
    assert.strictEqual(responseBody.guestAccessAvailable, true);
    assert.strictEqual(nextCalled, 0);
    assert.strictEqual(destroyed, 1);
    console.log('PASS | Pending Resident session is revoked and Resident API access is denied');

    identityStatus = 'Approved';
    destroyed = 0; nextCalled = 0; responseStatus = null; responseBody = null;
    await guard({ session: { isAuthenticated: true, userId: 601, roleId: 1 } }, response(), () => { nextCalled += 1; });
    assert.strictEqual(nextCalled, 1);
    assert.strictEqual(destroyed, 0);
    console.log('PASS | Approved Resident session is permitted');

    console.log('RESULT: 2/2 resident identity middleware tests passed');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
