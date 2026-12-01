/* ============================== RESPONDER WORKSPACE ROUTES ============================== */
const express = require('express');
const responderService = require('../services/responderService');
const { requireTrustedOrigin, requireCsrfToken } = require('../middleware/csrfMiddleware');
const { requireAuthentication, recordMeaningfulActivity, requireRole, ROLE_IDS } = require('../middleware/sessionMiddleware');

const router = express.Router();
const responderOnly = [requireAuthentication(), recordMeaningfulActivity(), requireRole(ROLE_IDS.RESPONDER)];

router.get('/assignments', ...responderOnly, async (req, res) => {
    try {
        const assignments = await responderService.listAssignments(req.session.userId);
        return res.status(200).json({ success: true, assignments });
    } catch (error) {
        console.error('Responder assignments error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load deployments.' });
    }
});

router.patch('/assignments/:assignmentId/status', requireTrustedOrigin, requireCsrfToken, ...responderOnly, async (req, res) => {
    try {
        const assignmentId = Number(req.params.assignmentId);
        if (!Number.isInteger(assignmentId) || assignmentId <= 0) return res.status(400).json({ success: false, message: 'Invalid deployment assignment.' });
        const result = await responderService.updateAssignment(req.session.userId, assignmentId, req.body.status, req.body.notes);
        if (!result.success) return res.status(result.reason === 'not_found' ? 404 : 400).json({ success: false, reason: result.reason, message: result.reason === 'reason_required' ? 'Please explain why you cannot respond.' : 'The deployment update could not be applied.' });
        return res.status(200).json({ success: true, status: result.status, message: 'Deployment status updated.' });
    } catch (error) {
        console.error('Responder status update error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to update deployment status.' });
    }
});

router.get('/assignments/:assignmentId/field-reports', ...responderOnly, async (req, res) => {
    try {
        const assignmentId = Number(req.params.assignmentId);
        if (!Number.isInteger(assignmentId) || assignmentId <= 0) return res.status(400).json({ success: false, message: 'Invalid deployment assignment.' });
        const reports = await responderService.listFieldReports(req.session.userId, assignmentId);
        return res.status(200).json({ success: true, reports });
    } catch (error) {
        console.error('Responder field report list error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load field reports.' });
    }
});

router.post('/assignments/:assignmentId/field-reports', requireTrustedOrigin, requireCsrfToken, ...responderOnly, async (req, res) => {
    try {
        const assignmentId = Number(req.params.assignmentId);
        if (!Number.isInteger(assignmentId) || assignmentId <= 0) return res.status(400).json({ success: false, message: 'Invalid deployment assignment.' });
        const result = await responderService.createFieldReport(req.session.userId, assignmentId, req.body.reportType, req.body.reportText);
        if (!result.success) return res.status(result.reason === 'not_found_or_inactive' ? 404 : 400).json({ success: false, message: 'Provide a valid report type and description for an active deployment.' });
        return res.status(201).json({ success: true, fieldReport: result.fieldReport, message: 'Field update sent to Personnel.' });
    } catch (error) {
        console.error('Responder field report submission error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to submit field report.' });
    }
});

router.post('/assignments/:assignmentId/location', requireTrustedOrigin, requireCsrfToken, ...responderOnly, async (req, res) => {
    try {
        const assignmentId = Number(req.params.assignmentId);
        if (!Number.isInteger(assignmentId) || assignmentId <= 0) return res.status(400).json({ success: false, message: 'Invalid deployment assignment.' });
        const result = await responderService.recordLocation(req.session.userId, assignmentId, req.body || {});
        if (!result.success) return res.status(result.reason === 'not_found_or_rate_limited' ? 409 : 400).json({ success: false, message: 'Location update unavailable. Check the active assignment and GPS permission.' });
        return res.status(201).json({ success: true, location: result.location });
    } catch (error) {
        console.error('Responder location update error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to update location.' });
    }
});

module.exports = router;
