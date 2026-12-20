const express = require('express');
const session = require('express-session');
const SqliteStore = require('connect-sqlite3')(session);
const helmet = require('helmet');
const crypto = require('crypto');
const { globalLimiter } = require('./src/middleware/rateLimiters');
const csrf = require('csurf');
const compression = require('compression');
const morgan = require('morgan');
const path = require('path');
require('dotenv').config();
const sessionSecret = require('./src/config/sessionSecret')(process.env.SESSION_SECRET);

require('./src/config/database');
const authRoutes = require('./src/routes/auth');
const levelsRoutes = require('./src/routes/levels');
const adminRoutes = require('./src/routes/admin');
const chatbotRoutes = require('./src/routes/chatbot');
const { getProfileViewModel } = require('./src/services/profileService');
const { isAuthenticated, isNotAuthenticated } = require('./src/middleware/auth');
const { createConcurrentUserLimiter } = require('./src/middleware/concurrentUsers');

const app = express();
const PORT = process.env.PORT || 5000;
const MAX_CONCURRENT_USERS = Number(process.env.MAX_CONCURRENT_USERS) || 0;
const MAX_PORT_RETRIES = Number(process.env.MAX_PORT_RETRIES) || 10;

function getStartPort() {
  const parsed = Number(PORT);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) {
    console.warn(`Invalid PORT value "${PORT}". Falling back to default port 5000.`);
    return 5000;
  }
  return parsed;
}

const concurrentUserLimiter = createConcurrentUserLimiter({
  maxUsers: MAX_CONCURRENT_USERS,
});

app.locals.concurrentUserLimiter = concurrentUserLimiter;

// Trust proxy (required for Render HTTPS)
if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

// Per-request nonce so the few inline <script> blocks can run without 'unsafe-inline'
app.use((req, res, next) => {
  res.locals.cspNonce = crypto.randomBytes(16).toString('base64');
  next();
});

// Security middleware
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'],
        scriptSrc: [
          "'self'",
          'https://cdn.jsdelivr.net',
          (req, res) => `'nonce-${res.locals.cspNonce}'`,
        ],
        scriptSrcAttr: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        fontSrc: ["'self'", 'https://cdn.jsdelivr.net'],
        imgSrc: ["'self'", 'data:', 'https:'],
      },
    },
    hsts:
      process.env.NODE_ENV === 'production'
        ? {
            maxAge: 31536000,
            includeSubDomains: true,
            preload: true,
          }
        : false,
  })
);

// Static files are served before rate limiting so page assets do not use up the request budget
app.use(express.static(path.join(__dirname, 'public')));

// Rate limiting: 300 requests per 15 minutes (credential endpoints have a stricter limiter)
app.use(globalLimiter);

// Compression middleware
app.use(compression());

// Logging middleware - use 'combined' in production for detailed logs
const morganFormat = process.env.NODE_ENV === 'production' ? 'combined' : 'dev';
app.use(morgan(morganFormat));

// Body parser middleware
app.use(express.urlencoded({ extended: true, limit: '20kb' }));
app.use(express.json({ limit: '20kb' }));

// Session configuration with SQLite store
app.use(
  session({
    name: 'civic.sid',
    store: new SqliteStore({ db: 'civic_education.db' }),
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: process.env.NODE_ENV === 'production', // HTTPS only in production
      httpOnly: true,
      sameSite: 'lax', // Allow form submissions from same site
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
    },
  })
);

// View engine setup
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// CSRF protection (must come after session and static files)
app.use(csrf({ cookie: false }));

// Make user data available to all views
app.use((req, res, next) => {
  res.locals.user = req.session.userId ? req.session : null;
  res.locals.isAuthenticated = !!req.session.userId;
  res.locals.session = req.session;
  res.locals.isAdmin = false;
  try {
    res.locals.csrfToken = req.csrfToken();
  } catch (e) {
    res.locals.csrfToken = null;
  }
  next();
});

app.use(concurrentUserLimiter.middleware);

// Routes
app.use('/auth', authRoutes);
app.use('/admin', adminRoutes);
// Apply auth middleware within the levels route handler for data endpoints
app.use('/levels', levelsRoutes);
app.use('/chatbot', chatbotRoutes);

// Home page
app.get('/', (req, res) => {
  res.render('home');
});

// About (guest-only walkthrough page)
app.get('/about', isNotAuthenticated, (req, res) => {
  res.render('about');
});

// Health check endpoint (for uptime monitors and platform probes)
app.get('/healthz', (req, res) => {
  res.status(200).json({
    status: 'ok',
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

// Dashboard
app.get('/dashboard', isAuthenticated, (req, res) => {
  res.render('dashboard');
});

// Profile
app.get('/profile', isAuthenticated, async (req, res) => {
  try {
    const userId = req.session.userId;
    const viewModel = await getProfileViewModel(userId, req.query);
    res.render('profile', viewModel);
  } catch (err) {
    console.error('Error loading profile:', err);
    res.status(500).render('404', { error: 'Error loading profile data' });
  }
});

// 404 handler
app.use((req, res) => {
  res.status(404).render('404');
});

// Error handler
app.use((err, req, res, next) => {
  if (err.code === 'EBADCSRFTOKEN') {
    console.warn('CSRF token validation failed for:', req.method, req.url);
    return res.status(403).render('403');
  }

  // Log error details
  console.error('Unhandled error:', {
    message: err.message,
    stack: process.env.NODE_ENV === 'production' ? undefined : err.stack,
    method: req.method,
    url: req.url,
    timestamp: new Date().toISOString(),
  });

  // Generic error page in production, detailed in dev
  const errorMessage =
    process.env.NODE_ENV === 'production' ? 'Internal Server Error' : err.message;
  res.status(err.status || 500).render('404', { error: errorMessage });
});

// Start server with retry on occupied port
let server;

function startServer(port, retryCount = 0) {
  server = app.listen(port, () => {
    console.log(`✓ Civic Education App running on http://localhost:${port}`);
    console.log(`✓ Environment: ${process.env.NODE_ENV || 'development'}`);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && retryCount < MAX_PORT_RETRIES) {
      const nextPort = Number(port) + 1;
      console.warn(`Port ${port} is busy. Retrying on port ${nextPort}...`);
      startServer(nextPort, retryCount + 1);
      return;
    }

    if (err.code === 'EADDRINUSE' && retryCount >= MAX_PORT_RETRIES) {
      console.error(
        `Failed to bind after ${MAX_PORT_RETRIES + 1} attempts starting from port ${port - retryCount}.`
      );
      console.error('Set PORT to a free port or increase MAX_PORT_RETRIES in your environment.');
      process.exit(1);
      return;
    }

    console.error('Failed to start server:', err.message);
    process.exit(1);
  });
}

startServer(getStartPort());

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully...');
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});
