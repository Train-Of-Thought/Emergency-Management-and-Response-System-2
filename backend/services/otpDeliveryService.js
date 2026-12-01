
/* ============================== OTP DELIVERY SERVICE ============================== */

/* ============================== DEVELOPMENT OTP DELIVERY ============================== */

async function deliverOTP(mobileNumber, otp) {
    if (process.env.NODE_ENV !== 'development') {
        throw new Error(
            'Development OTP delivery is disabled outside development mode.'
        );
    }

    if (
        typeof mobileNumber !== 'string' ||
        typeof otp !== 'string' ||
        !/^\d{6}$/.test(otp)
    ) {
        throw new Error('Invalid OTP delivery information.');
    }

    const maskedNumber = mobileNumber.replace(
        /\d(?=\d{4})/g,
        '*'
    );

    console.log('\n========== EMRS DEVELOPMENT OTP ==========');
    console.log('RECIPIENT:', maskedNumber);
    console.log('OTP CODE:', otp);
    console.log('DELIVERY MODE: DEVELOPMENT ONLY');
    console.log('===========================================\n');

    return {
        success: true,
        deliveryMode: 'development'
    };
}

/* ============================== EXPORT FUNCTIONS ============================== */

module.exports = {
    deliverOTP
};
