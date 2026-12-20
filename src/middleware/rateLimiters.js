const rateLimit = require('express-rate-limit');

const isTest = process.env.NODE_ENV === 'test';

function build(options) {
  return rateLimit({
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => isTest,
    ...options,
  });
}

// General limiter for page and API traffic (static assets are served before this runs)
const globalLimiter = build({
  windowMs: 15 * 60 * 1000,
  max: 300,
  message: 'Too many requests from this IP, please try again later.',
});

// Strict limiter for credential endpoints, counted per IP
const authLimiter = build({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many authentication attempts. Please try again in 15 minutes.',
});

// Chatbot questions are the most expensive endpoint; limit per signed-in user
const chatbotLimiter = build({
  windowMs: 60 * 1000,
  max: 20,
  keyGenerator: (req) => (req.session && req.session.userId ? 'u' + req.session.userId : req.ip),
  message: {
    answer: 'Too many questions. Please wait a minute.',
    isFallback: true,
    sources: [],
    citations: [],
    confidence: 0,
  },
});

module.exports = { globalLimiter, authLimiter, chatbotLimiter };
