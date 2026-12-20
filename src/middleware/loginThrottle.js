// In-memory per-account lockout: after MAX_FAILURES failed logins within WINDOW_MS the
// account is locked for LOCK_MS. Keyed by normalised email, so it works against attackers
// who rotate IP addresses. State is per process (fine for the single-instance deployment).
const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;
const MAX_TRACKED = 5000;

const attempts = new Map();

function key(email) {
  return String(email || '')
    .trim()
    .toLowerCase();
}

function prune(now) {
  if (attempts.size <= MAX_TRACKED) {
    return;
  }
  for (const [k, v] of attempts) {
    if ((!v.lockedUntil || v.lockedUntil < now) && now - v.first > WINDOW_MS) {
      attempts.delete(k);
    }
  }
}

function isLocked(email, now = Date.now()) {
  const entry = attempts.get(key(email));
  return Boolean(entry && entry.lockedUntil && entry.lockedUntil > now);
}

function recordFailure(email, now = Date.now()) {
  prune(now);
  const k = key(email);
  let entry = attempts.get(k);
  if (!entry || now - entry.first > WINDOW_MS) {
    entry = { count: 0, first: now, lockedUntil: 0 };
  }
  entry.count += 1;
  if (entry.count >= MAX_FAILURES) {
    entry.lockedUntil = now + LOCK_MS;
  }
  attempts.set(k, entry);
}

function recordSuccess(email) {
  attempts.delete(key(email));
}

function reset() {
  attempts.clear();
}

module.exports = { isLocked, recordFailure, recordSuccess, reset, MAX_FAILURES };
