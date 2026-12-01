
const crypto = require('crypto');

/* ============================== TOKEN GENERATION ============================== */

function generateCsrfToken() {
    return crypto.randomBytes(32).toString('hex');
}

/* ============================== TOKEN HASHING ============================== */

function hashCsrfToken(token) {
    if (typeof token !== 'string' || !/^[a-fA-F0-9]{64}$/.test(token)) {
        throw new Error('Invalid CSRF token format.');
    }

    return crypto
        .createHash('sha256')
        .update(token, 'utf8')
        .digest('hex');
}

/* ============================== TOKEN VALIDATION ============================== */

function validateCsrfToken(token, storedTokenHash) {
    if (
        typeof token !== 'string' ||
        typeof storedTokenHash !== 'string' ||
        !/^[a-fA-F0-9]{64}$/.test(token) ||
        !/^[a-fA-F0-9]{64}$/.test(storedTokenHash)
    ) {
        return false;
    }

    const submittedTokenHash = crypto
        .createHash('sha256')
        .update(token, 'utf8')
        .digest();

    const storedHashBuffer = Buffer.from(storedTokenHash, 'hex');

    if (submittedTokenHash.length !== storedHashBuffer.length) {
        return false;
    }

    return crypto.timingSafeEqual(
        submittedTokenHash,
        storedHashBuffer
    );
}

/* ============================== EXPORTS ============================== */

module.exports = {
    generateCsrfToken,
    hashCsrfToken,
    validateCsrfToken
};
