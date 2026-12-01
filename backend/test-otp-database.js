
/* ============================== OTP DATABASE INTEGRATION TESTS ============================== */

require('dotenv').config();

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const pool = require('./config/db');

const {
    createOTP,
    verifyOTP,
    hashOTP,
    compareOTP
} = require('./services/otpService');

/* ============================== TEST CONFIGURATION ============================== */

const testVerificationIds = new Set();

/* ============================== GENERATE UNIQUE TEST MOBILE NUMBER ============================== */

async function createUniqueTestMobileNumber() {
    for (let attempt = 0; attempt < 10; attempt++) {
        const mobileNumber =
            `+639${crypto.randomInt(100000000, 1000000000)}`;

        const result = await pool.query(
            `SELECT
                EXISTS (
                    SELECT 1
                    FROM public.mobile_verification_codes
                    WHERE mobile_number = $1
                )
                OR
                EXISTS (
                    SELECT 1
                    FROM public.users
                    WHERE mobile_number = $1
                ) AS already_used`,
            [mobileNumber]
        );

        if (!result.rows[0].already_used) {
            return mobileNumber;
        }
    }

    throw new Error('Could not generate a unique test mobile number.');
}

/* ============================== TRACK TEST RECORDS ============================== */

function trackVerificationRecord(verificationId) {
    testVerificationIds.add(Number(verificationId));
}

/* ============================== INSERT SEEDED TEST RECORDS ============================== */

async function insertSeedRecords(mobileNumber, agesInMinutes) {
    const result = await pool.query(
        `INSERT INTO public.mobile_verification_codes (
            mobile_number,
            otp_hash,
            expires_at,
            created_at
         )
         SELECT
            $1,
            $2,
            statement_timestamp() + INTERVAL '5 minutes',
            statement_timestamp() -
                (seeded.age_minutes * INTERVAL '1 minute')
         FROM unnest($3::INTEGER[]) AS seeded(age_minutes)
         RETURNING verification_id`,
        [
            mobileNumber,
            hashOTP('123456'),
            agesInMinutes
        ]
    );

    for (const record of result.rows) {
        trackVerificationRecord(record.verification_id);
    }

    return result.rows;
}

/* ============================== CLEANUP TEST RECORDS ============================== */

async function cleanupTestRecords() {
    if (testVerificationIds.size === 0) {
        return;
    }

    await pool.query(
        `DELETE FROM public.mobile_verification_codes
         WHERE verification_id = ANY($1::INTEGER[])`,
        [Array.from(testVerificationIds)]
    );

    testVerificationIds.clear();
}

/* ============================== TEST 1: CREATE OTP AND NORMALIZE NUMBER ============================== */

test('Creates an OTP and stores its hash with a normalized mobile number', async () => {
    const mobileNumber = await createUniqueTestMobileNumber();

    const localNumber = `09${mobileNumber.slice(4)}`;

    const result = await createOTP(localNumber);

    assert.equal(result.success, true);
    assert.ok(result.verificationId);
    assert.ok(result.otp);
    assert.ok(result.expiresAt);

    trackVerificationRecord(result.verificationId);

    const databaseResult = await pool.query(
        `SELECT *
         FROM public.mobile_verification_codes
         WHERE verification_id = $1`,
        [result.verificationId]
    );

    assert.equal(databaseResult.rows.length, 1);

    const record = databaseResult.rows[0];

    assert.equal(record.mobile_number, mobileNumber);
    assert.notEqual(record.otp_hash, result.otp);
    assert.equal(compareOTP(result.otp, record.otp_hash), true);
    assert.equal(record.attempts, 0);
    assert.equal(record.verified_at, null);
    assert.equal(record.invalidated_at, null);
});

/* ============================== TEST 2: RESEND COOLDOWN ============================== */

test('Enforces OTP resend cooldown using PostgreSQL records', async () => {
    const mobileNumber = await createUniqueTestMobileNumber();

    const firstResult = await createOTP(mobileNumber);

    assert.equal(firstResult.success, true);

    trackVerificationRecord(firstResult.verificationId);

    const secondResult = await createOTP(mobileNumber);

    assert.equal(secondResult.success, false);
    assert.equal(secondResult.reason, 'OTP_COOLDOWN');
    assert.ok(secondResult.retryAfterSeconds > 0);
});

/* ============================== TEST 3: SUCCESSFUL AND REPEATED VERIFICATION ============================== */

test('Verifies an OTP and rejects its subsequent reuse', async () => {
    const mobileNumber = await createUniqueTestMobileNumber();

    const creationResult = await createOTP(mobileNumber);

    assert.equal(creationResult.success, true);

    trackVerificationRecord(creationResult.verificationId);

    const verificationResult = await verifyOTP(
        mobileNumber,
        creationResult.verificationId,
        creationResult.otp
    );

    assert.equal(verificationResult.success, true);
    assert.equal(verificationResult.reason, 'OTP_VERIFIED');

    const repeatedResult = await verifyOTP(
        mobileNumber,
        creationResult.verificationId,
        creationResult.otp
    );

    assert.equal(repeatedResult.success, false);
    assert.equal(repeatedResult.reason, 'OTP_ALREADY_VERIFIED');

    const databaseResult = await pool.query(
        `SELECT verified_at, invalidated_at
         FROM public.mobile_verification_codes
         WHERE verification_id = $1`,
        [creationResult.verificationId]
    );

    assert.ok(databaseResult.rows[0].verified_at);
    assert.equal(databaseResult.rows[0].invalidated_at, null);
});

/* ============================== TEST 4: MAXIMUM INCORRECT ATTEMPTS ============================== */

test('Invalidates an OTP after five incorrect attempts', async () => {
    const mobileNumber = await createUniqueTestMobileNumber();

    const creationResult = await createOTP(mobileNumber);

    assert.equal(creationResult.success, true);

    trackVerificationRecord(creationResult.verificationId);

    const incorrectOTP =
        creationResult.otp === '999999' ? '000000' : '999999';

    let verificationResult;

    for (let attempt = 1; attempt <= 5; attempt++) {
        verificationResult = await verifyOTP(
            mobileNumber,
            creationResult.verificationId,
            incorrectOTP
        );
    }

    assert.equal(verificationResult.success, false);
    assert.equal(verificationResult.reason, 'MAX_ATTEMPTS_REACHED');

    const databaseResult = await pool.query(
        `SELECT attempts, invalidated_at
         FROM public.mobile_verification_codes
         WHERE verification_id = $1`,
        [creationResult.verificationId]
    );

    assert.equal(databaseResult.rows[0].attempts, 5);
    assert.ok(databaseResult.rows[0].invalidated_at);
});

/* ============================== TEST 5: PREVIOUS OTP INVALIDATION ============================== */

test('Invalidates a previous unverified OTP when a new one is requested', async () => {
    const mobileNumber = await createUniqueTestMobileNumber();

    const seededRecords = await insertSeedRecords(
        mobileNumber,
        [2]
    );

    const previousVerificationId =
        seededRecords[0].verification_id;

    const newOTP = await createOTP(mobileNumber);

    assert.equal(newOTP.success, true);

    trackVerificationRecord(newOTP.verificationId);

    const databaseResult = await pool.query(
        `SELECT verification_id, invalidated_at
         FROM public.mobile_verification_codes
         WHERE verification_id = ANY($1::INTEGER[])`,
        [[previousVerificationId, newOTP.verificationId]]
    );

    assert.equal(databaseResult.rows.length, 2);

    const previousRecord = databaseResult.rows.find(
        record => record.verification_id === previousVerificationId
    );

    const newRecord = databaseResult.rows.find(
        record => record.verification_id === newOTP.verificationId
    );

    assert.ok(previousRecord.invalidated_at);
    assert.equal(newRecord.invalidated_at, null);
});

/* ============================== TEST 6: HOURLY RATE LIMIT ============================== */

test('Rejects OTP requests when the hourly limit is reached', async () => {
    const mobileNumber = await createUniqueTestMobileNumber();

    await insertSeedRecords(
        mobileNumber,
        [2, 4, 6, 8, 10]
    );

    const result = await createOTP(mobileNumber);

    assert.equal(result.success, false);
    assert.equal(result.reason, 'OTP_RATE_LIMITED');
});

/* ============================== TEST 7: DAILY RATE LIMIT ============================== */

test('Rejects OTP requests when the daily limit is reached', async () => {
    const mobileNumber = await createUniqueTestMobileNumber();

    await insertSeedRecords(
        mobileNumber,
        [120, 240, 360, 480, 600, 720, 840, 960, 1080, 1200]
    );

    const result = await createOTP(mobileNumber);

    assert.equal(result.success, false);
    assert.equal(result.reason, 'OTP_RATE_LIMITED');
});

/* ============================== CLEANUP AFTER ALL TESTS ============================== */

test.after(async () => {
    try {
        await cleanupTestRecords();
        console.log('OTP TEST RECORDS CLEANED UP.');
    } finally {
        await pool.end();
    }
});
