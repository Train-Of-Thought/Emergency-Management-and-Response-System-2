/* ============================== CONTROLLED STAFF MFA ENROLLMENT ============================== */
/* Run locally by an authorized database operator. Never share the QR or manual key. */

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const pool = require('./config/db');
const mfaService = require('./services/mfaService');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
let enrollmentImagePath = null;
const ask = question => new Promise(resolve => rl.question(question, resolve));

async function main() {
    const userId = Number((await ask('Personnel/Dispatcher/Administrator/Responder/Official Publisher user ID: ')).trim());
    if (!Number.isInteger(userId) || userId <= 0) throw new Error('Enter a valid user ID.');

    const accountResult = await pool.query(
        `SELECT user_id, role_id, mobile_number, account_status
         FROM public.users WHERE user_id = $1 AND role_id IN (2, 3, 4, 5, 6)`, [userId]
    );
    if (!accountResult.rowCount || accountResult.rows[0].account_status !== 'Active') {
        throw new Error('The selected account is not an active authorized staff or Official Publisher account.');
    }

    const account = accountResult.rows[0];
    const enrollment = await mfaService.beginEnrollment(userId, `EMRS ${account.mobile_number}`);
    if (!enrollment.success) throw new Error(`MFA enrollment could not start: ${enrollment.reason}`);

    const imageDirectory = path.join(__dirname, 'storage', 'mfa-enrollment');
    fs.mkdirSync(imageDirectory, { recursive: true });
    const imagePath = path.join(imageDirectory, `authenticator-${userId}.png`);
    enrollmentImagePath = imagePath;
    const base64 = enrollment.qrCodeDataURL.split(',')[1];
    fs.writeFileSync(imagePath, Buffer.from(base64, 'base64'));

    console.log('\nScan this QR code using the staff member\'s authenticator app:');
    console.log(imagePath);
    console.log('\nManual entry key (keep confidential):');
    console.log(enrollment.manualEntryKey);
    const code = (await ask('\nEnter the current six-digit authenticator code to confirm enrollment: ')).trim();
    const confirmation = await mfaService.confirmEnrollment(userId, code);
    if (!confirmation.success) throw new Error(`Enrollment confirmation failed: ${confirmation.reason}`);

    fs.rmSync(imagePath, { force: true });
    enrollmentImagePath = null;
    console.log('\nMFA enrollment confirmed. The account can now complete staff sign-in with its authenticator app.');
}

main().catch(error => {
    console.error(`\nMFA setup failed: ${error.message}`);
    process.exitCode = 1;
}).finally(async () => {
    if (enrollmentImagePath) fs.rmSync(enrollmentImagePath, { force: true });
    rl.close();
    await pool.end();
});
