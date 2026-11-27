'use strict';

/**
 * The fixed list of 7 members.
 *
 * These are only the DEFAULTS. In production you should override them by
 * setting the `USERS` environment variable on Vercel to a JSON array with the
 * same shape, e.g.:
 *
 *   USERS=[{"username":"matthias","password":"something","name":"Matthias"}, ...]
 *
 * The passwords here are intentionally simple (security is not a priority for
 * this project), but keeping them out of the public repo is still nicer.
 */
const DEFAULT_USERS = [
  { username: 'matthias', password: 'matthias123', name: 'Matthias' },
  { username: 'daniela',  password: 'daniela123',  name: 'Daniela' },
  { username: 'jacob',    password: 'jacob123',    name: 'Jacob' },
  { username: 'linus',    password: 'linus123',    name: 'Linus' },
  { username: 'theo',     password: 'theo123',     name: 'Theo' },
  { username: 'bela',     password: 'bela123',     name: 'Bela' },
  { username: 'quentin',  password: 'quentin123',  name: 'Quentin' },
];

function getUsers() {
  if (process.env.USERS) {
    try {
      const parsed = JSON.parse(process.env.USERS);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch (err) {
      console.warn('USERS environment variable is not valid JSON; falling back to defaults.');
    }
  }
  return DEFAULT_USERS;
}

module.exports = { getUsers, DEFAULT_USERS };
