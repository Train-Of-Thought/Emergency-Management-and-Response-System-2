
/* ============================== MFA ENCRYPTION UTILITY ============================== */

const crypto = require('crypto');

/* ============================== ENCRYPTION CONFIGURATION ============================== */

const ENCRYPTION_ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

const MFA_ENCRYPTION_KEY = process.env.MFA_ENCRYPTION_KEY;

if (
    typeof MFA_ENCRYPTION_KEY !== 'string' ||
    !/^[a-fA-F0-9]{64}$/.test(MFA_ENCRYPTION_KEY)
) {
    throw new Error(
        'A valid 32-byte MFA_ENCRYPTION_KEY is required.'
    );
}

const encryptionKey = Buffer.from(
    MFA_ENCRYPTION_KEY,
    'hex'
);

/* ============================== ENCRYPT MFA SECRET ============================== */

function encrypt(text) {
    if (typeof text !== 'string' || text.length === 0) {
        throw new Error('A valid plaintext value is required.');
    }

    const iv = crypto.randomBytes(IV_LENGTH);

    const cipher = crypto.createCipheriv(
        ENCRYPTION_ALGORITHM,
        encryptionKey,
        iv,
        { authTagLength: AUTH_TAG_LENGTH }
    );

    const encrypted = Buffer.concat([
        cipher.update(text, 'utf8'),
        cipher.final()
    ]);

    const authTag = cipher.getAuthTag();

    return [
        iv.toString('hex'),
        authTag.toString('hex'),
        encrypted.toString('hex')
    ].join(':');
}

/* ============================== DECRYPT MFA SECRET ============================== */

function decrypt(encryptedValue) {
    if (typeof encryptedValue !== 'string') {
        throw new Error('A valid encrypted value is required.');
    }

    const parts = encryptedValue.split(':');

    if (
        parts.length !== 3 ||
        !/^[a-fA-F0-9]{24}$/.test(parts[0]) ||
        !/^[a-fA-F0-9]{32}$/.test(parts[1]) ||
        !/^(?:[a-fA-F0-9]{2})+$/.test(parts[2])
    ) {
        throw new Error('Invalid encrypted value format.');
    }

    const iv = Buffer.from(parts[0], 'hex');
    const authTag = Buffer.from(parts[1], 'hex');
    const encrypted = Buffer.from(parts[2], 'hex');

    const decipher = crypto.createDecipheriv(
        ENCRYPTION_ALGORITHM,
        encryptionKey,
        iv,
        { authTagLength: AUTH_TAG_LENGTH }
    );

    decipher.setAuthTag(authTag);

    return Buffer.concat([
        decipher.update(encrypted),
        decipher.final()
    ]).toString('utf8');
}

/* ============================== EXPORT FUNCTIONS ============================== */

module.exports = {
    encrypt,
    decrypt
};
