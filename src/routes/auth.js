const express = require('express');
const { isAuthenticated, isNotAuthenticated } = require('../middleware/auth');
const {
  deleteAccount,
  login,
  loginPage,
  logout,
  register,
  registerPage,
  resetLearningData,
} = require('../controllers/authController');
const {
  credentialValidation,
  loginValidation,
  registerValidation,
} = require('../validators/authValidators');

const { authLimiter } = require('../middleware/rateLimiters');

const router = express.Router();

// Register page (GET)
router.get('/register', isNotAuthenticated, registerPage);

// Register (POST)
router.post('/register', authLimiter, isNotAuthenticated, registerValidation, register);

// Login page (GET)
router.get('/login', isNotAuthenticated, loginPage);

// Login (POST)
router.post('/login', authLimiter, isNotAuthenticated, loginValidation, login);

// Logout (POST + CSRF token, so other sites cannot log a user out)
router.post('/logout', isAuthenticated, logout);

// Delete account (authenticated user only)
router.post('/delete-account', authLimiter, isAuthenticated, credentialValidation, deleteAccount);

// Reset learning data (authenticated user only)
router.post(
  '/reset-learning-data',
  authLimiter,
  isAuthenticated,
  credentialValidation,
  resetLearningData
);

module.exports = router;
