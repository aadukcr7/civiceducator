function createConcurrentUserLimiter(options = {}) {
  const maxUsers = Number(options.maxUsers) || 0;

  if (maxUsers <= 0) {
    return {
      middleware: (req, res, next) => next(),
      registerSession: () => {},
      unregisterSession: () => {},
      isAtCapacity: () => false,
      getActiveCount: () => 0,
    };
  }

  const sessions = new Map();
  // Abandoned sessions (tab closed, no logout) must not hold a slot forever
  const SESSION_TTL_MS = Number(options.sessionTtlMs) || 24 * 60 * 60 * 1000;

  function prune() {
    const cutoff = Date.now() - SESSION_TTL_MS;
    for (const [id, seenAt] of sessions) {
      if (seenAt < cutoff) {
        sessions.delete(id);
      }
    }
  }

  function registerSession(sessionId) {
    if (!sessionId) {
      return;
    }
    sessions.set(sessionId, Date.now());
  }

  function unregisterSession(sessionId) {
    if (!sessionId) {
      return;
    }
    sessions.delete(sessionId);
  }

  function isAtCapacity() {
    prune();
    return sessions.size >= maxUsers;
  }

  function getActiveCount() {
    prune();
    return sessions.size;
  }

  function middleware(req, res, next) {
    if (req.session?.userId) {
      registerSession(req.sessionID);
    }
    next();
  }

  return {
    middleware,
    registerSession,
    unregisterSession,
    isAtCapacity,
    getActiveCount,
  };
}

module.exports = {
  createConcurrentUserLimiter,
};
