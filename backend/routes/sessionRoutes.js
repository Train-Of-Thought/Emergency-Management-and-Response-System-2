
/* ============================== SESSION ROUTES ============================== */

/* ============================== IMPORT DEPENDENCIES ============================== */

const express = require('express');

const sessionService = require('../services/sessionService');

const {
    requireTrustedOrigin,
    requireCsrfToken,
    clearCsrfCookie
} = require('../middleware/csrfMiddleware');

const {
    requireAuthentication,
    checkSessionStatus,
    continueResidentSession,
    requireRole,
    ROLE_IDS
} = require('../middleware/sessionMiddleware');

/* ============================== INITIALIZE ROUTER ============================== */

const router = express.Router();

/* ============================== RESIDENT SESSION STATUS ============================== */

router.get(
    '/status',
    requireAuthentication(),
    requireRole(
        ROLE_IDS.RESIDENT,
        ROLE_IDS.PERSONNEL,
        ROLE_IDS.DISPATCHER,
        ROLE_IDS.ADMINISTRATOR,
        ROLE_IDS.RESPONDER,
        ROLE_IDS.OFFICIAL_PUBLISHER
    ),
    checkSessionStatus()
);

/* ============================== CONTINUE RESIDENT SESSION ============================== */

router.post(
    '/continue',
    requireTrustedOrigin,
    requireCsrfToken,
    requireAuthentication(),
    requireRole(
        ROLE_IDS.RESIDENT,
        ROLE_IDS.PERSONNEL,
        ROLE_IDS.DISPATCHER,
        ROLE_IDS.ADMINISTRATOR,
        ROLE_IDS.RESPONDER,
        ROLE_IDS.OFFICIAL_PUBLISHER
    ),
    continueResidentSession()
);

/* ============================== LOGOUT ============================== */

router.post(
    '/logout',
    requireTrustedOrigin,
    requireCsrfToken,
    async (req, res) => {
        try {
            /* ============================== CHECK AUTHENTICATION ============================== */

            if (
                !req.session ||
                req.session.isAuthenticated !== true
            ) {
                return res.status(401).json({
                    success: false,
                    message: 'Authentication is required.'
                });
            }

            /* ============================== DESTROY SERVER SESSION ============================== */

            await sessionService.destroySession(req);

            /* ============================== CLEAR SESSION COOKIE ============================== */

            res.clearCookie('emrs.sid', {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: process.env.NODE_ENV === 'production'
                    ? 'none'
                    : 'lax',
                path: '/'
            });

            /* ============================== CLEAR CSRF COOKIE ============================== */

            clearCsrfCookie(res);

            /* ============================== CONFIRM LOGOUT ============================== */

            return res.status(200).json({
                success: true,
                message: 'You have successfully logged out.'
            });

        } catch (error) {
            console.error(
                'Logout error:',
                error.message
            );

            return res.status(500).json({
                success: false,
                message: 'Unable to complete logout.'
            });
        }
    }
);

/* ============================== EXPORT ROUTER ============================== */

module.exports = router;
