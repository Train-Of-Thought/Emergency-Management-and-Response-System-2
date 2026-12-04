/* ============================== ENVIRONMENT CONFIGURATION ============================== */

require('dotenv').config();

/* ============================== IMPORT DEPENDENCIES ============================== */

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const session = require('express-session');
const connectPgSimple = require('connect-pg-simple');

const pool = require('./config/db');

const csrfRoutes = require('./routes/csrfRoutes');
const registrationRoutes = require('./routes/registrationRoutes');
const authRoutes = require('./routes/authRoutes');
const emergencyRoutes = require('./routes/emergencyRoutes');
const dispatcherRoutes = require('./routes/dispatcherRoutes');
const residentRoutes = require('./routes/residentRoutes');
const residentFeatureRoutes = require('./routes/residentFeatureRoutes');
const personnelRoutes = require('./routes/personnelRoutes');
const administratorRoutes = require('./routes/administratorRoutes');
const responderRoutes = require('./routes/responderRoutes');
const officialAnnouncementRoutes = require('./routes/officialAnnouncementRoutes');
const sosEscalationService = require('./services/sosEscalationService');

/* ============================== INITIALIZE EXPRESS APPLICATION ============================== */

const app = express();
const PORT = process.env.PORT || 3000;

/* ============================== HOSTING PROXY CONFIGURATION ============================== */

if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
}

/* ============================== ENVIRONMENT VALIDATION ============================== */

if (!process.env.SESSION_SECRET) {
    throw new Error('SESSION_SECRET is missing from the environment configuration.');
}

if (!process.env.FRONTEND_ORIGIN) {
    throw new Error('FRONTEND_ORIGIN is missing from the environment configuration.');
}

/* ============================== SESSION CONFIGURATION ============================== */

const PgSession = connectPgSimple(session);

const sessionStore = new PgSession({
    pool: pool,
    tableName: 'user_sessions',
    schemaName: 'public',
    createTableIfMissing: false,
    pruneSessionInterval: 15,
    disableTouch: true
});

/* ============================== SECURITY MIDDLEWARE ============================== */

app.disable('x-powered-by');

app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", 'https://unpkg.com'],
            styleSrc: ["'self'", "'unsafe-inline'", 'https://unpkg.com'],
            imgSrc: ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org'],
            fontSrc: ["'self'", 'data:'],
            connectSrc: ["'self'", 'https://router.project-osrm.org'],
            objectSrc: ["'none'"],
        }
    }
}));

/* ============================== CORS CONFIGURATION ============================== */

app.use(cors({
    origin: process.env.FRONTEND_ORIGIN,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: [
        'Content-Type',
        'X-CSRF-Token',
        'X-SOS-Access-Token'
    ]
}));

/* ============================== REQUEST BODY PARSING ============================== */

app.use(express.json({ limit: '10kb' }));

app.use(express.urlencoded({
    extended: false,
    limit: '10kb'
}));

/* ============================== SESSION MIDDLEWARE ============================== */

app.use(session({
    name: 'emrs.sid',
    store: sessionStore,
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    rolling: false,

    cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
        maxAge: 20 * 60 * 1000
    }
}));

/* ============================== SESSION ROUTES ============================== */

app.use('/api/session', require('./routes/sessionRoutes'));

/* ============================== CSRF ROUTES ============================== */

app.use('/api/csrf', csrfRoutes);

/* ============================== AUTHENTICATION ROUTES ============================== */

app.use('/api/auth', authRoutes);

/* ============================== REGISTRATION ROUTES ============================== */

app.use('/api/registration', registrationRoutes);

/* ============================== EMERGENCY REPORTING ROUTES ============================== */

app.use('/api/emergency-reports', emergencyRoutes);

/* ============================== DISPATCHER ROUTES ============================== */

app.use('/api/dispatcher', dispatcherRoutes);

/* ============================== RESIDENT ROUTES ============================== */

app.use('/api/resident', residentRoutes);
app.use('/api/resident/features', residentFeatureRoutes);

/* ============================== PERSONNEL ROUTES ============================== */

app.use('/api/personnel', personnelRoutes);

/* ============================== ADMINISTRATOR ROUTES ============================== */

app.use('/api/administrator', administratorRoutes);

/* ============================== RESPONDER ROUTES ============================== */

app.use('/api/responder', responderRoutes);
app.use('/api/official', officialAnnouncementRoutes);

/* ============================== DATABASE HEALTH CHECK ============================== */

app.get('/api/health', async (req, res) => {
    try {
        await pool.query('SELECT 1');

        res.status(200).json({
            success: true,
            message: 'EMRS backend is running.',
            database: 'Connected'
        });

    } catch (error) {
        console.error(
            'Database health check failed:',
            error.message
        );

        res.status(503).json({
            success: false,
            message: 'Database connection unavailable.'
        });
    }
});

/* ============================== START SERVER ============================== */

const server = app.listen(PORT, () => {
    console.log(`EMRS backend running on port ${PORT}`);
});

/* ============================== UNCONFIRMED SOS ESCALATION MONITOR ============================== */
const sosEscalationTimer = setInterval(() => {
    sosEscalationService.processPendingConfirmations().catch(error => {
        console.error('SOS confirmation escalation check failed:', error.message);
    });
}, 60 * 1000);
sosEscalationTimer.unref();

/* ============================== GRACEFUL SHUTDOWN ============================== */

process.on('SIGINT', () => {
    clearInterval(sosEscalationTimer);
    server.close(async () => {
        await sessionStore.close();
        await pool.end();

        console.log('\nEMRS backend stopped safely.');
        process.exit(0);
    });
});