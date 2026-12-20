const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = process.env.DATABASE_PATH || path.join(__dirname, '..', 'civic_education.db');

// Create database connection
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('Error connecting to database:', err.message);
  } else {
    console.log('Connected to SQLite database');
  }
});

// Initialize database tables
db.serialize(() => {
  // Users table
  db.run(
    `
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      is_disabled INTEGER DEFAULT 0,
      is_admin INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `,
    (err) => {
      if (err) {
        console.error('Error creating users table:', err.message);
      } else {
        console.log('Users table ready');
      }
    }
  );

  db.all('PRAGMA table_info(users)', (err, columns) => {
    if (err) {
      console.error('Error checking users table schema:', err.message);
      return;
    }

    const hasDisabled = columns.some((col) => col.name === 'is_disabled');
    if (!hasDisabled) {
      db.run('ALTER TABLE users ADD COLUMN is_disabled INTEGER DEFAULT 0', (alterErr) => {
        if (alterErr) {
          console.error('Error adding is_disabled column:', alterErr.message);
        } else {
          console.log('Added is_disabled column to users table');
        }
      });
    }

    const hasAdmin = columns.some((col) => col.name === 'is_admin');
    if (!hasAdmin) {
      db.run('ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0', (alterErr) => {
        if (alterErr) {
          console.error('Error adding is_admin column:', alterErr.message);
        } else {
          console.log('Added is_admin column to users table');
        }
      });
    }
  });

  db.all('PRAGMA table_info(users)', (err, columns) => {
    if (err || !columns) {
      return;
    }
    if (!columns.some((col) => col.name === 'password_changed_at')) {
      db.run('ALTER TABLE users ADD COLUMN password_changed_at INTEGER NOT NULL DEFAULT 0', (e) => {
        if (e) {
          console.error('Error adding password_changed_at column:', e.message);
        }
      });
    }
  });

  // Progress table
  db.run(
    `
    CREATE TABLE IF NOT EXISTS progress (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      level_id INTEGER NOT NULL,
      completed BOOLEAN DEFAULT 0,
      score INTEGER,
      completed_at DATETIME,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(user_id, level_id)
    )
  `,
    (err) => {
      if (err) {
        console.error('Error creating progress table:', err.message);
      } else {
        console.log('Progress table ready');
      }
    }
  );

  // Quiz attempts table for adaptive learning and analytics
  db.run(
    `
    CREATE TABLE IF NOT EXISTS quiz_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      level_id INTEGER NOT NULL,
      score INTEGER NOT NULL,
      correct_count INTEGER NOT NULL,
      total_questions INTEGER NOT NULL,
      duration_seconds INTEGER NOT NULL,
      difficulty TEXT NOT NULL DEFAULT 'medium',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `,
    (err) => {
      if (err) {
        console.error('Error creating quiz_attempts table:', err.message);
      } else {
        console.log('Quiz attempts table ready');
      }
    }
  );

  db.run(
    'CREATE INDEX IF NOT EXISTS idx_quiz_attempts_user_level_created ON quiz_attempts(user_id, level_id, created_at DESC)',
    (err) => {
      if (err) {
        console.error('Error creating quiz_attempts user-level index:', err.message);
      }
    }
  );

  db.run(
    'CREATE INDEX IF NOT EXISTS idx_quiz_attempts_user_created ON quiz_attempts(user_id, created_at DESC)',
    (err) => {
      if (err) {
        console.error('Error creating quiz_attempts user index:', err.message);
      }
    }
  );

  // Sessions table (used by connect-sqlite3)
  db.run(
    `
    CREATE TABLE IF NOT EXISTS sessions (
      sid VARCHAR PRIMARY KEY,
      sess TEXT NOT NULL,
      expired DATETIME NOT NULL
    )
  `,
    (err) => {
      if (err) {
        console.error('Error creating sessions table:', err.message);
      } else {
        console.log('Sessions table ready');
      }
    }
  );
});

module.exports = db;
