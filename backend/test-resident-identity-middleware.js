
/* ============================== RESIDENT IDENTITY API ACCESS TESTS ============================== */

const assert = require('assert');

let identityStatus = 'Pending';
let destroyed = 0;
let nextCalled = 0;
let responseStatus = null;

/* ============================== MOCK DEPENDENCIES ============================== */

function mockModule(relativePath, exportsValue) {
    const id = require.resolve(relativePath);

    require.cache[id] = {
        id,
        filename: id,
        loaded: true,
        exports: exportsValue
    };
}

mockModule('./services/sessionService', {
    RESIDENT_SESSION_POLICY: {},
    getSessionStatus: () => ({
        status: 'active'
    }),
    destroySession: async () => {
        destroyed += 1;
    }
});

mockModule('./services/accountSecurityService', {
    ACCOUNT_STATUSES: {
        ACTIVE: 'Active'
    },
    getAccountStatus: async () => ({
        user_id: 601,
        role_id: 1,
        account_status: 'Active',
        identity_status: identityStatus
    })
});

/* ============================== LOAD MIDDLEWARE ============================== */

const middleware = require('./middleware/sessionMiddleware');

const guard = middleware.requireAuthentication();

/* ============================== MOCK RESPONSE ============================== */

function response() {
    return {
        status(code) {
            responseStatus = code;
            return this;
        },

        json() {
            return this;
        },

        clearCookie() {
            return this;
        }
    };
}

/* ============================== RUN TESTS ============================== */

async function run() {

    /* ============================== PENDING RESIDENT VERIFICATION ============================== */

    identityStatus = 'Pending';
    destroyed = 0;
    nextCalled = 0;
    responseStatus = null;

    await guard(
        {
            session: {
                isAuthenticated: true,
                userId: 601,
                roleId: 1
            }
        },
        response(),
        () => {
            nextCalled += 1;
        }
    );

    assert.strictEqual(responseStatus, null);
    assert.strictEqual(nextCalled, 1);
    assert.strictEqual(destroyed, 0);

    console.log(
        'PASS | Active Resident with Pending identity verification is permitted'
    );

    /* ============================== APPROVED RESIDENT VERIFICATION ============================== */

    identityStatus = 'Approved';
    destroyed = 0;
    nextCalled = 0;
    responseStatus = null;

    await guard(
        {
            session: {
                isAuthenticated: true,
                userId: 601,
                roleId: 1
            }
        },
        response(),
        () => {
            nextCalled += 1;
        }
    );

    assert.strictEqual(responseStatus, null);
    assert.strictEqual(nextCalled, 1);
    assert.strictEqual(destroyed, 0);

    console.log(
        'PASS | Active Resident with Approved identity verification is permitted'
    );

    /* ============================== TEST RESULT ============================== */

    console.log('RESULT: 2/2 resident identity middleware tests passed');
}

/* ============================== EXECUTE TESTS ============================== */

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
