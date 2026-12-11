/* ============================== IMPORT DEPENDENCIES ============================== */

const pool = require('../config/db');

const crypto = require('crypto');
const csrfService = require('./csrfService');

/* ============================== SESSION SERVICE ============================== */

/* ============================== SESSION POLICIES ============================== */

// Resident session policy: 20-minute idle timeout, 12-hour absolute timeout.
const RESIDENT_SESSION_POLICY = Object.freeze({
    idleTimeoutMs: 20 * 60 * 1000,
    absoluteTimeoutMs: 12 * 60 * 60 * 1000,
    warningMs: 2 * 60 * 1000
});

// Staff retain the current 20-minute idle and 12-hour absolute session limits.
const STAFF_SESSION_POLICY = Object.freeze({
    idleTimeoutMs: 20 * 60 * 1000,
    absoluteTimeoutMs: 12 * 60 * 60 * 1000,
    warningMs: 2 * 60 * 1000
});
/* ============================== REGISTRATION SESSION POLICY ============================== */

// Temporary registration policy: 20-minute idle timeout, 30-minute absolute timeout.

const REGISTRATION_SESSION_POLICY = Object.freeze({
    idleTimeoutMs: 20 * 60 * 1000,
    absoluteTimeoutMs: 30 * 60 * 1000
});

/* ============================== POLICY VALIDATION ============================== */

function validatePolicy(policy) {
    if (!policy) {
        throw new Error('A session policy is required.');
    }

    const {
        idleTimeoutMs,
        absoluteTimeoutMs,
        warningMs
    } = policy;

    if (
        !Number.isFinite(idleTimeoutMs) ||
        !Number.isFinite(absoluteTimeoutMs) ||
        !Number.isFinite(warningMs) ||
        idleTimeoutMs <= 0 ||
        absoluteTimeoutMs <= 0 ||
        warningMs <= 0 ||
        warningMs >= idleTimeoutMs
    ) {
        throw new Error('Invalid session policy configuration.');
    }
}

/* ============================== SESSION SAVE ============================== */

// Used when a new authenticated session is created.

function saveSession(req) {
    return new Promise((resolve, reject) => {
        req.session.save((error) => {
            if (error) {
                return reject(error);
            }

            resolve();
        });
    });
}

/* ============================== REGISTRATION SESSION VALIDATION ============================== */

function validateRegistrationPolicy(policy) {
    if (
        !policy ||
        !Number.isFinite(policy.idleTimeoutMs) ||
        !Number.isFinite(policy.absoluteTimeoutMs) ||
        policy.idleTimeoutMs <= 0 ||
        policy.absoluteTimeoutMs <= policy.idleTimeoutMs
    ) {
        throw new Error('Invalid registration session policy configuration.');
    }
}

/* ============================== REGISTRATION SESSION STATUS ============================== */

function getRegistrationSessionStatus(
    req,
    policy = REGISTRATION_SESSION_POLICY,
    currentTime = Date.now()
) {
    validateRegistrationPolicy(policy);

    if (
        !req.session ||
        !req.session.registration
    ) {
        return {
            status: 'unauthenticated'
        };
    }

    const registration = req.session.registration;

    const {
        registrationId,
        stage,
        startedAt,
        lastActivityAt,
        absoluteExpiresAt
    } = registration;

    if (
        typeof registrationId !== 'string' ||
        !registrationId ||
        !['account_details', 'mobile_verification', 'identity_submission'].includes(stage) ||
        !Number.isFinite(startedAt) ||
        !Number.isFinite(lastActivityAt) ||
        !Number.isFinite(absoluteExpiresAt) ||
        startedAt > currentTime ||
        lastActivityAt > currentTime ||
        lastActivityAt < startedAt ||
        absoluteExpiresAt <= startedAt
    ) {
        return {
            status: 'expired',
            reason: 'invalid_session'
        };
    }

    const absoluteTimeRemainingMs =
        absoluteExpiresAt - currentTime;

    const idleTimeRemainingMs =
        policy.idleTimeoutMs -
        (currentTime - lastActivityAt);

    if (absoluteTimeRemainingMs <= 0) {
        return {
            status: 'expired',
            reason: 'absolute_timeout'
        };
    }

    if (idleTimeRemainingMs <= 0) {
        return {
            status: 'expired',
            reason: 'idle_timeout'
        };
    }

    return {
        status: 'active',
        registrationId,
        stage,
        idleTimeRemainingMs,
        absoluteTimeRemainingMs
    };
}

/* ============================== REGISTRATION SESSION CREATION ============================== */

async function createRegistrationSession(
    req,
    policy = REGISTRATION_SESSION_POLICY
) {
    validateRegistrationPolicy(policy);

    if (!req.session) {
        throw new Error('Session middleware is not available.');
    }

    /* ============================== PROTECT AUTHENTICATED SESSION ============================== */

    if (
        req.session.isAuthenticated === true ||
        req.session.userId !== undefined ||
        req.session.roleId !== undefined
    ) {
        throw new Error(
            'An existing authenticated session cannot be replaced by registration.'
        );
    }

    /* ============================== REUSE EXISTING REGISTRATION SESSION ============================== */

    const existingSessionStatus =
        getRegistrationSessionStatus(req, policy);

    if (existingSessionStatus.status === 'active') {
        return {
            success: true,
            reused: true,
            registrationId: existingSessionStatus.registrationId,
            stage: existingSessionStatus.stage,
            idleTimeRemainingMs:
                existingSessionStatus.idleTimeRemainingMs,
            absoluteTimeRemainingMs:
                existingSessionStatus.absoluteTimeRemainingMs
        };
    }

    /* ============================== PRESERVE CSRF TOKEN HASH ============================== */

const csrfTokenHash = req.session.csrfTokenHash;

    /* ============================== REGENERATE SESSION ID ============================== */

    await new Promise((resolve, reject) => {
        req.session.regenerate((error) => {
            if (error) {
                return reject(error);
            }

            resolve();
        });
    });

    /* ============================== RESTORE CSRF TOKEN HASH ============================== */

    if (
        typeof csrfTokenHash === 'string' &&
        /^[a-fA-F0-9]{64}$/.test(csrfTokenHash)
    ) {
        req.session.csrfTokenHash = csrfTokenHash;
    }

    try {
        /* ============================== INITIALIZE REGISTRATION SESSION ============================== */

        const currentTime = Date.now();

        const registrationId = crypto.randomUUID();

        req.session.registration = {
            registrationId,
            stage: 'account_details',
            startedAt: currentTime,
            lastActivityAt: currentTime,
            absoluteExpiresAt:
                currentTime + policy.absoluteTimeoutMs
        };

        /* ============================== SET INITIAL COOKIE LIFETIME ============================== */

        req.session.cookie.maxAge = Math.min(
            policy.idleTimeoutMs,
            policy.absoluteTimeoutMs
        );

        /* ============================== SAVE REGISTRATION SESSION ============================== */

        await saveSession(req);

        return {
            success: true,
            reused: false,
            registrationId,
            stage: 'account_details',
            idleTimeRemainingMs: policy.idleTimeoutMs,
            absoluteTimeRemainingMs: policy.absoluteTimeoutMs
        };

    } catch (error) {
        /* ============================== CLEAN UP FAILED REGISTRATION SESSION ============================== */

        try {
            await destroySession(req);
        } catch (cleanupError) {
            console.error(
                'Registration session cleanup error:',
                cleanupError.message
            );
        }

        throw error;
    }
}

/* ============================== RECORD REGISTRATION ACTIVITY ============================== */

async function recordRegistrationActivity(
    req,
    policy = REGISTRATION_SESSION_POLICY
) {
    validateRegistrationPolicy(policy);

    if (!req.session) {
        return {
            success: false,
            reason: 'no_session'
        };
    }

    // Check whether the temporary registration session is still valid.
    const status = getRegistrationSessionStatus(req, policy);

    if (status.status !== 'active') {
        return {
            success: false,
            reason: status.status === 'expired'
                ? status.reason
                : 'no_registration_session'
        };
    }

    const currentTime = Date.now();
    const previousLastActivityAt = req.session.registration.lastActivityAt;
    const previousCookieMaxAge = req.session.cookie.maxAge;

    // Calculate the remaining absolute session time.
    const absoluteTimeRemainingMs =
        req.session.registration.absoluteExpiresAt - currentTime;

    // Update the idle timer without extending the absolute timeout.
    req.session.registration.lastActivityAt = currentTime;

    req.session.cookie.maxAge = Math.min(
        policy.idleTimeoutMs,
        absoluteTimeRemainingMs
    );

    try {
        // Explicitly save the updated activity and expiration information.
        await saveSession(req);

        return {
            success: true,
            status: 'active',
            idleTimeRemainingMs: policy.idleTimeoutMs,
            absoluteTimeRemainingMs
        };

    } catch (error) {
        // Restore the previous values if saving fails.
        req.session.registration.lastActivityAt = previousLastActivityAt;
        req.session.cookie.maxAge = previousCookieMaxAge;

        throw error;
    }
}

/* ============================== DESTROY REGISTRATION SESSION ============================== */

async function destroyRegistrationSession(req) {
    if (!req.session) {
        return {
            success: false,
            reason: 'no_session'
        };
    }

    // Never destroy an authenticated session through this function.
    if (
        req.session.isAuthenticated === true ||
        req.session.userId !== undefined ||
        req.session.roleId !== undefined
    ) {
        return {
            success: false,
            reason: 'authenticated_session'
        };
    }

    // Confirm that this session contains registration data.
    if (!Object.prototype.hasOwnProperty.call(req.session, 'registration')) {
        return {
            success: false,
            reason: 'no_registration_session'
        };
    }

    // Destroy the temporary session from the session store.
    await destroySession(req);

    return {
        success: true
    };
}




/* ============================== CREATE PENDING MFA SESSION ============================== */

async function createPendingMFASession(req, userId, roleId) {
    if (!req.session || !Number.isInteger(Number(userId)) || Number(userId) <= 0 || ![2, 3, 4, 5, 6].includes(Number(roleId))) {
        throw new Error('Valid staff account information is required for MFA.');
    }
    if (req.session.isAuthenticated === true || req.session.userId !== undefined || req.session.roleId !== undefined || Object.prototype.hasOwnProperty.call(req.session, 'registration') || Object.prototype.hasOwnProperty.call(req.session, 'pendingMfa')) {
        throw new Error('This session cannot be converted into a pending MFA session.');
    }

    await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    const csrfToken = csrfService.generateCsrfToken();
    const currentTime = Date.now();
    req.session.csrfTokenHash = csrfService.hashCsrfToken(csrfToken);
    req.session.pendingMfa = {
        userId: Number(userId),
        roleId: Number(roleId),
        createdAt: currentTime,
        expiresAt: currentTime + (5 * 60 * 1000),
        attempts: 0
    };
    req.session.cookie.maxAge = 5 * 60 * 1000;
    await saveSession(req);
    return { success: true, csrfToken };
}

async function createAuthenticatedSession(req, user, policy) {
    validatePolicy(policy);

    if (
        !user ||
        !Number.isInteger(Number(user.user_id)) ||
        Number(user.user_id) <= 0 ||
        !Number.isInteger(Number(user.role_id)) ||
        Number(user.role_id) <= 0
    ) {
        throw new Error('Valid user information is required.');
    }

    if (!req.session) {
        throw new Error('Session middleware is not available.');
    }

    /* ============================== PROTECT EXISTING SESSIONS ============================== */

    if (
        req.session.isAuthenticated === true ||
        req.session.userId !== undefined ||
        req.session.roleId !== undefined
    ) {
        throw new Error('An authenticated session already exists.');
    }

    if (
        Object.prototype.hasOwnProperty.call(
            req.session,
            'registration'
        )
    ) {
        throw new Error(
            'An active registration session cannot be converted into an authenticated session.'
        );
    }

    /* ============================== DATABASE CONNECTION ============================== */

    const client = await pool.connect();

    let transactionStarted = false;
    let sessionRegenerated = false;

    try {
        /* ============================== BEGIN TRANSACTION ============================== */

        await client.query('BEGIN');
        transactionStarted = true;

        /* ============================== LOCK AND VERIFY ACCOUNT ============================== */

        const accountResult = await client.query(
            `SELECT
                user_id,
                role_id,
                account_status,
                (SELECT iv.verification_status
                 FROM public.identity_verifications iv
                 WHERE iv.user_id = users.user_id
                 ORDER BY iv.submitted_at DESC, iv.verification_id DESC
                 LIMIT 1) AS identity_status
             FROM public.users
             WHERE user_id = $1
             FOR UPDATE`,
            [Number(user.user_id)]
        );

        if (accountResult.rowCount === 0) {
            throw new Error('Account does not exist.');
        }

        const account = accountResult.rows[0];

        if (
            account.account_status !== 'Active' ||
            Number(account.role_id) !== Number(user.role_id)
        ) {
            throw new Error('Account is not authorized to log in.');
        }

        if (
            Number(account.role_id) === 1 &&
            account.identity_status !== 'Approved'
        ) {
            throw new Error('Resident identity verification is not approved.');
        }

        /* ============================== REGENERATE SESSION ID ============================== */

        await new Promise((resolve, reject) => {
            req.session.regenerate((error) => {
                if (error) {
                    return reject(error);
                }

                resolve();
            });
        });

        sessionRegenerated = true;

        /* ============================== ROTATE AUTHENTICATED CSRF TOKEN ============================== */

        const csrfToken = csrfService.generateCsrfToken();
        req.session.csrfTokenHash =
            csrfService.hashCsrfToken(csrfToken);

        /* ============================== INITIALIZE AUTHENTICATED SESSION ============================== */

        const currentTime = Date.now();

        req.session.isAuthenticated = true;
        req.session.userId = Number(account.user_id);
        req.session.roleId = Number(account.role_id);

        req.session.authenticatedAt = currentTime;
        req.session.lastActivityAt = currentTime;

        req.session.absoluteExpiresAt =
            currentTime + policy.absoluteTimeoutMs;

        req.session.cookie.maxAge = Math.min(
            policy.idleTimeoutMs,
            policy.absoluteTimeoutMs
        );

        /* ============================== SAVE SESSION ============================== */

        await saveSession(req);

        /* ============================== COMMIT TRANSACTION ============================== */

        await client.query('COMMIT');
        transactionStarted = false;

        return {
            success: true,
            userId: Number(account.user_id),
            roleId: Number(account.role_id),
            csrfToken
        };

    } catch (error) {
        /* ============================== ROLLBACK TRANSACTION ============================== */

        if (transactionStarted) {
            try {
                await client.query('ROLLBACK');
            } catch (rollbackError) {
                console.error(
                    'Session creation rollback failed:',
                    rollbackError.message
                );
            }
        }

        /* ============================== REMOVE FAILED SESSION ============================== */

        if (sessionRegenerated) {
            try {
                await destroySession(req);
            } catch (cleanupError) {
                console.error(
                    'Failed session cleanup error:',
                    cleanupError.message
                );
            }
        }

        throw error;

    } finally {
        /* ============================== RELEASE DATABASE CONNECTION ============================== */

        client.release();
    }
}


/* ============================== SESSION STATUS ============================== */

function getSessionStatus(req, policy, currentTime = Date.now()) {
    validatePolicy(policy);

    if (
        !req.session ||
        req.session.isAuthenticated !== true
    ) {
        return {
            status: 'unauthenticated'
        };
    }

    const {
        lastActivityAt,
        absoluteExpiresAt
    } = req.session;

    if (
        !Number.isFinite(lastActivityAt) ||
        !Number.isFinite(absoluteExpiresAt)
    ) {
        return {
            status: 'expired',
            reason: 'invalid_session'
        };
    }

    const absoluteTimeRemainingMs =
        absoluteExpiresAt - currentTime;

    const idleTimeRemainingMs =
        policy.idleTimeoutMs -
        (currentTime - lastActivityAt);

    if (absoluteTimeRemainingMs <= 0) {
        return {
            status: 'expired',
            reason: 'absolute_timeout'
        };
    }

    if (idleTimeRemainingMs <= 0) {
        return {
            status: 'expired',
            reason: 'idle_timeout'
        };
    }

    return {
        status: idleTimeRemainingMs <= policy.warningMs
            ? 'warning'
            : 'active',

        idleTimeRemainingMs,
        absoluteTimeRemainingMs
    };
}

/* ============================== SESSION ACTIVITY ============================== */

function updateSessionActivity(req, policy) {
    const sessionStatus = getSessionStatus(req, policy);

    if (
        sessionStatus.status !== 'active' &&
        sessionStatus.status !== 'warning'
    ) {
        return sessionStatus;
    }

    const currentTime = Date.now();

    const absoluteTimeRemainingMs =
        req.session.absoluteExpiresAt - currentTime;

    req.session.lastActivityAt = currentTime;

    // Never allow the idle timeout to exceed the absolute timeout.
    req.session.cookie.maxAge = Math.min(
        policy.idleTimeoutMs,
        absoluteTimeRemainingMs
    );

    // Express will save this modification when the response finishes.
    return getSessionStatus(req, policy);
}

/* ============================== MEANINGFUL USER ACTIVITY ============================== */

function recordMeaningfulActivity(req, policy) {
    return updateSessionActivity(req, policy);
}

/* ============================== CONTINUE SESSION ============================== */

// Continuation is allowed only while the session is still in its warning period.

function continueSession(req, policy) {
    const sessionStatus = getSessionStatus(req, policy);

    if (sessionStatus.status !== 'warning') {
        return {
            ...sessionStatus,
            continued: false
        };
    }

    updateSessionActivity(req, policy);

    return {
        ...getSessionStatus(req, policy),
        continued: true
    };
}

/* ============================== SESSION DESTRUCTION ============================== */

function destroySession(req) {
    return new Promise((resolve, reject) => {
        if (!req.session) {
            return resolve();
        }

        req.session.destroy((error) => {
            if (error) {
                return reject(error);
            }

            resolve();
        });
    });
}

/* ============================== EXPORT SESSION FUNCTIONS ============================== */

module.exports = {
    RESIDENT_SESSION_POLICY,
    STAFF_SESSION_POLICY,
    REGISTRATION_SESSION_POLICY,

    createAuthenticatedSession,
    createPendingMFASession,
    getSessionStatus,

    getRegistrationSessionStatus,
    createRegistrationSession,
    recordRegistrationActivity,
    destroyRegistrationSession,

    recordMeaningfulActivity,
    continueSession,
    destroySession
};