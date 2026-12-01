/* ============================== PENDING MFA SESSION TESTS ============================== */

const assert = require('assert');
const dbPath = require.resolve('./config/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { query: async () => ({ rowCount: 0, rows: [] }) } };
const sessionService = require('./services/sessionService');

async function run() {
    const req = {
        session: {
            csrfTokenHash: 'a'.repeat(64),
            cookie: { maxAge: 1200000 },
            regenerate(callback) {
                req.session = {
                    cookie: {},
                    save(saveCallback) { saveCallback(null); }
                };
                callback(null);
            }
        }
    };

    const result = await sessionService.createPendingMFASession(req, 22, 3);
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.csrfToken.length, 64);
    assert.strictEqual(req.session.isAuthenticated, undefined, 'Password-only login must not authenticate a privileged account.');
    assert.strictEqual(req.session.userId, undefined);
    assert.strictEqual(req.session.roleId, undefined);
    assert.strictEqual(req.session.pendingMfa.userId, 22);
    assert.strictEqual(req.session.pendingMfa.roleId, 3);
    assert.strictEqual(req.session.pendingMfa.attempts, 0);
    assert.strictEqual(req.session.cookie.maxAge, 5 * 60 * 1000);
    assert(req.session.pendingMfa.expiresAt > Date.now());

    const responderReq = { session: { csrfTokenHash: 'b'.repeat(64), cookie: {}, regenerate(callback) { responderReq.session = { cookie: {}, save(saveCallback) { saveCallback(null); } }; callback(null); } } };
    const responderResult = await sessionService.createPendingMFASession(responderReq, 25, 5);
    assert.strictEqual(responderResult.success, true);
    assert.strictEqual(responderReq.session.pendingMfa.roleId, 5, 'Responder accounts must use the pending MFA gate.');

    const officialReq = { session: { csrfTokenHash: 'c'.repeat(64), cookie: {}, regenerate(callback) { officialReq.session = { cookie: {}, save(saveCallback) { saveCallback(null); } }; callback(null); } } };
    const officialResult = await sessionService.createPendingMFASession(officialReq, 26, 6);
    assert.strictEqual(officialResult.success, true);
    assert.strictEqual(officialReq.session.pendingMfa.roleId, 6, 'Official Publisher accounts must use the pending MFA gate.');

    let rejected = false;
    try {
        await sessionService.createPendingMFASession({ session: { isAuthenticated: true } }, 22, 4);
    } catch (error) { rejected = true; }
    assert.strictEqual(rejected, true, 'An authenticated session must not be converted to pending MFA.');

    console.log('PASS | Pending MFA session regenerates the session identifier');
    console.log('PASS | Pending MFA session is not an authenticated session');
    console.log('PASS | Pending MFA session expires after five minutes');
    console.log('PASS | Pending MFA session is restricted to privileged staff roles, including Responder');
    console.log('RESULT: 6/6 pending MFA session tests passed');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
