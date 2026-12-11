
/* ============================== IMPORT DEPENDENCIES ============================== */

const express = require('express');

const rateLimit = require('express-rate-limit');

const loginService = require('../services/loginService');
const passwordService = require('../services/passwordService');
const mpinResetService = require('../services/mpinResetService');
const mfaService = require('../services/mfaService');
const sessionService = require('../services/sessionService');

const {
    requireCsrfToken,
    requireTrustedOrigin,
    setCsrfCookie,
    clearCsrfCookie
} = require('../middleware/csrfMiddleware');

const { requireAuthentication, recordMeaningfulActivity, requireRole, ROLE_IDS } = require('../middleware/sessionMiddleware');

/* ============================== INITIALIZE ROUTER ============================== */

const router = express.Router();

/* ============================== LOGIN RATE LIMITER ============================== */

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,

    message: {
        success: false,
        message: 'Too many login requests. Please try again later.'
    }
});

/* ============================== RESIDENT LOGIN ============================== */

router.post(
    '/resident/login',
    requireTrustedOrigin,
    loginLimiter,
    requireCsrfToken,
    async (req, res) => {

        try {
            const { mobileNumber, mpin } = req.body;

            const result = await loginService.loginResident(
                req,
                mobileNumber,
                mpin
            );

            /* ============================== HANDLE SUCCESS ============================== */

            if (result.success) {
                setCsrfCookie(res, result.csrfToken);

                return res.status(200).json({
                    success: true,
                    message: 'You have successfully logged in.',
                    userId: result.userId,
                    roleId: result.roleId,
                    csrfToken: result.csrfToken
                });
            }

            /* ============================== ALREADY AUTHENTICATED ============================== */

            if (
                result.reason ===
                loginService.LOGIN_RESULTS.ALREADY_AUTHENTICATED
            ) {
                return res.status(409).json({
                    success: false,
                    message: 'You are already authenticated.'
                });
            }

            if (result.reason === loginService.LOGIN_RESULTS.MFA_IN_PROGRESS) {
                return res.status(409).json({ success: false, message: 'Complete or cancel the pending authenticator verification before starting another sign-in.' });
            }

            /* ============================== REGISTRATION IN PROGRESS ============================== */

            if (
                result.reason ===
                loginService.LOGIN_RESULTS.REGISTRATION_IN_PROGRESS
            ) {
                return res.status(409).json({
                    success: false,
                    message: 'Please complete or cancel your current registration before logging in.'
                });
            }

            /* ============================== ACCOUNT LOCKED ============================== */

            if (
                result.reason ===
                loginService.LOGIN_RESULTS.LOCKED
            ) {
                return res.status(423).json({
                    success: false,
                    message: 'Too many unsuccessful attempts. Please try again after the temporary lockout.'
                });
            }

            /* ============================== IDENTITY VERIFICATION NOT APPROVED ============================== */

            if (result.reason === loginService.LOGIN_RESULTS.IDENTITY_NOT_APPROVED) {
                return res.status(403).json({
                    success: false,
                    reason: result.reason,
                    guestAccessAvailable: true,
                    message: result.identityStatus === 'Rejected'
                        ? 'Your identity verification was not approved. You can continue using Guest features while you contact the EMRS Administrator.'
                        : 'Your account is awaiting Administrator identity verification. You can use Guest features, including Guest SOS, while your application is being reviewed.'
                });
            }

            /* ============================== INACTIVE ACCOUNT ============================== */

            if (
                result.reason ===
                loginService.LOGIN_RESULTS.INACTIVE
            ) {
                return res.status(403).json({
                    success: false,
                    message: 'This account is not currently available for login.'
                });
            }

            /* ============================== INVALID CREDENTIALS ============================== */

            return res.status(401).json({
                success: false,
                message: 'Mobile number or MPIN is incorrect.'
            });

        } catch (error) {
            console.error(
                'Resident login error:',
                error.message
            );

            return res.status(500).json({
                success: false,
                message: 'Unable to complete login. Please try again.'
            });
        }
    }
);

/* ============================== STAFF LOGIN ROUTES ============================== */

async function handleStaffLogin(req, res, roleId) {
    try {
        const { mobileNumber, password } = req.body;
        const result = await loginService.loginStaff(
            req,
            mobileNumber,
            password,
            roleId
        );

        if (result.success) {
            setCsrfCookie(res, result.csrfToken);

            if (result.mfaRequired) {
                return res.status(200).json({
                    success: true,
                    mfaRequired: true,
                    roleId: result.roleId,
                    csrfToken: result.csrfToken,
                    message: 'Password verified. Enter your authenticator-app code to finish signing in.'
                });
            }

            return res.status(200).json({
                success: true,
                message: 'You have successfully logged in.',
                userId: result.userId,
                roleId: result.roleId,
                csrfToken: result.csrfToken
            });
        }

        if (result.reason === loginService.LOGIN_RESULTS.ALREADY_AUTHENTICATED) {
            return res.status(409).json({
                success: false,
                message: 'You are already authenticated.'
            });
        }

        if (result.reason === loginService.LOGIN_RESULTS.MFA_IN_PROGRESS) {
            return res.status(409).json({ success: false, message: 'Complete or cancel the pending authenticator verification before starting another sign-in.' });
        }

        if (result.reason === loginService.LOGIN_RESULTS.REGISTRATION_IN_PROGRESS) {
            return res.status(409).json({
                success: false,
                message: 'Please complete or cancel your current registration before logging in.'
            });
        }

        if (result.reason === loginService.LOGIN_RESULTS.LOCKED) {
            return res.status(423).json({
                success: false,
                message: 'Too many unsuccessful attempts. Please try again later.'
            });
        }

        if (result.reason === loginService.LOGIN_RESULTS.INACTIVE) {
            return res.status(403).json({
                success: false,
                message: 'This account is not currently available for login.'
            });
        }
        if (result.reason === loginService.LOGIN_RESULTS.MFA_SETUP_REQUIRED) {
            return res.status(403).json({
                success: false,
                message: 'Authenticator MFA must be enrolled and confirmed before this account can sign in. Contact the authorized EMRS administrator.'
            });
        }

        return res.status(401).json({
            success: false,
            message: 'Mobile number or password is incorrect.'
        });
    } catch (error) {
        console.error('Staff login error:', error.message);
        return res.status(500).json({
            success: false,
            message: 'Unable to complete login. Please try again.'
        });
    }
}

/* ============================== PRIVILEGED STAFF MFA VERIFICATION ============================== */

const mfaVerificationLimiter = rateLimit({ windowMs: 5 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { success: false, message: 'Too many MFA verification attempts. Please wait before trying again.' } });

router.post('/staff/mfa/cancel', requireTrustedOrigin, requireCsrfToken, async (req, res) => {
    try {
        if (req.session && req.session.pendingMfa) await sessionService.destroySession(req);
        res.clearCookie('emrs.sid', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/' });
        clearCsrfCookie(res);
        return res.status(200).json({ success: true, message: 'Pending staff sign-in cancelled.' });
    } catch (error) {
        console.error('Staff MFA cancellation error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to cancel the pending sign-in.' });
    }
});

router.post('/staff/mfa/verify', requireTrustedOrigin, mfaVerificationLimiter, requireCsrfToken, async (req, res) => {
    try {
        const pending = req.session && req.session.pendingMfa;
        if (!pending || ![2, 3, 4, 5, 6].includes(Number(pending.roleId))) {
            return res.status(401).json({ success: false, message: 'There is no pending staff sign-in. Please sign in again.' });
        }
        if (Date.now() > Number(pending.expiresAt) || Number(pending.attempts) >= 5) {
            await sessionService.destroySession(req);
            res.clearCookie('emrs.sid', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/' });
            clearCsrfCookie(res);
            return res.status(401).json({ success: false, message: 'The MFA sign-in session expired. Please sign in again.' });
        }

        const verification = await mfaService.verifyMFA(pending.userId, req.body && req.body.code);
        if (!verification.success) {
            pending.attempts = Number(pending.attempts || 0) + 1;
            if (pending.attempts >= 5) {
                await sessionService.destroySession(req);
                res.clearCookie('emrs.sid', { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/' });
                clearCsrfCookie(res);
                return res.status(401).json({ success: false, message: 'Too many incorrect authenticator codes. Please sign in again.' });
            }
            await new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
            return res.status(401).json({ success: false, message: 'The authenticator code is incorrect or has already been used.', attemptsRemaining: 5 - pending.attempts });
        }

        const account = { user_id: Number(pending.userId), role_id: Number(pending.roleId) };
        const authenticated = await sessionService.createAuthenticatedSession(req, account, sessionService.STAFF_SESSION_POLICY);
        setCsrfCookie(res, authenticated.csrfToken);
        return res.status(200).json({ success: true, message: 'Staff sign-in completed.', roleId: authenticated.roleId, csrfToken: authenticated.csrfToken });
    } catch (error) {
        console.error('Staff MFA verification error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to complete authenticator verification.' });
    }
});

router.post(
    '/staff/login',
    requireTrustedOrigin,
    loginLimiter,
    requireCsrfToken,
    (req, res) => handleStaffLogin(req, res, null)
);

router.post(
    '/personnel/login',
    requireTrustedOrigin,
    loginLimiter,
    requireCsrfToken,
    (req, res) => handleStaffLogin(req, res, 2)
);

router.post(
    '/dispatcher/login',
    requireTrustedOrigin,
    loginLimiter,
    requireCsrfToken,
    (req, res) => handleStaffLogin(req, res, 3)
);

router.post(
    '/administrator/login',
    requireTrustedOrigin,
    loginLimiter,
    requireCsrfToken,
    (req, res) => handleStaffLogin(req, res, 4)
);

/* ============================== RESIDENT MPIN RESET RATE LIMIT ============================== */

const mpinResetLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many MPIN reset requests. Please try again later.' }
});

/* ============================== REQUEST RESIDENT MPIN RESET ============================== */

router.post('/resident/mpin-reset/request', requireTrustedOrigin, mpinResetLimiter, requireCsrfToken, async (req, res) => {
    try {
        const result = await mpinResetService.requestMpinReset(req.body.mobileNumber);
        if (result.reason) {
            return res.status(429).json({ success: false, message: 'A verification code cannot be sent right now. Please wait before trying again.', retryAfterSeconds: result.retryAfterSeconds });
        }
        if (!result.success) {
            return res.status(400).json({ success: false, message: 'Enter a valid Philippine mobile number.' });
        }
        return res.status(200).json({
            success: true,
            message: 'If an active resident account is linked to that number, a verification code has been sent.',
            verificationId: result.verificationId
        });
    } catch (error) {
        console.error('Resident MPIN reset request error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to request an MPIN reset code.' });
    }
});

/* ============================== COMPLETE RESIDENT MPIN RESET ============================== */

router.post('/resident/mpin-reset/complete', requireTrustedOrigin, mpinResetLimiter, requireCsrfToken, async (req, res) => {
    try {
        const result = await mpinResetService.completeMpinReset(
            req.body.mobileNumber,
            req.body.verificationId,
            req.body.otp,
            req.body.newMpin
        );
        if (!result.success) {
            const messages = {
                invalid_input: 'Check the mobile number, six-digit code, and four-digit MPIN.',
                weak_mpin: 'Choose a less predictable four-digit MPIN.',
                verification_expired: 'The verification code has expired or was already used. Request a new code.',
                account_unavailable: 'The resident account is not currently available for MPIN reset.',
                INVALID_OTP_FORMAT: 'Enter the six-digit verification code.',
                INCORRECT_OTP: 'The verification code is incorrect.',
                OTP_EXPIRED: 'The verification code has expired. Request a new code.',
                MAX_ATTEMPTS_REACHED: 'Too many incorrect codes. Request a new code later.',
                OTP_INVALIDATED: 'The verification code is no longer valid. Request a new code.',
                VERIFICATION_NOT_FOUND: 'The verification code was not found. Request a new code.'
            };
            return res.status(400).json({ success: false, message: messages[result.reason] || 'Unable to reset the MPIN.' });
        }
        return res.status(200).json({ success: true, message: 'Your MPIN has been reset. You can now sign in.' });
    } catch (error) {
        console.error('Resident MPIN reset completion error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to reset the MPIN.' });
    }
});

/* ============================== CHANGE STAFF PASSWORD ============================== */

router.post('/password/change', requireTrustedOrigin, requireCsrfToken, requireAuthentication(), recordMeaningfulActivity(), requireRole(ROLE_IDS.PERSONNEL, ROLE_IDS.DISPATCHER, ROLE_IDS.ADMINISTRATOR, ROLE_IDS.RESPONDER, ROLE_IDS.OFFICIAL_PUBLISHER), async (req, res) => {
    try {
        const result = await passwordService.changePassword(
            req.session.userId,
            req.body.currentPassword,
            req.body.newPassword
        );
        if (!result.success) {
            const messages = {
                invalid_password: 'The new password must be 12 to 128 characters and include letters and numbers.',
                incorrect_current_password: 'Your current password is incorrect.',
                same_password: 'Choose a new password different from your current password.',
                not_found: 'Staff account not found.'
            };
            return res.status(result.reason === 'not_found' ? 404 : 400).json({ success: false, message: messages[result.reason] || 'Unable to change password.' });
        }
        return res.status(200).json({ success: true, message: 'Your password has been changed.' });
    } catch (error) {
        console.error('Staff password change error:', error.message);
        return res.status(500).json({ success: false, message: 'Unable to change your password.' });
    }
});

/* ============================== EXPORT ROUTER ============================== */

module.exports = router;
