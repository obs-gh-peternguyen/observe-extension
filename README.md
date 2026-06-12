# Observe VS Code Extension

A VS Code extension for browsing and querying your [Observe](https://www.observeinc.com) account directly from the editor.

## Features

- **Login** with email + password (auto-mints a token) or an existing API token
- **Left nav sidebar** with sections for Account, Datasets, Monitors, Alerts, Reference Tables, Service Accounts, and Dataset Query Filters
- **Detail panels** — click any resource to open a full property view on the right
- **OPAL Editor** — Monaco-powered query editor with syntax highlighting, autocomplete, and a time range picker (5m → 30d)
- **Results table** — view query output in a scrollable table with CSV export
- **Credential storage** in `~/.observe/credentials.json` — delete the folder to fully reset

---

## Requirements

| Tool | Version |
|---|---|
| Node.js | 18 or later |
| npm | 9 or later |
| VS Code | 1.85 or later |

---

## Building the `.vsix` Package

A `.vsix` file is the installable package format for VS Code extensions.

### Step 1 — Install dependencies

```bash
cd observe-extension
npm install
```

### Step 2 — Install `vsce` (the VS Code Extension packager)

```bash
npm install --global @vscode/vsce
```

> If you prefer not to install globally, use `npx @vscode/vsce` in place of `vsce` for every command below.

### Step 3 — Package the extension

```bash
vsce package
```

This compiles the TypeScript source via webpack and produces a file named:

```
observe-vscode-0.1.0.vsix
```

in the project root directory.

> **Note:** `vsce package` will warn about the `publisher` field. If you see a prompt asking whether to proceed without a verified publisher, type `y` to continue — this is expected for locally-built extensions.

#### Optional: build a specific version

```bash
vsce package --no-git-tag-version
```

---

## Installing the `.vsix` in VS Code

There are three ways to install a `.vsix` file.

### Option A — Command Palette (recommended)

1. Open VS Code
2. Press `Cmd+Shift+P` (macOS) or `Ctrl+Shift+P` (Windows / Linux)
3. Type **Extensions: Install from VSIX…** and select it
4. Navigate to the `observe-vscode-0.1.0.vsix` file and click **Install**
5. When prompted, click **Reload Window**

### Option B — Extensions sidebar

1. Open the Extensions sidebar (`Cmd+Shift+X` / `Ctrl+Shift+X`)
2. Click the **`···`** menu at the top-right of the sidebar
3. Select **Install from VSIX…**
4. Choose the `.vsix` file
5. Click **Reload Window** when prompted

### Option C — Command line

```bash
code --install-extension observe-vscode-0.1.0.vsix
```

Then restart or reload VS Code.

---

## First-Time Setup

After installing and reloading:

1. Click the **Observe** icon (eye/circle) in the Activity Bar on the left
2. You will be prompted to log in. You can also run **Observe: Login** from the Command Palette (`Cmd+Shift+P`)
3. Choose your login method:
   - **Email + Password** — enters your Observe credentials; a token is minted automatically
   - **Account ID + Token** — paste an existing API token from Observe Settings → Auth Tokens

Your credentials are saved to `~/.observe/credentials.json` (never your password).

---

## Credential Storage

| File | Purpose |
|---|---|
| `~/.observe/credentials.json` | Stores customer ID, domain, and API token |

The file is written with mode `600` (owner read/write only). To fully reset the extension and start over:

```bash
rm -rf ~/.observe
```

Then run **Observe: Login** again from the Command Palette.

---

## Development Workflow

To work on the extension source and test changes without packaging:

```bash
# Install dependencies (once)
npm install

# Compile in watch mode
npm run watch
```

Then in VS Code:

1. Open the `observe-extension` folder
2. Press **F5** to launch an Extension Development Host window
3. The Observe icon will appear in the Activity Bar of the new window

---

## Updating the Extension

To update to a new build:

1. Run `vsce package` again to produce a new `.vsix`
2. Install it via any of the methods above — VS Code will replace the existing version

---

## Troubleshooting

| Problem | Fix |
|---|---|
| "Not logged in" error | Run **Observe: Login** from the Command Palette |
| Login fails with wrong credentials | Double-check your Customer ID (numeric) and domain |
| Credentials appear stale or broken | Delete `~/.observe` and log in again |
| Extension not visible after install | Run **Developer: Reload Window** from the Command Palette |
| OPAL query returns 401 | Your token may have expired — log out and log in again |
