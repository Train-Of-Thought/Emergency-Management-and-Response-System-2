
/* ============================== DATABASE CONNECTION ============================== */

require('dotenv').config();

const { Pool } = require('pg');

/* ============================== DATABASE CONFIGURATION ============================== */

// Hosted database: Neon PostgreSQL
// Local database: Existing PostgreSQL configuration

const databaseUrl = process.env.DATABASE_URL;

const pool = databaseUrl
    ? new Pool({
        // Use Neon's connection string when DATABASE_URL is configured.
        // Prefer Neon's pooled connection string for application traffic.
        connectionString: databaseUrl
    })
    : new Pool({
        // Preserve the existing local PostgreSQL connection.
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
