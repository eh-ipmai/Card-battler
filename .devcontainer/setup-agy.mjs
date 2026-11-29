#!/usr/bin/env node
/**
 * Idempotent GitHub Codespaces setup script for Google Antigravity CLI (`agy`).
 *
 * Responsibilities:
 * 1. Ensure `agy` is installed in `~/.local/bin/agy`.
 * 2. Ensure `~/.local/bin` is added to shell profiles (`~/.bashrc`, `~/.zshrc`).
 * 3. Automatically configure zero-login authentication when GitHub Codespaces
 *    Secrets (`GEMINI_API_KEY`, `AGY_ADC_AUTH`, or `GOOGLE_APPLICATION_CREDENTIALS_JSON`)
 *    are present in the environment — without ever committing secrets to Git.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const INSTALL_URL = 'https://antigravity.google/cli/install.sh';
const PATH_BLOCK_MARKER = '# Antigravity CLI PATH';
const PATH_BLOCK = [
  '',
  PATH_BLOCK_MARKER,
  'case ":$PATH:" in',
  '  *":$HOME/.local/bin:"*) ;;',
  '  *) export PATH="$HOME/.local/bin:$PATH" ;;',
  'esac',
  '',
].join('\n');

/**
 * Safely read and parse a JSON object file. Returns `{}` if the file does not exist.
 * Throws if the file exists with invalid JSON or a non-object root so we never clobber user data.
 */
export function readJsonObject(filePath) {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  if (!raw) {
    return {};
  }
  const parsed = JSON.parse(raw);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Expected JSON object in ${filePath}`);
  }
  return parsed;
}

/**
 * Write a JSON object atomically-ish with restrictive permissions.
 */
export function writeJsonObject(filePath, data, mode = 0o600) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, {
    encoding: 'utf8',
    mode,
  });
  try {
    fs.chmodSync(filePath, mode);
  } catch {
    // Ignore chmod failures on filesystems that do not support POSIX modes.
  }
}

/**
 * Ensure `~/.local/bin` is added to a shell rc file idempotently.
 */
export function ensurePathInShellProfile(profilePath) {
  const existing = fs.existsSync(profilePath)
    ? fs.readFileSync(profilePath, 'utf8')
    : '';

  if (
    existing.includes(PATH_BLOCK_MARKER) ||
    existing.includes('$HOME/.local/bin') ||
    existing.includes('${HOME}/.local/bin')
  ) {
    return false;
  }

  fs.mkdirSync(path.dirname(profilePath), { recursive: true });
  fs.appendFileSync(profilePath, PATH_BLOCK, 'utf8');
  return true;
}

/**
 * Check whether the `agy` binary is already installed.
 */
export function isAgyInstalled(homeDir, checkInPath = defaultCheckInPath) {
  const localBin = path.join(homeDir, '.local', 'bin', 'agy');
  try {
    fs.accessSync(localBin, fs.constants.X_OK);
    return true;
  } catch {
    return checkInPath();
  }
}

function defaultCheckInPath() {
  const result = spawnSync('sh', ['-c', 'command -v agy >/dev/null 2>&1'], {
    stdio: 'ignore',
  });
  return result.status === 0;
}

function defaultRunInstaller() {
  const result = spawnSync(
    'bash',
    ['-lc', `curl -fsSL ${INSTALL_URL} | bash`],
    { stdio: 'inherit' }
  );
  return result.status === 0;
}

/**
 * Configure Antigravity CLI authentication based on environment variables / Codespaces Secrets.
 * Never logs secret values.
 */
export function configureAuthFromEnv(homeDir, env = process.env, log = console.log) {
  const configured = [];

  const geminiApiKey = (env.GEMINI_API_KEY || '').trim();
  if (geminiApiKey) {
    const settingsPath = path.join(
      homeDir,
      '.gemini',
      'antigravity-cli',
      'settings.json'
    );
    const settings = readJsonObject(settingsPath);
    if (settings.modelProvider !== 'gemini') {
      settings.modelProvider = 'gemini';
      writeJsonObject(settingsPath, settings, 0o600);
    }
    configured.push('gemini-api-key');
    log(
      '[agy-setup] Configured Gemini API key auth (GEMINI_API_KEY detected; ready without interactive sign-in).'
    );
  }

  const adcJson = (env.GOOGLE_APPLICATION_CREDENTIALS_JSON || '').trim();
  const adcEnvEnabled =
    (env.AGY_ADC_AUTH || '').trim().toLowerCase() === 'true' ||
    (env.AGY_ADC_AUTH || '').trim() === '1';

  if (adcJson) {
    // Validate JSON syntax before writing, without printing secret contents.
    let parsedAdc;
    try {
      parsedAdc = JSON.parse(adcJson);
    } catch {
      throw new Error(
        'GOOGLE_APPLICATION_CREDENTIALS_JSON is set but is not valid JSON.'
      );
    }

    const adcPath =
      (env.GOOGLE_APPLICATION_CREDENTIALS || '').trim() ||
      path.join(
        homeDir,
        '.config',
        'gcloud',
        'application_default_credentials.json'
      );
    writeJsonObject(adcPath, parsedAdc, 0o600);
    configured.push('adc-credentials-file');
  }

  if (adcJson || adcEnvEnabled) {
    const configPath = path.join(homeDir, '.gemini', 'config', 'config.json');
    const config = readJsonObject(configPath);
    const userSettings =
      config.userSettings &&
      typeof config.userSettings === 'object' &&
      !Array.isArray(config.userSettings)
        ? { ...config.userSettings }
        : {};

    if (userSettings.enableAdc !== true) {
      userSettings.enableAdc = true;
      config.userSettings = userSettings;
      writeJsonObject(configPath, config, 0o600);
    }
    configured.push('adc');
    log(
      '[agy-setup] Configured Google Cloud ADC auth (ready without interactive sign-in).'
    );
  }

  if (configured.length === 0) {
    log(
      '[agy-setup] No Codespaces auth secret detected (GEMINI_API_KEY / AGY_ADC_AUTH). ' +
        'Existing Codespace OAuth sessions persist across restarts; for automatic login on brand-new Codespaces, see AGY_SETUP.md.'
    );
  }

  return configured;
}

/**
 * Full setup routine: install agy if missing, ensure PATH, and configure auth from env.
 */
export function runSetup(options = {}) {
  const homeDir = options.homeDir || process.env.HOME || os.homedir();
  const env = options.env || process.env;
  const log = options.log || console.log;
  const checkInPath = options.checkInPath || defaultCheckInPath;
  const runInstaller = options.runInstaller || defaultRunInstaller;

  let installedNow = false;
  if (!isAgyInstalled(homeDir, checkInPath)) {
    log('[agy-setup] Installing Antigravity CLI (agy)...');
    const ok = runInstaller();
    if (!ok) {
      throw new Error(
        `Failed to install Antigravity CLI from ${INSTALL_URL}. Run "curl -fsSL ${INSTALL_URL} | bash" manually to retry.`
      );
    }
    installedNow = true;
    log('[agy-setup] Antigravity CLI installed successfully.');
  } else {
    log('[agy-setup] Antigravity CLI (agy) is already installed.');
  }

  ensurePathInShellProfile(path.join(homeDir, '.bashrc'));
  const zshrcPath = path.join(homeDir, '.zshrc');
  if (fs.existsSync(zshrcPath)) {
    ensurePathInShellProfile(zshrcPath);
  }

  const configuredAuth = configureAuthFromEnv(homeDir, env, log);
  return { installedNow, configuredAuth };
}

const isDirectExecution =
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  try {
    runSetup();
  } catch (error) {
    console.error(`[agy-setup] Error: ${error.message}`);
    process.exit(1);
  }
}
