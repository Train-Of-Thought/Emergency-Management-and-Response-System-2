/* ============================== OFFICIAL ANNOUNCEMENT SERVICE TESTS ============================== */
const assert = require('assert');
const Module = require('module');
const originalLoad = Module._load;
let transactionQueries = [];
let appointmentCreatedBy = 5;
let appointmentStatus = 'Pending';
let residentEligible = true;
let appointmentExists = false;
let profile = null;
let insertParameters;
const fakeClient = {
    async query(sql, params = []) {
        transactionQueries.push({ sql, params });
        if (sql.includes('FROM public.users u') && sql.includes('JOIN public.resident_profiles')) return { rows: residentEligible ? [{ user_id: 77 }] : [], rowCount: residentEligible ? 1 : 0 };
        if (sql.includes('SELECT barangay_id FROM public.barangays')) return { rows: [{ barangay_id: 4 }], rowCount: 1 };
        if (sql.includes('SELECT user_id FROM public.emrs_official_publishers WHERE user_id')) return { rows: appointmentExists ? [{ user_id: 77 }] : [], rowCount: appointmentExists ? 1 : 0 };
        if (sql.includes('SELECT p.user_id, p.appointment_status, p.created_by')) return { rows: [{ user_id: 77, appointment_status: appointmentStatus, created_by: appointmentCreatedBy }], rowCount: 1 };
        if (sql.includes('UPDATE public.emrs_official_publishers') && sql.includes('appointment_status = $1')) { appointmentStatus = params[0]; return { rows: [], rowCount: 1 }; }
        return { rows: [], rowCount: 1 };
    },
    release() {}
};
const fakePool = {
    connect: async () => fakeClient,
    query: async (sql, params = []) => {
        if (sql.includes('FROM public.emrs_official_publishers p') && sql.includes('JOIN public.users u')) return { rows: profile ? [profile] : [], rowCount: profile ? 1 : 0 };
        if (sql.includes('INSERT INTO public.emrs_announcements')) { insertParameters = params; return { rows: [{ announcement_id: 22, title: params[0], publication_status: 'PendingApproval' }], rowCount: 1 }; }
        if (sql.includes('FROM public.users u') && sql.includes('JOIN public.resident_profiles')) return { rows: [], rowCount: 0 };
        throw new Error(`Unexpected query: ${sql}`);
    }
};
Module._load = function (request, parent, isMain) {
    if (request === '../config/db' && parent && parent.filename.endsWith('officialAnnouncementService.js')) return fakePool;
    return originalLoad.call(this, request, parent, isMain);
};
const service = require('./services/officialAnnouncementService');
Module._load = originalLoad;

async function run() {
    transactionQueries = [];
    const createdAppointment = await service.createOfficialPublisher({ userId: 77, officialType: 'Barangay Captain', scopeType: 'Barangay', barangayId: 4 }, 5);
    assert.strictEqual(createdAppointment.success, true, 'Administrator can assign an appointment to an existing eligible Resident.');
    assert.strictEqual(createdAppointment.userId, 77);
    assert(transactionQueries.some(q => q.sql.includes('INSERT INTO public.emrs_official_publishers')), 'Appointment is stored against the existing Resident user ID.');
    assert(!transactionQueries.some(q => q.sql.includes('INSERT INTO public.users')), 'Appointment assignment never creates a second user account.');
    assert(!transactionQueries.some(q => q.sql.includes('registration_requests')), 'Appointment assignment does not create a separate staff registration request.');

    residentEligible = false;
    const ineligible = await service.createOfficialPublisher({ userId: 88, officialType: 'Mayor / Municipal Official', scopeType: 'Municipality' }, 5);
    assert.strictEqual(ineligible.reason, 'resident_not_eligible', 'Only active, verified Residents with profiles can be appointed.');
    residentEligible = true;
    appointmentExists = true;
    const duplicate = await service.createOfficialPublisher({ userId: 77, officialType: 'Barangay Captain', scopeType: 'Barangay', barangayId: 4 }, 5);
    assert.strictEqual(duplicate.reason, 'appointment_exists', 'A Resident cannot receive a duplicate appointment record.');
    appointmentExists = false;

    // Default mode: self-approval remains blocked.
    delete process.env.ALLOW_SINGLE_ADMIN_APPOINTMENT_APPROVAL;
    appointmentStatus = 'Pending';
    appointmentCreatedBy = 5;
    transactionQueries = [];
    const selfApprovalBlocked = await service.reviewOfficialPublisher(77, 5, 'Approved');
    assert.strictEqual(selfApprovalBlocked.reason, 'self_approval', 'Self-approval is blocked when the temporary override is disabled.');
    assert.strictEqual(appointmentStatus, 'Pending', 'A blocked approval leaves the appointment pending.');

    // Temporary mode: the same Administrator may approve, with an audit trail.
    process.env.ALLOW_SINGLE_ADMIN_APPOINTMENT_APPROVAL = 'true';
    transactionQueries = [];
    const singleAdminApproval = await service.reviewOfficialPublisher(77, 5, 'Approved');
    assert.strictEqual(singleAdminApproval.success, true, 'Single-Administrator approval works when explicitly enabled.');
    assert.strictEqual(appointmentStatus, 'Approved');
    assert(transactionQueries.some(q => q.sql.includes('INSERT INTO public.activity_logs') && q.params[1].includes('Single-Administrator approval override was enabled')), 'The override use is recorded in the activity log.');
    assert(transactionQueries.some(q => q.sql.includes('INSERT INTO public.notifications')), 'Resident receives an appointment notification.');
    assert(!transactionQueries.some(q => q.sql.includes('UPDATE public.users')), 'Approving an appointment does not modify Resident account status or credentials.');

    // Restore default mode and verify independent approval still works.
    delete process.env.ALLOW_SINGLE_ADMIN_APPOINTMENT_APPROVAL;
    appointmentStatus = 'Pending';
    appointmentCreatedBy = 6;
    transactionQueries = [];
    const independentApproval = await service.reviewOfficialPublisher(77, 5, 'Approved');
    assert.strictEqual(independentApproval.success, true, 'A different Administrator can still approve a pending appointment.');
    assert.strictEqual(appointmentStatus, 'Approved');

    fakePool.query = async (sql, params = []) => {
        if (sql.includes('FROM public.emrs_official_publishers p') && sql.includes('JOIN public.users u')) return { rows: profile ? [profile] : [], rowCount: profile ? 1 : 0 };
        if (sql.includes('INSERT INTO public.emrs_announcements')) { insertParameters = params; return { rows: [{ announcement_id: 22, title: params[0], publication_status: 'PendingApproval' }], rowCount: 1 }; }
        throw new Error(`Unexpected query: ${sql}`);
    };
    profile = { user_id: 10, official_type: 'Barangay Captain', scope_type: 'Barangay', barangay_id: 4, barangay_name: 'Poblacion' };
    const barangayResult = await service.submitAnnouncement(10, { title: 'Flood advisory', body: 'Move to higher ground.', category: 'Emergency Advisory', priority: 'Urgent', audience: 'Public', barangayId: 999 });
    assert.strictEqual(barangayResult.success, true);
    assert.strictEqual(insertParameters[4], 'Barangay', 'Barangay Captain audience is restricted to the assigned barangay.');
    assert.strictEqual(insertParameters[5], 4, 'Client-supplied barangay cannot override appointment scope.');
    assert.strictEqual(insertParameters[6], 10, 'Announcement creator is the authenticated official Resident.');

    profile = { user_id: 12, official_type: 'Mayor / Municipal Official', scope_type: 'Municipality', barangay_id: null };
    const mayorResult = await service.submitAnnouncement(12, { title: 'Municipal advisory', body: 'Municipal notice.', category: 'Public Safety', audience: 'Barangay', barangayId: 4 });
    assert.strictEqual(mayorResult.success, true);
    assert.strictEqual(insertParameters[4], 'Public', 'Mayor appointment has municipality-wide scope.');
    assert.strictEqual(insertParameters[5], null);

    profile = { user_id: 13, official_type: 'Emergency Agency', organization_name: 'MDRRMO', scope_type: 'Municipality', barangay_id: null };
    const agencyResult = await service.submitAnnouncement(13, { title: 'Agency advisory', body: 'Agency notice.', category: 'Emergency Advisory' });
    assert.strictEqual(agencyResult.success, true);
    assert.strictEqual(insertParameters[4], 'Public');
    assert.strictEqual(insertParameters[5], null);

    profile = { user_id: 14, official_type: 'Emergency Agency', organization_name: 'BFP', scope_type: 'Barangay', barangay_id: 7 };
    const scopedAgencyResult = await service.submitAnnouncement(14, { title: 'Local fire safety advisory', body: 'Local notice.', category: 'Public Safety' });
    assert.strictEqual(scopedAgencyResult.success, true);
    assert.strictEqual(insertParameters[4], 'Barangay');
    assert.strictEqual(insertParameters[5], 7);

    profile = null;
    const unauthorized = await service.submitAnnouncement(11, { title: 'Test', body: 'Test', category: 'Notice' });
    assert.strictEqual(unauthorized.success, false, 'Unapproved or inactive appointments cannot submit announcements.');
    assert.strictEqual(unauthorized.reason, 'not_authorized');

    console.log('Official announcement service tests passed: single-admin override, default safeguard, independent approval, and 22 existing assertions.');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
