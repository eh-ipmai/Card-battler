# Antigravity CLI (`agy`) Setup for GitHub Codespaces

This guide covers how **Google Antigravity CLI (`agy`)** is automatically installed, configured, and kept logged in whenever you start up a GitHub Codespace for **Card-battler**.

---

## Automatic Install & Startup Check (Already Enabled)

This repository's [`.devcontainer/devcontainer.json`](.devcontainer/devcontainer.json) runs [`.devcontainer/setup-agy.mjs`](.devcontainer/setup-agy.mjs) automatically on both container creation (`postCreateCommand`) and every Codespace startup (`postStartCommand`):

1. **Installs `agy`** into `~/.local/bin/agy` if it is not already installed.
2. **Adds `~/.local/bin` to `PATH`** in both `remoteEnv` and your shell profile (`~/.bashrc` / `~/.zshrc`).
3. **Configures automatic authentication** whenever GitHub Codespaces Secrets are present—without ever committing credentials to Git.

> **Existing Codespaces:** To pick up the updated devcontainer configuration immediately, open the Command Palette and run **Codespaces: Rebuild Container**, or run `node .devcontainer/setup-agy.mjs` in the terminal.

---

## Automatic Zero-Login Startup in Codespaces

Never commit API keys or OAuth tokens into Git. Instead, pick whichever sign-in option fits your account:

### Option A: Zero-Login on *Every* New Codespace (Gemini API Key — Recommended)

If you want every brand-new Codespace or container rebuild to start with `agy` **already logged in and ready to go** without opening a browser:

1. Create a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey).
2. In GitHub, open **Settings → Codespaces → Secrets → New secret**:
   - **Name:** `GEMINI_API_KEY`
   - **Value:** your Gemini API key
   - **Repository access:** select **`Card-battler`**
   *(Alternatively, when creating a Codespace via **Code → Codespaces → New with options**, GitHub will display an optional `GEMINI_API_KEY` field automatically.)*
3. Start (or restart) your Codespace. `.devcontainer/setup-agy.mjs` detects `GEMINI_API_KEY` and automatically configures `~/.gemini/antigravity-cli/settings.json` with `"modelProvider": "gemini"`.
4. Run `agy` — no browser login prompt required.

### Option B: Zero-Login for Google Cloud / Enterprise Accounts (ADC)

For Gemini Enterprise or GCP pay-as-you-go accounts, add these **GitHub Codespaces Secrets** scoped to `Card-battler`:

- **`GOOGLE_APPLICATION_CREDENTIALS_JSON`**: Contents of your Application Default Credentials JSON. `.devcontainer/setup-agy.mjs` writes it securely (`chmod 600`) to `~/.config/gcloud/application_default_credentials.json` and sets `userSettings.enableAdc: true` in `~/.gemini/config/config.json`.
- **`AGY_ADC_AUTH`** *(optional)*: Set to `true` if you supply credentials via `gcloud auth application-default login` or `GOOGLE_APPLICATION_CREDENTIALS`.

### Option C: Personal Google Account OAuth (Free / Pro / Ultra Subscription)

If you prefer signing in with your personal Google subscription instead of a Gemini API key:

1. Sign in once by running `agy` and opening the printed Google sign-in URL in your browser (iPad Safari or desktop).
2. **Resume your existing Codespace** (instead of creating a brand-new Codespace each time). GitHub Codespaces persists your container filesystem—including `~/.local/bin/agy` and `~/.gemini/`—so you remain installed and logged in across stop/start cycles.

---

## Manual Install or Update

If you ever want to install or update `agy` manually in a Codespace terminal:

```bash
curl -fsSL https://antigravity.google/cli/install.sh | bash
```

Or re-run the repo setup script directly:

```bash
node .devcontainer/setup-agy.mjs
```

Verify installation:

```bash
agy --version
```

---

## Optional: Auto-Install Across *All* Your Repositories (Dotfiles)

If you want `agy` installed in every GitHub Codespace across *all* your repositories:

1. Create a GitHub repo (for example, `dotfiles`) with an `install.sh` script:
   ```bash
   #!/usr/bin/env bash
   set -euo pipefail
   if ! command -v agy >/dev/null 2>&1; then
     curl -fsSL https://antigravity.google/cli/install.sh | bash
   fi
   ```
2. In GitHub **Settings → Codespaces → Dotfiles**, enable **Automatically install dotfiles** and select your `dotfiles` repository.

---

## Local Windows PC Install (Optional)

- **PowerShell:**
  ```powershell
  irm https://antigravity.google/cli/install.ps1 | iex
  ```
- **Command Prompt (CMD):**
  ```cmd
  curl -fsSL https://antigravity.google/cli/install.cmd -o install.cmd && install.cmd && del install.cmd
  ```

---

## Troubleshooting

- **`agy: command not found`:** Open a new terminal tab or run `export PATH="$HOME/.local/bin:$PATH"`.
- **Still prompted to sign in after adding `GEMINI_API_KEY`:** Restart the Codespace so GitHub injects the new secret into the container environment, then verify `echo "${GEMINI_API_KEY:+set}"` prints `set` and re-run `node .devcontainer/setup-agy.mjs`.
- **Exit `agy`:** Type `/exit` or press `Ctrl+D` twice.
- **Official Docs:** [Antigravity Getting Started](https://antigravity.google/docs/getting-started) · [CLI Reference](https://antigravity.google/docs/cli/reference)
