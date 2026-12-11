const assert = require('node:assert/strict');
const csrfService = require('./services/csrfService');
const {
    provideCsrfToken,
    requireCsrfToken,
    setCsrfCookie,
    clearCsrfCookie
} = require('./middleware/csrfMiddleware');

function createResponse() {
    return {
        statusCode: 200,
        body: null,
        cookies: {},
        clearedCookies: [],
        status(code) { this.statusCode = code; return this; },
        json(data) { this.body = data; return this; },
        cookie(name, value, options) { this.cookies[name] = { value, options }; return this; },
        clearCookie(name, options) { this.clearedCookies.push({ name, options }); return this; }
    };
}

async function run() {
    const session = { save(callback) { callback(null); } };
    const firstResponse = createResponse();
    await provideCsrfToken({ session, headers: {} }, firstResponse);
    assert.equal(firstResponse.statusCode, 200);
    assert.match(firstResponse.body.csrfToken, /^[a-f0-9]{64}$/i);
    assert.equal(session.csrfTokenHash, csrfService.hashCsrfToken(firstResponse.body.csrfToken));
    assert.equal(firstResponse.cookies['emrs.csrf'].value, firstResponse.body.csrfToken);

    const token = firstResponse.body.csrfToken;
    const reuseResponse = createResponse();
    await provideCsrfToken({
        session,
        headers: { cookie: `emrs.csrf=${encodeURIComponent(token)}` }
    }, reuseResponse);
    assert.equal(reuseResponse.statusCode, 200);
    assert.equal(reuseResponse.body.csrfToken, token);

    let nextCalled = false;
    const validResponse = createResponse();
    requireCsrfToken({ session, get: () => token }, validResponse, () => { nextCalled = true; });
    assert.equal(nextCalled, true);

    nextCalled = false;
    const invalidResponse = createResponse();
    requireCsrfToken({ session, get: () => 'invalid-token' }, invalidResponse, () => { nextCalled = true; });
    assert.equal(nextCalled, false);
    assert.equal(invalidResponse.statusCode, 403);


    const authenticatedRecoverySession = {
        isAuthenticated: true,
        userId: 12,
        roleId: 1,
        save(callback) { callback(null); }
    };

    const authenticatedRecoveryResponse = createResponse();

    await provideCsrfToken(
        { session: authenticatedRecoverySession, headers: {} },
        authenticatedRecoveryResponse
    );

    assert.equal(authenticatedRecoveryResponse.statusCode, 409);
    assert.equal(authenticatedRecoverySession.csrfTokenHash, undefined);
    assert.equal(authenticatedRecoveryResponse.cookies['emrs.csrf'], undefined);

    const authenticatedSession = {
        isAuthenticated: true,
        userId: 12,
        roleId: 1,
        csrfTokenHash: csrfService.hashCsrfToken(token),
        save(callback) { callback(null); }
    };

    const authenticatedReuseResponse = createResponse();

    await provideCsrfToken({
        session: authenticatedSession,
        headers: { cookie: `emrs.csrf=${encodeURIComponent(token)}` }
    }, authenticatedReuseResponse);

    assert.equal(authenticatedReuseResponse.statusCode, 200);
    assert.equal(authenticatedReuseResponse.body.csrfToken, token);


    const cookieResponse = createResponse();
    setCsrfCookie(cookieResponse, token);
    assert.equal(cookieResponse.cookies['emrs.csrf'].value, token);
    clearCsrfCookie(cookieResponse);
    assert.equal(cookieResponse.clearedCookies[0].name, 'emrs.csrf');

    console.log('PASS | Anonymous CSRF token issuance');
    console.log('PASS | Existing CSRF token reuse');
    console.log('PASS | Valid / invalid CSRF validation');
    console.log('PASS | Authenticated sessions reject missing CSRF cookies');
    console.log('PASS | Authenticated sessions can reuse their login-rotated token');
    console.log('PASS | CSRF cookie set / clear helpers');
}

run().catch(error => {
    console.error('FAIL | CSRF middleware tests', error);
    process.exitCode = 1;
});
