/* ============================== OFFICIAL ANNOUNCEMENT ROUTES ============================== */
const express = require('express');
const officialService = require('../services/officialAnnouncementService');
const { requireTrustedOrigin, requireCsrfToken } = require('../middleware/csrfMiddleware');
const { requireAuthentication, recordMeaningfulActivity, requireRole, ROLE_IDS } = require('../middleware/sessionMiddleware');

const router = express.Router();
const officialOnly = [requireAuthentication(), recordMeaningfulActivity(), requireRole(ROLE_IDS.RESIDENT, ROLE_IDS.OFFICIAL_PUBLISHER)];
const writeGuards = [requireTrustedOrigin, requireCsrfToken, ...officialOnly];

router.get('/profile', ...officialOnly, async (req, res) => {
    try {
        const profile = await officialService.getPublisherProfile(req.session.userId);
        if (!profile) return res.status(403).json({ success: false, message: 'Your official publishing appointment is not active.' });
        return res.status(200).json({ success: true, profile });
    } catch (error) { console.error('Official profile error:', error.message); return res.status(500).json({ success: false, message: 'Unable to load official publisher profile.' }); }
});

router.get('/announcements', ...officialOnly, async (req, res) => {
    try {
        const profile = await officialService.getPublisherProfile(req.session.userId);
        if (!profile) return res.status(403).json({ success: false, message: 'Your official publishing appointment is not active.' });
        return res.status(200).json({ success: true, announcements: await officialService.listPublisherAnnouncements(req.session.userId) });
    } catch (error) { console.error('Official announcement list error:', error.message); return res.status(500).json({ success: false, message: 'Unable to load your announcements.' }); }
});

router.post('/announcements', requireTrustedOrigin, requireCsrfToken, ...officialOnly, async (req, res) => {
    try {
        const result = await officialService.submitAnnouncement(req.session.userId, req.body || {});
        if (!result.success) return res.status(result.reason === 'not_authorized' ? 403 : 400).json({ success: false, reason: result.reason, message: result.reason === 'not_authorized' ? 'Your official publishing appointment is not approved.' : 'Check the announcement details and expiry date.' });
        return res.status(201).json({ success: true, announcement: result.announcement, message: 'Announcement submitted for official approval.' });
    } catch (error) { console.error('Official announcement submission error:', error.message); return res.status(500).json({ success: false, message: 'Unable to submit the announcement.' }); }
});

module.exports = router;
