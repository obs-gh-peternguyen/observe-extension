import * as vscode from 'vscode';
import {
  loadCredentials,
  saveCredentials,
  clearCredentials,
  Credentials,
} from '../auth/credentialStore';
import { ObserveClient } from '../api/observeClient';
import { openResourcePanel } from '../panels/ResourceListPanel';
import { openOpalPanel } from '../panels/OpalPanel';
import { ObserveTreeItem } from '../treeview/treeItems';

type Screen = 'welcome' | 'email' | 'token' | 'loading' | 'nav';

export class SidebarProvider implements vscode.WebviewViewProvider {
  public static readonly viewId = 'observeExplorer';

  private _view?: vscode.WebviewView;
  private _credentials: Credentials | null = null;

  constructor(private readonly _context: vscode.ExtensionContext) {
    const saved = loadCredentials();
    if (saved) {
      this._credentials = saved;
    }
  }

  public isLoggedIn(): boolean {
    return this._credentials !== null;
  }

  // ── VS Code calls this when the webview panel is first shown ────────────
  resolveWebviewView(
    webviewView: vscode.WebviewView,
    _ctx: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ): void {
    this._view = webviewView;
    webviewView.webview.options = { enableScripts: true };

    // Render the correct initial screen
    this._show(this._credentials ? 'nav' : 'welcome');

    // Handle messages sent from the webview JS
    webviewView.webview.onDidReceiveMessage(async (msg: Record<string, string>) => {
      switch (msg.command) {
        case 'showScreen':
          this._show(msg.screen as Screen);
          break;

        case 'loginEmail':
          await this._loginEmail(msg.customerId, msg.email, msg.password);
          break;

        case 'loginToken':
          await this._loginToken(msg.customerId, msg.domain, msg.token);
          break;

        case 'logout':
          this._logout();
          break;

        case 'openOpal':
          openOpalPanel(this._context);
          break;

        case 'openResource':
          this._openResource(msg.kind, msg.label);
          break;
      }
    });
  }

  // ── Auth actions ────────────────────────────────────────────────────────

  private async _loginEmail(
    customerId: string,
    email: string,
    password: string
  ): Promise<void> {
    this._show('loading', 'Signing in…');

    try {
      // POST /v1/login  →  { ok: true, access_key: "..." }
      const tempClient = new ObserveClient({
        customerId,
        domain: 'observeinc.com',
        token: '',
      });
      const token = await tempClient.login(email, password);

      const creds: Credentials = {
        customerId,
        domain: 'observeinc.com',
        token,
        userEmail: email,
      };
      saveCredentials(creds);
      this._credentials = creds;
      this._show('nav');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this._show('email', undefined, `Login failed: ${msg}`);
    }
  }

  private async _loginToken(
    customerId: string,
    domain: string,
    token: string
  ): Promise<void> {
    const resolvedDomain = domain.trim() || 'observeinc.com';
    this._show('loading', 'Verifying credentials…');

    try {
      // Verify the token actually works by making a real API call
      const client = new ObserveClient({ customerId, domain: resolvedDomain, token });
      await client.listMonitors(); // will throw on 401/403

      const creds: Credentials = { customerId, domain: resolvedDomain, token };
      saveCredentials(creds);
      this._credentials = creds;
      this._show('nav');
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      // If it's a non-auth error (e.g. 404 on this account having no monitors),
      // still accept it — only reject on explicit auth failures
      if (raw.includes('HTTP 401') || raw.includes('HTTP 403')) {
        this._show('token', undefined, `Invalid credentials: ${raw}`);
      } else {
        // Non-auth error means the token reached the server — accept it
        const creds: Credentials = { customerId, domain: resolvedDomain, token };
        saveCredentials(creds);
        this._credentials = creds;
        this._show('nav');
      }
    }
  }

  private _logout(): void {
    clearCredentials();
    this._credentials = null;
    this._show('welcome');
  }

  private _openResource(kind: string, label: string): void {
    if (!this._credentials) { return; }
    const item = new ObserveTreeItem(
      label,
      kind as never,
      kind,
      vscode.TreeItemCollapsibleState.None
    );
    openResourcePanel(this._context, item);
  }

  // ── Render helpers ──────────────────────────────────────────────────────

  private _show(screen: Screen, message?: string, error?: string): void {
    if (!this._view) { return; }
    switch (screen) {
      case 'welcome': this._view.webview.html = welcomeHtml(); break;
      case 'email':   this._view.webview.html = emailFormHtml(error); break;
      case 'token':   this._view.webview.html = tokenFormHtml(error); break;
      case 'loading': this._view.webview.html = loadingHtml(message ?? 'Loading…'); break;
      case 'nav':     this._view.webview.html = navHtml(this._credentials!); break;
    }
  }
}

// ── CSP + shared CSS ────────────────────────────────────────────────────────

function csp(): string {
  return `<meta http-equiv="Content-Security-Policy"
    content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline';">`;
}

const BASE_CSS = `
<style>
:root {
  --bg:          var(--vscode-sideBar-background);
  --fg:          var(--vscode-sideBar-foreground, var(--vscode-foreground));
  --desc:        var(--vscode-descriptionForeground);
  --border:      var(--vscode-panel-border, rgba(128,128,128,0.25));
  --input-bg:    var(--vscode-input-background);
  --input-fg:    var(--vscode-input-foreground);
  --input-bd:    var(--vscode-input-border, transparent);
  --focus:       var(--vscode-focusBorder, #4fc3f7);
  --btn-bg:      var(--vscode-button-background, #0e639c);
  --btn-fg:      var(--vscode-button-foreground, #fff);
  --btn-hover:   var(--vscode-button-hoverBackground, #1177bb);
  --btn2-bg:     var(--vscode-button-secondaryBackground, #3a3d41);
  --btn2-fg:     var(--vscode-button-secondaryForeground, #ccc);
  --btn2-hover:  var(--vscode-button-secondaryHoverBackground, #45494e);
  --nav-hover:   var(--vscode-list-hoverBackground);
  --err-bg:      var(--vscode-inputValidation-errorBackground, #5a1d1d);
  --err-bd:      var(--vscode-inputValidation-errorBorder, #be1100);
  --accent:      #4fc3f7;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  background: var(--bg); color: var(--fg);
  font-family: var(--vscode-font-family, -apple-system, system-ui, sans-serif);
  font-size: 13px; line-height: 1.5;
}
.wrap { padding: 14px; }
.logo {
  display: flex; align-items: center; gap: 10px;
  margin-bottom: 18px;
}
.logo-svg circle { }
.logo-title { font-size: 15px; font-weight: 700; letter-spacing: -0.01em; }
.logo-sub { font-size: 11px; color: var(--desc); }
.section { margin-bottom: 12px; }
label {
  display: block; font-size: 10px; font-weight: 600;
  text-transform: uppercase; letter-spacing: 0.07em;
  color: var(--desc); margin-bottom: 5px;
}
input {
  width: 100%; padding: 6px 9px;
  background: var(--input-bg); color: var(--input-fg);
  border: 1px solid var(--input-bd); border-radius: 3px;
  font-size: 12px; font-family: inherit; outline: none;
}
input:focus { border-color: var(--focus); }
.hint { font-size: 10px; color: var(--desc); margin-top: 4px; }
.btn {
  display: block; width: 100%; padding: 7px 12px;
  border: none; border-radius: 3px; cursor: pointer;
  font-size: 12px; font-weight: 600; font-family: inherit;
  text-align: center;
}
.btn-primary { background: var(--btn-bg); color: var(--btn-fg); }
.btn-primary:hover { background: var(--btn-hover); }
.btn-secondary { background: var(--btn2-bg); color: var(--btn2-fg); margin-top: 7px; }
.btn-secondary:hover { background: var(--btn2-hover); }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }
.error {
  background: var(--err-bg); border: 1px solid var(--err-bd);
  border-radius: 3px; padding: 8px 10px;
  font-size: 11px; margin-bottom: 12px; word-break: break-word;
}
.divider {
  border: none; border-top: 1px solid var(--border);
  margin: 14px 0;
}
</style>`;

// ── Screen: Welcome ─────────────────────────────────────────────────────────

function welcomeHtml(): string {
  return `<!DOCTYPE html><html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${csp()}
<title>Observe</title>
${BASE_CSS}
<style>
.welcome-header {
  text-align: center; padding: 20px 14px 14px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 18px;
}
.welcome-icon { margin-bottom: 10px; }
.welcome-title { font-size: 16px; font-weight: 700; margin-bottom: 4px; }
.welcome-desc { font-size: 12px; color: var(--desc); line-height: 1.5; }
.btn-welcome {
  display: flex; align-items: center; gap: 10px;
  width: 100%; padding: 11px 14px;
  background: var(--btn-bg); color: var(--btn-fg);
  border: none; border-radius: 4px; cursor: pointer;
  font-size: 13px; font-weight: 600; font-family: inherit;
  margin-bottom: 8px; text-align: left;
}
.btn-welcome:hover { background: var(--btn-hover); }
.btn-welcome.secondary {
  background: var(--btn2-bg); color: var(--btn2-fg);
}
.btn-welcome.secondary:hover { background: var(--btn2-hover); }
.btn-icon { font-size: 16px; flex-shrink: 0; }
.btn-text { flex: 1; }
.btn-label { font-weight: 600; font-size: 12px; }
.btn-desc { font-size: 10px; opacity: 0.8; font-weight: 400; margin-top: 1px; }
.footer { padding: 0 14px; font-size: 10px; color: var(--desc); text-align: center; }
</style>
</head><body>

<div class="welcome-header">
  <div class="welcome-icon">
    <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
      <circle cx="20" cy="20" r="18" stroke="#4fc3f7" stroke-width="2.5"/>
      <circle cx="20" cy="20" r="9" fill="#4fc3f7" opacity="0.9"/>
      <circle cx="20" cy="20" r="4" fill="#1e1e1e"/>
    </svg>
  </div>
  <div class="welcome-title">Welcome to Observe</div>
  <div class="welcome-desc">Connect to your Observe account to<br>browse datasets, monitors, and run OPAL queries.</div>
</div>

<div class="wrap" style="padding-top:0">
  <button class="btn-welcome" onclick="go('email')">
    <span class="btn-icon">✉</span>
    <div class="btn-text">
      <div class="btn-label">Sign in with Email</div>
      <div class="btn-desc">Use your Observe email address and password</div>
    </div>
    <span>›</span>
  </button>

  <button class="btn-welcome secondary" onclick="go('token')">
    <span class="btn-icon">🔑</span>
    <div class="btn-text">
      <div class="btn-label">Sign in with API Token</div>
      <div class="btn-desc">Use a token from Settings → Auth Tokens</div>
    </div>
    <span>›</span>
  </button>
</div>

<div class="footer">Credentials are stored in ~/.observe and never leave your machine.</div>

<script>
const vscode = acquireVsCodeApi();
function go(screen) { vscode.postMessage({ command: 'showScreen', screen }); }
</script>
</body></html>`;
}

// ── Screen: Email form ──────────────────────────────────────────────────────

function emailFormHtml(error?: string): string {
  const errBlock = error
    ? `<div class="error">${escHtml(error)}</div>`
    : '';
  return `<!DOCTYPE html><html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${csp()}
<title>Observe — Sign In</title>
${BASE_CSS}
</head><body>
<div class="wrap">
  <div class="logo">
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="10" stroke="#4fc3f7" stroke-width="2"/>
      <circle cx="12" cy="12" r="5" fill="#4fc3f7" opacity="0.9"/>
      <circle cx="12" cy="12" r="2" fill="#1e1e1e"/>
    </svg>
    <div><div class="logo-title">Sign In</div><div class="logo-sub">Email &amp; Password</div></div>
  </div>

  ${errBlock}

  <div class="section">
    <label for="cid">Observe Customer ID</label>
    <input id="cid" type="text" placeholder="e.g. 123456789012" inputmode="numeric"
           autocomplete="off" autocorrect="off" spellcheck="false"/>
    <div class="hint">The numeric ID in your Observe URL</div>
  </div>

  <div class="section">
    <label for="email">Email Address</label>
    <input id="email" type="email" placeholder="you@example.com" autocomplete="email"/>
  </div>

  <div class="section">
    <label for="pw">Password</label>
    <input id="pw" type="password" placeholder="••••••••" autocomplete="current-password"/>
  </div>

  <button class="btn btn-primary" id="signin-btn" onclick="submit()">Sign In</button>
  <button class="btn btn-secondary" onclick="back()">← Back</button>
</div>

<script>
const vscode = acquireVsCodeApi();

document.addEventListener('keydown', function(e) {
  if (e.key === 'Enter') { submit(); }
});

function submit() {
  const customerId = document.getElementById('cid').value.trim();
  const email      = document.getElementById('email').value.trim();
  const password   = document.getElementById('pw').value;

  if (!customerId) { flash('cid', 'Enter your Customer ID'); return; }
  if (!email)      { flash('email', 'Enter your email address'); return; }
  if (!password)   { flash('pw', 'Enter your password'); return; }

  document.getElementById('signin-btn').disabled = true;
  document.getElementById('signin-btn').textContent = 'Signing in…';

  vscode.postMessage({ command: 'loginEmail', customerId, email, password });
}

function flash(id, msg) {
  const el = document.getElementById(id);
  el.style.borderColor = 'var(--err-bd)';
  el.focus();
  el.title = msg;
}

function back() { vscode.postMessage({ command: 'showScreen', screen: 'welcome' }); }
</script>
</body></html>`;
}

// ── Screen: API Token form ──────────────────────────────────────────────────

function tokenFormHtml(error?: string): string {
  const errBlock = error
    ? `<div class="error">${escHtml(error)}</div>`
    : '';
  return `<!DOCTYPE html><html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${csp()}
<title>Observe — API Token</title>
${BASE_CSS}
</head><body>
<div class="wrap">
  <div class="logo">
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="10" stroke="#4fc3f7" stroke-width="2"/>
      <circle cx="12" cy="12" r="5" fill="#4fc3f7" opacity="0.9"/>
      <circle cx="12" cy="12" r="2" fill="#1e1e1e"/>
    </svg>
    <div><div class="logo-title">Sign In</div><div class="logo-sub">API Token</div></div>
  </div>

  ${errBlock}

  <div class="section">
    <label for="cid">Observe Customer ID</label>
    <input id="cid" type="text" placeholder="e.g. 123456789012" inputmode="numeric"
           autocomplete="off" autocorrect="off" spellcheck="false"/>
    <div class="hint">The numeric ID in your Observe URL</div>
  </div>

  <div class="section">
    <label for="domain">Domain</label>
    <input id="domain" type="text" value="observeinc.com" autocomplete="off"/>
    <div class="hint">Change only for regional clusters, e.g. eu-1.observeinc.com</div>
  </div>

  <div class="section">
    <label for="token">API Token</label>
    <input id="token" type="password" placeholder="Paste token from Settings → Auth Tokens"
           autocomplete="off"/>
  </div>

  <button class="btn btn-primary" id="connect-btn" onclick="submit()">Connect</button>
  <button class="btn btn-secondary" onclick="back()">← Back</button>
</div>

<script>
const vscode = acquireVsCodeApi();

document.addEventListener('keydown', function(e) {
  if (e.key === 'Enter') { submit(); }
});

function submit() {
  const customerId = document.getElementById('cid').value.trim();
  const domain     = document.getElementById('domain').value.trim();
  const token      = document.getElementById('token').value.trim();

  if (!customerId) { flash('cid',   'Enter your Customer ID'); return; }
  if (!token)      { flash('token', 'Paste your API token');   return; }

  document.getElementById('connect-btn').disabled = true;
  document.getElementById('connect-btn').textContent = 'Verifying…';

  vscode.postMessage({ command: 'loginToken', customerId, domain, token });
}

function flash(id, msg) {
  const el = document.getElementById(id);
  el.style.borderColor = 'var(--err-bd)';
  el.focus();
  el.title = msg;
}

function back() { vscode.postMessage({ command: 'showScreen', screen: 'welcome' }); }
</script>
</body></html>`;
}

// ── Screen: Loading ─────────────────────────────────────────────────────────

function loadingHtml(message: string): string {
  return `<!DOCTYPE html><html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${csp()}
<title>Observe</title>
${BASE_CSS}
<style>
.loading {
  display: flex; flex-direction: column;
  align-items: center; justify-content: center;
  height: 160px; gap: 14px; color: var(--desc);
  font-size: 12px;
}
.spinner {
  width: 24px; height: 24px;
  border: 3px solid var(--border);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
</style>
</head><body>
<div class="loading">
  <div class="spinner"></div>
  <span>${escHtml(message)}</span>
</div>
</body></html>`;
}

// ── Screen: Nav (logged in) ─────────────────────────────────────────────────

function navHtml(creds: Credentials): string {
  const displayName = creds.userEmail ?? `Account ${creds.customerId}`;
  const subdomain   = `${creds.customerId}.${creds.domain}`;

  const resources: Array<{ icon: string; label: string; kind: string; desc: string }> = [
    { icon: '👤', label: 'Account',               kind: 'account',         desc: 'Connection details' },
    { icon: '🗄',  label: 'Datasets',              kind: 'datasets',        desc: 'All datasets' },
    { icon: '📡', label: 'Monitors',              kind: 'monitors',        desc: 'Monitor list and rules' },
    { icon: '🔔', label: 'Alerts',                kind: 'alerts',          desc: 'Recent monitor alerts' },
    { icon: '📋', label: 'Reference Tables',      kind: 'referenceTables', desc: 'Reference tables' },
    { icon: '🔑', label: 'Service Accounts',      kind: 'serviceAccounts', desc: 'Service accounts' },
    { icon: '🔍', label: 'Query Filters',         kind: 'queryFilters',    desc: 'Dataset query filters' },
  ];

  const navRows = resources.map(r => `
    <button class="nav-item" onclick="openResource('${r.kind}','${escHtml(r.label)}')" title="${escHtml(r.desc)}">
      <span class="nav-icon">${r.icon}</span>
      <span class="nav-label">${escHtml(r.label)}</span>
      <span class="nav-arrow">›</span>
    </button>`).join('');

  return `<!DOCTYPE html><html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${csp()}
<title>Observe</title>
${BASE_CSS}
<style>
/* Account bar */
.account-bar {
  display: flex; align-items: center; gap: 8px;
  padding: 9px 12px; border-bottom: 1px solid var(--border);
}
.status-dot {
  width: 7px; height: 7px; border-radius: 50%;
  background: #4caf50; flex-shrink: 0;
}
.account-info { flex: 1; min-width: 0; overflow: hidden; }
.account-name {
  font-size: 12px; font-weight: 600;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.account-host { font-size: 10px; color: var(--desc); }
.logout-btn {
  background: transparent; border: none;
  color: var(--desc); cursor: pointer;
  padding: 3px 6px; border-radius: 3px; font-size: 11px;
  flex-shrink: 0;
}
.logout-btn:hover { color: var(--fg); background: var(--nav-hover); }

/* OPAL button */
.opal-wrap { padding: 10px 10px 4px; }
.opal-btn {
  display: flex; align-items: center; justify-content: center; gap: 8px;
  width: 100%; padding: 9px 12px;
  background: var(--btn-bg); color: var(--btn-fg);
  border: none; border-radius: 4px; cursor: pointer;
  font-size: 12px; font-weight: 700; font-family: inherit;
  letter-spacing: 0.02em;
}
.opal-btn:hover { background: var(--btn-hover); }

/* Section label */
.section-hdr {
  padding: 10px 12px 4px;
  font-size: 10px; font-weight: 700;
  text-transform: uppercase; letter-spacing: 0.08em;
  color: var(--desc);
}

/* Nav items */
.nav-item {
  display: flex; align-items: center; gap: 8px;
  width: 100%; padding: 7px 12px;
  background: transparent; border: none;
  color: var(--fg); cursor: pointer; font-family: inherit; font-size: 12px;
  text-align: left;
}
.nav-item:hover { background: var(--nav-hover); }
.nav-icon { font-size: 13px; opacity: 0.75; width: 16px; text-align: center; flex-shrink: 0; }
.nav-label { flex: 1; }
.nav-arrow { color: var(--desc); opacity: 0.45; font-size: 14px; }
</style>
</head><body>

<!-- Account header -->
<div class="account-bar">
  <div class="status-dot"></div>
  <div class="account-info">
    <div class="account-name" title="${escHtml(displayName)}">${escHtml(displayName)}</div>
    <div class="account-host">${escHtml(subdomain)}</div>
  </div>
  <button class="logout-btn" onclick="logout()" title="Sign out">Sign out</button>
</div>

<!-- OPAL Editor -->
<div class="opal-wrap">
  <button class="opal-btn" onclick="openOpal()">
    ⌨&nbsp; Open OPAL Editor
  </button>
</div>

<!-- Resource nav -->
<div class="section-hdr">Resources</div>
${navRows}

<script>
const vscode = acquireVsCodeApi();
function openOpal()                { vscode.postMessage({ command: 'openOpal' }); }
function openResource(kind, label) { vscode.postMessage({ command: 'openResource', kind, label }); }
function logout()                  { vscode.postMessage({ command: 'logout' }); }
</script>
</body></html>`;
}

// ── Util ────────────────────────────────────────────────────────────────────

function escHtml(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
