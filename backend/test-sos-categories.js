/* ============================== SOS EMERGENCY CATEGORY TESTS ============================== */
const assert = require('assert');
const queries = [];
const fakePool = {
    async query(sql, values = []) {
        queries.push({ sql, values });
        if (sql.includes('SELECT category_id, category_name FROM public.incident_categories')) return { rowCount: 1, rows: [{ category_id: 99, category_name: 'Other' }] };
        if (sql.includes('INSERT INTO public.sos_alerts')) return { rowCount: 1, rows: [{ alert_id: 90, reference_number: 'EMRS-SOS-20261129-ABCDEF12', alert_status: 'Pending' }] };
        if (sql.includes('INSERT INTO public.sos_status_history')) return { rowCount: 1, rows: [] };
        if (sql.includes('SELECT category_id, category_name, description')) return { rowCount: 1, rows: [{ category_id: 99, category_name: 'Other', description: 'Other emergency' }] };
        return { rowCount: 1, rows: [] };
    },
    async connect() {
        return {
            async query(sql, values = []) {
                queries.push({ sql, values });
                const normalized = sql.trim().replace(/\s+/g, ' ').toUpperCase();
                if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(normalized)) return { rowCount: 0, rows: [] };
                if (normalized.startsWith('SELECT ALERT_ID, CATEGORY_ID, CATEGORY_DESCRIPTION')) return { rowCount: 1, rows: [{ alert_id: 90, category_id: 1, category_description: null }] };
                return { rowCount: 1, rows: [] };
            },
            release() {}
        };
    }
};
const dbPath = require.resolve('./config/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakePool };
const sosService = require('./services/sosService');

async function run() {
    const invalid = await sosService.createGuestSOSAlert({
        requestId: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
        latitude: null, longitude: null, locationStatus: 'Unavailable', categoryId: 99
    });
    assert.strictEqual(invalid.success, false, 'Other must request a brief description.');

    queries.length = 0;
    const valid = await sosService.createGuestSOSAlert({
        requestId: 'b1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
        latitude: null, longitude: null, locationStatus: 'Unavailable', categoryId: 99, categoryDescription: 'Collapsed roof after heavy rain.'
    });
    assert.strictEqual(valid.success, true);
    const insert = queries.find(item => item.sql.includes('INSERT INTO public.sos_alerts'));
    assert.strictEqual(insert.values[2], 99);
    assert.strictEqual(insert.values[3], 'Collapsed roof after heavy rain.');

    const categories = await sosService.listSOSCategories();
    assert.strictEqual(categories.length, 1);

    queries.length = 0;
    const changed = await sosService.updateSOSCategory(90, 12, 99, 'Flooding in a residential area.', 'Caller provided additional details after assessment.');
    assert.strictEqual(changed.success, true);
    assert(queries.some(item => item.sql.includes('INSERT INTO public.sos_category_history')));

    console.log('PASS | Other emergency type requires a short description');
    console.log('PASS | SOS stores the selected database category and description');
    console.log('PASS | SOS category options are loaded from the database');
    console.log('PASS | Dispatcher reclassification is recorded in category audit history');
    console.log('RESULT: 4/4 SOS category tests passed');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
