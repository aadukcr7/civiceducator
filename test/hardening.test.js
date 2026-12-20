const assert = require('assert').strict;
const loginThrottle = require('../src/middleware/loginThrottle');
const { createConcurrentUserLimiter } = require('../src/middleware/concurrentUsers');

process.env.DATABASE_PATH = require('path').join(
  require('os').tmpdir(),
  `civiceducator-hardening-${process.pid}.db`
);
const db = require('../src/config/database');
const User = require('../src/models/User');
const { isAuthenticated } = require('../src/middleware/auth');

async function main() {
  // Temp passwords are random and satisfy the registration rules
  const seen = new Set();
  for (let i = 0; i < 50; i += 1) {
    const p = User.generateTempPassword();
    assert.ok(p.length >= 8 && /[A-Z]/.test(p) && /[a-z]/.test(p) && /\d/.test(p));
    assert.ok(/[^A-Za-z0-9]/.test(p) && !/\s/.test(p));
    seen.add(p);
  }
  assert.equal(seen.size, 50);

  // Login throttle locks after 5 failures and clears on success
  loginThrottle.reset();
  const email = 'Someone@Example.com';
  for (let i = 0; i < 4; i += 1) loginThrottle.recordFailure(email);
  assert.equal(loginThrottle.isLocked('someone@example.com'), false);
  loginThrottle.recordFailure(email);
  assert.equal(loginThrottle.isLocked('someone@example.com'), true);
  assert.equal(loginThrottle.isLocked('someone@example.com', Date.now() + 16 * 60 * 1000), false);
  loginThrottle.recordSuccess(email);
  assert.equal(loginThrottle.isLocked(email), false);

  // Abandoned sessions expire out of the concurrent-user limiter
  const limiter = createConcurrentUserLimiter({ maxUsers: 1, sessionTtlMs: 20 });
  limiter.registerSession('a');
  assert.equal(limiter.isAtCapacity(), true);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(limiter.isAtCapacity(), false);

  // A password reset signs out sessions issued before it
  await new Promise((r) => setTimeout(r, 300));
  const created = await User.create('tester', 'tester@example.com', 'Aa1!aaaa');
  const req = {
    session: { userId: created.id, authenticatedAt: Date.now() - 1000, destroy: (cb) => cb() },
    app: { locals: {} },
    sessionID: 'x',
  };
  const res = {
    locals: {},
    redirectPath: null,
    redirect(p) {
      this.redirectPath = p;
      return this;
    },
  };
  let nextCalled = false;
  await isAuthenticated(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
  await User.updatePassword(created.id, 'Bb2!bbbb');
  nextCalled = false;
  await isAuthenticated(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(res.redirectPath, '/auth/login');
}

main()
  .then(() => console.log('Hardening tests passed'))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() =>
    db.close(() => {
      try {
        require('fs').unlinkSync(process.env.DATABASE_PATH);
      } catch (e) {
        /* ignore */
      }
    })
  );
