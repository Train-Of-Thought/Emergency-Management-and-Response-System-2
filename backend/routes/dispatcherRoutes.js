/* ============================== IMPORT DEPENDENCIES ============================== */

const express = require('express');
const dispatcherService = require('../services/dispatcherService');
const sosService = require('../services/sosService');
const responderService = require('../services/responderService');
const { requireTrustedOrigin, requireCsrfToken } = require('../middleware/csrfMiddleware');
const { requireAuthentication, recordMeaningfulActivity, requireRole, ROLE_IDS } = require('../middleware/sessionMiddleware');

/* ============================== INITIALIZE ROUTER ============================== */

const router = express.Router();
const dispatcherOnly = [requireAuthentication(), recordMeaningfulActivity(), requireRole(ROLE_IDS.DISPATCHER)];

/* ============================== DISPATCHER INCIDENT HISTORY ============================== */

router.get('/history', ...dispatcherOnly, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        const requestedType = typeof req.query.type === 'string' ? req.query.type : undefined;
        const history = await dispatcherService.listDispatcherHistory({
            type: requestedType,
            limit: req.query.limit
        });
        return res.status(200).json({ success: true, history });
    } catch (error) {
        console.error('Dispatcher incident history error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load incident history.' });
    }
});

/* ============================== DISPATCHER OVERVIEW ============================== */

router.get('/summary', ...dispatcherOnly, async (req, res) => {
    try {
        const summary = await dispatcherService.getDispatcherSummary();
        return res.status(200).json({ success: true, summary });
    } catch (error) {
        console.error('Dispatcher summary error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load the dispatch overview.' });
    }
});


/* ============================== RESIDENT SOS ALERT QUEUE ============================== */

router.get('/sos-alerts', requireAuthentication(), requireRole(ROLE_IDS.DISPATCHER), async (req, res) => {
    try {
        const alerts = await sosService.listSOSAlerts();
        return res.status(200).json({ success: true, alerts });
    } catch (error) {
        console.error('Dispatcher SOS queue error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load resident SOS alerts.' });
    }
});

/* ============================== ACKNOWLEDGE RESIDENT SOS ALERT ============================== */

router.patch('/sos-alerts/:alertId/acknowledge', requireTrustedOrigin, requireCsrfToken, ...dispatcherOnly, async (req, res) => {
    try {
        const alertId = Number(req.params.alertId);

        if (!Number.isInteger(alertId) || alertId <= 0) {
            return res.status(400).json({ success: false, message: 'Invalid SOS alert identifier.' });
        }

        const result = await sosService.acknowledgeSOSAlert(alertId, req.session.userId);

        if (!result.success) {
            return res.status(result.reason === 'not_found' ? 404 : 409).json({
                success: false,
                message: result.reason === 'not_found'
                    ? 'SOS alert not found.'
                    : 'This SOS alert has already been acknowledged.'
            });
        }

        return res.status(200).json({ success: true, message: 'SOS alert acknowledged.' });
    } catch (error) {
        console.error('Dispatcher SOS acknowledgement error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to acknowledge this SOS alert.' });
    }
});


/* ============================== ASSIGN RESPONSE UNIT TO SOS ============================== */

router.post('/sos-alerts/:alertId/assign', requireTrustedOrigin, requireCsrfToken, ...dispatcherOnly, async (req, res) => {
    try {
        const alertId = Number(req.params.alertId);
        const unitId = Number(req.body.unitId);
        if (!Number.isInteger(alertId) || alertId <= 0 || !Number.isInteger(unitId) || unitId <= 0) {
            return res.status(400).json({ success: false, message: 'A valid SOS alert and response unit are required.' });
        }
        const result = await sosService.assignSOSResponseUnit(alertId, unitId, req.session.userId, req.body.notes);
        if (!result.success) {
            const status = ['alert_not_found', 'unit_not_found'].includes(result.reason) ? 404 : 409;
            const messages = {
                alert_not_ready: 'Acknowledge the SOS alert before assigning a response unit.',
                already_assigned: 'This response unit already has an active deployment for this SOS alert.',
                unit_unavailable: 'The selected response unit is not available.'
            };
            return res.status(status).json({
                success: false,
                message: messages[result.reason] || 'The response unit could not be assigned.',
                reason: result.reason
            });
        }
        return res.status(201).json({ success: true, message: 'Response unit assigned to the SOS alert.', dispatchId: result.dispatchId });
    } catch (error) {
        console.error('SOS response assignment error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to assign a response unit to this SOS alert.' });
    }
});

/* ============================== CLOSE COMPLETED SOS ALERT ============================== */

router.patch('/sos-alerts/:alertId/close', requireTrustedOrigin, requireCsrfToken, ...dispatcherOnly, async (req, res) => {
    try {
        const alertId = Number(req.params.alertId);
        if (!Number.isInteger(alertId) || alertId <= 0) {
            return res.status(400).json({ success: false, message: 'Invalid SOS alert identifier.' });
        }
        const result = await sosService.closeSOSAlert(alertId, req.session.userId);
        if (!result.success) {
            return res.status(result.reason === 'not_found' ? 404 : 409).json({
                success: false,
                message: result.reason === 'not_found'
                    ? 'SOS alert not found.'
                    : 'Only a completed SOS response can be closed.'
            });
        }
        return res.status(200).json({ success: true, message: 'SOS alert closed.' });
    } catch (error) {
        console.error('SOS close error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to close this SOS alert.' });
    }
});


/* ============================== SOS CATEGORY RECLASSIFICATION ============================== */
router.patch('/sos-alerts/:alertId/category', requireTrustedOrigin, requireCsrfToken, ...dispatcherOnly, async (req, res) => {
    try {
        const alertId = Number(req.params.alertId);
        if (!Number.isInteger(alertId) || alertId <= 0) return res.status(400).json({ success: false, message: 'Invalid SOS alert identifier.' });
        const result = await sosService.updateSOSCategory(alertId, req.session.userId, req.body.categoryId, req.body.categoryDescription, req.body.reason);
        if (!result.success) return res.status(result.reason === 'not_found_or_closed' ? 404 : 400).json({ success: false, reason: result.reason, message: result.reason === 'other_description_required' ? 'Provide a short description for Other.' : 'A valid category and reason are required.' });
        return res.status(200).json({ success: true, message: 'Emergency classification updated and audited.' });
    } catch (error) { console.error('SOS category reclassification error:', error.message); return res.status(500).json({ success: false, message: 'Unable to update emergency classification.' }); }
});

/* ============================== EXCEPTIONAL SOS COMPLETION ============================== */
router.patch('/sos-alerts/:alertId/exceptional-close', requireTrustedOrigin, requireCsrfToken, ...dispatcherOnly, async (req, res) => {
    try {
        const alertId = Number(req.params.alertId);
        if (!Number.isInteger(alertId) || alertId <= 0) return res.status(400).json({ success: false, message: 'Invalid SOS alert identifier.' });
        const result = await sosService.closeSOSAlertException(alertId, req.session.userId, req.body.reason);
        if (!result.success) return res.status(result.reason === 'not_found' ? 404 : 409).json({ success: false, reason: result.reason, message: result.reason === 'reason_required' ? 'A detailed reason is required.' : 'Exceptional completion is available only for an active emergency awaiting confirmation.' });
        return res.status(200).json({ success: true, message: 'Exceptional completion recorded. This is not a Guest/Resident confirmation.' });
    } catch (error) { console.error('SOS exceptional completion error:', error.message); return res.status(500).json({ success: false, message: 'Unable to record exceptional completion.' }); }
});

/* ============================== RESPONDER ROSTER AND DEPLOYMENT ============================== */

router.get('/responders/available', ...dispatcherOnly, async (req, res) => {
    try {
        const unitId = req.query.unitId === undefined ? null : Number(req.query.unitId);
        if (unitId !== null && (!Number.isInteger(unitId) || unitId <= 0)) return res.status(400).json({ success: false, message: 'Invalid response unit.' });
        const responders = await responderService.listAvailableResponders(unitId);
        return res.status(200).json({ success: true, responders });
    } catch (error) {
        console.error('Available responder roster error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load available Responders.' });
    }
});

router.post('/dispatches/:dispatchId/responders', requireTrustedOrigin, requireCsrfToken, ...dispatcherOnly, async (req, res) => {
    try {
        const dispatchId = Number(req.params.dispatchId);
        const responderUserId = Number(req.body.responderUserId);
        if (!Number.isInteger(dispatchId) || dispatchId <= 0 || !Number.isInteger(responderUserId) || responderUserId <= 0) {
            return res.status(400).json({ success: false, message: 'Select a valid deployment and Responder.' });
        }
        const result = await responderService.assignResponder(dispatchId, responderUserId, req.session.userId, req.body.isLead === true);
        if (!result.success) {
            const messages = {
                dispatch_not_active: 'This deployment is no longer active.', responder_not_found: 'Responder account not found.',
                responder_unavailable: 'This Responder is not currently available.', unit_mismatch: 'This Responder is not affiliated with the selected unit.',
                already_assigned: 'This Responder is already assigned to this deployment.', lead_required: 'The first Responder assigned to an incident must be designated as its lead Responder.'
            };
            return res.status(409).json({ success: false, reason: result.reason, message: messages[result.reason] || 'Responder assignment could not be completed.' });
        }
        return res.status(201).json({ success: true, assignmentId: result.assignmentId, message: 'Responder deployed successfully.' });
    } catch (error) {
        console.error('Responder deployment error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to deploy this Responder.' });
    }
});


/* ============================== REPORT QUEUE ============================== */

router.get('/reports', ...dispatcherOnly, async (req, res) => {
    try {
        const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
        const offset = Math.max(Number(req.query.offset) || 0, 0);
        const reports = await dispatcherService.listReports({
            status: typeof req.query.status === 'string' ? req.query.status : undefined,
            limit,
            offset
        });
        return res.status(200).json({ success: true, reports });
    } catch (error) {
        console.error('Dispatcher report queue error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load emergency reports.' });
    }
});

/* ============================== REPORT DETAIL ============================== */

router.get('/reports/:reportId', ...dispatcherOnly, async (req, res) => {
    try {
        const reportId = Number(req.params.reportId);
        if (!Number.isInteger(reportId) || reportId <= 0) {
            return res.status(400).json({ success: false, message: 'Invalid report identifier.' });
        }
        const report = await dispatcherService.getReportDetail(reportId);
        if (!report) return res.status(404).json({ success: false, message: 'Emergency report not found.' });
        return res.status(200).json({ success: true, report });
    } catch (error) {
        console.error('Dispatcher report detail error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load the report details.' });
    }
});

/* ============================== REPORT STATUS ============================== */

router.patch('/reports/:reportId/status', requireTrustedOrigin, requireCsrfToken, ...dispatcherOnly, async (req, res) => {
    try {
        const reportId = Number(req.params.reportId);
        if (!Number.isInteger(reportId) || reportId <= 0) return res.status(400).json({ success: false, message: 'Invalid report identifier.' });
        const result = await dispatcherService.updateReportStatus(reportId, req.session.userId, req.body.status, req.body.remarks);
        if (!result.success) {
            const status = result.reason === 'not_found' ? 404 : 400;
            const message = result.reason === 'active_dispatch'
                ? 'Complete or cancel the active response-unit assignment before closing this report.'
                : result.reason === 'report_closed'
                    ? 'A closed report cannot be changed.'
                    : 'The report status could not be updated.';
            return res.status(status).json({ success: false, message, reason: result.reason });
        }
        return res.status(200).json({ success: true, message: 'Report status updated.' });
    } catch (error) {
        console.error('Dispatcher status update error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to update the report status.' });
    }
});

/* ============================== RESPONSE UNITS ============================== */

router.get('/units', ...dispatcherOnly, async (req, res) => {
    try {
        const units = await dispatcherService.listResponseUnits();
        return res.status(200).json({ success: true, units });
    } catch (error) {
        console.error('Response unit list error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load response units.' });
    }
});

/* ============================== ASSIGN RESPONSE UNIT ============================== */

router.post('/reports/:reportId/assign', requireTrustedOrigin, requireCsrfToken, ...dispatcherOnly, async (req, res) => {
    try {
        const reportId = Number(req.params.reportId);
        const unitId = Number(req.body.unitId);
        if (!Number.isInteger(reportId) || reportId <= 0 || !Number.isInteger(unitId) || unitId <= 0) {
            return res.status(400).json({ success: false, message: 'A valid report and response unit are required.' });
        }
        const result = await dispatcherService.assignResponseUnit(reportId, unitId, req.session.userId, req.body.notes);
        if (!result.success) return res.status(result.reason === 'report_not_found' || result.reason === 'unit_not_found' ? 404 : 409).json({ success: false, message: 'The response unit could not be assigned.', reason: result.reason });
        return res.status(201).json({ success: true, message: 'Response unit assigned.', dispatchId: result.dispatchId });
    } catch (error) {
        console.error('Response unit assignment error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to assign the response unit.' });
    }
});

module.exports = router;
