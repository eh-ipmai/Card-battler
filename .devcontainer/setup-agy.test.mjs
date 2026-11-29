// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  configureAuthFromEnv,
  ensurePathInShellProfile,
  runSetup,
} from './setup-agy.mjs';

const tempDirs = [];

function createTempHome() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-setup-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe('.devcontainer/devcontainer.json', () => {
  it('is valid JSON with setup-agy configured for create and start', () => {
    const devcontainerPath = path.resolve('.devcontainer/devcontainer.json');
    const raw = fs.readFileSync(devcontainerPath, 'utf8');
    const parsed = JSON.parse(raw);

    expect(parsed.postCreateCommand.agy).toBe('node .devcontainer/setup-agy.mjs');
    expect(parsed.postStartCommand).toBe('node .devcontainer/setup-agy.mjs');
    expect(parsed.remoteEnv.PATH).toContain('/home/node/.local/bin');
    expect(parsed.secrets.GEMINI_API_KEY).toBeDefined();
  });
});

describe('.devcontainer/setup-agy.mjs', () => {
  it('adds ~/.local/bin to shell profile idempotently', () => {
    const home = createTempHome();
    const bashrc = path.join(home, '.bashrc');

    expect(ensurePathInShellProfile(bashrc)).toBe(true);
    const first = fs.readFileSync(bashrc, 'utf8');
    expect(first).toContain('$HOME/.local/bin');

    expect(ensurePathInShellProfile(bashrc)).toBe(false);
    expect(fs.readFileSync(bashrc, 'utf8')).toBe(first);
  });

  it('configures modelProvider=gemini when GEMINI_API_KEY is present while preserving existing settings', () => {
    const home = createTempHome();
    const settingsPath = path.join(
      home,
      '.gemini',
      'antigravity-cli',
      'settings.json'
    );
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
    fs.writeFileSync(
      settingsPath,
      JSON.stringify({ theme: 'dark' }, null, 2),
      'utf8'
    );

    const logs = [];
    const configured = configureAuthFromEnv(
      home,
      { GEMINI_API_KEY: 'test-fake-key-do-not-log' },
      (msg) => logs.push(msg)
    );

    expect(configured).toEqual(['gemini-api-key']);
    expect(logs.join('\n')).not.toContain('test-fake-key-do-not-log');

    const saved = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    expect(saved).toEqual({ theme: 'dark', modelProvider: 'gemini' });
  });

  it('writes ADC credentials and enables enableAdc when GOOGLE_APPLICATION_CREDENTIALS_JSON is set', () => {
    const home = createTempHome();
    const fakeAdc = JSON.stringify({
      type: 'authorized_user',
      client_id: 'fake-client',
    });

    const configured = configureAuthFromEnv(
      home,
      { GOOGLE_APPLICATION_CREDENTIALS_JSON: fakeAdc },
      () => {}
    );

    expect(configured).toEqual(['adc-credentials-file', 'adc']);

    const adcPath = path.join(
      home,
      '.config',
      'gcloud',
      'application_default_credentials.json'
    );
    expect(JSON.parse(fs.readFileSync(adcPath, 'utf8'))).toEqual({
      type: 'authorized_user',
      client_id: 'fake-client',
    });

    const configPath = path.join(home, '.gemini', 'config', 'config.json');
    expect(JSON.parse(fs.readFileSync(configPath, 'utf8'))).toEqual({
      userSettings: { enableAdc: true },
    });
  });

  it('leaves settings untouched when no auth secrets are set', () => {
    const home = createTempHome();
    const configured = configureAuthFromEnv(home, {}, () => {});

    expect(configured).toEqual([]);
    expect(
      fs.existsSync(
        path.join(home, '.gemini', 'antigravity-cli', 'settings.json')
      )
    ).toBe(false);
  });

  it('runs installer only when agy is missing', () => {
    const home = createTempHome();
    let installerCalls = 0;

    const firstRun = runSetup({
      homeDir: home,
      env: {},
      log: () => {},
      checkInPath: () => false,
      runInstaller: () => {
        installerCalls += 1;
        const binDir = path.join(home, '.local', 'bin');
        fs.mkdirSync(binDir, { recursive: true });
        fs.writeFileSync(path.join(binDir, 'agy'), '#!/bin/sh\n', {
          mode: 0o755,
        });
        return true;
      },
    });

    expect(firstRun.installedNow).toBe(true);
    expect(installerCalls).toBe(1);

    const secondRun = runSetup({
      homeDir: home,
      env: {},
      log: () => {},
      checkInPath: () => false,
      runInstaller: () => {
        installerCalls += 1;
        return true;
      },
    });

    expect(secondRun.installedNow).toBe(false);
    expect(installerCalls).toBe(1);
  });
});
