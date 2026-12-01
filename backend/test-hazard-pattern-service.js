/* ============================== COMMUNITY HAZARD PATTERN SERVICE TESTS ============================== */

const assert = require('assert');
const queryLog = [];
const fakePool = {
    async query(sql) {
        queryLog.push(sql);
        if (sql.includes('FROM public.emrs_evacuation_centers')) return { rowCount: 0, rows: [] };
        if (sql.includes('FROM public.emrs_hazard_observations') && sql.includes('ORDER BY reviewed_at DESC')) return { rowCount: 0, rows: [] };
        if (sql.includes('FROM public.emrs_hazard_observations') && sql.includes('HAVING COUNT(*) >= 3')) {
            return { rowCount: 1, rows: [{ category: 'Flooding', latitude_band: '10.24', longitude_band: '123.79', observation_count: 3, last_observed_at: new Date() }] };
        }
        throw new Error(`Unexpected hazard pattern query: ${sql}`);
    }
};
const dbPath = require.resolve('./config/db');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakePool };
const residentFeatureService = require('./services/residentFeatureService');

async function run() {
    const result = await residentFeatureService.getResidentMapData();
    assert.strictEqual(result.hazardPatterns.length, 1);
    assert.strictEqual(result.hazardPatterns[0].observation_count, 3);
    const patternQuery = queryLog.find(sql => sql.includes('HAVING COUNT(*) >= 3'));
    assert(patternQuery.includes("status = 'Verified'"), 'Only verified observations may contribute to pattern signals.');
    assert(patternQuery.includes("INTERVAL '30 days'"), 'Pattern signals must use the stated 30-day window.');
    assert(patternQuery.includes('ROUND(latitude::numeric, 2)'), 'Pattern grouping must use a coarse coordinate area.');
    assert(patternQuery.includes('HAVING COUNT(*) >= 3'), 'At least three verified observations are required.');
    console.log('PASS | Pattern signals include only verified observations');
    console.log('PASS | Pattern signals use a rolling 30-day window');
    console.log('PASS | Pattern signals require at least three observations in a coarse coordinate area');
    console.log('RESULT: 3/3 hazard pattern service tests passed');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
