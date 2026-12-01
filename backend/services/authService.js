
/* ============================== AUTHENTICATION SERVICE ============================== */

const argon2 = require('argon2');

/* ============================== HASH CREDENTIAL ============================== */

async function hashCredential(credential) {
    if (!credential || typeof credential !== 'string') {
        throw new Error('A valid credential is required.');
    }

    return await argon2.hash(credential, {
        type: argon2.argon2id
    });
}

/* ============================== VERIFY CREDENTIAL ============================== */

async function verifyCredential(hashedCredential, enteredCredential) {
    if (!hashedCredential || !enteredCredential) {
        return false;
    }

    try {
        return await argon2.verify(
            hashedCredential,
            enteredCredential
        );
    } catch (error) {
        return false;
    }
}

/* ============================== EXPORT FUNCTIONS ============================== */

module.exports = {
    hashCredential,
    verifyCredential
};
