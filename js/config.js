// Fixed list of the 7 members. Keep the usernames in sync with
// lib/users.js on the server.
//
// Colours are chosen to be as perceptually distinct as possible (CIELAB) while
// staying saturated and visible on the light map background. "Everyone" is
// black, which is maximally distinct from all of them.
export const USERS = [
  { username: 'matthias', name: 'Matthias', color: '#FF0000' },
  { username: 'daniela',  name: 'Daniela',  color: '#008BF1' },
  { username: 'jacob',    name: 'Jacob',    color: '#009E00' },
  { username: 'linus',    name: 'Linus',    color: '#8F04FF' },
  { username: 'theo',     name: 'Theo',     color: '#A37325' },
  { username: 'bela',     name: 'Bela',     color: '#00998F' },
  { username: 'quentin',  name: 'Quentin',  color: '#BB0074' },
];

export const USER_COLORS = Object.fromEntries(USERS.map((u) => [u.username, u.color]));
export const EVERYONE_COLOR = '#000000';
export const DEFAULT_MONTH = 6;
