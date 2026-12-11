/* ============================== LANDING SESSION AWARENESS ============================== */

(function () {
    const API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
    const signInLink = document.getElementById('landingSignInLink');
    const dashboardLink = document.getElementById('landingDashboardLink');
    const logoutButton = document.getElementById('landingLogoutButton');

    if (!signInLink || !dashboardLink || !logoutButton) return;

    async function checkCurrentSession() {
        try {
            const response = await fetch(`${API_BASE_URL}/api/session/current`, {
                method: 'GET', credentials: 'include', cache: 'no-store'
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok || result.authenticated !== true || !result.dashboardUrl) return;
            dashboardLink.href = result.dashboardUrl;
            signInLink.hidden = true;
            dashboardLink.hidden = false;
            logoutButton.hidden = false;
        } catch (error) {
            console.warn('Unable to check the existing EMRS session.');
        }
    }

    logoutButton.addEventListener('click', async function () {
        logoutButton.disabled = true;
        try {
            const tokenResponse = await fetch(`${API_BASE_URL}/api/csrf/token`, {
                method: 'GET', credentials: 'include', cache: 'no-store'
            });
            const tokenData = await tokenResponse.json().catch(() => ({}));
            if (!tokenResponse.ok || !tokenData.csrfToken) {
                throw new Error(tokenData.message || 'Unable to initialize logout security.');
            }
            const response = await fetch(`${API_BASE_URL}/api/session/logout`, {
                method: 'POST', credentials: 'include',
                headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': tokenData.csrfToken },
                body: '{}'
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(result.message || 'Unable to log out.');
            dashboardLink.hidden = true;
            logoutButton.hidden = true;
            signInLink.hidden = false;
            signInLink.focus();
        } catch (error) {
            window.alert(error.message);
        } finally {
            logoutButton.disabled = false;
        }
    });

    checkCurrentSession();
})();
