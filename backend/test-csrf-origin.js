
/* ============================== ENVIRONMENT CONFIGURATION ============================== */

require('dotenv').config();

/* ============================== IMPORT DEPENDENCIES ============================== */

const {
    requireTrustedOrigin
} = require('./middleware/csrfMiddleware');

/* ============================== MOCK REQUEST ============================== */

function createRequest(origin) {
    return {
        get(header) {
            return header === 'Origin' ? origin : undefined;
        }
    };
}

/* ============================== MOCK RESPONSE ============================== */

function createResponse() {
    return {
        statusCode: 200,
        body: null,

        status(code) {
            this.statusCode = code;
            return this;
        },

        json(data) {
            this.body = data;
            return this;
        }
    };
}

/* ============================== RUN ORIGIN TEST ============================== */

function runOriginTest(description, origin, expectedStatus) {
    const req = createRequest(origin);
    const res = createResponse();

    let nextCalled = false;

    requireTrustedOrigin(req, res, () => {
        nextCalled = true;
    });

    const passed =
        res.statusCode === expectedStatus &&
        (expectedStatus === 200 ? nextCalled : !nextCalled);

    console.log(`${description}: ${passed}`);

    if (!passed) {
        console.log('Expected:', expectedStatus);
        console.log('Received:', res.statusCode);
    }
}

/* ============================== TESTS ============================== */

console.log('\n===== CSRF ORIGIN TESTS =====\n');

runOriginTest(
    'Authorized frontend accepted',
    'http://127.0.0.1:5501',
    200
);

runOriginTest(
    'Unauthorized localhost rejected',
    'http://localhost:5501',
    403
);

runOriginTest(
    'Unauthorized port rejected',
    'http://127.0.0.1:3000',
    403
);

runOriginTest(
    'Missing origin rejected',
    undefined,
    403
);

console.log('\n===== TESTS COMPLETED =====\n');
