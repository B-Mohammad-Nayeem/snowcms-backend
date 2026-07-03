const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const analysisRoutes = require('./routes/analysis');
const teamsRoutes = require('./routes/teams');
const billingRoutes = require('./routes/billing');

const path = require('path');
const queueService = require('./services/queueService');

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.PORT || 3000;

// ── Security & parsing ────────────────────────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: false, // Disabled for development/iframe compatibility
  crossOriginOpenerPolicy: false, // Prevents Firebase Auth popup from instantly failing
}));

// Stripe Webhook MUST be parsed as raw body for signature verification
// So we apply express.raw() only to the webhook route BEFORE express.json()
app.use('/api/billing/webhook', express.raw({ type: 'application/json' }));

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Serve static files. In local development, prefer root directory to get hot changes.
if (process.env.NODE_ENV !== 'production') {
  app.use(express.static(__dirname));
}
app.use(express.static(path.join(__dirname, 'public')));

// CORS — allow only your Vercel frontend (set FRONTEND_URL in .env)
app.use(cors({
  origin: process.env.FRONTEND_URL || '*',
  methods: ['GET', 'POST', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// Rate limiting — protects the ServiceNow PDI from overload
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10000,
  message: { error: 'Too many requests, please try again later.' },
});
app.use('/api', limiter);

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/api/analysis', analysisRoutes);
app.use('/api/teams', teamsRoutes);
app.use('/api/billing', billingRoutes);

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// SPA catch-all route (must be after API routes)
app.get('*', (req, res) => {
  const folder = process.env.NODE_ENV === 'production' ? 'public' : '';
  res.sendFile(path.join(__dirname, folder, 'index.html'));
});

// Global error handler
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[Error]', err.message);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT} (host 0.0.0.0)`);
    // Start background Firestore queue listener
    queueService.startQueueWorker();
  });
}

module.exports = app;
