'use strict';

const { verifyLogin, signToken } = require('../lib/auth');

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { username, password } = req.body || {};
  const user = verifyLogin(username, password);
  if (!user) {
    return res.status(401).json({ error: 'Invalid username or password.' });
  }

  return res.status(200).json({ token: signToken(user), user });
};
