/* ============================== API CONFIGURATION ============================== */

const API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
const pinSlots = Array.from(document.querySelectorAll('.pin-slot'));
const keypadKeys = document.querySelectorAll('[data-digit]');
const deleteDigitButton = document.getElementById('deleteDigit');
const loginButton = document.getElementById('loginButton');
const loginMessage = document.getElementById('loginMessage');
const mobileInput = document.getElementById('mobileNumber');
const loginParams = new URLSearchParams(window.location.search);
if (loginParams.get('mobile')) mobileInput.value = loginParams.get('mobile');
if (loginParams.get('registered') === '1') {
    loginMessage.textContent = 'Registration submitted. You can use Guest features while an Administrator reviews your identity verification. Resident access becomes available after approval.';
    loginMessage.className = 'form-message success';
} else if (loginParams.get('reset') === '1') {
    loginMessage.textContent = 'Your MPIN has been reset. Sign in using your new four-digit MPIN.';
    loginMessage.className = 'form-message success';
}
let enteredPin = '';
let csrfToken = null;

/* ============================== DISPLAY HELPERS ============================== */

function updatePinDisplay() {
    pinSlots.forEach(function (slot, index) {
        slot.classList.toggle('filled', index < enteredPin.length);
    });
}

function showMessage(message, type = '') {
    loginMessage.textContent = message;
    loginMessage.className = `form-message ${type}`;
}

/* ============================== INITIALIZE SECURITY TOKEN ============================== */

async function initializeCsrfToken() {
    try {
        const response = await fetch(`${API_BASE_URL}/api/csrf/token`, {
            credentials: 'include'
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Unable to initialize login security.');
        csrfToken = data.csrfToken;
    } catch (error) {
        showMessage(`${error.message} Make sure the EMRS backend is running.`, 'error');
        loginButton.disabled = true;
    }
}

/* ============================== NUMERIC KEYPAD ============================== */

keypadKeys.forEach(function (key) {
    key.addEventListener('click', function () {
        if (enteredPin.length >= 4) return;
        enteredPin += key.dataset.digit;
        updatePinDisplay();
        showMessage();
    });
});

deleteDigitButton.addEventListener('click', function () {
    enteredPin = enteredPin.slice(0, -1);
    updatePinDisplay();
    showMessage();
});

/* ============================== RESIDENT LOGIN ============================== */

async function submitLogin() {
    const mobileNumber = mobileInput.value.trim();
    if (!/^09\d{9}$/.test(mobileNumber) && !/^\+639\d{9}$/.test(mobileNumber)) {
        showMessage('Enter your verified Philippine mobile number (09XXXXXXXXX).', 'error');
        mobileInput.focus();
        return;
    }
    if (enteredPin.length !== 4) {
        showMessage('Please enter all four digits of your MPIN.', 'error');
        return;
    }
    if (!csrfToken) {
        showMessage('Login security is not ready. Refresh the page and try again.', 'error');
        return;
    }

    loginButton.disabled = true;
    loginButton.textContent = 'Signing in...';
    try {
        const response = await fetch(`${API_BASE_URL}/api/auth/resident/login`, {
            method: 'POST',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json',
                'X-CSRF-Token': csrfToken
            },
            body: JSON.stringify({ mobileNumber, mpin: enteredPin })
        });
        const data = await response.json();
        if (!response.ok) {
            if (data.reason === 'identity_verification_not_approved' && data.guestAccessAvailable) {
                showMessage(data.message || 'Your identity verification is awaiting Administrator approval. You can continue using Guest features.', 'error');
                loginButton.disabled = true;
                window.setTimeout(function () {
                    window.location.href = '../../Guest/guest-dashboard.html?access=pending';
                }, 1800);
                return;
            }
            throw new Error(data.message || 'Unable to sign in.');
        }
        sessionStorage.setItem('emrs.csrfToken', data.csrfToken);
        window.location.href = '../../Resident/resident-dashboard.html';
    } catch (error) {
        showMessage(error.message, 'error');
        enteredPin = '';
        updatePinDisplay();
    } finally {
        loginButton.disabled = false;
        loginButton.textContent = 'Log In to Emergency Portal';
    }
}

loginButton.addEventListener('click', submitLogin);

/* ============================== KEYBOARD SUPPORT ============================== */

document.addEventListener('keydown', function (event) {
    if (/^\d$/.test(event.key) && enteredPin.length < 4 && document.activeElement !== mobileInput) {
        enteredPin += event.key;
        updatePinDisplay();
        showMessage();
    }
    if (event.key === 'Backspace' && document.activeElement !== mobileInput) {
        enteredPin = enteredPin.slice(0, -1);
        updatePinDisplay();
    }
    if (event.key === 'Enter') submitLogin();
});

initializeCsrfToken();
