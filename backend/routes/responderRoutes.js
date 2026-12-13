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

router.get('/history', ...responderOnly, async (req, res) => {
    res.set('Cache-Control', 'no-store');

    try {
        const history = await responderService.listResponderHistory(req.session.userId, req.query.limit);
        return res.status(200).json({ success: true, history });
    } catch (error) {
        console.error('Responder response history error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load your completed response history.' });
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

router.post('/assignments/:assignmentId/complete', requireTrustedOrigin, requireCsrfToken, ...responderOnly, async (req, res) => {
    try {
        const assignmentId = Number(req.params.assignmentId);
        if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
            return res.status(400).json({ success: false, message: 'Invalid deployment assignment.' });
        }
        const result = await responderService.completeAssignment(
            req.session.userId,
            assignmentId,
            req.body.outcome,
            req.body.notes
        );
        if (!result.success) {
            const messages = {
                not_found: 'This deployment assignment was not found.',
                not_ready: 'You must be On Scene before finishing this deployment.',
                outcome_required: 'The lead Responder must select the field outcome.',
                lead_only: 'Only the designated lead Responder can decide the field outcome.',
                invalid_outcome: 'Select a valid field outcome.',
                decision_already_recorded: 'The lead outcome has already been recorded.'
            };
            return res.status(result.reason === 'not_found' ? 404 : 409).json({
                success: false, reason: result.reason,
                message: messages[result.reason] || 'The field completion could not be recorded.'
            });
        }
        return res.status(200).json({
            success: true,
            ...result,
            message: result.dispatchCompleted
                ? (result.alertCompleted ? 'Field operation completed. All deployments are closed and available resources have been restored.' : 'Your response team has completed this dispatch. Other active response units remain assigned to the incident.')
                : 'Your completion has been recorded. The dispatch remains active until the lead decision and all assigned responders are complete.'
        });
    } catch (error) {
    console.error('RESPONDER COMPLETION DEBUG:', {
        message: error.message,
        code: error.code,
        detail: error.detail,
        hint: error.hint,
        position: error.position,
        where: error.where,
        table: error.table,
        column: error.column,
        constraint: error.constraint,
        stack: error.stack
    });

    return res.status(500).json({
        success: false,
        message: 'Unable to complete the field operation.'
    });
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

router.get('/assignments/:assignmentId/instructions', ...responderOnly, async (req, res) => {
    try {
        const assignmentId = Number(req.params.assignmentId);
        if (!Number.isInteger(assignmentId) || assignmentId <= 0) return res.status(400).json({ success: false, message: 'Invalid deployment assignment.' });
        const instructions = await responderService.listResponderInstructions(req.session.userId, assignmentId);
        return res.status(200).json({ success: true, instructions });
    } catch (error) {
        console.error('Responder instruction list error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load Personnel instructions.' });
    }
});

router.patch('/instructions/:instructionId/read', requireTrustedOrigin, requireCsrfToken, ...responderOnly, async (req, res) => {
    try {
        const instructionId = Number(req.params.instructionId);
        if (!Number.isInteger(instructionId) || instructionId <= 0) return res.status(400).json({ success: false, message: 'Invalid instruction identifier.' });
        const updated = await responderService.markResponderInstructionRead(req.session.userId, instructionId);
        if (!updated) return res.status(404).json({ success: false, message: 'Instruction not found.' });
        return res.status(200).json({ success: true, instruction: updated });
    } catch (error) {
        console.error('Responder instruction read error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to mark the instruction as read.' });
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
