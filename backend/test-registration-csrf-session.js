
const sessionService = require('./services/sessionService');

/* ============================== MOCK SESSION ============================== */

const csrfTokenHash = 'a'.repeat(64);

const req = {
    session: {
        csrfTokenHash,

        cookie: {
            maxAge: null
        },

        regenerate(callback) {
            // Simulate Express session regeneration.
            this.csrfTokenHash = undefined;
            this.cookie = { maxAge: null };

            callback(null);
        },

        save(callback) {
            callback(null);
        },

        destroy(callback) {
            callback(null);
        }
    }
};

/* ============================== TEST SESSION CREATION ============================== */

async function runTest() {
    try {
        const result =
            await sessionService.createRegistrationSession(req);

        console.log('Registration session created:', result.success);
        console.log('Session reused:', result.reused);
        console.log('CSRF hash preserved:',
            req.session.csrfTokenHash === csrfTokenHash);
        console.log('Registration stage:',
            req.session.registration.stage);
        console.log('Authenticated:', req.session.isAuthenticated === true);

    } catch (error) {
        console.error('Test failed:', error.message);
    }
}

runTest();
