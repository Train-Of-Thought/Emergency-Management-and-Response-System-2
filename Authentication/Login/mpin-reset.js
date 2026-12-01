/* ============================== API CONFIGURATION ============================== */

const API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
const resetForm = document.getElementById('mpinResetForm');
const resetMessage = document.getElementById('resetMessage');
const requestCodeButton = document.getElementById('requestResetCode');
const resetButton = document.getElementById('resetMpinButton');
let csrfToken = null;
let verificationId = null;

/* ============================== INITIALIZE CSRF TOKEN ============================== */

async function initializeResetSecurity() {
    try {
        const response = await fetch(`${API_BASE_URL}/api/csrf/token`, { credentials: 'include' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Unable to initialize security.');
        csrfToken = data.csrfToken;
    } catch (error) {
        resetMessage.textContent = `${error.message} Check that the EMRS backend is running.`;
        requestCodeButton.disabled = true;
        resetButton.disabled = true;
    }
}

/* ============================== REQUEST RESET CODE ============================== */

requestCodeButton.addEventListener('click', async function () {
    const mobileNumber = document.getElementById('resetMobile').value.trim();
    if (!/^09\d{9}$/.test(mobileNumber) && !/^\+639\d{9}$/.test(mobileNumber)) {
        resetMessage.textContent = 'Enter a valid Philippine mobile number.';
        return;
    }
    requestCodeButton.disabled = true;
    resetMessage.textContent = 'Requesting verification code...';
    try {
        const response = await fetch(`${API_BASE_URL}/api/auth/resident/mpin-reset/request`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
            body: JSON.stringify({ mobileNumber })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Unable to request a verification code.');
        verificationId = data.verificationId;
        resetMessage.textContent = data.message;
        if (verificationId) resetMessage.textContent += ' Check your phone for the code.';
    } catch (error) {
        resetMessage.textContent = error.message;
    } finally {
        requestCodeButton.disabled = false;
    }
});

/* ============================== RESET MPIN ============================== */

resetForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (!resetForm.reportValidity()) return;
    const mobileNumber = document.getElementById('resetMobile').value.trim();
    const otp = document.getElementById('resetOtp').value.trim();
    const newMpin = document.getElementById('newMpin').value;
    const confirmMpin = document.getElementById('confirmMpin').value;
    if (!verificationId) { resetMessage.textContent = 'Request a verification code for an active resident account first.'; return; }
    if (newMpin !== confirmMpin) { resetMessage.textContent = 'The new MPIN entries do not match.'; return; }
    if (!/^\d{4}$/.test(newMpin) || /^(\d)\1{3}$/.test(newMpin) || ['1234', '4321'].includes(newMpin)) {
        resetMessage.textContent = 'Choose a less predictable four-digit MPIN.';
        return;
    }
    resetButton.disabled = true;
    try {
        const response = await fetch(`${API_BASE_URL}/api/auth/resident/mpin-reset/complete`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
            body: JSON.stringify({ mobileNumber, verificationId, otp, newMpin })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Unable to reset your MPIN.');
        window.location.href = `login.html?mobile=${encodeURIComponent(mobileNumber)}&reset=1`;
    } catch (error) {
        resetMessage.textContent = error.message;
        resetButton.disabled = false;
    }
});

initializeResetSecurity();
