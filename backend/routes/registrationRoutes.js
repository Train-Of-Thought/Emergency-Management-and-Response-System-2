
/* ============================== IMPORT DEPENDENCIES ============================== */

const express = require('express');
const rateLimit = require('express-rate-limit');

const registrationService =
    require('../services/registrationService');

const {
    uploadIdentityDocument
} = require('../middleware/uploadMiddleware');

const {
    requireCsrfToken,
    requireTrustedOrigin,
    clearCsrfCookie
} = require('../middleware/csrfMiddleware');

const {
    requireRegistrationSession
} = require('../middleware/sessionMiddleware');

/* ============================== ROUTER CONFIGURATION ============================== */

const router = express.Router();

/* ============================== ERROR RESPONSE ============================== */

function handleRegistrationError(error, res) {
    console.error(
        'Registration request failed:',
        error.message
    );

    return res.status(error.statusCode || 500).json({
        success: false,
        message:
            error.statusCode
                ? error.message
                : 'An unexpected registration error occurred.',
        ...(error.reason ? { reason: error.reason } : {})
    });
}

/* ============================== STAFF REQUEST RATE LIMIT ============================== */

const staffRequestLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 3,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many staff access requests. Please try again later.' }
});

/* ============================== SUBMIT STAFF ACCESS REQUEST ============================== */

router.post('/staff-request', requireTrustedOrigin, staffRequestLimiter, requireCsrfToken, async (req, res) => {
    try {
        if (req.session && req.session.isAuthenticated === true) {
            return res.status(409).json({ success: false, message: 'Sign out before submitting a staff access request.' });
        }
        const result = await registrationService.submitStaffRegistrationRequest(req.body || {});
        return res.status(201).json({
            success: true,
            message: 'Your staff access request has been submitted for Administrator review.',
            request: result.request
        });
    } catch (error) {
        return handleRegistrationError(error, res);
    }
});

/* ============================== GET BARANGAYS ============================== */

router.get(
    '/barangays',
    requireTrustedOrigin,
    async (req, res) => {
        try {
            const barangays =
                await registrationService.getBarangays();

            return res.status(200).json({
                success: true,
                barangays
            });

        } catch (error) {
            return handleRegistrationError(error, res);
        }
    }
);

/* ============================== START REGISTRATION ============================== */

router.post(
    '/start',
    requireTrustedOrigin,
    requireCsrfToken,
    async (req, res) => {
        try {
            const result =
                await registrationService.startRegistration(req);

            return res.status(200).json(result);

        } catch (error) {
            return handleRegistrationError(error, res);
        }
    }
);

/* ============================== REGISTRATION STATUS ============================== */

router.get(
    '/status',
    requireTrustedOrigin,
    requireRegistrationSession(),
    (req, res) => {
        try {
            const result =
                registrationService.getRegistrationStatus(req);

            return res.status(200).json(result);

        } catch (error) {
            return handleRegistrationError(error, res);
        }
    }
);

/* ============================== SAVE ACCOUNT DETAILS ============================== */

router.post(
    '/details',
    requireTrustedOrigin,
    requireCsrfToken,
    requireRegistrationSession({
        recordActivity: true
    }),
    async (req, res) => {
        try {
            const result =
                await registrationService.saveAccountDetails(
                    req,
                    req.body
                );

            return res.status(200).json(result);

        } catch (error) {
            return handleRegistrationError(error, res);
        }
    }
);

/* ============================== REQUEST MOBILE OTP ============================== */

/* ============================== RETURN TO ACCOUNT DETAILS ============================== */

router.post(
    '/back-to-details',
    requireTrustedOrigin,
    requireCsrfToken,
    requireRegistrationSession({
        recordActivity: true
    }),
    async (req, res) => {
        try {
            const result =
                await registrationService.returnToAccountDetails(req);

            return res.status(200).json(result);

        } catch (error) {
            return handleRegistrationError(error, res);
        }
    }
);

router.post(
    '/otp/request',
    requireTrustedOrigin,
    requireCsrfToken,
    requireRegistrationSession({
        recordActivity: true
    }),
    async (req, res) => {
        try {
            const result =
                await registrationService.requestRegistrationOTP(req);

            if (!result.success) {
                return res.status(429).json(result);
            }

            return res.status(200).json(result);

        } catch (error) {
            return handleRegistrationError(error, res);
        }
    }
);

/* ============================== VERIFY MOBILE OTP ============================== */

router.post(
    '/otp/verify',
    requireTrustedOrigin,
    requireCsrfToken,
    requireRegistrationSession({
        recordActivity: true
    }),
    async (req, res) => {
        try {
            const result =
                await registrationService.verifyRegistrationOTP(
                    req,
                    req.body?.otp
                );

            if (!result.success) {
                return res.status(400).json(result);
            }

            return res.status(200).json(result);

        } catch (error) {
            return handleRegistrationError(error, res);
        }
    }
);

/* ============================== SUBMIT IDENTITY DOCUMENT ============================== */

router.post(
    '/identity/submit',
    requireTrustedOrigin,
    requireCsrfToken,
    requireRegistrationSession({
        recordActivity: true
    }),
    uploadIdentityDocument.single('identityDocument'),
    async (req, res) => {
        try {
            const result =
                await registrationService.completeRegistration(
                    req,
                    req.file,
                    req.body?.idType
                );

            return res.status(201).json(result);

        } catch (error) {
            return handleRegistrationError(error, res);
        }
    }
);

/* ============================== RECORD REGISTRATION ACTIVITY ============================== */

router.post(
    '/activity',
    requireTrustedOrigin,
    requireCsrfToken,
    requireRegistrationSession({
        recordActivity: true
    }),
    (req, res) => {
        return res.status(200).json({
            success: true,
            message: 'Registration activity recorded.'
        });
    }
);

/* ============================== CANCEL REGISTRATION ============================== */

router.post(
    '/cancel',
    requireTrustedOrigin,
    requireCsrfToken,
    async (req, res) => {
        try {
            const result =
                await registrationService.cancelRegistration(req);

            res.clearCookie('emrs.sid', {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'lax',
                path: '/'
            });
            clearCsrfCookie(res);

            return res.status(200).json(result);

        } catch (error) {
            return handleRegistrationError(error, res);
        }
    }
);

/* ============================== MULTER ERROR HANDLER ============================== */

router.use((error, req, res, next) => {
    if (error instanceof require('multer').MulterError) {
        if (error.code === 'LIMIT_FILE_SIZE') {
            return res.status(413).json({
                success: false,
                message: 'The identity document must not exceed 5 MB.'
            });
        }

        return res.status(400).json({
            success: false,
            message: 'The uploaded identity document could not be processed.'
        });
    }

    if (
        error.message ===
        'Only JPEG and PNG identity documents are accepted.'
    ) {
        return res.status(400).json({
            success: false,
            message: error.message
        });
    }

    return res.status(500).json({
        success: false,
        message: 'An unexpected upload error occurred.'
    });
});

/* ============================== EXPORT ROUTER ============================== */

module.exports = router;
