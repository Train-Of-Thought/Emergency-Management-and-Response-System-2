/* ============================== API CONFIGURATION ============================== */

const API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
const params = new URLSearchParams(window.location.search);
const roleId = Number(params.get('role'));
const roleName = roleId === 2 ? 'Personnel' : roleId === 3 ? 'Dispatcher' : roleId === 5 ? 'Responder' : null;
const form = document.getElementById('staffRequestForm');
const message = document.getElementById('requestMessage');
const button = document.getElementById('requestButton');
let csrfToken = null;

document.getElementById('requestHeading').textContent = roleName ? `Request ${roleName} Access` : 'Invalid Access Request';
if (roleId === 5) document.getElementById('responderRequestFields').hidden = false;
if (!roleName) {
    message.textContent = 'Choose Personnel, Dispatcher, or Responder access from the staff sign-in page.';
    button.disabled = true;
}

/* ============================== INITIALIZE CSRF TOKEN ============================== */

async function initializeToken() {
    try {
        const response = await fetch(`${API_BASE_URL}/api/csrf/token`, { credentials: 'include' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Unable to initialize request security.');
        csrfToken = data.csrfToken;
    } catch (error) {
        message.textContent = error.message;
        button.disabled = true;
    }
}

/* ============================== SUBMIT ACCESS REQUEST ============================== */

form.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (!roleName || !form.reportValidity() || !csrfToken) return;
    button.disabled = true;
    button.textContent = 'Submitting...';
    try {
        const response = await fetch(`${API_BASE_URL}/api/registration/staff-request`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
            body: JSON.stringify({
                roleId,
                fullName: document.getElementById('fullName').value.trim(),
                mobileNumber: document.getElementById('mobileNumber').value.trim(),
                staffType: document.getElementById('staffType').value.trim(),
                shift: document.getElementById('shift').value.trim(),
                details: roleId === 5
                    ? `Organization: ${document.getElementById('organizationName').value.trim()}; Qualifications: ${document.getElementById('qualifications').value.trim()}; Notes: ${document.getElementById('details').value.trim()}`
                    : document.getElementById('details').value.trim()
            })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Unable to submit your request.');
        form.querySelectorAll('input, button').forEach(control => { control.disabled = true; });
        message.style.color = '#238653';
        message.textContent = `${data.message} Your request reference is #${data.request.request_id}.`;
    } catch (error) {
        message.textContent = error.message;
        button.disabled = false;
        button.textContent = 'Submit Access Request';
    }
});

if (roleName) initializeToken();
