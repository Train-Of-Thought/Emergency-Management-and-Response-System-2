
/* ============================== API CONFIGURATION ============================== */
sessionStorage.removeItem('emrs.responderGpsAssignments');
sessionStorage.removeItem('emrs.personnelGpsDispatches');

const API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
const staffLoginForm = document.getElementById('staffLoginForm');
const staffLoginButton = document.getElementById('staffLoginButton');
const staffLoginMessage = document.getElementById('staffLoginMessage');
let csrfToken = null;

/* ============================== CSRF TOKEN ============================== */

async function initializeStaffCsrf() {
    try {
        const response = await fetch(`${API_BASE_URL}/api/csrf/token`, {
            credentials: 'include'
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || 'Unable to initialize sign-in security.');
        }

        csrfToken = data.csrfToken;
    } catch (error) {
        staffLoginMessage.textContent = `${error.message} Check that the EMRS backend is running.`;
        staffLoginButton.disabled = true;
    }
}

/* ============================== SWITCH ACCOUNT ============================== */

function showSwitchAccountButton() {
    if (document.getElementById('staffSwitchAccountButton')) return;

    const switchButton = document.createElement('button');
    switchButton.id = 'staffSwitchAccountButton';
    switchButton.type = 'button';
    switchButton.textContent = 'Switch Account';

    switchButton.style.marginTop = '10px';

    switchButton.addEventListener('click', async function () {
        switchButton.disabled = true;
        switchButton.textContent = 'Signing out...';
        staffLoginMessage.textContent = '';

        try {
            if (!csrfToken) {
                await initializeStaffCsrf();
            }

            if (!csrfToken) {
                throw new Error('Security token unavailable. Please refresh the page.');
            }

            const response = await fetch(`${API_BASE_URL}/api/session/logout`, {
                method: 'POST',
                credentials: 'include',
                headers: {
                    'X-CSRF-Token': csrfToken
                }
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.message || 'Unable to switch accounts.');
            }

            sessionStorage.removeItem('emrs.csrfToken');

            csrfToken = null;

            staffLoginMessage.textContent = 'You have been signed out. You may now sign in with another account.';

            switchButton.remove();

            staffLoginButton.disabled = false;
            staffLoginButton.textContent = 'Sign In';

            document.getElementById('staffPassword').value = '';

            await initializeStaffCsrf();

        } catch (error) {
            staffLoginMessage.textContent = error.message;
            switchButton.disabled = false;
            switchButton.textContent = 'Switch Account';
        }
    });

    staffLoginMessage.insertAdjacentElement('afterend', switchButton);
}

/* ============================== STAFF AUTHENTICATION ============================== */

staffLoginForm.addEventListener('submit', async function (event) {
    event.preventDefault();

    if (!staffLoginForm.reportValidity() || !csrfToken) return;

    staffLoginButton.disabled = true;
    staffLoginButton.textContent = 'Signing in...';
    staffLoginMessage.textContent = '';

    const existingSwitchButton = document.getElementById('staffSwitchAccountButton');
    if (existingSwitchButton) existingSwitchButton.remove();

    try {
        const response = await fetch(`${API_BASE_URL}/api/auth/staff/login`, {
            method: 'POST',
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json',
                'X-CSRF-Token': csrfToken
            },
            body: JSON.stringify({
                mobileNumber: document.getElementById('staffMobile').value.trim(),
                password: document.getElementById('staffPassword').value
            })
        });

        const data = await response.json();

        if (!response.ok) {
            if (data.message && data.message.toLowerCase().includes('already authenticated')) {
                staffLoginMessage.textContent = 'You are already signed in to another EMRS account. Switch accounts to continue.';

                staffLoginButton.disabled = false;
                staffLoginButton.textContent = 'Sign In';

                showSwitchAccountButton();
                return;
            }

            throw new Error(data.message || 'Unable to sign in.');
        }

        sessionStorage.setItem('emrs.csrfToken', data.csrfToken);

        if (data.mfaRequired) {
            window.location.href = 'mfa-verify.html';
            return;
        }

        const destinations = {
            2: '../../Personnel/personnel-dashboard.html',
            3: '../../Dispatcher/dispatcher-dashboard.html',
            4: '../../Admin/admin-dashboard.html',
            5: '../../Responder/responder-dashboard.html'
        };

        if (!destinations[data.roleId]) {
            throw new Error('This account does not have a recognized staff role.');
        }

        window.location.href = destinations[data.roleId];

    } catch (error) {
        staffLoginMessage.textContent = error.message;

    } finally {
        staffLoginButton.disabled = false;
        staffLoginButton.textContent = 'Sign In';
    }
});

/* ============================== INITIALIZE ============================== */

initializeStaffCsrf();
