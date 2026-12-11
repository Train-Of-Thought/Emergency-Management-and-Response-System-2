/* ============================== IMPORT DEPENDENCIES ============================== */

const csrfService = require('../services/csrfService');

/* ============================== CSRF COOKIE CONFIGURATION ============================== */

const CSRF_COOKIE_NAME = 'emrs.csrf';

const CSRF_COOKIE_OPTIONS = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    path: '/'
};

/* ============================== READ CSRF COOKIE ============================== */

function getCsrfCookie(req) {
    const cookieHeader = req.headers.cookie;

    if (typeof cookieHeader !== 'string') {
        return null;
    }

    const cookies = cookieHeader.split(';');

    for (const cookie of cookies) {
        const separatorIndex = cookie.indexOf('=');

        if (separatorIndex === -1) {
            continue;
        }

        const name = cookie.slice(0, separatorIndex).trim();
        const value = cookie.slice(separatorIndex + 1).trim();

        if (name === CSRF_COOKIE_NAME) {
            try {
                return decodeURIComponent(value);
            } catch (error) {
                return null;
            }
        }
    }

    return null;
}

/* ============================== CSRF COOKIE HELPERS ============================== */

function setCsrfCookie(res, token) {
    res.cookie(CSRF_COOKIE_NAME, token, CSRF_COOKIE_OPTIONS);
}

function clearCsrfCookie(res) {
    res.clearCookie(CSRF_COOKIE_NAME, {
        ...CSRF_COOKIE_OPTIONS,
        maxAge: undefined
    });
}

/* ============================== PROVIDE CSRF TOKEN ============================== */

async function provideCsrfToken(req, res) {
    try {
        if (!req.session) {
            return res.status(500).json({
                success: false,
                message: 'Session middleware is unavailable.'
            });
        }

        /* ============================== REUSE EXISTING TOKEN ============================== */

        const existingToken = getCsrfCookie(req);

        if (
            existingToken &&
            csrfService.validateCsrfToken(
                existingToken,
                req.session.csrfTokenHash
            )
        ) {
            return res.status(200).json({
                success: true,
                csrfToken: existingToken
            });
        }

        /* ============================== PRESERVE AUTHENTICATED CSRF STATE ============================== */

        // An authenticated session receives its fresh CSRF token during login.
        // Do not turn a later token request into a way to replace that token.
        if (req.session.isAuthenticated === true) {
            return res.status(409).json({
                success: false,
                message: 'The authenticated security token is unavailable. Please sign in again.'
            });
        }

        /* ============================== GENERATE NEW TOKEN ============================== */

        const csrfToken = csrfService.generateCsrfToken();

        req.session.csrfTokenHash =
            csrfService.hashCsrfToken(csrfToken);

        /* ============================== SAVE SESSION ============================== */

        await new Promise((resolve, reject) => {
            req.session.save((error) => {
                if (error) {
                    return reject(error);
                }

                resolve();
            });
        });

        /* ============================== SET CSRF COOKIE ============================== */

        setCsrfCookie(res, csrfToken);

        /* ============================== RETURN TOKEN ============================== */

        return res.status(200).json({
            success: true,
            csrfToken
        });

    } catch (error) {
        console.error(
            'CSRF token generation failed:',
            error.message
        );

        return res.status(500).json({
            success: false,
            message: 'Unable to initialize security verification.'
        });
    }
}
/* ============================== REQUIRE CSRF TOKEN ============================== */

function requireCsrfToken(req, res, next) {
    try {
        if (!req.session) {
            return res.status(500).json({
                success: false,
                message: 'Session middleware is unavailable.'
            });
        }

        const submittedToken = req.get('X-CSRF-Token');

        const isValid = csrfService.validateCsrfToken(
            submittedToken,
            req.session.csrfTokenHash
        );

        if (!isValid) {
            return res.status(403).json({
                success: false,
                message: 'CSRF token validation failed.'
            });
        }

        return next();

    } catch (error) {
        console.error(
            'CSRF validation failed:',
            error.message
        );

        return res.status(500).json({
            success: false,
            message: 'Unable to verify request security.'
        });
    }
}

/* ============================== TRUSTED ORIGIN VALIDATION ============================== */


function requireTrustedOrigin(req, res, next) {
    const trustedOrigin = process.env.FRONTEND_ORIGIN;
    const requestOrigin = req.get('Origin');
    const requestReferer = req.get('Referer');

    if (!trustedOrigin) {
        console.error('FRONTEND_ORIGIN is missing.');

        return res.status(500).json({
            success: false,
            message: 'Request origin configuration is unavailable.'
        });
    }

    let verifiedOrigin = null;

    /* ============================== VERIFY ORIGIN HEADER ============================== */

    if (requestOrigin) {
        verifiedOrigin = requestOrigin;
    }

    /* ============================== GET REQUEST REFERER FALLBACK ============================== */

    else if (req.method === 'GET' && requestReferer) {
        try {
            verifiedOrigin = new URL(requestReferer).origin;
        } catch (error) {
            verifiedOrigin = null;
        }
    }

    /* ============================== ENFORCE TRUSTED ORIGIN ============================== */

    if (!verifiedOrigin || verifiedOrigin !== trustedOrigin) {
        return res.status(403).json({
            success: false,
            message: 'Request origin is not authorized.'
        });
    }

    return next();
}


/* ============================== EXPORT MIDDLEWARE ============================== */

module.exports = {
    provideCsrfToken,
    requireCsrfToken,
    requireTrustedOrigin,
    setCsrfCookie,
    clearCsrfCookie
};