/* Account-backed workspaces on Netlify. Guest progress keeps its original browser key. */
let accountSession = null;
let accountMode = 'register';
let accountBusy = false;
let accountMessage = '';
let accountPending = false;
let accountConflict = false;
let accountSavePromise = null;

function workspaceStorageKey() {
  return accountSession ? KEY + ':account:' + accountSession.workspaceId : KEY;
}
function accountWorkspaceProfile() {
  return { name: accountSession.firstName };
}
function workspaceSnapshot() {
  if (!accountSession) return JSON.stringify(state);
  return JSON.stringify({ ...savedWork(), accountVersion: accountSession.version, accountPending });
}
function isAccountWorkspace(meta) {
  return meta && typeof meta.firstName === 'string' && /^[a-f0-9-]{36}$/i.test(meta.workspaceId) &&
    Number.isSafeInteger(meta.version) && meta.version >= 0 && (meta.progress === null || typeof meta.progress === 'object');
}
async function workspaceRequest(path, method = 'GET', data) {
  const response = await fetch(path, {
    method, credentials: 'same-origin', cache: 'no-store',
    ...(data ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {}),
  });
  if (!response.ok) {
    const error = new Error('Workspace request failed');
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}
function enterAccount(meta, forceServer = false) {
  if (!isAccountWorkspace(meta)) throw new Error('Invalid workspace response');
  accountSession = { workspaceId: meta.workspaceId, firstName: meta.firstName, version: meta.version };
  const key = workspaceStorageKey();
  let cache = null;
  try {
    savedSnapshot = localStorage.getItem(key);
    cache = JSON.parse(savedSnapshot);
  } catch {}
  accountPending = Boolean(!forceServer && cache?.accountPending);
  accountConflict = accountPending && cache.accountVersion !== meta.version;
  state = readProgress(accountPending ? cache : meta.progress || {}, accountWorkspaceProfile());
  cursor = null; draft = null; evening = false; confirmReset = false;
  if (!accountPending) {
    // The account copy is already saved. This writes only the browser cache.
    writeLocalSnapshot();
  }
  render();
  if (accountPending && !accountConflict) queueAccountSave();
}
async function initWorkspaceAccount() {
  try {
    const meta = await workspaceRequest('/api/workspace');
    if (!accountSession) enterAccount(meta);
  } catch {
    // Guest practice works without a session or a connection.
  }
}
function setStorageStatus() {
  const label = document.querySelector('#statusbar .right');
  if (label) label.textContent = workStorageLabel();
}
function queueAccountSave() {
  if (!accountSession || !accountPending || accountConflict) return;
  if (accountSavePromise) return accountSavePromise;
  const session = accountSession;
  accountSavePromise = (async () => {
    while (accountSession === session && accountPending && !accountConflict) {
      const snapshot = savedSnapshot;
      try {
        const saved = await workspaceRequest('/api/workspace', 'PUT', { workspaceId: session.workspaceId, version: session.version, progress: savedWork() });
        if (!Number.isSafeInteger(saved?.version) || saved.version <= session.version) throw new Error('Invalid save version');
        if (accountSession !== session) break;
        session.version = saved.version;
        accountPending = savedSnapshot !== snapshot;
        let sameBrowserCopy = true;
        try { sameBrowserCopy = localStorage.getItem(workspaceStorageKey()) === savedSnapshot; } catch {}
        if (!sameBrowserCopy) {
          accountConflict = true;
          break;
        }
        writeLocalSnapshot();
      } catch (error) {
        if (error.status === 409) accountConflict = true;
        break;
      } finally {
        setStorageStatus();
      }
    }
  })().finally(() => { accountSavePromise = null; });
  return accountSavePromise;
}
function accountHTML() {
  if (accountSession) {
    return title('Your account', 'Your company is linked to this account so you can resume on another device.') +
      `<section class="sheet prose"><h2>${esc(accountSession.firstName)}</h2><p>${esc(workStorageLabel())}</p>
        ${accountConflict ? '<div class="fb bad" role="status">Newer progress exists on your account. Download a backup of this browser copy before replacing it.</div>' : ''}
        ${accountMessage ? `<p role="status">${esc(accountMessage)}</p>` : ''}
        <div class="actions"><a class="btn primary" href="#journey">Open company journey</a><a class="btn" href="#backup">Backup and restore</a>
          ${accountConflict ? '<button class="btn" data-act="account-reload">Replace this copy with saved account progress</button>' : ''}
          ${accountPending && !accountConflict ? '<button class="btn" data-act="account-retry">Retry saving</button>' : ''}
          <button class="btn ghost" data-act="account-signout"${accountBusy ? ' disabled' : ''}>Sign out</button></div></section>`;
  }
  const signingIn = accountMode === 'sign-in';
  return title(signingIn ? 'Sign in to your company' : 'Create your company workspace',
    signingIn ? 'Pick up where you left off.' : 'Open your own copy of Kestrel Lane on Day 1 and save your progress to your account.') +
    `<form class="sheet prose narrow" id="account-form">
      <div class="allocation-fields">
        ${signingIn ? '' : '<label>First name <input name="firstName" maxlength="40" autocomplete="given-name" required></label>'}
        <label>Email <input name="email" type="email" maxlength="254" autocomplete="username" required></label>
        <label>Password <input name="password" type="password" minlength="12" maxlength="128" autocomplete="${signingIn ? 'current-password' : 'new-password'}" required></label>
      </div>
      ${signingIn ? '' : '<p class="quiet">Use at least 12 characters. Existing guest work remains in this browser and can be transferred with a backup.</p>'}
      <p id="account-message" role="status">${esc(accountMessage)}</p>
      <div class="actions"><button class="btn primary" type="submit"${accountBusy ? ' disabled' : ''}>${signingIn ? 'Sign in' : 'Create account'}</button>
        <button class="btn" type="button" data-act="account-toggle">${signingIn ? 'Create an account' : 'Use an existing account'}</button></div>
    </form>`;
}
async function submitAccount(form) {
  if (accountBusy || accountSession) return;
  const fields = new FormData(form);
  accountBusy = true;
  accountMessage = '';
  const button = form.querySelector('[type="submit"]');
  button.disabled = true;
  try {
    const meta = await workspaceRequest('/api/account/' + accountMode, 'POST', {
      firstName: fields.get('firstName'), email: fields.get('email'), password: fields.get('password'),
    });
    enterAccount(meta);
    if (location.hash !== '#inbox') location.hash = 'inbox';
  } catch (error) {
    accountMessage = error.status === 401 ? 'Check your email and password.' :
      error.status === 409 ? 'This account could not be created. Try signing in.' :
      error.status === 429 ? 'Too many attempts. Wait a few minutes and try again.' :
      error.status === 400 ? 'Check the name, email and password requirements.' :
      'Could not connect to account storage. Try again.';
    const message = document.getElementById('account-message');
    if (message) message.textContent = accountMessage;
  } finally {
    accountBusy = false;
    if (button.isConnected) button.disabled = false;
  }
}
async function accountAction(action) {
  if (action === 'account-toggle' && !accountBusy) {
    accountMode = accountMode === 'register' ? 'sign-in' : 'register';
    accountMessage = '';
    return render();
  }
  if (!accountSession || accountBusy) return;
  accountBusy = true;
  accountMessage = '';
  try {
    if (action === 'account-retry') await queueAccountSave();
    if (action === 'account-reload') {
      const meta = await workspaceRequest('/api/workspace');
      enterAccount(meta, true);
    }
    if (action === 'account-signout') {
      if (accountSavePromise) await accountSavePromise;
      await workspaceRequest('/api/account/sign-out', 'POST', { workspaceId: accountSession.workspaceId });
      const key = workspaceStorageKey();
      if (!accountPending && !accountConflict) {
        try { localStorage.removeItem(key); } catch {}
      }
      accountSession = null;
      accountPending = false;
      accountConflict = false;
      syncMode = 'browser';
      loadLocal(); draft = null; cursor = null; evening = false;
      accountMode = 'sign-in';
      location.hash = 'account';
    }
  } catch {
    accountMessage = 'The request could not be completed. Try again.';
  } finally {
    accountBusy = false;
    render();
  }
}
