
/* ============================== IMPORT DEPENDENCIES ============================== */

const pool = require('../config/db');

const { normalizeMobileNumber } =
    require('../util/mobileNumber');

const { verifyCredential } =
    require('./authService');

const loginSecurityService =
    require('./loginSecurityService');

const sessionService =
    require('./sessionService');

const mfaService = require('./mfaService');

/* ============================== LOGIN RESULT DEFINITIONS ============================== */

const LOGIN_RESULTS = Object.freeze({
    INVALID: 'invalid_credentials',
    LOCKED: 'account_locked',
    INACTIVE: 'account_inactive',
    AUTHENTICATED: 'authenticated',
    ALREADY_AUTHENTICATED: 'already_authenticated',
    REGISTRATION_IN_PROGRESS: 'registration_in_progress',
    MFA_SETUP_REQUIRED: 'mfa_setup_required',
    MFA_IN_PROGRESS: 'mfa_in_progress'
});

/* ============================== RESIDENT LOGIN ============================== */

async function loginResident(req, mobileNumber, mpin) {

    /* ============================== PREVENT SESSION REPLACEMENT ============================== */

    if (
        req.session &&
        (
            req.session.isAuthenticated === true ||
            req.session.userId !== undefined ||
            req.session.roleId !== undefined
        )
    ) {
        return {
            success: false,
            reason: LOGIN_RESULTS.ALREADY_AUTHENTICATED
        };
    }

    /* ============================== PROTECT REGISTRATION SESSION ============================== */

    if (req.session && req.session.pendingMfa) {
        return {
            success: false,
            reason: LOGIN_RESULTS.MFA_IN_PROGRESS
        };
    }

    if (
        req.session &&
        Object.prototype.hasOwnProperty.call(
            req.session,
            'registration'
        )
    ) {
        return {
            success: false,
            reason: LOGIN_RESULTS.REGISTRATION_IN_PROGRESS
        };
    }

    /* ============================== VALIDATE INPUT ============================== */

    const normalizedMobileNumber =
        normalizeMobileNumber(mobileNumber);

    if (
        !normalizedMobileNumber ||
        typeof mpin !== 'string' ||
        !/^\d{4}$/.test(mpin)
    ) {
        return {
            success: false,
            reason: LOGIN_RESULTS.INVALID
        };
    }

    /* ============================== FIND RESIDENT ACCOUNT ============================== */

    const accountResult = await pool.query(
        `SELECT
            user_id,
            role_id,
            mobile_number,
            mpin_hash,
            mobile_verified,
            account_status
         FROM public.users
         WHERE mobile_number = $1
           AND role_id = 1`,
        [normalizedMobileNumber]
    );

    if (accountResult.rowCount === 0) {
        return {
            success: false,
            reason: LOGIN_RESULTS.INVALID
        };
    }

    const account = accountResult.rows[0];

    /* ============================== CHECK ACCOUNT STATUS ============================== */

    if (
        account.account_status !== 'Active' ||
        account.mobile_verified !== true ||
        !account.mpin_hash
    ) {
        return {
            success: false,
            reason: LOGIN_RESULTS.INACTIVE
        };
    }

    /* ============================== CHECK ACCOUNT LOCK ============================== */

    const lockResult =
        await loginSecurityService.checkAccountLock(
            account.user_id
        );

    if (lockResult.isLocked) {
        return {
            success: false,
            reason: LOGIN_RESULTS.LOCKED,
            lockedUntil: lockResult.lockedUntil
        };
    }

    /* ============================== VERIFY MPIN ============================== */

    const isValidMPIN = await verifyCredential(
        account.mpin_hash,
        mpin
    );

    if (!isValidMPIN) {

        const failedLogin =
            await loginSecurityService.recordFailedLogin(
                account.user_id
            );

        if (failedLogin.isLocked) {
            return {
                success: false,
                reason: LOGIN_RESULTS.LOCKED,
                lockedUntil: failedLogin.lockedUntil
            };
        }

        return {
            success: false,
            reason: LOGIN_RESULTS.INVALID
        };
    }

    /* ============================== CREATE AUTHENTICATED SESSION ============================== */

    const sessionResult =
        await sessionService.createAuthenticatedSession(
            req,
            account,
            sessionService.RESIDENT_SESSION_POLICY
        );

    if (!sessionResult.success) {
        throw new Error('Unable to create authenticated session.');
    }

    /* ============================== RESET FAILED ATTEMPTS ============================== */

    await loginSecurityService.resetFailedLoginAttempts(
        account.user_id
    );

    /* ============================== RETURN LOGIN RESULT ============================== */

    return {
        success: true,
        reason: LOGIN_RESULTS.AUTHENTICATED,
        userId: sessionResult.userId,
        roleId: sessionResult.roleId,
        csrfToken: sessionResult.csrfToken
    };
}

/* ============================== STAFF LOGIN ============================== */

async function loginStaff(req, mobileNumber, password, expectedRoleId = null) {

    if (
        expectedRoleId !== null &&
        ![2, 3, 4, 5, 6].includes(Number(expectedRoleId))
    ) {
        throw new Error('A valid staff role is required.');
    }

    /* ============================== PREVENT SESSION REPLACEMENT ============================== */

    if (
        req.session &&
        (
            req.session.isAuthenticated === true ||
            req.session.userId !== undefined ||
            req.session.roleId !== undefined
        )
    ) {
        return {
            success: false,
            reason: LOGIN_RESULTS.ALREADY_AUTHENTICATED
        };
    }

    /* ============================== PROTECT PENDING MFA SESSION ============================== */

    if (req.session && req.session.pendingMfa) {
        return {
            success: false,
            reason: LOGIN_RESULTS.MFA_IN_PROGRESS
        };
    }

    /* ============================== PROTECT REGISTRATION SESSION ============================== */

    if (
        req.session &&
        Object.prototype.hasOwnProperty.call(
            req.session,
            'registration'
        )
    ) {
        return {
            success: false,
            reason: LOGIN_RESULTS.REGISTRATION_IN_PROGRESS
        };
    }

    /* ============================== VALIDATE INPUT ============================== */

    const normalizedMobileNumber =
        normalizeMobileNumber(mobileNumber);

    if (
        !normalizedMobileNumber ||
        typeof password !== 'string' ||
        password.length < 8 ||
        password.length > 128
    ) {
        return {
            success: false,
            reason: LOGIN_RESULTS.INVALID
        };
    }

    /* ============================== FIND STAFF ACCOUNT ============================== */

    const accountResult = await pool.query(
        `SELECT
            user_id,
            role_id,
            mobile_number,
            password_hash,
            mobile_verified,
            account_status
         FROM public.users
         WHERE mobile_number = $1
           AND role_id ${expectedRoleId === null ? 'IN (2, 3, 4, 5, 6)' : '= $2'}`,
        expectedRoleId === null
            ? [normalizedMobileNumber]
            : [normalizedMobileNumber, Number(expectedRoleId)]
    );

    if (accountResult.rowCount === 0) {
        return {
            success: false,
            reason: LOGIN_RESULTS.INVALID
        };
    }

    const account = accountResult.rows[0];

    /* ============================== CHECK ACCOUNT STATUS ============================== */

    if (
        account.account_status !== 'Active' ||
        account.mobile_verified !== true ||
        !account.password_hash
    ) {
        return {
            success: false,
            reason: LOGIN_RESULTS.INACTIVE
        };
    }

    /* ============================== CHECK ACCOUNT LOCK ============================== */

    const lockResult =
        await loginSecurityService.checkAccountLock(
            account.user_id
        );

    if (lockResult.isLocked) {
        return {
            success: false,
            reason: LOGIN_RESULTS.LOCKED,
            lockedUntil: lockResult.lockedUntil
        };
    }

    /* ============================== VERIFY PASSWORD ============================== */

    const isValidPassword = await verifyCredential(
        account.password_hash,
        password
    );

    if (!isValidPassword) {

        const failedLogin =
            await loginSecurityService.recordFailedLogin(
                account.user_id
            );

        if (failedLogin.isLocked) {
            return {
                success: false,
                reason: LOGIN_RESULTS.LOCKED,
                lockedUntil: failedLogin.lockedUntil
            };
        }

        return {
            success: false,
            reason: LOGIN_RESULTS.INVALID
        };
    }

    /* ============================== RESET FAILED ATTEMPTS ============================== */

    await loginSecurityService.resetFailedLoginAttempts(
        account.user_id
    );

    /* ============================== REQUIRE STAFF MFA ============================== */

    // All staff and official-publisher accounts must complete authenticator MFA.
    if ([2, 3, 4, 5, 6].includes(Number(account.role_id))) {

        const mfaStatus =
            await mfaService.getMFAStatus(account.user_id);

        if (
            !mfaStatus.success ||
            !mfaStatus.enabled ||
            !mfaStatus.configured
        ) {
            return {
                success: false,
                reason: LOGIN_RESULTS.MFA_SETUP_REQUIRED
            };
        }

        const pendingSession =
            await sessionService.createPendingMFASession(
                req,
                account.user_id,
                Number(account.role_id)
            );

        return {
            success: true,
            reason: 'mfa_required',
            mfaRequired: true,
            roleId: Number(account.role_id),
            csrfToken: pendingSession.csrfToken
        };
    }

    /* ============================== CREATE AUTHENTICATED SESSION ============================== */

    const sessionResult =
        await sessionService.createAuthenticatedSession(
            req,
            account,
            sessionService.RESIDENT_SESSION_POLICY
        );

    if (!sessionResult.success) {
        throw new Error('Unable to create authenticated session.');
    }

    /* ============================== RETURN LOGIN RESULT ============================== */

    return {
        success: true,
        reason: LOGIN_RESULTS.AUTHENTICATED,
        userId: sessionResult.userId,
        roleId: sessionResult.roleId,
        csrfToken: sessionResult.csrfToken
    };
}

/* ============================== EXPORT FUNCTIONS ============================== */

module.exports = {
    LOGIN_RESULTS,
    loginResident,
    loginStaff
};
