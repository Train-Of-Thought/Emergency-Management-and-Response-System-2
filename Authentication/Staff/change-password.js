/* ============================== API CONFIGURATION ============================== */

const API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
const form = document.getElementById('changePasswordForm');
const message = document.getElementById('passwordMessage');
const button = document.getElementById('changePasswordButton');
let csrfToken = sessionStorage.getItem('emrs.csrfToken');

/* ============================== SECURITY TOKEN ============================== */

async function initializeToken() {
    if (csrfToken) return;
    try {
        const response = await fetch(`${API_BASE_URL}/api/csrf/token`, { credentials: 'include' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Please sign in again.');
        csrfToken = data.csrfToken;
        sessionStorage.setItem('emrs.csrfToken', csrfToken);
    } catch (error) {
        message.textContent = error.message;
        button.disabled = true;
    }
}

/* ============================== CHANGE PASSWORD ============================== */

form.addEventListener('submit', async function (event) {
    event.preventDefault();
    const currentPassword = document.getElementById('currentPassword').value;
    const newPassword = document.getElementById('newPassword').value;
    const confirmPassword = document.getElementById('confirmPassword').value;
    if (newPassword !== confirmPassword) { message.textContent = 'The new passwords do not match.'; return; }
    if (newPassword.length < 12 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) { message.textContent = 'Use at least 12 characters with letters and numbers.'; return; }
    button.disabled = true;
    try {
        const response = await fetch(`${API_BASE_URL}/api/auth/password/change`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
            body: JSON.stringify({ currentPassword, newPassword })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Unable to change password.');
        message.textContent = data.message;
        message.style.color = '#238653';
        form.reset();
        setTimeout(() => window.history.back(), 1400);
    } catch (error) {
        message.textContent = error.message;
        button.disabled = false;
    }
});

initializeToken();
