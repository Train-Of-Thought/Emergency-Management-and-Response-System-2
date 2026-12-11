/* ============================== SESSION MIDDLEWARE ============================== */

/* ============================== IMPORT DEPENDENCIES ============================== */

const sessionService = require('../services/sessionService');

const accountSecurityService =
    require('../services/accountSecurityService');

/* ============================== EMRS ROLE IDENTIFIERS ============================== */

const ROLE_IDS = Object.freeze({
    RESIDENT: 1,
    PERSONNEL: 2,
    DISPATCHER: 3,
    ADMINISTRATOR: 4,
    RESPONDER: 5,
    OFFICIAL_PUBLISHER: 6
});

/* ============================== ACCOUNT STATUS DEFINITIONS ============================== */

const ACCOUNT_STATUSES =
    accountSecurityService.ACCOUNT_STATUSES;

/* ============================== RESIDENT SESSION POLICY ============================== */

const RESIDENT_SESSION_POLICY =
    sessionService.RESIDENT_SESSION_POLICY;

/* ============================== REGISTRATION SESSION POLICY ============================== */

const REGISTRATION_SESSION_POLICY =
    sessionService.REGISTRATION_SESSION_POLICY;

/* ============================== CLEAR SESSION COOKIE ============================== */

function clearSessionCookie(res) {
    res.clearCookie('emrs.sid', {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/'
    });
}

/* ============================== REGISTRATION SESSION CHECK ============================== */

function requireRegistrationSession({ recordActivity = false } = {}) {
    return async function (req, res, next) {
        try {
            // Never allow registration middleware to interfere with an authenticated session.
            if (
                req.session &&
                (
                    req.session.isAuthenticated === true ||
                    req.session.userId !== undefined ||
                    req.session.roleId !== undefined
                )
            ) {
                return res.status(409).json({
                    success: false,
                    message: 'An authenticated session cannot access the registration process.'
                });
            }

            // Check whether a valid temporary registration session exists.
            const sessionStatus =
                sessionService.getRegistrationSessionStatus(
                    req,
                    REGISTRATION_SESSION_POLICY
                );

            if (sessionStatus.status === 'unauthenticated') {
                return res.status(401).json({
                    success: false,
                    message: 'A valid registration session is required.'
                });
            }

            if (sessionStatus.status === 'expired') {
                clearSessionCookie(res);

                await sessionService.destroyRegistrationSession(req);

                return res.status(401).json({
                    success: false,
                    message: 'Your registration session has expired. Please start again.',
                    reason: sessionStatus.reason
                });
            }

            // Refresh the idle timeout only for meaningful registration actions.
            if (recordActivity) {
                const activityResult =
                    await sessionService.recordRegistrationActivity(
                        req,
                        REGISTRATION_SESSION_POLICY
                    );

                if (!activityResult.success) {
                    if (req.session.registration) {
                        clearSessionCookie(res);

                        await sessionService.destroyRegistrationSession(req);
                    }

                    return res.status(401).json({
                        success: false,
                        message: 'Your registration session has expired. Please start again.',
                        reason: activityResult.reason
                    });
                }
            }

            return next();

        } catch (error) {
            console.error(
                'Registration session middleware error:',
                error.message
            );

            return res.status(500).json({
                success: false,
                message: 'Unable to validate your registration session.'
            });
        }
    };
}

/* ============================== AUTHENTICATION CHECK ============================== */

function requireAuthentication(policy = RESIDENT_SESSION_POLICY) {
    return async function (req, res, next) {
        try {
            const sessionStatus = sessionService.getSessionStatus(
                req,
                policy
            );

            if (sessionStatus.status === 'unauthenticated') {
                return res.status(401).json({
                    success: false,
                    message: 'Authentication is required.'
                });
            }

            if (sessionStatus.status === 'expired') {
                await sessionService.destroySession(req);

                clearSessionCookie(res);

                return res.status(401).json({
                    success: false,
                    message: 'Your session has expired. Please log in again.'
                });
            }

            /* ============================== VERIFY ACCOUNT STATUS ============================== */

            const account =
                await accountSecurityService.getAccountStatus(
                    req.session.userId
                );

            const accountIsActive =
                account &&
                account.account_status === ACCOUNT_STATUSES.ACTIVE;

            const roleIsValid =
                account &&
                Number(account.role_id) === Number(req.session.roleId);

            const authenticatedRoleId = Number(req.session.roleId);
            const residentIdentityApproved =
                authenticatedRoleId !== ROLE_IDS.RESIDENT ||
                (account && account.identity_status === 'Approved');

            if (!accountIsActive || !roleIsValid || !residentIdentityApproved) {
                await sessionService.destroySession(req);

                clearSessionCookie(res);

                return res.status(401).json({
                    success: false,
                    message: 'Your account is not currently authorized to access EMRS.',
                    reason: authenticatedRoleId === ROLE_IDS.RESIDENT && !residentIdentityApproved
                        ? 'identity_verification_not_approved'
                        : 'account_not_authorized',
                    guestAccessAvailable: true
                });
            }

            return next();

        } catch (error) {
            console.error(
                'Authentication middleware error:',
                error.message
            );

            return res.status(500).json({
                success: false,
                message: 'An authentication error occurred.'
            });
        }
    };
}

/* ============================== MEANINGFUL ACTIVITY ============================== */

function recordMeaningfulActivity(policy = RESIDENT_SESSION_POLICY) {
    return async function (req, res, next) {
        try {
            const sessionStatus =
                sessionService.recordMeaningfulActivity(req, policy);

            if (
                sessionStatus.status === 'unauthenticated' ||
                sessionStatus.status === 'expired'
            ) {
                if (req.session) {
                    await sessionService.destroySession(req);
                }

                clearSessionCookie(res);

                return res.status(401).json({
                    success: false,
                    message: 'Your session has expired. Please log in again.'
                });
            }

            return next();

        } catch (error) {
            console.error(
                'Session activity middleware error:',
                error.message
            );

            return res.status(500).json({
                success: false,
                message: 'Unable to update session activity.'
            });
        }
    };
}

/* ============================== SESSION STATUS CHECK ============================== */

function checkSessionStatus(policy = RESIDENT_SESSION_POLICY) {
    return async function (req, res) {
        try {
            const sessionStatus = sessionService.getSessionStatus(
                req,
                policy
            );

            if (sessionStatus.status === 'unauthenticated') {
                return res.status(401).json({
                    success: false,
                    message: 'Authentication is required.'
                });
            }

            if (sessionStatus.status === 'expired') {
                await sessionService.destroySession(req);

                clearSessionCookie(res);

                return res.status(401).json({
                    success: false,
                    message: 'Your session has expired. Please log in again.',
                    reason: sessionStatus.reason
                });
            }

            return res.status(200).json({
                success: true,
                sessionStatus: sessionStatus.status,
                idleTimeRemainingMs: sessionStatus.idleTimeRemainingMs,
                absoluteTimeRemainingMs:
                    sessionStatus.absoluteTimeRemainingMs
            });

        } catch (error) {
            console.error(
                'Session status check error:',
                error.message
            );

            return res.status(500).json({
                success: false,
                message: 'Unable to check session status.'
            });
        }
    };
}

/* ============================== CONTINUE RESIDENT SESSION ============================== */

function continueResidentSession(policy = RESIDENT_SESSION_POLICY) {
    return async function (req, res) {
        try {
            const sessionResult = sessionService.continueSession(
                req,
                policy
            );

            if (
                sessionResult.status === 'unauthenticated' ||
                sessionResult.status === 'expired'
            ) {
                if (sessionResult.status === 'expired') {
                    await sessionService.destroySession(req);
                    clearSessionCookie(res);
                }

                return res.status(401).json({
                    success: false,
                    message: 'Your session has expired. Please log in again.'
                });
            }

            if (!sessionResult.continued) {
                return res.status(409).json({
                    success: false,
                    message: 'Your session can only be continued during the warning period.',
                    sessionStatus: sessionResult.status
                });
            }

            return res.status(200).json({
                success: true,
                message: 'Your session has been continued.',
                sessionStatus: sessionResult.status,
                idleTimeRemainingMs:
                    sessionResult.idleTimeRemainingMs,
                absoluteTimeRemainingMs:
                    sessionResult.absoluteTimeRemainingMs
            });

        } catch (error) {
            console.error(
                'Session continuation error:',
                error.message
            );

            return res.status(500).json({
                success: false,
                message: 'Unable to continue your session.'
            });
        }
    };
}

/* ============================== ROLE AUTHORIZATION ============================== */

function requireRole(...allowedRoleIds) {
    if (
        allowedRoleIds.length === 0 ||
        allowedRoleIds.some(roleId =>
            !Number.isInteger(roleId) ||
            roleId <= 0
        )
    ) {
        throw new Error('Valid role IDs must be provided.');
    }

    return function (req, res, next) {
        if (
            !req.session ||
            req.session.isAuthenticated !== true
        ) {
            return res.status(401).json({
                success: false,
                message: 'Authentication is required.'
            });
        }

        const userRoleId = Number(req.session.roleId);

        if (!allowedRoleIds.includes(userRoleId)) {
            return res.status(403).json({
                success: false,
                message: 'You are not authorized to access this resource.'
            });
        }

        return next();
    };
}

/* ============================== EXPORT MIDDLEWARE ============================== */

module.exports = {
    requireAuthentication,
    recordMeaningfulActivity,
    checkSessionStatus,
    continueResidentSession,
    requireRole,
    requireRegistrationSession,
    RESIDENT_SESSION_POLICY,
    REGISTRATION_SESSION_POLICY,
    ROLE_IDS
};