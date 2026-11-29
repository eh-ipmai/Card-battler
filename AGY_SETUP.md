# Antigravity CLI (`agy`) Setup for GitHub Codespaces

This guide covers how **Google Antigravity CLI (`agy`)** stays installed and logged in whenever you work in GitHub Codespaces for **Card-battler**.

---

## Primary Workflow: Personal Google Account (Sign In Once & Resume)

1. **Automatic install:** [`.devcontainer/devcontainer.json`](.devcontainer/devcontainer.json) runs [`.devcontainer/setup-agy.mjs`](.devcontainer/setup-agy.mjs) on container creation (`postCreateCommand`) and every Codespace startup (`postStartCommand`), ensuring `agy` is installed in `~/.local/bin/agy` and available on `PATH`.
2. **Sign in once:** The first time you run `agy` in a Codespace, open the Google sign-in URL printed in the terminal (on desktop or iPad Safari) to link your Google account.
3. **Resume the same Codespace next time:** When you return later, open **Code → Codespaces** on GitHub and click your **existing Codespace** (rather than creating a brand-new one). GitHub Codespaces preserves your container filesystem—including `~/.local/bin/agy` and `~/.gemini/`—so you stay installed and logged in automatically across stop/start cycles.

> **Tip (Retention Period):** Check **GitHub Settings → Codespaces → Default retention period** (up to **30 days**) so your stopped Codespace stays saved between sessions instead of being auto-deleted early.
>
> **Keep credentials out of Git:** Your OAuth session lives in `~/.gemini/` outside the repository and is never committed to Git.

---

## If You Rebuild or Create a Brand-New Codespace

- `agy` is installed and added to `PATH` automatically during container creation via [`.devcontainer/setup-agy.mjs`](.devcontainer/setup-agy.mjs).
- Run `agy` and complete the one-time Google sign-in link in that new Codespace, then resume it going forward.

---

## Optional: Zero-Login on Brand-New Codespaces via GitHub Secrets

If you ever want brand-new Codespaces to skip the one-time Google sign-in link as well, [`.devcontainer/setup-agy.mjs`](.devcontainer/setup-agy.mjs) also supports optional **GitHub Codespaces Secrets** (configured under **GitHub Settings → Codespaces → Secrets** for `Card-battler`):

- **Gemini API Key:** Add `GEMINI_API_KEY` (from [Google AI Studio](https://aistudio.google.com/apikey)) — the startup script automatically sets `"modelProvider": "gemini"` in `~/.gemini/antigravity-cli/settings.json`.
- **Google Cloud / Enterprise ADC:** Add `GOOGLE_APPLICATION_CREDENTIALS_JSON` (and optionally `AGY_ADC_AUTH=true`) — the startup script writes the credentials with `chmod 600` and enables `userSettings.enableAdc: true` in `~/.gemini/config/config.json`.

---

## Manual Install or Update

To install or update `agy` manually at any time:

```bash
curl -fsSL https://antigravity.google/cli/install.sh | bash
```

Verify installation:

```bash
agy --version
```

---

## Troubleshooting

- **`agy: command not found`:** Open a new terminal tab or run `export PATH="$HOME/.local/bin:$PATH"`.
- **Re-run repo setup check:** `node .devcontainer/setup-agy.mjs`
- **Exit `agy`:** Type `/exit` or press `Ctrl+D` twice.
- **Official Docs:** [Antigravity Getting Started](https://antigravity.google/docs/getting-started) · [CLI Reference](https://antigravity.google/docs/cli/reference)
