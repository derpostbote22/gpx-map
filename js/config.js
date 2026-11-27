// Fixed list of the 7 members. Keep the usernames in sync with
// lib/users.js on the server.
export const USERS = [
  { username: 'matthias', name: 'Matthias', color: '#e6194B' },
  { username: 'daniela',  name: 'Daniela',  color: '#4363d8' },
  { username: 'jacob',    name: 'Jacob',    color: '#3cb44b' },
  { username: 'linus',    name: 'Linus',    color: '#911eb4' },
  { username: 'theo',     name: 'Theo',     color: '#f58231' },
  { username: 'bela',     name: 'Bela',     color: '#42d4f4' },
  { username: 'quentin',  name: 'Quentin',  color: '#f032e6' },
];

export const USER_COLORS = Object.fromEntries(USERS.map((u) => [u.username, u.color]));
export const EVERYONE_COLOR = '#8B4513';
export const DEFAULT_MONTH = 6;
