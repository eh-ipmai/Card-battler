# Card-battler
An animated tactical card battler

## Codespaces / local development

Create a Codespace (or reopen in the dev container). The Node 20 container runs
`.devcontainer/setup.sh` once on creation to install npm dependencies and Google's
Antigravity CLI. No servers or interactive sign-in run during container startup.

Run `npm run dev`, then open forwarded port **5173**. On iPad Safari, open the
forwarded URL in a separate tab for split-screen editing and playtesting. Keep the
port private. Locally, open `http://localhost:5173`.

- `npm run typecheck`: strict TypeScript checks.
- `npm run build`: typecheck and build to `dist/`.
- `npm run preview`: serve the production build (default port 4173).

## Antigravity

Setup uses the [official Google installer](https://antigravity.google/docs/getting-started?tab=cli),
not the unrelated npm package named `agy`. It installs to `~/.local/bin` and copies
the executable to `/usr/local/bin` for global access. The user-local directory is
also added to bash and zsh PATHs. Run `agy --version` to verify, then launch `agy`
in the repository terminal and complete any interactive authentication there.
Do not commit credentials or `.env` files.

CLI download/install and version checks have time limits; an unavailable installer
produces a warning without blocking the app setup. Rerun
`bash .devcontainer/setup.sh` to retry. The official manual installation command is:

```sh
curl -fsSL https://antigravity.google/cli/install.sh | bash
```

## Starter architecture

- `BRD.md` is intentionally empty for the Business Requirements Document.
- `src/types/game.ts` defines mages, discriminated card types, keywords, phases,
  state snapshots, and typed arena event hooks.
- `src/data/cards.json` contains two starter creatures.
- `src/engine/gameEngine.ts` is a deterministic, UI-independent phase machine with
  event subscriptions and unsubscribe callbacks. It advances Start → Draw → Main
  → Combat → End → Start, alternating the active mage when a new turn starts.
  Card play, combat rules, mana changes, and networking are not implemented yet.
- `src/components/ArenaHUD.tsx` receives state and UI callbacks; theme tokens and
  lightweight CSS transitions live in `src/styles/hud.css`, with reduced-motion
  support and touch-sized controls.
- `public/assets/cards/` and `public/assets/mages/` are ready for PNG sprites,
  referenced by paths such as `/assets/cards/ember-fox.png`.
