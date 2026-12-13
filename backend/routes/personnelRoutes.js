/* ============================== IMPORT DEPENDENCIES ============================== */

const express = require('express');
const personnelService = require('../services/personnelService');
const { requireTrustedOrigin, requireCsrfToken } = require('../middleware/csrfMiddleware');
const { requireAuthentication, recordMeaningfulActivity, requireRole, ROLE_IDS } = require('../middleware/sessionMiddleware');

/* ============================== INITIALIZE ROUTER ============================== */

const router = express.Router();
const personnelOnly = [requireAuthentication(), recordMeaningfulActivity(), requireRole(ROLE_IDS.PERSONNEL)];


/* ============================== PERSONNEL OVERVIEW ============================== */

router.get('/overview', ...personnelOnly, async (req, res) => {
    try {
        const overview = await personnelService.getPersonnelOverview(req.session.userId);
        if (!overview) return res.status(404).json({ success: false, message: 'Personnel profile not found.' });
        return res.status(200).json({ success: true, overview });
    } catch (error) {
        console.error('Personnel overview error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load Personnel overview.' });
    }
});

/* ============================== ASSIGNED INCIDENTS ============================== */

router.get('/assignments', ...personnelOnly, async (req, res) => {
    try {
        const assignments = await personnelService.listAssignedIncidents(req.session.userId);
        return res.status(200).json({ success: true, assignments });
    } catch (error) {
        console.error('Personnel assignment list error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load assigned incidents.' });
    }
});

/* ============================== UPDATE ASSIGNMENT PROGRESS ============================== */

router.patch('/assignments/:dispatchId/status', requireTrustedOrigin, requireCsrfToken, ...personnelOnly, async (req, res) => {
    try {
        const dispatchId = Number(req.params.dispatchId);
        if (!Number.isInteger(dispatchId) || dispatchId <= 0) {
            return res.status(400).json({ success: false, message: 'Invalid assignment identifier.' });
        }
        const result = await personnelService.updateAssignmentProgress(
            req.session.userId, dispatchId, req.body.status, req.body.notes
        );
        if (!result.success) {
            const messages = {
                not_found: 'This assignment is no longer available to your response unit.',
                invalid_transition: 'Acknowledge the assignment first, then update it to En Route and On Scene in order.',
                responder_completion_required: 'SOS field completion must be recorded by the designated lead Responder. Personnel cannot close the field operation.',
                reason_required: 'Please provide a reason if your unit cannot respond.',
                responder_arrival_pending: 'The lead Responder must be On Scene, and all other deployed Responders must have arrived or be marked Unable to Respond, before requesting completion.'
            };
            return res.status(result.reason === 'not_found' ? 404 : 400).json({
                success: false,
                message: messages[result.reason] || 'Unable to update this assignment.',
                reason: result.reason
            });
        }
        return res.status(200).json({ success: true, status: result.status, message: result.status === 'Awaiting Confirmation' ? 'Completion requested. Waiting for Guest/Resident confirmation.' : 'Assignment progress updated.' });
    } catch (error) {
        console.error('Personnel assignment update error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to update assignment progress.' });
    }
});



/* ============================== COMPLETED RESPONSE HISTORY ============================== */

router.get('/history', ...personnelOnly, async (req, res) => {
    try {
        const history = await personnelService.listCompletedIncidents(req.session.userId, req.query.limit);
        return res.status(200).json({ success: true, history });
    } catch (error) {
        console.error('Personnel response history error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load completed response history.' });
    }
});

/* ============================== FIELD REPORTS ============================== */

router.get('/assignments/:dispatchId/field-reports', ...personnelOnly, async (req, res) => {
    try {
        const dispatchId = Number(req.params.dispatchId);
        if (!Number.isInteger(dispatchId) || dispatchId <= 0) return res.status(400).json({ success: false, message: 'Invalid assignment identifier.' });
        const reports = await personnelService.listFieldReports(req.session.userId, dispatchId);
        return res.status(200).json({ success: true, reports });
    } catch (error) {
        console.error('Personnel field report list error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load field reports.' });
    }
});

router.post('/assignments/:dispatchId/field-reports', requireTrustedOrigin, requireCsrfToken, ...personnelOnly, async (req, res) => {
    try {
        const dispatchId = Number(req.params.dispatchId);
        if (!Number.isInteger(dispatchId) || dispatchId <= 0) return res.status(400).json({ success: false, message: 'Invalid assignment identifier.' });
        const result = await personnelService.createFieldReport(req.session.userId, dispatchId, req.body.reportType, req.body.reportText);
        if (!result.success) return res.status(result.reason === 'not_found' ? 404 : 400).json({ success: false, message: result.reason === 'not_found' ? 'This assignment is not available to your response unit.' : 'Provide a valid field-report type and description.', reason: result.reason });
        return res.status(201).json({ success: true, fieldReport: result.fieldReport });
    } catch (error) {
        console.error('Personnel field report submission error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to submit the field report.' });
    }
});

/* ============================== SEND RESPONDER INSTRUCTIONS ============================== */

router.post('/assignments/:dispatchId/responders/:dispatchResponderId/instructions', requireTrustedOrigin, requireCsrfToken, ...personnelOnly, async (req, res) => {
    try {
        const dispatchId = Number(req.params.dispatchId);
        const dispatchResponderId = Number(req.params.dispatchResponderId);
        if (!Number.isInteger(dispatchId) || dispatchId <= 0 || !Number.isInteger(dispatchResponderId) || dispatchResponderId <= 0) {
            return res.status(400).json({ success: false, message: 'Invalid assignment or Responder identifier.' });
        }
        const result = await personnelService.sendResponderInstruction(
            req.session.userId, dispatchId, dispatchResponderId, req.body.instructionText
        );
        if (!result.success) {
            return res.status(result.reason === 'not_found_or_inactive' ? 404 : 400).json({
                success: false,
                message: result.reason === 'not_found_or_inactive'
                    ? 'This Responder is no longer assigned to an active incident in your response unit.'
                    : 'Enter an instruction of up to 2,000 characters.',
                reason: result.reason
            });
        }
        return res.status(201).json({ success: true, instruction: result.instruction, message: 'Instruction sent to the Responder.' });
    } catch (error) {
        console.error('Personnel responder instruction error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to send the Responder instruction.' });
    }
});

/* ============================== PERSONNEL NOTIFICATIONS ============================== */

router.get('/notifications', ...personnelOnly, async (req, res) => {
    try {
        const notifications = await personnelService.listPersonnelNotifications(req.session.userId);
        return res.status(200).json({ success: true, notifications });
    } catch (error) {
        console.error('Personnel notifications error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load Personnel notifications.' });
    }
});

router.patch('/notifications/:notificationId/read', requireTrustedOrigin, requireCsrfToken, ...personnelOnly, async (req, res) => {
    try {
        const notificationId = Number(req.params.notificationId);
        if (!Number.isInteger(notificationId) || notificationId <= 0) return res.status(400).json({ success: false, message: 'Invalid notification identifier.' });
        const updated = await personnelService.markPersonnelNotificationRead(req.session.userId, notificationId);
        if (!updated) return res.status(404).json({ success: false, message: 'Notification not found.' });
        return res.status(200).json({ success: true });
    } catch (error) {
        console.error('Personnel notification update error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to update the notification.' });
    }
});

/* ============================== RESPONSE UNIT GPS LOCATION ============================== */

router.post('/assignments/:dispatchId/location', requireTrustedOrigin, requireCsrfToken, requireAuthentication(), requireRole(ROLE_IDS.PERSONNEL), async (req, res) => {
    try {
        const dispatchId = Number(req.params.dispatchId);
        if (!Number.isInteger(dispatchId) || dispatchId <= 0) {
            return res.status(400).json({ success: false, message: 'Invalid assignment identifier.' });
        }
        const result = await personnelService.recordResponseUnitLocation(req.session.userId, dispatchId, req.body || {});
        if (!result.success) {
            const status = result.reason === 'not_found_or_inactive' ? 404
                : result.reason === 'rate_limited' ? 429 : 400;
            return res.status(status).json({
                success: false,
                message: result.reason === 'not_found_or_inactive'
                    ? 'GPS sharing is available only for an active assignment assigned to your response unit.'
                    : result.reason === 'rate_limited'
                        ? 'Please wait before sending another GPS update.'
                        : 'Please provide valid GPS coordinates.'
            });
        }
        return res.status(201).json({ success: true, location: result.location });
    } catch (error) {
        console.error('Personnel GPS update error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to update the response unit location.' });
    }
});

module.exports = router;
