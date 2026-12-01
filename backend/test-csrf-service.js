
const {
    generateCsrfToken,
    hashCsrfToken,
    validateCsrfToken
} = require('./services/csrfService');

/* ============================== TEST TOKEN GENERATION ============================== */

const token = generateCsrfToken();

console.log('Token length:', token.length);
console.log('Token format:', /^[a-fA-F0-9]{64}$/.test(token));

/* ============================== TEST TOKEN HASHING ============================== */

const tokenHash = hashCsrfToken(token);

console.log('Hash length:', tokenHash.length);
console.log('Hash differs from token:', tokenHash !== token);

/* ============================== TEST TOKEN VALIDATION ============================== */

console.log('Correct token:', validateCsrfToken(token, tokenHash));
console.log('Incorrect token:', validateCsrfToken(generateCsrfToken(), tokenHash));
console.log('Invalid token:', validateCsrfToken('invalid', tokenHash));

/* ============================== TEST INVALID HASH ============================== */

console.log('Invalid hash:', validateCsrfToken(token, 'invalid'));
