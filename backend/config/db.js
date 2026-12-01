
/* ============================== DATABASE CONNECTION ============================== */

require('dotenv').config();

const { Pool } = require('pg');

const pool = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD
});

/* ============================== CONNECTION ERROR HANDLING ============================== */

pool.on('error', (error) => {
    console.error('Unexpected database connection error:', error.message);
});

/* ============================== EXPORT DATABASE CONNECTION ============================== */

module.exports = pool;
