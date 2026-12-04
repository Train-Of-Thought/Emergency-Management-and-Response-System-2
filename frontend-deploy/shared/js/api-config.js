
/* ============================== EMRS API CONFIGURATION ============================== */

(function () {
    const hostname = window.location.hostname;

    const isLocalEnvironment =
        hostname === 'localhost' ||
        hostname === '127.0.0.1';

    /* ============================== API BASE URL ============================== */

    window.EMRS_API_BASE_URL = isLocalEnvironment
        ? 'http://127.0.0.1:3000'
        : 'https://YOUR-RENDER-BACKEND.onrender.com';
})();
