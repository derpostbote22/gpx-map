// Fixed list of the 7 members. Keep the usernames in sync with
// lib/users.js on the server.
//
// Colours are chosen for perceptual separation (CIELAB) while staying fairly
// muted and visible on the light map background. Minimum pairwise difference is
// ~50 (the previous palette was ~29). "Everyone" is black.
export const USERS = [
  { username: 'matthias', name: 'Matthias', color: '#E3661C' },
  { username: 'daniela',  name: 'Daniela',  color: '#0095CF' },
  { username: 'jacob',    name: 'Jacob',    color: '#19A12E' },
  { username: 'linus',    name: 'Linus',    color: '#CA5FDB' },
  { username: 'theo',     name: 'Theo',     color: '#605600' },
  { username: 'bela',     name: 'Bela',     color: '#007962' },
  { username: 'quentin',  name: 'Quentin',  color: '#950040' },
];

export const USER_COLORS = Object.fromEntries(USERS.map((u) => [u.username, u.color]));
export const EVERYONE_COLOR = '#000000';
export const DEFAULT_MONTH = 6;

// Colour used when focusing on a single rider's rides. Chosen to stand out
// strongly against the light map/snapshot background and all rider colours.
export const HIGHLIGHT_COLOR = '#D81B60';
// Rides that are not the focused rider are dimmed to this neutral grey.
export const DIMMED_COLOR = '#9AA0A6';
