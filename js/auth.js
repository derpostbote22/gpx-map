import { state, setSession, clearSession } from './state.js';
import { USERS } from './config.js';
import * as api from './api.js';
import { toast, escapeHtml } from './ui.js';

export function renderAuth(container, onChange) {
  if (state.user) {
    container.innerHTML = `
      <h2>Account</h2>
      <p class="muted">Logged in as <strong>${escapeHtml(state.user.name || state.user.username)}</strong></p>
      <button id="logout-btn" class="secondary">Log out</button>
    `;
    container.querySelector('#logout-btn').addEventListener('click', () => {
      clearSession();
      toast('Logged out');
      onChange();
    });
    return;
  }

  container.innerHTML = `
    <h2>Log in</h2>
    <form id="login-form">
      <label class="field">
        <span>Member</span>
        <select name="username">
          ${USERS.map((u) => `<option value="${u.username}">${escapeHtml(u.name)}</option>`).join('')}
        </select>
      </label>
      <label class="field">
        <span>Password</span>
        <input type="password" name="password" autocomplete="current-password" required />
      </label>
      <button type="submit" class="primary">Log in</button>
      <p class="status" id="login-status"></p>
    </form>
  `;

  const form = container.querySelector('#login-form');
  const status = container.querySelector('#login-status');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    status.textContent = '';
    try {
      const data = await api.login(form.username.value, form.password.value);
      setSession(data.token, data.user);
      toast('Logged in', 'success');
      onChange();
    } catch (err) {
      status.textContent = err.message;
    }
  });
}
