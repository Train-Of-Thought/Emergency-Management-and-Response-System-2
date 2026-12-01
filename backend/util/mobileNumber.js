
/* ============================== MOBILE NUMBER UTILITY ============================== */

/* ============================== NORMALIZE PHILIPPINE MOBILE NUMBER ============================== */

function normalizeMobileNumber(mobileNumber) {
    if (typeof mobileNumber !== 'string') {
        return null;
    }

    const cleanedNumber = mobileNumber.trim().replace(/[\s()-]/g, '');

    // Convert local Philippine format to international format.
    if (/^09\d{9}$/.test(cleanedNumber)) {
        return `+63${cleanedNumber.slice(1)}`;
    }

    // Accept Philippine numbers already in E.164 format.
    if (/^\+639\d{9}$/.test(cleanedNumber)) {
        return cleanedNumber;
    }

    return null;
}

/* ============================== EXPORT FUNCTIONS ============================== */

module.exports = {
    normalizeMobileNumber
};
