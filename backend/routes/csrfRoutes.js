/* ============================== IMPORT DEPENDENCIES ============================== */

const express = require('express');

const {
    provideCsrfToken,
    requireTrustedOrigin
} = require('../middleware/csrfMiddleware');

/* ============================== INITIALIZE ROUTER ============================== */

const router = express.Router();

/* ============================== ISSUE CSRF TOKEN ============================== */

router.get('/token', requireTrustedOrigin, provideCsrfToken);

/* ============================== EXPORT ROUTER ============================== */

module.exports = router;
