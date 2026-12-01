/* ============================== AUTHENTICATED SESSION MONITOR ============================== */

(function () {
    const API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
    let csrfToken = sessionStorage.getItem('emrs.csrfToken');
    let warningPromptShown = false;
    let checking = false;

    async function ensureCsrfToken() {
        if (csrfToken) return csrfToken;
        const response = await fetch(`${API_BASE_URL}/api/csrf/token`, { credentials: 'include' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Session security token unavailable.');
        csrfToken = data.csrfToken;
        sessionStorage.setItem('emrs.csrfToken', csrfToken);
        return csrfToken;
    }

    async function checkSession() {
        if (checking) return;
        checking = true;
        try {
            const response = await fetch(`${API_BASE_URL}/api/session/status`, { credentials: 'include' });
            const data = await response.json().catch(() => ({}));
            if (response.status === 401) {
                sessionStorage.removeItem('emrs.csrfToken');
                const isStaffPage = [
                    '/Admin/',
                    '/Dispatcher/',
                    '/Personnel/',
                    '/Responder/',
                    '/Official/'
                ].some(segment => window.location.pathname.includes(segment));

                window.location.href = isStaffPage
                ? '/Authentication/Staff/staff-login.html'
                : '/Authentication/Login/login.html';
                return;
            }
            if (!response.ok) return;
            if (data.sessionStatus === 'warning' && !warningPromptShown) {
                warningPromptShown = true;
                const continueSession = window.confirm('Your EMRS session is about to expire. Would you like to continue your session?');
                if (continueSession) {
                    const token = await ensureCsrfToken();
                    const continuation = await fetch(`${API_BASE_URL}/api/session/continue`, {
                        method: 'POST',
                        credentials: 'include',
                        headers: { 'X-CSRF-Token': token }
                    });
                    const continuationData = await continuation.json().catch(() => ({}));
                    if (continuation.ok) {
                        warningPromptShown = false;
                    } else if (continuation.status === 401) {
                        sessionStorage.removeItem('emrs.csrfToken');
                        window.location.reload();
                    } else {
                        window.alert(continuationData.message || 'Your session could not be continued.');
                    }
                }
            } else if (data.sessionStatus === 'active') {
                warningPromptShown = false;
            }
        } catch (_) {
            // A temporary network failure does not immediately end the session.
        } finally {
            checking = false;
        }
    }

    checkSession();
    window.setInterval(checkSession, 30000);
})();
