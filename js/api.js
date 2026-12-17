import { state } from './state.js';

export async function login(username, password) {
  const res = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Login failed.');
  return data;
}

export async function getTracks() {
  const res = await fetch('/api/tracks');
  if (!res.ok) throw new Error('Could not load tracks.');
  return res.json();
}

export async function upload(payload) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;

  const res = await fetch('/api/upload', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));

  if (res.status === 401) {
    const err = new Error(data.error || 'Session expired.');
    err.unauthorized = true;
    throw err;
  }
  if (!res.ok) throw new Error(data.error || 'Upload failed.');
  return data;
}

async function authedPost(url, payload, fallbackMessage) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;

  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload) });
  const data = await res.json().catch(() => ({}));

  if (res.status === 401) {
    const err = new Error(data.error || 'Session expired.');
    err.unauthorized = true;
    throw err;
  }
  if (!res.ok) throw new Error(data.error || fallbackMessage);
  return data;
}

export function editRide(id, dates, users) {
  return authedPost('/api/edit', { id, ...dates, users }, 'Could not update the ride.');
}

export function deleteRide(id) {
  return authedPost('/api/delete', { id }, 'Could not delete the ride.');
}
