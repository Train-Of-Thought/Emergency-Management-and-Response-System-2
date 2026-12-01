/* ============================== IMPORT DEPENDENCIES ============================== */

const express = require('express');
const rateLimit = require('express-rate-limit');
const residentFeatureService = require('../services/residentFeatureService');
const { requireTrustedOrigin, requireCsrfToken } = require('../middleware/csrfMiddleware');
const { requireAuthentication, recordMeaningfulActivity, requireRole, ROLE_IDS } = require('../middleware/sessionMiddleware');

/* ============================== ROUTER AND AUTH GUARDS ============================== */

const router = express.Router();
const residentOnly = [requireAuthentication(), recordMeaningfulActivity(), requireRole(ROLE_IDS.RESIDENT)];
const writeGuards = [requireTrustedOrigin, requireCsrfToken, ...residentOnly];
const hazardLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false, message: { success: false, message: 'Please wait before submitting another hazard observation.' } });
const assistanceLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false, message: { success: false, message: 'Please wait before submitting another assistance request.' } });
const HAZARD_CATEGORIES = new Set([
    'Flooding', 'Landslide risk', 'Fallen tree', 'Road obstruction',
    'Damaged infrastructure', 'Fire/smoke', 'Other'
]);


/* ============================== INPUT HELPERS ============================== */

function text(value, maximum, required = false) {
    if (typeof value !== 'string') return required ? null : '';
    const trimmed = value.trim();
    if (required && !trimmed) return null;
    return trimmed.length <= maximum ? trimmed : null;
}


function coordinatePair(input) {
    const lat = input.latitude === undefined || input.latitude === null || input.latitude === '' ? null : Number(input.latitude);
    const lng = input.longitude === undefined || input.longitude === null || input.longitude === '' ? null : Number(input.longitude);
    if ((lat === null) !== (lng === null)) return null;
    if (lat !== null && (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180)) return null;
    return { latitude: lat, longitude: lng };
}


/* ============================== PUBLIC ANNOUNCEMENT FEED ============================== */

router.get('/announcements/public', async (req, res) => {
    try {
        const announcements = await residentFeatureService.getPublicAnnouncements();
        return res.status(200).json({ success: true, announcements });
    } catch (error) {
        console.error('Public announcements retrieval failed:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load public announcements.' });
    }
});


/* ============================== RESIDENT ANNOUNCEMENTS ============================== */

router.get('/announcements', ...residentOnly, async (req, res) => {
    try {
        const announcements = await residentFeatureService.getResidentAnnouncements(req.session.userId);
        return res.status(200).json({ success: true, announcements });
    } catch (error) {
        console.error('Resident announcements retrieval failed:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load announcements.' });
    }
});


router.post('/announcements/:announcementId/read', ...writeGuards, async (req, res) => {
    const announcementId = Number(req.params.announcementId);
    if (!Number.isInteger(announcementId) || announcementId < 1) return res.status(400).json({ success: false, message: 'Invalid announcement identifier.' });
    try {
        const saved = await residentFeatureService.markAnnouncementRead(req.session.userId, announcementId);
        return saved ? res.status(200).json({ success: true }) : res.status(404).json({ success: false, message: 'Announcement not found.' });
    } catch (error) {
        console.error('Announcement read marker failed:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to mark announcement as read.' });
    }
});


/* ============================== PRIVATE HOUSEHOLD ============================== */

router.get('/household', ...residentOnly, async (req, res) => {
    try {
        return res.status(200).json({ success: true, ...(await residentFeatureService.getHousehold(req.session.userId)) });
    } catch (error) {
        console.error('Household retrieval failed:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load household information.' });
    }
});


router.put('/household', ...writeGuards, async (req, res) => {
    const input = req.body || {};
    const meetingPoint = text(input.emergencyMeetingPoint, 500);
    const notes = text(input.notes, 3000);
    if (meetingPoint === null || notes === null || !Array.isArray(input.members) || input.members.length > 20 || !Array.isArray(input.contacts) || input.contacts.length > 10) {
        return res.status(400).json({ success: false, message: 'Please check the household form. It allows up to 20 members and 10 emergency contacts.' });
    }
    const members = [];
    for (const member of input.members) {
        const name = text(member && member.name, 160, true);
        const relationship = text(member && member.relationship, 80);
        const contactNumber = text(member && member.contactNumber, 20);
        const assistanceNotes = text(member && member.assistanceNotes, 1000);
        const age = member && member.age !== undefined && member.age !== '' ? Number(member.age) : null;
        if (!name || relationship === null || contactNumber === null || assistanceNotes === null || (age !== null && (!Number.isInteger(age) || age < 0 || age > 125))) {
            return res.status(400).json({ success: false, message: 'One of the household member records is invalid.' });
        }
        members.push({ name, relationship, contactNumber, assistanceNotes, age });
    }
    const contacts = [];
    let primaryContactCount = 0;
    for (const contact of input.contacts) {
        const name = text(contact && contact.name, 160, true);
        const relationship = text(contact && contact.relationship, 80);
        const contactNumber = text(contact && contact.contactNumber, 20, true);
        if (!name || relationship === null || !contactNumber) return res.status(400).json({ success: false, message: 'One of the emergency contacts is invalid.' });
        const isPrimary = contact.isPrimary === true;
        if (isPrimary) primaryContactCount += 1;
        contacts.push({ name, relationship, contactNumber, isPrimary });
    }
    if (primaryContactCount > 1) {
        return res.status(400).json({ success: false, message: 'Choose only one primary emergency contact.' });
    }
    try {
        const saved = await residentFeatureService.saveHousehold(req.session.userId, { emergencyMeetingPoint: meetingPoint, notes, members, contacts });
        return res.status(200).json({ success: true, ...saved });
    } catch (error) {
        console.error('Household save failed:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to save household information.' });
    }
});


/* ============================== PREPAREDNESS CHECKLIST ============================== */

router.get('/preparedness', ...residentOnly, async (req, res) => {
    try {
        return res.status(200).json({ success: true, items: await residentFeatureService.getPreparedness(req.session.userId) });
    } catch (error) {
        console.error('Preparedness retrieval failed:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load preparedness progress.' });
    }
});


router.patch('/preparedness/:itemKey', ...writeGuards, async (req, res) => {
    if (typeof req.body.completed !== 'boolean') return res.status(400).json({ success: false, message: 'Checklist completion must be true or false.' });
    try {
        const updated = await residentFeatureService.updatePreparednessItem(req.session.userId, req.params.itemKey, req.body.completed);
        if (!updated) return res.status(400).json({ success: false, message: 'Unknown preparedness checklist item.' });
        return res.status(200).json({ success: true, items: await residentFeatureService.getPreparedness(req.session.userId) });
    } catch (error) {
        console.error('Preparedness update failed:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to save preparedness progress.' });
    }
});


/* ============================== EVACUATION CENTER DIRECTORY ============================== */

router.get('/evacuation-centers', async (req, res) => {
    const barangayId = req.query.barangayId ? Number(req.query.barangayId) : null;
    const allowedStatus = ['Open', 'Full', 'Closed', 'Unknown'];
    const status = req.query.status ? String(req.query.status) : null;
    if ((barangayId !== null && (!Number.isInteger(barangayId) || barangayId < 1)) || (status && !allowedStatus.includes(status))) {
        return res.status(400).json({ success: false, message: 'Invalid evacuation center filter.' });
    }
    try {
        const centers = await residentFeatureService.getEvacuationCenters({ barangayId, status });
        return res.status(200).json({ success: true, centers });
    } catch (error) {
        console.error('Evacuation center directory failed:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load evacuation centers.' });
    }
});


/* ============================== ASSISTANCE ============================== */

router.get('/assistance/programs', ...residentOnly, async (req, res) => {
    try {
        const programs = await residentFeatureService.getAssistancePrograms();
        const requests = await residentFeatureService.getResidentAssistanceRequests(req.session.userId);
        return res.status(200).json({ success: true, programs, requests });
    } catch (error) {
        console.error('Assistance listing failed:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load assistance information.' });
    }
});


router.post('/assistance/requests', ...writeGuards, assistanceLimiter, async (req, res) => {
    const requestType = text(req.body && req.body.requestType, 80, true);
    const details = text(req.body && req.body.details, 4000, true);
    const programId = req.body && req.body.programId ? Number(req.body.programId) : null;
    if (!requestType || !details || (programId !== null && (!Number.isInteger(programId) || programId < 1))) {
        return res.status(400).json({ success: false, message: 'Please provide a valid assistance request type and details.' });
    }
    try {
        const request = await residentFeatureService.createAssistanceRequest(req.session.userId, { requestType, details, programId });
        if (!request) return res.status(400).json({ success: false, message: 'The selected assistance program is no longer available.' });
        return res.status(201).json({ success: true, request });
    } catch (error) {
        console.error('Assistance request submission failed:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to submit your assistance request.' });
    }
});


/* ============================== COMMUNITY MAP DATA ============================== */

router.get('/map-data', ...residentOnly, async (req, res) => {
    try {
        return res.status(200).json({ success: true, ...(await residentFeatureService.getResidentMapData()) });
    } catch (error) {
        console.error('Resident map data retrieval failed:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load community map data.' });
    }
});


/* ============================== HAZARD WATCH ============================== */

router.get('/hazard-observations', ...residentOnly, async (req, res) => {
    try {
        const observations = await residentFeatureService.getResidentHazardObservations(req.session.userId);
        return res.status(200).json({ success: true, observations });
    } catch (error) {
        console.error('Hazard observations listing failed:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to load your hazard observations.' });
    }
});


router.post('/hazard-observations', ...writeGuards, hazardLimiter, async (req, res) => {
    const category = text(req.body && req.body.category, 80, true);
    const description = text(req.body && req.body.description, 4000, true);
    const locationDescription = text(req.body && req.body.locationDescription, 500);
    const coordinates = coordinatePair(req.body || {});
    if (!category || !HAZARD_CATEGORIES.has(category) || !description || locationDescription === null || !coordinates) {
        return res.status(400).json({ success: false, message: 'Please provide a valid observation, location, and coordinate pair (if coordinates are supplied).' });
    }
    if (coordinates.latitude === null && !locationDescription) {
        return res.status(400).json({ success: false, message: 'Please provide a location description or pin a location on the map.' });
    }
    try {
        const observation = await residentFeatureService.createHazardObservation(req.session.userId, { category, description, locationDescription, ...coordinates });
        return res.status(201).json({ success: true, message: 'Your observation was submitted and is marked Unverified until reviewed.', observation });
    } catch (error) {
        console.error('Hazard observation submission failed:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to submit your hazard observation.' });
    }
});


module.exports = router;
