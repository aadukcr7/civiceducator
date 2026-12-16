function requireSessionSecret(secret) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('SESSION_SECRET must be set to a secret of at least 32 bytes.');
  }

  return secret;
}

module.exports = requireSessionSecret;
