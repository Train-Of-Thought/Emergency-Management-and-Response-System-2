/* ============================== RESIDENT FEATURE SERVICE TESTS ============================== */

const assert = require('assert');
const Module = require('module');

const originalLoad = Module._load;
const capturedQueries = [];
const mockPool = {
    async query(sql, params) {
        capturedQueries.push({ sql, params });
        if (sql.includes('INSERT INTO public.emrs_announcement_reads')) {
            return { rowCount: 0, rows: [] };
        }
        if (sql.includes('SELECT 1')) return { rowCount: 0, rows: [] };
        return { rowCount: 0, rows: [] };
    }
};

Module._load = function (request, parent, isMain) {
    if (request === '../config/db' && parent && parent.filename.endsWith('residentFeatureService.js')) {
        return mockPool;
    }
    return originalLoad.call(this, request, parent, isMain);
};

(async () => {
    try {
        const service = require('./services/residentFeatureService');

        await service.getPublicAnnouncements();
        assert.strictEqual(capturedQueries.length, 1);
        assert.match(capturedQueries[0].sql, /audience = 'Public'/);
        assert.match(capturedQueries[0].sql, /barangay_id IS NULL/);
        assert.doesNotMatch(capturedQueries[0].sql, /audience = 'Barangay'/);
        console.log('PASS: Guest public feed excludes barangay-targeted announcements.');

        capturedQueries.length = 0;
        await service.getResidentAnnouncements(101);
        assert.strictEqual(capturedQueries.length, 1);
        assert.match(capturedQueries[0].sql, /a\.audience IN \('Public', 'Residents'\)/);
        assert.match(capturedQueries[0].sql, /a\.audience = 'Barangay' AND a\.barangay_id = rp\.barangay_id/);
        assert.doesNotMatch(capturedQueries[0].sql, /a\.priority\s*=\s*'Critical'\s+OR/i);

        capturedQueries.length = 0;
        await service.markAnnouncementRead(101, 202);
        assert.strictEqual(capturedQueries.length, 2);
        for (const query of capturedQueries) {
            assert.match(query.sql, /a\.audience IN \('Public', 'Residents'\)/);
            assert.match(query.sql, /a\.audience = 'Barangay' AND a\.barangay_id = rp\.barangay_id/);
            assert.doesNotMatch(query.sql, /a\.priority\s*=\s*'Critical'\s+OR/i);
        }

        console.log('PASS: Residents can access Public and Residents announcements.');
        console.log('PASS: Barangay announcements are scoped to the resident barangay.');
        console.log('PASS: Critical priority no longer bypasses Internal/Agency audience restrictions.');
        console.log('RESIDENT FEATURE SERVICE TESTS: 4/4 passed');
    } catch (error) {
        console.error('RESIDENT FEATURE SERVICE TESTS: FAILED');
        console.error(error);
        process.exitCode = 1;
    } finally {
        Module._load = originalLoad;
    }
})();
