
/* ============================== DISPATCHER MFA RECOVERY ============================== */
/* Authorized local recovery only. Never share the QR code or authenticator secret. */

require('dotenv').config();

const fs = require('fs');
const path = require('path');
const readline = require('readline');

const pool = require('./config/db');
const qrcode = require('qrcode');

const {
    generateSecret,
    generateURI,
    verifySync
} = require('otplib');

const { encrypt } = require('./util/encryption');

/* ============================== RECOVERY CONFIGURATION ============================== */

const DISPATCHER_USER_ID = 14;
const DISPATCHER_ROLE_ID = 3;

const MFA_ISSUER = 'Emergency Management and Response System';
const MFA_PERIOD_SECONDS = 30;
const MFA_DIGITS = 6;
const MFA_ALGORITHM = 'sha1';

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

const ask = question =>
    new Promise(resolve => rl.question(question, resolve));

let enrollmentImagePath = null;

/* ============================== VERIFY AUTHENTICATOR CODE ============================== */

function verifyRecoveryCode(secret, code) {
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
        return null;
    }

    const result = verifySync({
        secret,
        token: code,
        strategy: 'totp',
        algorithm: MFA_ALGORITHM,
        digits: MFA_DIGITS,
        period: MFA_PERIOD_SECONDS,
        epochTolerance: [MFA_PERIOD_SECONDS, 0]
    });

    if (!result.valid || !Number.isSafeInteger(result.timeStep)) {
        return null;
    }

    return result.timeStep;
}

/* ============================== GENERATE NEW ENROLLMENT ============================== */

async function main() {
    console.log('\nEMRS DISPATCHER MFA RECOVERY');
    console.log('Target Dispatcher ID:', DISPATCHER_USER_ID);

    const accountResult = await pool.query(
        `SELECT user_id, role_id, account_status, mobile_number
         FROM public.users
         WHERE user_id = $1 AND role_id = $2`,
        [DISPATCHER_USER_ID, DISPATCHER_ROLE_ID]
    );

    if (
        accountResult.rowCount !== 1 ||
        accountResult.rows[0].account_status !== 'Active'
    ) {
        throw new Error(
            'The target is not the expected active Dispatcher account.'
        );
    }

    const account = accountResult.rows[0];

    const existingResult = await pool.query(
        `SELECT is_enabled, confirmed_at
         FROM public.user_mfa
         WHERE user_id = $1`,
        [DISPATCHER_USER_ID]
    );

    if (
        existingResult.rowCount !== 1 ||
        !existingResult.rows[0].is_enabled ||
        existingResult.rows[0].confirmed_at === null
    ) {
        throw new Error(
            'The existing Dispatcher MFA enrollment is not in the expected state.'
        );
    }

    const secret = generateSecret();

    const uri = generateURI({
        strategy: 'totp',
        issuer: MFA_ISSUER,
        label: `EMRS ${account.mobile_number}`,
        secret,
        algorithm: MFA_ALGORITHM,
        digits: MFA_DIGITS,
        period: MFA_PERIOD_SECONDS
    });

    const qrCodeDataURL = await qrcode.toDataURL(uri);

    const imageDirectory = path.join(
        __dirname,
        'storage',
        'mfa-enrollment'
    );

    fs.mkdirSync(imageDirectory, { recursive: true });

    enrollmentImagePath = path.join(
        imageDirectory,
        'dispatcher-recovery.png'
    );

    fs.writeFileSync(
        enrollmentImagePath,
        Buffer.from(qrCodeDataURL.split(',')[1], 'base64')
    );

    console.log('\nA temporary QR code has been generated.');
    console.log('QR image:', enrollmentImagePath);
    console.log('\nOpen this image and scan it with your authenticator app.');
    console.log('Do not share the image or scan it into another account.');

    const code = (
        await ask('\nEnter the fresh six-digit code from your new EMRS entry: ')
    ).trim();

    const timeStep = verifyRecoveryCode(secret, code);

    if (timeStep === null) {
        throw new Error(
            'The new authenticator code is invalid. Existing MFA remains unchanged.'
        );
    }

    /* ============================== CONFIRM AND REPLACE ENROLLMENT ============================== */

    const client = await pool.connect();

    let transactionStarted = false;

    try {
        await client.query('BEGIN');
        transactionStarted = true;

        const lockedAccount = await client.query(
            `SELECT user_id
             FROM public.users
             WHERE user_id = $1
               AND role_id = $2
               AND account_status = 'Active'
             FOR UPDATE`,
            [DISPATCHER_USER_ID, DISPATCHER_ROLE_ID]
        );

        if (lockedAccount.rowCount !== 1) {
            throw new Error('Dispatcher account validation failed.');
        }

        const lockedMFA = await client.query(
            `SELECT is_enabled, confirmed_at
             FROM public.user_mfa
             WHERE user_id = $1
             FOR UPDATE`,
            [DISPATCHER_USER_ID]
        );

        if (
            lockedMFA.rowCount !== 1 ||
            !lockedMFA.rows[0].is_enabled ||
            lockedMFA.rows[0].confirmed_at === null
        ) {
            throw new Error('Existing MFA state changed. Recovery cancelled.');
        }

        const updateResult = await client.query(
            `UPDATE public.user_mfa
             SET mfa_secret_encrypted = $2,
                 is_enabled = TRUE,
                 confirmed_at = CURRENT_TIMESTAMP,
                 created_at = CURRENT_TIMESTAMP,
                 last_used_step = $3
             WHERE user_id = $1`,
            [
                DISPATCHER_USER_ID,
                encrypt(secret),
                timeStep
            ]
        );

        if (updateResult.rowCount !== 1) {
            throw new Error('Unable to save the replacement MFA enrollment.');
        }

        await client.query('COMMIT');
        transactionStarted = false;

        console.log('\nSUCCESS: Dispatcher MFA has been re-enrolled.');
        console.log('The new authenticator entry is now active.');
        console.log('Your Dispatcher password has not been changed.');

    } catch (error) {
        if (transactionStarted) {
            await client.query('ROLLBACK');
        }

        throw error;

    } finally {
        client.release();
    }
}

/* ============================== CLEANUP ============================== */

main()
    .catch(error => {
        console.error('\nMFA recovery failed:', error.message);
    })
    .finally(async () => {
        if (enrollmentImagePath) {
            fs.rmSync(enrollmentImagePath, { force: true });
        }

        rl.close();
        await pool.end();
    });
