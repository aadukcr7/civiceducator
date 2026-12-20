// Middleware to check if user is authenticated
const User = require('../models/User');
const { destroySession } = require('../services/authAccountService');

function isAuthenticated(req, res, next) {
  if (!req.session || !req.session.userId) {
    if (req.session) {
      req.session.returnTo = req.originalUrl;
    }
    return res.redirect('/auth/login');
  }

  return User.findById(req.session.userId)
    .then((user) => {
      const issuedAt = Number(req.session.authenticatedAt) || 0;
      if (!user || user.is_disabled || issuedAt < Number(user.password_changed_at || 0)) {
        return destroySession(req).then(() => res.redirect('/auth/login'));
      }

      req.user = user;
      if (res.locals) {
        res.locals.isAdmin = Boolean(user.is_admin);
      }
      return next();
    })
    .catch(next);
}

// Middleware to check if user is already logged in (for login/register pages)
function isNotAuthenticated(req, res, next) {
  if (req.session && req.session.userId) {
    return res.redirect('/dashboard');
  }
  next();
}

function isAdmin(req, res, next) {
  if (req.user && req.user.is_admin) {
    return next();
  }

  return res.status(403).render('403');
}

module.exports = {
  isAuthenticated,
  isNotAuthenticated,
  isAdmin,
};
