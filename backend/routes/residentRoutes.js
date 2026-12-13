
/* ============================== IMPORT DEPENDENCIES ============================== */

const express = require('express');
const rateLimit = require('express-rate-limit');
const sosService = require('../services/sosService');
const emergencyReportService = require('../services/emergencyReportService');
const { requireTrustedOrigin, requireCsrfToken } = require('../middleware/csrfMiddleware');
const { requireAuthentication, recordMeaningfulActivity, requireRole, ROLE_IDS } = require('../middleware/sessionMiddleware');

/* ============================== INITIALIZE ROUTER ============================== */

const router = express.Router();

/* ============================== RESIDENT SOS RATE LIMIT ============================== */

const sosLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 3,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Please wait before sending another SOS alert.' }
});

const residentLocationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many location updates. Please wait before trying again.' }
});

/* ============================== RESIDENT PROFILE ============================== */

router.get('/profile', requireAuthentication(), recordMeaningfulActivity(), requireRole(ROLE_IDS.RESIDENT), async (req, res) => {
    try {
        const profile = await emergencyReportService.getResidentProfile(req.session.userId);
        if (!profile) return res.status(404).json({ success: false, message: 'Resident profile not found.' });
        return res.status(200).json({ success: true, profile });
    } catch (error) {
        console.error('Resident profile error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load your profile.' });
    }
});

/* ============================== RESIDENT SOS ASSISTANCE CONFIRMATION ============================== */

router.post('/sos/:alertId/confirmation', requireTrustedOrigin, requireCsrfToken, requireAuthentication(), recordMeaningfulActivity(), requireRole(ROLE_IDS.RESIDENT), async (req, res) => {
    try {
        const alertId = Number(req.params.alertId);
        if (!Number.isInteger(alertId) || alertId <= 0) return res.status(400).json({ success: false, message: 'Invalid SOS alert identifier.' });

        const result = await sosService.confirmSOSAssistance({
            alertId,
            residentId: req.session.userId,
            assistanceReceived: req.body.assistanceReceived,
            reason: req.body.reason
        });

        if (!result.success) {
            return res.status(result.reason === 'not_found' ? 404 : 409,).json({
                success: false,
                reason: result.reason,
                message: result.reason === 'reason_required'
                    ? 'Please explain what assistance is still needed.'
                    : 'This emergency is not currently awaiting confirmation.'
            });
        }

        return res.status(200).json({
            success: true,
            alertStatus: result.alertStatus,
            message: result.alertStatus === 'Completed'
                ? 'Thank you for confirming that assistance was received.'
                : 'The Dispatcher has been notified that more assistance is needed.'
        });
    } catch (error) {
        console.error('Resident SOS confirmation error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to record your confirmation.' });
    }
});

/* ============================== RESIDENT REPORT HISTORY ============================== */

router.get('/reports', requireAuthentication(), recordMeaningfulActivity(), requireRole(ROLE_IDS.RESIDENT), async (req, res) => {
    try {
        const reports = await emergencyReportService.getResidentReports(req.session.userId);
        return res.status(200).json({ success: true, reports });
    } catch (error) {
        console.error('Resident report history error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load your report history.' });
    }
});

/* ============================== RESIDENT SOS ALERT ============================== */

router.post('/sos', requireTrustedOrigin, requireCsrfToken, requireAuthentication(), recordMeaningfulActivity(), requireRole(ROLE_IDS.RESIDENT), sosLimiter, async (req, res) => {
    try {
        const result = await sosService.createSOSAlert(req.session.userId, req.body || {});

        if (!result.success) {
            return res.status(400).json({
                success: false,
                message: 'The SOS alert information was invalid. Please try again.'
            });
        }

        return res.status(result.duplicate ? 200 : 201).json({
            success: true,
            message: 'Your SOS alert was received by EMRS and is waiting for Dispatcher review.',
            alert: result.alert
        });
    } catch (error) {
        console.error('Resident SOS alert error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'EMRS could not confirm receipt of your SOS alert. Please use the emergency report form or call the hotline.'
        });
    }
});

/* ============================== RESIDENT SOS REPORTER LOCATION ============================== */

router.patch('/sos/:alertId/location', requireTrustedOrigin, requireCsrfToken, requireAuthentication(), recordMeaningfulActivity(), requireRole(ROLE_IDS.RESIDENT), residentLocationLimiter, async (req, res) => {
    try {
        const alertId = Number(req.params.alertId);

        if (!Number.isInteger(alertId) || alertId <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid SOS alert identifier.'
            });
        }

        const result = await sosService.updateResidentReporterLocation(
            req.session.userId,
            alertId,
            req.body || {}
        );

        if (!result.success) {
            return res.status(result.reason === 'not_found_or_closed' ? 404 : 400).json({
                success: false,
                message: result.reason === 'not_found_or_closed'
                    ? 'SOS alert not found or already closed.'
                    : 'Please provide valid reporter GPS coordinates.'
            });
        }

        return res.status(200).json({
            success: true,
            location: result.location
        });

    } catch (error) {
        console.error('Resident reporter location update error:', error.message);

        return res.status(500).json({
            success: false,
            message: 'Unable to update the reporter location.'
        });
    }
});

/* ============================== RESIDENT SOS TRACKING ============================== */

router.get('/sos/current', requireAuthentication(), requireRole(ROLE_IDS.RESIDENT), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        const alert = await sosService.getResidentSOSStatus(req.session.userId);
        return res.status(200).json({ success: true, alert });
    } catch (error) {
        console.error('Resident SOS tracking error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load your SOS tracking information.' });
    }
});

router.get('/sos/history', requireAuthentication(), recordMeaningfulActivity(), requireRole(ROLE_IDS.RESIDENT), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        const history = await sosService.getResidentSOSHistory(req.session.userId);
        return res.status(200).json({ success: true, history });
    } catch (error) {
        console.error('Resident SOS history error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load your SOS history.' });
    }
});

router.get('/sos/:alertId', requireAuthentication(), requireRole(ROLE_IDS.RESIDENT), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        const alertId = Number(req.params.alertId);
        if (!Number.isInteger(alertId) || alertId <= 0) {
            return res.status(400).json({ success: false, message: 'Invalid SOS alert identifier.' });
        }

        const alert = await sosService.getResidentSOSStatus(req.session.userId, alertId);
        if (!alert) return res.status(404).json({ success: false, message: 'SOS alert not found.' });

        return res.status(200).json({ success: true, alert });
    } catch (error) {
        console.error('Resident SOS detail error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load this SOS alert.' });
    }
});

/* ============================== EXPORT ROUTER ============================== */

module.exports = router;
