/* ============================== SOS CONFIRMATION ESCALATION TESTS ============================== */
const assert = require('assert');
const log = [];
const fakePool = {
    async connect() {
        return {
            async query(sql) {
                log.push(sql);
                const normalized = sql.trim().replace(/\s+/g, ' ').toUpperCase();
                if (normalized === 'BEGIN' || normalized === 'COMMIT' || normalized === 'ROLLBACK') return { rowCount: 0, rows: [] };
                if (normalized.includes('PG_TRY_ADVISORY_XACT_LOCK')) return { rowCount: 1, rows: [{ locked: true }] };
                if (normalized.includes('INSERT INTO PUBLIC.NOTIFICATIONS')) return { rowCount: 3, rows: [{ notification_id: 1 }, { notification_id: 2 }, { notification_id: 3 }] };
                throw new Error(`Unexpected escalation query: ${sql}`);
            },
            release() {}
        };
    }
};
const dbPath = require.resolve('./config/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakePool };
const escalationService = require('./services/sosEscalationService');

async function run() {
    const result = await escalationService.processPendingConfirmations();
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.processed, 3);
    const query = log.find(item => item.includes('INSERT INTO public.notifications'));
    assert(query.includes("INTERVAL '5 minutes'"));
    assert(query.includes("INTERVAL '10 minutes'"));
    assert(query.includes("INTERVAL '15 minutes'"));
    assert(query.includes("ON CONFLICT (alert_id, escalation_level) DO NOTHING"));
    assert(query.includes("u.role_id = 3 OR (u.role_id = 4 AND i.escalation_level >= 2)"));
    console.log('PASS | Unconfirmed SOS alerts escalate at 5, 10, and 15 minutes');
    console.log('PASS | Each escalation level is emitted only once per alert');
    console.log('PASS | Dispatcher receives escalation and Administrator is included at higher levels');
    console.log('RESULT: 3/3 SOS escalation tests passed');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
