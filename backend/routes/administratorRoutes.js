/* ============================== IMPORT DEPENDENCIES ============================== */

const express = require('express');
const fs = require('fs');
const path = require('path');
const administratorService = require('../services/administratorService');
const officialAnnouncementService = require('../services/officialAnnouncementService');
const { requireTrustedOrigin, requireCsrfToken } = require('../middleware/csrfMiddleware');
const { requireAuthentication, recordMeaningfulActivity, requireRole, ROLE_IDS } = require('../middleware/sessionMiddleware');

/* ============================== INITIALIZE ROUTER ============================== */

const router = express.Router();
const administratorOnly = [requireAuthentication(), recordMeaningfulActivity(), requireRole(ROLE_IDS.ADMINISTRATOR)];



/* ============================== OFFICIAL PUBLISHER APPOINTMENTS ============================== */
router.get('/official-publishers/resident-accounts', ...administratorOnly, async (req, res) => {
    try {
        const residents = await officialAnnouncementService.searchEligibleResidents(req.query.search || '');
        return res.status(200).json({ success: true, residents });
    } catch (error) {
        console.error('Eligible Resident search error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to search eligible Resident accounts.' });
    }
});

router.get('/official-publishers', ...administratorOnly, async (req, res) => {
    try { return res.status(200).json({ success: true, publishers: await officialAnnouncementService.listOfficialPublishers() }); }
    catch (error) { console.error('Official publisher list error:', error.message); return res.status(500).json({ success: false, message: 'Unable to load official publisher appointments.' }); }
});

router.post('/official-publishers', requireTrustedOrigin, requireCsrfToken, ...administratorOnly, async (req, res) => {
    try {
        const result = await officialAnnouncementService.createOfficialPublisher(req.body || {}, req.session.userId);
        if (!result.success) return res.status(['appointment_exists', 'resident_not_eligible'].includes(result.reason) ? 409 : 400).json({ success: false, reason: result.reason, message: result.reason === 'appointment_exists' ? 'This Resident already has an official appointment record.' : result.reason === 'resident_not_eligible' ? 'Select an active, mobile-verified Resident account with a complete Resident profile.' : 'Check the selected Resident and appointment details.' });
        return res.status(201).json({ success: true, account: result, message: 'Official publisher account created and submitted for appointment approval.' });
    } catch (error) { console.error('Official publisher creation error:', error.message); return res.status(500).json({ success: false, message: 'Unable to create the official publisher account.' }); }
});

router.patch('/official-publishers/:userId/review', requireTrustedOrigin, requireCsrfToken, ...administratorOnly, async (req, res) => {
    try {
        const userId = Number(req.params.userId);
        const result = await officialAnnouncementService.reviewOfficialPublisher(userId, req.session.userId, req.body.decision, req.body.reason || '');
        if (!result.success) return res.status(result.reason === 'not_found' ? 404 : 409).json({
            success: false,
            reason: result.reason,
            message: result.reason === 'self_approval'
                ? 'Self-approval is disabled. Enable ALLOW_SINGLE_ADMIN_APPOINTMENT_APPROVAL=true in the backend environment for temporary single-Administrator approval.'
                : 'The official appointment could not be reviewed.'
        });
        return res.status(200).json({ success: true, message: `Official appointment ${req.body.decision.toLowerCase()}.` });
    } catch (error) { console.error('Official publisher review error:', error.message); return res.status(500).json({ success: false, message: 'Unable to review the official appointment.' }); }
});

/* ============================== OFFICIAL ANNOUNCEMENT APPROVAL ============================== */
router.get('/announcements/pending', ...administratorOnly, async (req, res) => {
    try { return res.status(200).json({ success: true, announcements: await officialAnnouncementService.listPendingAnnouncements() }); }
    catch (error) { console.error('Pending announcement list error:', error.message); return res.status(500).json({ success: false, message: 'Unable to load pending announcements.' }); }
});

router.patch('/announcements/:announcementId/review', requireTrustedOrigin, requireCsrfToken, ...administratorOnly, async (req, res) => {
    try {
        const result = await officialAnnouncementService.reviewAnnouncement(Number(req.params.announcementId), req.session.userId, req.body.decision, req.body.reason || '');
        if (!result.success) return res.status(result.reason === 'not_pending' ? 409 : 400).json({ success: false, message: 'This announcement is no longer awaiting approval.' });
        return res.status(200).json({ success: true, message: req.body.decision === 'Publish' ? 'Announcement approved and published.' : 'Announcement rejected.' });
    } catch (error) { console.error('Announcement review error:', error.message); return res.status(500).json({ success: false, message: 'Unable to review the announcement.' }); }
});

/* ============================== INCIDENT CATEGORY MANAGEMENT ============================== */
router.get('/incident-categories', ...administratorOnly, async (req, res) => {
    try { return res.status(200).json({ success: true, categories: await administratorService.listIncidentCategories(true) }); }
    catch (error) { console.error('Category list error:', error.message); return res.status(500).json({ success: false, message: 'Unable to load incident categories.' }); }
});
router.post('/incident-categories', requireTrustedOrigin, requireCsrfToken, ...administratorOnly, async (req, res) => {
    try { const result = await administratorService.createIncidentCategory(req.body); if (!result.success) return res.status(400).json({ success: false, message: result.reason === 'duplicate_name' ? 'That category already exists.' : 'Enter a valid category name.' }); return res.status(201).json({ success: true, category: result.category }); }
    catch (error) { console.error('Category create error:', error.message); return res.status(500).json({ success: false, message: 'Unable to create category.' }); }
});
router.patch('/incident-categories/:categoryId', requireTrustedOrigin, requireCsrfToken, ...administratorOnly, async (req, res) => {
    try { const result = await administratorService.updateIncidentCategory(Number(req.params.categoryId), req.body); if (!result.success) return res.status(result.reason === 'not_found' ? 404 : 400).json({ success: false, message: result.reason === 'duplicate_name' ? 'That category already exists.' : 'Category details are invalid or reserved.' }); return res.status(200).json({ success: true, category: result.category }); }
    catch (error) { console.error('Category update error:', error.message); return res.status(500).json({ success: false, message: 'Unable to update category.' }); }
});
router.patch('/incident-categories/:categoryId/active', requireTrustedOrigin, requireCsrfToken, ...administratorOnly, async (req, res) => {
    try { const result = await administratorService.setIncidentCategoryActive(Number(req.params.categoryId), req.body.isActive); if (!result.success) return res.status(400).json({ success: false, message: 'Category availability could not be changed.' }); return res.status(200).json({ success: true, category: result.category }); }
    catch (error) { console.error('Category status error:', error.message); return res.status(500).json({ success: false, message: 'Unable to change category availability.' }); }
});

/* ============================== ADMINISTRATOR OVERVIEW ============================== */

router.get('/overview', ...administratorOnly, async (req, res) => {
    try {
        const overview = await administratorService.getOverview();
        return res.status(200).json({ success: true, overview });
    } catch (error) {
        console.error('Administrator overview error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load the administrator overview.' });
    }
});

/* ============================== ACCOUNT DIRECTORY ============================== */

router.get('/accounts', ...administratorOnly, async (req, res) => {
    try {
        const roleId = req.query.roleId === undefined ? undefined : Number(req.query.roleId);
        const status = typeof req.query.status === 'string' ? req.query.status : undefined;
        if (roleId !== undefined && ![1, 2, 3, 4, 5, 6].includes(roleId)) return res.status(400).json({ success: false, message: 'Invalid role filter.' });
        if (status && !['Pending', 'Active', 'Suspended'].includes(status)) return res.status(400).json({ success: false, message: 'Invalid account status filter.' });
        const accounts = await administratorService.listAccounts({ roleId, status });
        return res.status(200).json({ success: true, accounts });
    } catch (error) {
        console.error('Administrator account list error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load accounts.' });
    }
});

/* ============================== ACCOUNT STATUS ============================== */

router.patch('/accounts/:userId/status', requireTrustedOrigin, requireCsrfToken, ...administratorOnly, async (req, res) => {
    try {
        const userId = Number(req.params.userId);
        if (!Number.isInteger(userId) || userId <= 0) return res.status(400).json({ success: false, message: 'Invalid account identifier.' });
        const result = await administratorService.updateAccountStatus(userId, req.body.status, req.session.userId);
        if (!result.success) return res.status(result.reason === 'not_found' ? 404 : 409).json({ success: false, message: 'The account status could not be updated.', reason: result.reason });
        return res.status(200).json({ success: true, message: 'Account status updated.' });
    } catch (error) {
        console.error('Administrator account update error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to update account status.' });
    }
});

/* ============================== RESPONSE UNIT DIRECTORY FOR STAFF SETUP ============================== */

router.get('/response-units', ...administratorOnly, async (req, res) => {
    try {
        const result = await administratorService.getResponseUnitManagement();
        return res.status(200).json({ success: true, ...result });
    } catch (error) {
        console.error('Administrator response unit list error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load response units.' });
    }
});

/* ============================== CREATE RESPONSE UNIT ============================== */

router.post('/response-units', requireTrustedOrigin, requireCsrfToken, ...administratorOnly, async (req, res) => {
    try {
        const result = await administratorService.createResponseUnit(req.body || {}, req.session.userId);
        if (!result.success) {
            return res.status(result.reason === 'unit_code_exists' ? 409 : 400).json({
                success: false,
                message: result.reason === 'unit_code_exists' ? 'That response-unit code already exists.' : 'Provide a valid unit code and unit type.',
                reason: result.reason
            });
        }
        return res.status(201).json({ success: true, unit: result.unit });
    } catch (error) {
        console.error('Response unit creation error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to create the response unit.' });
    }
});

/* ============================== UPDATE RESPONSE UNIT ============================== */

router.patch('/response-units/:unitId', requireTrustedOrigin, requireCsrfToken, ...administratorOnly, async (req, res) => {
    try {
        const unitId = Number(req.params.unitId);
        if (!Number.isInteger(unitId) || unitId <= 0) return res.status(400).json({ success: false, message: 'Invalid response-unit identifier.' });
        const result = await administratorService.updateResponseUnit(unitId, req.body || {}, req.session.userId);
        if (!result.success) {
            const messages = {
                not_found: 'Response unit not found.',
                active_dispatch: 'A deployed unit cannot be taken offline or deactivated while an emergency is active.',
                personnel_assigned: 'Remove active Personnel members before deactivating this unit.',
                unit_code_exists: 'That response-unit code already exists.'
            };
            return res.status(result.reason === 'not_found' ? 404 : result.reason === 'unit_code_exists' ? 409 : 400).json({
                success: false,
                message: messages[result.reason] || 'The response unit could not be updated.',
                reason: result.reason
            });
        }
        return res.status(200).json({ success: true, unit: result.unit });
    } catch (error) {
        console.error('Response unit update error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to update the response unit.' });
    }
});

/* ============================== ASSIGN OR REMOVE PERSONNEL FROM A UNIT ============================== */

router.patch('/personnel/:userId/unit', requireTrustedOrigin, requireCsrfToken, ...administratorOnly, async (req, res) => {
    try {
        const userId = Number(req.params.userId);
        const unitId = req.body.unitId === null || req.body.unitId === '' ? null : Number(req.body.unitId);
        if (!Number.isInteger(userId) || userId <= 0 || (unitId !== null && (!Number.isInteger(unitId) || unitId <= 0))) {
            return res.status(400).json({ success: false, message: 'Invalid Personnel or response-unit identifier.' });
        }
        const result = await administratorService.assignPersonnelToUnit(userId, unitId, req.session.userId);
        if (!result.success) {
            const messages = {
                personnel_not_found: 'Active Personnel account not found.',
                unit_not_found: 'Active response unit not found.',
                personnel_unit_deployed: 'Personnel cannot be moved or removed while their current unit is responding to an active emergency.',
                unit_deployed: 'Personnel cannot be added to a unit while it is deployed.'
            };
            return res.status(result.reason === 'personnel_not_found' || result.reason === 'unit_not_found' ? 404 : 409).json({ success: false, message: messages[result.reason] || 'The Personnel unit assignment could not be updated.', reason: result.reason });
        }
        return res.status(200).json({ success: true, message: unitId === null ? 'Personnel removed from the response unit.' : 'Personnel assigned to the response unit.' });
    } catch (error) {
        console.error('Personnel unit assignment error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to update the Personnel unit assignment.' });
    }
});

/* ============================== DIRECT STAFF ACCOUNT CREATION ============================== */

router.post('/accounts/staff', requireTrustedOrigin, requireCsrfToken, ...administratorOnly, async (req, res) => {
    try {
        const result = await administratorService.createStaffAccount(req.body || {}, req.session.userId);
        if (!result.success) {
            const status = ['appointment_exists', 'resident_not_eligible'].includes(result.reason) ? 409 : 400;
            return res.status(status).json({ success: false, message: 'Unable to create the staff account. Check the supplied details and verified mobile number.', reason: result.reason });
        }
        return res.status(201).json({ success: true, message: 'Staff account created. Copy the temporary password now; it will not be shown again.', account: result });
    } catch (error) {
        console.error('Direct staff account creation error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to create the staff account.' });
    }
});

/* ============================== IDENTITY VERIFICATION QUEUE ============================== */

router.get('/identity-verifications', ...administratorOnly, async (req, res) => {
    try {
        const status = typeof req.query.status === 'string' ? req.query.status : 'Pending';
        if (!['Pending', 'Approved', 'Rejected'].includes(status)) return res.status(400).json({ success: false, message: 'Invalid verification status.' });
        const verifications = await administratorService.listIdentityVerifications(status);
        return res.status(200).json({ success: true, verifications });
    } catch (error) {
        console.error('Identity verification queue error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load identity verifications.' });
    }
});

router.get('/identity-verifications/:verificationId/document', ...administratorOnly, async (req, res) => {
    try {
        const verificationId = Number(req.params.verificationId);
        if (!Number.isInteger(verificationId) || verificationId <= 0) return res.status(400).json({ success: false, message: 'Invalid verification identifier.' });
        const storedPath = await administratorService.getIdentityDocumentPath(verificationId);
        if (!storedPath || !storedPath.startsWith('storage/identity-documents/')) return res.status(404).json({ success: false, message: 'Identity document not found.' });
        const storageRoot = path.resolve(__dirname, '..', 'storage', 'identity-documents');
        const filePath = path.resolve(__dirname, '..', storedPath);
        if (!filePath.startsWith(`${storageRoot}${path.sep}`) || !fs.existsSync(filePath)) return res.status(404).json({ success: false, message: 'Identity document not found.' });
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store');
        res.type(path.extname(filePath).toLowerCase() === '.png' ? 'png' : 'jpg');
        return res.sendFile(filePath);
    } catch (error) {
        console.error('Identity document access error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to retrieve the identity document.' });
    }
});

router.patch('/identity-verifications/:verificationId', requireTrustedOrigin, requireCsrfToken, ...administratorOnly, async (req, res) => {
    try {
        const verificationId = Number(req.params.verificationId);
        if (!Number.isInteger(verificationId) || verificationId <= 0) return res.status(400).json({ success: false, message: 'Invalid verification identifier.' });
        const result = await administratorService.reviewIdentityVerification(verificationId, req.session.userId, req.body.status, req.body.remarks);
        if (!result.success) return res.status(result.reason === 'not_found' ? 404 : 409).json({ success: false, message: 'The identity verification could not be reviewed.', reason: result.reason });
        return res.status(200).json({ success: true, message: 'Identity verification review saved.' });
    } catch (error) {
        console.error('Identity verification review error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to save the identity verification review.' });
    }
});

/* ============================== ADMINISTRATIVE ACTIVITY LOGS ============================== */

router.get('/activity-logs', ...administratorOnly, async (req, res) => {
    try {
        const type = typeof req.query.type === 'string' && req.query.type !== 'all' ? req.query.type : undefined;
        const allowed = ['Account', 'Verification', 'Request', 'Settings'];
        if (type && !allowed.includes(type)) return res.status(400).json({ success: false, message: 'Invalid activity filter.' });
        const logs = await administratorService.listActivityLogs({ type });
        return res.status(200).json({ success: true, logs });
    } catch (error) {
        console.error('Administrator activity log error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load activity logs.' });
    }
});

/* ============================== STAFF REGISTRATION REQUESTS ============================== */

router.get('/registration-requests', ...administratorOnly, async (req, res) => {
    try {
        const status = typeof req.query.status === 'string' ? req.query.status : 'Pending';
        if (!['Pending', 'Approved', 'Rejected'].includes(status)) return res.status(400).json({ success: false, message: 'Invalid request status.' });
        const requests = await administratorService.listRegistrationRequests(status);
        return res.status(200).json({ success: true, requests });
    } catch (error) {
        console.error('Staff registration request list error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load staff registration requests.' });
    }
});

router.patch('/registration-requests/:requestId', requireTrustedOrigin, requireCsrfToken, ...administratorOnly, async (req, res) => {
    try {
        const requestId = Number(req.params.requestId);
        if (!Number.isInteger(requestId) || requestId <= 0) return res.status(400).json({ success: false, message: 'Invalid request identifier.' });
        const result = await administratorService.reviewRegistrationRequest(requestId, req.session.userId, req.body.status, req.body.mobileVerified === true);
        if (!result.success) return res.status(result.reason === 'not_found' ? 404 : 409).json({ success: false, message: result.reason === 'mobile_not_verified' ? 'Confirm that the mobile number was verified before approving this request.' : 'The registration request could not be reviewed.', reason: result.reason });
        return res.status(200).json({ success: true, message: 'Registration request reviewed.', account: result.account });
    } catch (error) {
        console.error('Staff registration request review error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to review the registration request.' });
    }
});

module.exports = router;
