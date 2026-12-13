
/* ============================== IMPORT DEPENDENCIES ============================== */

const pool = require('../config/db');

const {
    hashCredential
} = require('./authService');

const {
    requestOTP
} = require('./otpWorkflowService');

const {
    verifyOTP
} = require('./otpService');

const {
    normalizeMobileNumber
} = require('../util/mobileNumber');

const sessionService = require('./sessionService');

const {
    storeIdentityDocument,
    removeIdentityDocument
} = require('../middleware/uploadMiddleware');

/* ============================== REGISTRATION CONFIGURATION ============================== */

const RESIDENT_ROLE_ID = 1;

const REGISTRATION_STAGES = Object.freeze({
    ACCOUNT_DETAILS: 'account_details',
    MOBILE_VERIFICATION: 'mobile_verification',
    IDENTITY_SUBMISSION: 'identity_submission'
});

/* ============================== REGISTRATION ERROR ============================== */

function registrationError(message, statusCode = 400, reason = 'REGISTRATION_ERROR') {
    const error = new Error(message);

    error.statusCode = statusCode;
    error.reason = reason;

    return error;
}

/* ============================== SESSION SAVE ============================== */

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

/* ============================== GET BARANGAYS ============================== */

async function getBarangays() {
    const result = await pool.query(
        `SELECT barangay_id, barangay_name
         FROM public.barangays
         ORDER BY barangay_name ASC`
    );

    return result.rows;
}

/* ============================== START REGISTRATION ============================== */

async function startRegistration(req) {
    if (!req.session) {
        throw registrationError(
            'Session middleware is unavailable.',
            500,
            'SESSION_UNAVAILABLE'
        );
    }

    if (
        req.session.isAuthenticated === true ||
        req.session.userId !== undefined ||
        req.session.roleId !== undefined
    ) {
        throw registrationError(
            'An authenticated session cannot start registration.',
            409,
            'AUTHENTICATED_SESSION'
        );
    }

    const result =
        await sessionService.createRegistrationSession(req);

    if (!result || result.success !== true) {
        throw registrationError(
            'Unable to start registration.',
            500,
            'REGISTRATION_SESSION_FAILED'
        );
    }

    /* ============================== SAFE REGISTRATION DETAILS ============================== */

const registration = req.session.registration;

const savedDetails =
    registration.stage === REGISTRATION_STAGES.ACCOUNT_DETAILS &&
    registration.accountDetails
        ? {
            firstName: registration.accountDetails.firstName,
            middleName: registration.accountDetails.middleName || '',
            surname: registration.accountDetails.surname,
            completeAddress: registration.accountDetails.completeAddress,
            mobileNumber: registration.accountDetails.mobileNumber,
            barangayId: registration.accountDetails.barangayId
        }
        : null;

return {
    success: true,
    reused: result.reused === true,
    stage: registration.stage,
    accountDetails: savedDetails
};
}

/* ============================== VALIDATE ACCOUNT DETAILS ============================== */

async function validateAccountDetails(details) {
    if (!details || typeof details !== 'object') {
        throw registrationError(
            'Registration information is required.'
        );
    }

    const firstName =
        typeof details.firstName === 'string'
            ? details.firstName.trim()
            : '';

    const middleName =
        typeof details.middleName === 'string'
            ? details.middleName.trim()
            : '';

    const surname =
        typeof details.surname === 'string'
            ? details.surname.trim()
            : '';

    const completeAddress =
        typeof details.completeAddress === 'string'
            ? details.completeAddress.trim()
            : '';

    const mobileNumber =
        normalizeMobileNumber(details.mobileNumber);

    const barangayId = Number(details.barangayId);

    const mpin =
        typeof details.mpin === 'string'
            ? details.mpin
            : '';

    if (!firstName || firstName.length > 80) {
        throw registrationError(
            'First name is required and must not exceed 80 characters.'
        );
    }

    if (middleName.length > 80) {
        throw registrationError(
            'Middle name must not exceed 80 characters.'
        );
    }

    if (!surname || surname.length > 80) {
        throw registrationError(
            'Surname is required and must not exceed 80 characters.'
        );
    }

    if (!completeAddress || completeAddress.length > 255) {
        throw registrationError(
            'Complete address is required and must not exceed 255 characters.'
        );
    }

    if (!mobileNumber) {
        throw registrationError(
            'A valid Philippine mobile number is required.'
        );
    }

    if (!Number.isSafeInteger(barangayId) || barangayId <= 0) {
        throw registrationError(
            'Please select a valid barangay.'
        );
    }

        /* ============================== OPTIONAL MPIN VALIDATION ============================== */

    if (mpin && !/^\d{4}$/.test(mpin)) {
        throw registrationError(
            'Your MPIN must contain exactly four digits.'
        );
    }

    const barangayResult = await pool.query(
        `SELECT barangay_id
         FROM public.barangays
         WHERE barangay_id = $1`,
        [barangayId]
    );

    if (barangayResult.rowCount !== 1) {
        throw registrationError(
            'The selected barangay does not exist.'
        );
    }

    return {
        firstName,
        middleName: middleName || null,
        surname,
        completeAddress,
        mobileNumber,
        barangayId,
        mpin
    };
}

/* ============================== SAVE ACCOUNT DETAILS ============================== */

async function saveAccountDetails(req, details) {
    const registration = req.session?.registration;

    if (!registration) {
        throw registrationError(
            'A valid registration session is required.',
            401,
            'REGISTRATION_SESSION_REQUIRED'
        );
    }

    if (
        registration.stage !== REGISTRATION_STAGES.ACCOUNT_DETAILS
    ) {
        throw registrationError(
            'Account details can no longer be changed at this stage.',
            409,
            'INVALID_REGISTRATION_STAGE'
        );
    }

    const validatedDetails =
        await validateAccountDetails(details);

    // Hash the MPIN before placing it in the server-side session.
    // Never store the raw MPIN in the session or database.

/* ============================== PRESERVE OR UPDATE MPIN ============================== */

// Keep the existing MPIN hash when the user is only editing personal details.
// Never return the hash to the browser.

let mpinHash = registration.accountDetails?.mpinHash || null;

if (validatedDetails.mpin) {
    mpinHash = await hashCredential(validatedDetails.mpin);
}

if (!mpinHash) {
    throw registrationError(
        'Please create a four-digit MPIN.',
        400,
        'MPIN_REQUIRED'
    );
}
    registration.accountDetails = {
        firstName: validatedDetails.firstName,
        middleName: validatedDetails.middleName,
        surname: validatedDetails.surname,
        completeAddress: validatedDetails.completeAddress,
        mobileNumber: validatedDetails.mobileNumber,
        barangayId: validatedDetails.barangayId,
        mpinHash
    };

    registration.stage =
        REGISTRATION_STAGES.MOBILE_VERIFICATION;

    await saveSession(req);

    return {
        success: true,
        message: 'Account details saved.',
        stage: registration.stage
    };
}

/* ============================== RETURN TO ACCOUNT DETAILS ============================== */

/* ============================== RETURN TO ACCOUNT DETAILS ============================== */

async function returnToAccountDetails(req) {
    const registration = req.session?.registration;

    if (!registration) {
        throw registrationError(
            'A valid registration session is required.',
            401,
            'REGISTRATION_SESSION_REQUIRED'
        );
    }

    if (
        registration.stage !== REGISTRATION_STAGES.MOBILE_VERIFICATION ||
        registration.mobileVerified === true
    ) {
        throw registrationError(
            'Account details can no longer be edited at this stage.',
            409,
            'INVALID_REGISTRATION_STAGE'
        );
    }

    if (!registration.accountDetails) {
        throw registrationError(
            'Your saved account details could not be found.',
            409,
            'ACCOUNT_DETAILS_NOT_FOUND'
        );
    }

    /* ============================== CHECK AND INVALIDATE OTP ============================== */

    if (registration.verificationId) {
        const client = await pool.connect();
        let transactionStarted = false;

        try {
            await client.query('BEGIN');
            transactionStarted = true;

            const otpResult = await client.query(
                `SELECT
                    verification_id,
                    verified_at,
                    invalidated_at
                 FROM public.mobile_verification_codes
                 WHERE verification_id = $1
                   AND mobile_number = $2
                 FOR UPDATE`,
                [
                    registration.verificationId,
                    registration.accountDetails.mobileNumber
                ]
            );

            if (otpResult.rowCount !== 1) {
                throw registrationError(
                    'The verification record could not be found. Please refresh your registration.',
                    409,
                    'OTP_RECORD_NOT_FOUND'
                );
            }

            const otpRecord = otpResult.rows[0];

            if (otpRecord.verified_at !== null) {
                throw registrationError(
                    'Your mobile number has already been verified. You cannot return to account details.',
                    409,
                    'OTP_ALREADY_VERIFIED'
                );
            }

            if (otpRecord.invalidated_at === null) {
                const invalidationResult = await client.query(
                    `UPDATE public.mobile_verification_codes
                     SET invalidated_at = statement_timestamp()
                     WHERE verification_id = $1
                       AND verified_at IS NULL
                       AND invalidated_at IS NULL`,
                    [registration.verificationId]
                );

                if (invalidationResult.rowCount !== 1) {
                    throw registrationError(
                        'Unable to invalidate the previous verification code.',
                        409,
                        'OTP_INVALIDATION_FAILED'
                    );
                }
            }

            await client.query('COMMIT');
            transactionStarted = false;

        } catch (error) {
            if (transactionStarted) {
                try {
                    await client.query('ROLLBACK');
                } catch (rollbackError) {
                    console.error(
                        'OTP invalidation rollback failed:',
                        rollbackError.message
                    );
                }
            }

            throw error;

        } finally {
            client.release();
        }
    }

    /* ============================== RESTORE ACCOUNT DETAILS STAGE ============================== */

    registration.verificationId = null;
    registration.mobileVerified = false;
    registration.stage = REGISTRATION_STAGES.ACCOUNT_DETAILS;

    await saveSession(req);

    return {
        success: true,
        message: 'You can now edit your account details.',
        stage: registration.stage
    };
}


/* ============================== REQUEST MOBILE OTP ============================== */

async function requestRegistrationOTP(req) {
    const registration = req.session?.registration;

    if (
        !registration ||
        registration.stage !== REGISTRATION_STAGES.MOBILE_VERIFICATION ||
        !registration.accountDetails
    ) {
        throw registrationError(
            'Please complete your account details first.',
            409,
            'INVALID_REGISTRATION_STAGE'
        );
    }

    const mobileNumber =
        registration.accountDetails.mobileNumber;

    const result = await requestOTP(mobileNumber);

    if (!result.success) {
        return {
            success: false,
            reason: result.reason,
            retryAfterSeconds: result.retryAfterSeconds
        };
    }

    registration.verificationId =
        result.verificationId;

    registration.mobileVerified = false;

    await saveSession(req);

    return {
        success: true,
        message: 'A verification code has been sent.',
        expiresAt: result.expiresAt
    };
}

/* ============================== VERIFY MOBILE OTP ============================== */

async function verifyRegistrationOTP(req, enteredOTP) {
    const registration = req.session?.registration;

    if (
        !registration ||
        registration.stage !== REGISTRATION_STAGES.MOBILE_VERIFICATION ||
        !registration.accountDetails ||
        !registration.verificationId
    ) {
        throw registrationError(
            'Please request a verification code first.',
            409,
            'OTP_NOT_REQUESTED'
        );
    }

    if (
        typeof enteredOTP !== 'string' ||
        !/^\d{6}$/.test(enteredOTP)
    ) {
        throw registrationError(
            'The verification code must contain six digits.'
        );
    }

    const result = await verifyOTP(
        registration.accountDetails.mobileNumber,
        registration.verificationId,
        enteredOTP
    );

    if (!result.success) {
        return {
            success: false,
            reason: result.reason
        };
    }

    registration.mobileVerified = true;

    registration.stage =
        REGISTRATION_STAGES.IDENTITY_SUBMISSION;

    await saveSession(req);

    return {
        success: true,
        message: 'Mobile number successfully verified.',
        stage: registration.stage
    };
}

/* ============================== COMPLETE REGISTRATION ============================== */

async function completeRegistration(req, file, idType) {
    const registration = req.session?.registration;

    if (
        !registration ||
        registration.stage !== REGISTRATION_STAGES.IDENTITY_SUBMISSION ||
        !registration.accountDetails ||
        registration.mobileVerified !== true ||
        !registration.verificationId
    ) {
        throw registrationError(
            'Complete mobile verification before submitting your identity document.',
            409,
            'REGISTRATION_NOT_READY'
        );
    }

    if (
        typeof idType !== 'string' ||
        !idType.trim() ||
        idType.trim().length > 50
    ) {
        throw registrationError(
            'A valid identity document type is required.'
        );
    }

    if (!file) {
        throw registrationError(
            'Please upload your identity document.'
        );
    }

    const account = registration.accountDetails;

    let documentPath = null;
    let client;

    try {
        /* ============================== STORE PRIVATE DOCUMENT ============================== */

        documentPath = await storeIdentityDocument(file);

        /* ============================== BEGIN DATABASE TRANSACTION ============================== */

        client = await pool.connect();

        await client.query('BEGIN');

        /* ============================== LOCK AND VALIDATE VERIFIED OTP ============================== */

        const otpResult = await client.query(
            `SELECT verification_id
             FROM public.mobile_verification_codes
             WHERE verification_id = $1
               AND mobile_number = $2
               AND verified_at IS NOT NULL
               AND invalidated_at IS NULL
               AND consumed_at IS NULL
               AND expires_at > statement_timestamp()
             FOR UPDATE`,
            [
                registration.verificationId,
                account.mobileNumber
            ]
        );

        if (otpResult.rowCount !== 1) {
            throw registrationError(
                'Your mobile verification has expired or is no longer valid. Please verify your number again.',
                409,
                'OTP_NO_LONGER_VALID'
            );
        }

        /* ============================== CREATE RESIDENT ACCOUNT ============================== */

        const userResult = await client.query(
            `INSERT INTO public.users (
                role_id,
                mobile_number,
                mpin_hash,
                password_hash,
                mobile_verified,
                account_status
             )
             VALUES ($1, $2, $3, NULL, TRUE, 'Active')
             RETURNING user_id`,
            [
                RESIDENT_ROLE_ID,
                account.mobileNumber,
                account.mpinHash
            ]
        );

        const userId = userResult.rows[0].user_id;

        /* ============================== CREATE RESIDENT PROFILE ============================== */

        await client.query(
            `INSERT INTO public.resident_profiles (
                user_id,
                barangay_id,
                first_name,
                middle_name,
                surname,
                complete_address
             )
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
                userId,
                account.barangayId,
                account.firstName,
                account.middleName,
                account.surname,
                account.completeAddress
            ]
        );

        /* ============================== CREATE IDENTITY VERIFICATION ============================== */

        await client.query(
            `INSERT INTO public.identity_verifications (
                user_id,
                id_type,
                id_document_path,
                verification_status
             )
             VALUES ($1, $2, $3, 'Pending')`,
            [
                userId,
                idType.trim(),
                documentPath
            ]
        );

        /* ============================== CONSUME VERIFIED OTP ============================== */

        const consumeResult = await client.query(
            `UPDATE public.mobile_verification_codes
             SET consumed_at = statement_timestamp()
             WHERE verification_id = $1
               AND mobile_number = $2
               AND verified_at IS NOT NULL
               AND invalidated_at IS NULL
               AND consumed_at IS NULL
               AND expires_at > statement_timestamp()`,
            [
                registration.verificationId,
                account.mobileNumber
            ]
        );

        if (consumeResult.rowCount !== 1) {
            throw registrationError(
                'Unable to complete mobile verification.',
                409,
                'OTP_CONSUMPTION_FAILED'
            );
        }

        /* ============================== COMMIT REGISTRATION ============================== */

        await client.query('COMMIT');

        /* ============================== DESTROY TEMPORARY SESSION ============================== */

        try {
            await sessionService.destroyRegistrationSession(req);
        } catch (sessionError) {
            console.error(
                'Registration completed, but temporary session cleanup failed:',
                sessionError.message
            );
        }

        return {
            success: true,
            message: 'Your EMRS resident account has been created successfully.',
            userId,
            identityVerificationStatus: 'Pending'
        };

    } catch (error) {
        /* ============================== ROLLBACK DATABASE CHANGES ============================== */

        if (client) {
            try {
                await client.query('ROLLBACK');
            } catch (rollbackError) {
                console.error(
                    'Registration rollback failed:',
                    rollbackError.message
                );
            }
        }

        /* ============================== REMOVE UNUSED DOCUMENT ============================== */

        if (documentPath) {
            try {
                await removeIdentityDocument(documentPath);
            } catch (cleanupError) {
                console.error(
                    'Unable to remove unused identity document:',
                    cleanupError.message
                );
            }
        }

        if (error.code === '23505') {
            throw registrationError(
                'An account using this mobile number already exists.',
                409,
                'MOBILE_NUMBER_ALREADY_REGISTERED'
            );
        }

        throw error;

    } finally {
        if (client) {
            client.release();
        }
    }
}

/* ============================== GET REGISTRATION STATUS ============================== */

function getRegistrationStatus(req) {
    const registration = req.session?.registration;

    if (!registration) {
        throw registrationError(
            'A valid registration session is required.',
            401,
            'REGISTRATION_SESSION_REQUIRED'
        );
    }

    return {
        success: true,
        stage: registration.stage,
        mobileVerified: registration.mobileVerified === true
    };
}

/* ============================== CANCEL REGISTRATION ============================== */

async function cancelRegistration(req) {
    if (
        req.session?.isAuthenticated === true ||
        req.session?.userId !== undefined ||
        req.session?.roleId !== undefined
    ) {
        throw registrationError(
            'An authenticated session cannot be cancelled through registration.',
            409,
            'AUTHENTICATED_SESSION'
        );
    }

    const result =
        await sessionService.destroyRegistrationSession(req);

    return {
        success: result?.success !== false,
        message: 'Registration session cancelled.'
    };
}

/* ============================== STAFF REGISTRATION REQUEST ============================== */

async function submitStaffRegistrationRequest(input) {
    const roleId = Number(input?.roleId);
    const fullName = typeof input?.fullName === 'string' ? input.fullName.trim() : '';
    const mobileNumber = normalizeMobileNumber(input?.mobileNumber);
    const staffType = typeof input?.staffType === 'string' ? input.staffType.trim() : '';
    const shift = typeof input?.shift === 'string' ? input.shift.trim() : '';
    const details = typeof input?.details === 'string' ? input.details.trim() : '';

    if (![2, 3, 5].includes(roleId) || !fullName || fullName.length > 160 ||
        !mobileNumber || !staffType || staffType.length > 50 ||
        shift.length > 50 || details.length > 500) {
        throw registrationError('Please provide a valid role, full name, mobile number, and staff type.');
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [mobileNumber]);
        const existingAccount = await client.query(
            'SELECT user_id FROM public.users WHERE mobile_number = $1',
            [mobileNumber]
        );
        if (existingAccount.rowCount) {
            await client.query('ROLLBACK');
            throw registrationError('This mobile number is already linked to an EMRS account.', 409, 'MOBILE_NUMBER_ALREADY_REGISTERED');
        }
        const existingRequest = await client.query(
            `SELECT request_id FROM public.registration_requests
             WHERE mobile_number = $1 AND request_status = 'Pending'`,
            [mobileNumber]
        );
        if (existingRequest.rowCount) {
            await client.query('ROLLBACK');
            throw registrationError('A pending staff access request already exists for this mobile number.', 409, 'REQUEST_ALREADY_PENDING');
        }
        const request = await client.query(
            `INSERT INTO public.registration_requests
                (requested_role_id, request_type, full_name, mobile_number, details, request_status)
             VALUES ($1, 'Staff Access Request', $2, $3, $4, 'Pending')
             RETURNING request_id, request_status, submitted_at`,
            [roleId, fullName, mobileNumber, `Staff type: ${staffType}; Shift: ${shift || 'Not specified'}; Notes: ${details || 'None'}`]
        );
        await client.query('COMMIT');
        return { success: true, request: request.rows[0] };
    } catch (error) {
        try { await client.query('ROLLBACK'); } catch (_) {}
        throw error;
    } finally {
        client.release();
    }
}


/* ============================== EXPORT FUNCTIONS ============================== */

module.exports = {
    REGISTRATION_STAGES,
    getBarangays,
    startRegistration,
    saveAccountDetails,
    returnToAccountDetails,
    requestRegistrationOTP,
    verifyRegistrationOTP,
    completeRegistration,
    getRegistrationStatus,
    cancelRegistration,
    submitStaffRegistrationRequest
};
