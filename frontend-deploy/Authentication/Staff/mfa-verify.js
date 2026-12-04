/* ============================== MFA VERIFICATION CONFIGURATION ============================== */

const MFA_API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
const mfaForm = document.getElementById('mfaVerifyForm');
const mfaButton = document.getElementById('mfaVerifyButton');
const mfaMessage = document.getElementById('mfaVerifyMessage');
const staffDestinations = {
    2: '../../Personnel/personnel-dashboard.html',
    3: '../../Dispatcher/dispatcher-dashboard.html',
    4: '../../Admin/admin-dashboard.html',
    5: '../../Responder/responder-dashboard.html',
    6: '../../Official/official-dashboard.html'
};

/* ============================== VERIFY AUTHENTICATOR CODE ============================== */

mfaForm.addEventListener('submit', async event => {
    event.preventDefault();
    const code = document.getElementById('authenticatorCode').value.trim();
    if (!/^\d{6}$/.test(code)) {
        mfaMessage.textContent = 'Enter the six-digit code from your authenticator app.';
        return;
    }

    const csrfToken = sessionStorage.getItem('emrs.csrfToken');
    if (!csrfToken) {
        mfaMessage.textContent = 'The sign-in security token is missing. Please sign in again.';
        return;
    }

    mfaButton.disabled = true;
    mfaButton.textContent = 'Verifying...';
    mfaMessage.textContent = '';

    try {
        const response = await fetch(`${MFA_API_BASE_URL}/api/auth/staff/mfa/verify`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
            body: JSON.stringify({ code })
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || 'Authenticator verification failed.');

        sessionStorage.setItem('emrs.csrfToken', data.csrfToken);
        const destination = staffDestinations[data.roleId];
        if (!destination) throw new Error('The account role is not authorized for this sign-in flow.');
        window.location.href = destination;
    } catch (error) {
        mfaMessage.textContent = error.message;
        mfaButton.disabled = false;
        mfaButton.textContent = 'Verify and Sign In';
    }
});

/* ============================== INITIALIZE ============================== */

document.getElementById('authenticatorCode').focus();


/* ============================== CANCEL PENDING STAFF SIGN-IN ============================== */

document.getElementById('cancelMfaLink').addEventListener('click', async event => {
    event.preventDefault();
    const csrfToken = sessionStorage.getItem('emrs.csrfToken');
    if (!csrfToken) {
        mfaMessage.textContent = 'The cancellation security token is missing. Refresh this page or wait for the five-minute sign-in session to expire.';
        return;
    }
    try {
        const response = await fetch(`${MFA_API_BASE_URL}/api/auth/staff/mfa/cancel`, {
            method: 'POST', credentials: 'include',
            headers: { 'X-CSRF-Token': csrfToken }
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || 'Unable to cancel the pending sign-in.');
        sessionStorage.removeItem('emrs.csrfToken');
        window.location.href = 'staff-login.html';
    } catch (error) {
        mfaMessage.textContent = `${error.message} You can retry or wait for the five-minute session to expire.`;
    }
});
