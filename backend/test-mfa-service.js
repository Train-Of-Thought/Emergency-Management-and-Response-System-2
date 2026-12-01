/* ============================== MFA TOTP AND REPLAY TESTS ============================== */

require('dotenv').config();
const assert = require('assert');
const crypto = require('crypto');
if (!/^[a-fA-F0-9]{64}$/.test(process.env.MFA_ENCRYPTION_KEY || '')) {
    process.env.MFA_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
}
const { generateSecret, generateSync } = require('otplib');
const { encrypt } = require('./util/encryption');
let lastUsedStep = null;
let updateCount = 0;
const secret = generateSecret();
const encryptedSecret = encrypt(secret);

const fakePool = {
    async connect() {
        return {
            async query(sql) {
                const normalized = sql.trim().replace(/\s+/g, ' ').toUpperCase();
                if (normalized === 'BEGIN' || normalized === 'COMMIT' || normalized === 'ROLLBACK') return { rowCount: 0, rows: [] };
                if (normalized.startsWith('SELECT MFA_SECRET_ENCRYPTED')) {
                    return { rowCount: 1, rows: [{ mfa_secret_encrypted: encryptedSecret, is_enabled: true, confirmed_at: new Date(), last_used_step: lastUsedStep }] };
                }
                if (normalized.startsWith('UPDATE PUBLIC.USER_MFA')) {
                    lastUsedStep = Number(arguments[1] && arguments[1][1]);
                    updateCount += 1;
                    return { rowCount: 1, rows: [] };
                }
                throw new Error(`Unexpected MFA test query: ${sql}`);
            },
            release() {}
        };
    }
};

const dbPath = require.resolve('./config/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakePool };
const mfaService = require('./services/mfaService');

async function run() {
    const code = generateSync({ secret, strategy: 'totp', digits: 6, period: 30 });
    const first = await mfaService.verifyMFA(7001, code);
    assert.strictEqual(first.success, true, 'A valid current TOTP should be accepted.');
    assert.strictEqual(updateCount, 1);

    const replay = await mfaService.verifyMFA(7001, code);
    assert.strictEqual(replay.success, false, 'The same TOTP time step must not be accepted twice.');
    assert.strictEqual(replay.reason, 'AUTHENTICATOR_CODE_ALREADY_USED');
    assert.strictEqual(updateCount, 1, 'A replay must not update the stored TOTP step.');

    console.log('PASS | Valid authenticator TOTP is accepted and recorded');
    console.log('PASS | Reuse of the same TOTP time step is rejected');
    console.log('RESULT: 2/2 MFA service tests passed');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
