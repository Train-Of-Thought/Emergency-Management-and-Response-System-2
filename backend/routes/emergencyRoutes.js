/* ============================== IMPORT DEPENDENCIES ============================== */

const express = require('express');
const rateLimit = require('express-rate-limit');
const emergencyReportService = require('../services/emergencyReportService');
const sosService = require('../services/sosService');
const { requireTrustedOrigin, requireCsrfToken } = require('../middleware/csrfMiddleware');
const sessionService = require('../services/sessionService');
const accountSecurityService = require('../services/accountSecurityService');
const { ROLE_IDS } = require('../middleware/sessionMiddleware');

/* ============================== INITIALIZE ROUTER ============================== */

const router = express.Router();

/* ============================== PUBLIC SUBMISSION RATE LIMIT ============================== */

const reportLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many reports were submitted from this connection. Please try again later.' }
});

/* ============================== PUBLIC SOS CATEGORY OPTIONS ============================== */
router.get('/sos-categories', async (req, res) => {
    try { return res.status(200).json({ success: true, categories: await sosService.listSOSCategories() }); }
    catch (error) { console.error('SOS categories error:', error.message); return res.status(500).json({ success: false, message: 'Unable to load emergency categories.' }); }
});

/* ============================== PUBLIC FORM DATA ============================== */

router.get('/form-data', async (req, res) => {
    try {
        const data = await emergencyReportService.getReportFormData();
        return res.status(200).json({ success: true, ...data });
    } catch (error) {
        console.error('Emergency report form data error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load emergency report options.' });
    }
});

/* ============================== PUBLIC / RESIDENT REPORT SUBMISSION ============================== */

async function optionalResidentAuthentication(req, res, next) {
    req.emergencyReporterId = null;
    if (!req.session || req.session.isAuthenticated !== true) return next();

    // Only active resident sessions are linked to reports. A visitor with an
    // expired/suspended resident session can still submit as a guest reporter.
    if (Number(req.session.roleId) !== ROLE_IDS.RESIDENT) return next();

    try {
        const sessionStatus = sessionService.getSessionStatus(
            req,
            sessionService.RESIDENT_SESSION_POLICY
        );
        const account = sessionStatus.status === 'expired'
            ? null
            : await accountSecurityService.getAccountStatus(req.session.userId);

        if (
            sessionStatus.status === 'active' || sessionStatus.status === 'warning'
        ) {
            if (account && account.account_status === 'Active' && Number(account.role_id) === ROLE_IDS.RESIDENT) {
                sessionService.recordMeaningfulActivity(req, sessionService.RESIDENT_SESSION_POLICY);
                req.emergencyReporterId = req.session.userId;
                return next();
            }
        }

        await sessionService.destroySession(req);
        res.clearCookie('emrs.sid', {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            path: '/'
        });
        return next();
    } catch (error) {
        console.error('Optional resident session check failed:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to verify the current account session.' });
    }
}

router.post('/', requireTrustedOrigin, reportLimiter, requireCsrfToken, optionalResidentAuthentication, async (req, res) => {
    try {
        const reporterId = req.emergencyReporterId || null;
        const result = await emergencyReportService.createEmergencyReport(req.body || {}, reporterId);
        if (!result.success) {
            return res.status(400).json({ success: false, message: 'Please check the incident category, location, and report details.' });
        }
        return res.status(201).json({
            success: true,
            message: 'Your emergency report has been submitted. Keep the reference number for follow-up.',
            report: result.report
        });
    } catch (error) {
        console.error('Emergency report submission error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to submit the emergency report.' });
    }
});


/* ============================== GUEST SOS SUBMISSION ============================== */

const guestSOSLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 3,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many SOS attempts. Please use the emergency hotline if immediate help is needed.' }
});

router.post('/sos', requireTrustedOrigin, requireCsrfToken, guestSOSLimiter, optionalResidentAuthentication, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        // Authenticated residents continue using the resident-owned SOS endpoint.
        if (req.emergencyReporterId) {
            return res.status(409).json({ success: false, message: 'Please use the Resident SOS control while signed in.' });
        }
        if (req.session && req.session.isAuthenticated === true && Number(req.session.roleId) !== ROLE_IDS.RESIDENT) {
            return res.status(403).json({ success: false, message: 'Guest SOS is not available from a staff account.' });
        }

        const result = await sosService.createGuestSOSAlert(req.body || {});
        if (!result.success) {
            return res.status(400).json({ success: false, message: 'The guest SOS details were invalid or the request was already submitted.' });
        }

        return res.status(201).json({
            success: true,
            message: 'Your emergency alert was received. Keep your tracking reference and access key safe.',
            alert: result.alert,
            guestAccessToken: result.guestAccessToken
        });
    } catch (error) {
        console.error('Guest SOS submission error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to confirm your SOS alert. Please use the emergency hotline.' });
    }
});

/* ============================== GUEST SOS TRACKING ============================== */

const guestTrackingLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false, message: { success: false, message: 'Too many tracking refreshes. Please wait before refreshing again.' } });
const guestLocationLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: true, legacyHeaders: false, message: { success: false, message: 'Too many location updates. Please wait before trying again.' } });

router.get('/guest-sos/:referenceNumber', guestTrackingLimiter, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        const token = req.get('X-SOS-Access-Token');
        const alert = await sosService.getGuestSOSStatus(req.params.referenceNumber, token);
        if (!alert) return res.status(404).json({ success: false, message: 'Tracking details were not found. Check your reference and access key.' });
        return res.status(200).json({ success: true, alert });
    } catch (error) {
        console.error('Guest SOS tracking error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load emergency tracking details.' });
    }
});




/* ============================== GUEST SOS ASSISTANCE CONFIRMATION ============================== */
router.post('/guest-sos/:referenceNumber/confirmation', requireTrustedOrigin, requireCsrfToken, guestTrackingLimiter, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        const token = req.get('X-SOS-Access-Token');
        const alert = await sosService.getGuestSOSStatus(req.params.referenceNumber, token);
        if (!alert) return res.status(404).json({ success: false, message: 'Tracking access could not be verified.' });
        const result = await sosService.confirmSOSAssistance({ alertId: alert.alert_id, residentId: null, referenceNumber: req.params.referenceNumber, guestAccessToken: token, assistanceReceived: req.body.assistanceReceived, reason: req.body.reason });
        if (!result.success) return res.status(result.reason === 'not_found' ? 404 : 409).json({ success: false, reason: result.reason, message: result.reason === 'reason_required' ? 'Please explain what assistance is still needed.' : 'This emergency is not currently awaiting confirmation.' });
        return res.status(200).json({ success: true, alertStatus: result.alertStatus, message: result.alertStatus === 'Completed' ? 'Thank you for confirming that assistance was received.' : 'The Dispatcher has been notified that more assistance is needed.' });
    } catch (error) { console.error('Guest SOS confirmation error:', error.message); return res.status(500).json({ success: false, message: 'Unable to record your confirmation.' }); }
});

/* ============================== GUEST REPORTER LIVE LOCATION ============================== */

router.patch('/guest-sos/:referenceNumber/location', requireTrustedOrigin, requireCsrfToken, guestLocationLimiter, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
        const token = req.get('X-SOS-Access-Token');
        const result = await sosService.updateGuestReporterLocation(req.params.referenceNumber, token, req.body || {});
        if (!result.success) return res.status(result.reason === 'not_found_or_closed' ? 404 : 400).json({ success: false, message: result.reason === 'not_found_or_closed' ? 'Tracking access is invalid or the emergency is already closed.' : 'Please provide valid reporter GPS coordinates.' });
        return res.status(200).json({ success: true, location: result.location });
    } catch (error) {
        console.error('Guest reporter location update error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to update the reporter location.' });
    }
});

module.exports = router;
