
/* ============================== SESSION ROUTES ============================== */

/* ============================== IMPORT DEPENDENCIES ============================== */

const express = require('express');

const sessionService = require('../services/sessionService');
const accountSecurityService = require('../services/accountSecurityService');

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

/* ============================== CURRENT AUTHENTICATED SESSION ============================== */

router.get('/current', requireTrustedOrigin, async (req, res) => {
    try {
        if (!req.session || req.session.isAuthenticated !== true) {
            return res.status(200).json({
                success: true,
                authenticated: false
            });
        }

        const roleId = Number(req.session.roleId);

        const policy = roleId === ROLE_IDS.RESIDENT
            ? sessionService.RESIDENT_SESSION_POLICY
            : sessionService.STAFF_SESSION_POLICY;

        const sessionStatus = sessionService.recordMeaningfulActivity(
            req,
            policy
        );

        if (
            sessionStatus.status === 'unauthenticated' ||
            sessionStatus.status === 'expired'
        ) {
            await sessionService.destroySession(req);

            res.clearCookie('emrs.sid', {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
                path: '/'
            });

            clearCsrfCookie(res);

            return res.status(200).json({
                success: true,
                authenticated: false
            });
        }

        /* ============================== VERIFY ACCOUNT STATUS ============================== */

        const account = await accountSecurityService.getAccountStatus(
            req.session.userId
        );

        if (
            !account ||
            account.account_status !== 'Active' ||
            Number(account.role_id) !== roleId
        ) {
            await sessionService.destroySession(req);

            res.clearCookie('emrs.sid', {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
                path: '/'
            });

            clearCsrfCookie(res);

            return res.status(200).json({
                success: true,
                authenticated: false,
                guestAccessAvailable: true,
                reason: 'account_not_authorized'
            });
        }

        /* ============================== ROLE DASHBOARD ROUTING ============================== */

        const dashboardByRole = {
            [ROLE_IDS.RESIDENT]: '../Resident/resident-dashboard.html',
            [ROLE_IDS.PERSONNEL]: '../Personnel/personnel-dashboard.html',
            [ROLE_IDS.DISPATCHER]: '../Dispatcher/dispatcher-dashboard.html',
            [ROLE_IDS.ADMINISTRATOR]: '../Admin/admin-dashboard.html',
            [ROLE_IDS.RESPONDER]: '../Responder/responder-dashboard.html',
            [ROLE_IDS.OFFICIAL_PUBLISHER]: '../Official/official-dashboard.html'
        };

        const dashboardUrl = dashboardByRole[roleId];

        if (!dashboardUrl) {
            await sessionService.destroySession(req);

            res.clearCookie('emrs.sid', {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
                path: '/'
            });

            clearCsrfCookie(res);

            return res.status(200).json({
                success: true,
                authenticated: false
            });
        }

        return res.status(200).json({
            success: true,
            authenticated: true,
            roleId,
            dashboardUrl
        });

    } catch (error) {
        console.error(
            'Current session lookup failed:',
            error.message
        );

        return res.status(500).json({
            success: false,
            message: 'Unable to check the current session.'
        });
    }
});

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
