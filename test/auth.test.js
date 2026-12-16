const assert = require('assert').strict;
const fs = require('fs');
const os = require('os');
const path = require('path');

const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'civiceducator-auth-'));
const databasePath = path.join(tempDirectory, 'test.db');
process.env.DATABASE_PATH = databasePath;

const db = require('../src/config/database');
const User = require('../src/models/User');
const { isAdmin, isAuthenticated } = require('../src/middleware/auth');
const requireSessionSecret = require('../src/config/sessionSecret');
const { setAuthenticatedSession } = require('../src/services/authAccountService');

function query(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) {
        return reject(err);
      }
      resolve(row);
    });
  });
}

function createResponse() {
  return {
    locals: {},
    redirectPath: null,
    statusCode: null,
    template: null,
    redirect(pathname) {
      this.redirectPath = pathname;
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    render(template) {
      this.template = template;
      return this;
    },
  };
}

function runMiddleware(middleware, req, res, onNext = () => {}) {
  return new Promise((resolve, reject) => {
    const result = middleware(req, res, (err) => {
      if (err) {
        reject(err);
      } else {
        onNext();
        resolve();
      }
    });

    if (result && typeof result.then === 'function') {
      result.then(resolve, reject);
    }
  });
}

async function main() {
  await query('SELECT COUNT(*) AS count FROM users');

  assert.throws(() => requireSessionSecret(''), /SESSION_SECRET/);
  assert.throws(() => requireSessionSecret('too-short'), /SESSION_SECRET/);
  assert.equal(requireSessionSecret('x'.repeat(32)), 'x'.repeat(32));

  process.env.ADMIN_EMAIL = 'admin@example.com';
  const createdUser = await User.create('admin', 'admin@example.com', 'test-password');
  const databaseUser = await User.findById(createdUser.id);
  assert.equal(databaseUser.is_admin, 0, 'registration must not grant an admin role');

  const emailOnlyResponse = createResponse();
  isAdmin({ session: { email: 'admin@example.com' } }, emailOnlyResponse, () => {
    assert.fail('an email match alone must not grant admin access');
  });
  assert.equal(emailOnlyResponse.statusCode, 403);
  assert.equal(emailOnlyResponse.template, '403');

  let adminNextCalled = false;
  isAdmin({ user: { is_admin: 1 } }, createResponse(), () => {
    adminNextCalled = true;
  });
  assert.equal(adminNextCalled, true, 'explicit database admin role should allow admin access');

  const originalFindById = User.findById;
  let sessionDestroyed = false;
  try {
    User.findById = async () => ({ ...databaseUser, is_disabled: 1 });
    const disabledResponse = createResponse();
    await runMiddleware(
      isAuthenticated,
      {
        app: { locals: {} },
        session: {
          userId: databaseUser.id,
          destroy(callback) {
            sessionDestroyed = true;
            callback(null);
          },
        },
        sessionID: 'disabled-session',
      },
      disabledResponse
    );

    assert.equal(sessionDestroyed, true, 'disabled account session must be destroyed');
    assert.equal(disabledResponse.redirectPath, '/auth/login');
  } finally {
    User.findById = originalFindById;
  }

  let authenticatedNextCalled = false;
  const authenticatedRequest = {
    session: { userId: databaseUser.id },
    sessionID: 'active-session',
  };
  const authenticatedResponse = createResponse();
  await runMiddleware(isAuthenticated, authenticatedRequest, authenticatedResponse, () => {
    authenticatedNextCalled = true;
  });
  assert.equal(authenticatedNextCalled, true);
  assert.equal(authenticatedRequest.user.id, databaseUser.id);
  assert.equal(authenticatedResponse.locals.isAdmin, false);

  const limiterEvents = [];
  const sessionRequest = {
    sessionID: 'old-session',
    session: {
      regenerate(callback) {
        sessionRequest.sessionID = 'new-session';
        sessionRequest.session = {};
        callback(null);
      },
    },
    app: {
      locals: {
        concurrentUserLimiter: {
          unregisterSession(sessionId) {
            limiterEvents.push(['unregister', sessionId]);
          },
          registerSession(sessionId) {
            limiterEvents.push(['register', sessionId]);
          },
        },
      },
    },
  };
  await setAuthenticatedSession(sessionRequest, databaseUser);
  assert.equal(sessionRequest.session.userId, databaseUser.id);
  assert.deepEqual(limiterEvents, [
    ['unregister', 'old-session'],
    ['register', 'new-session'],
  ]);
}

main()
  .then(() => {
    console.log('Authentication security tests passed');
  })
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => {
    db.close((err) => {
      if (err) {
        console.error(err);
        process.exitCode = 1;
      }
      fs.unlinkSync(databasePath);
      fs.rmdirSync(tempDirectory);
    });
  });
