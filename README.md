# Card-battler

An animated tactical turn-based card battler built with Vite, TypeScript, HTML5 Canvas VFX, and Web Audio chiptune sound & music, designed for desktop browsers and iPad touch play.

## Features
- **11 Mono-Color 24-Card Decks** across 7 factions (`Fire`, `Water`, `Nature`, `Tech`, `Shadow`, `Ninja`, `Light`), including parody and elemental starter decks.
- **VS AI & Local 1v1 Modes**: Play against a paced tactical AI (`Chill`, `Tactical`, `Ruthless`) or local Pass & Play, with deck inspection and mana-curve previews in the Setup Lobby.
- **Tactical Keywords & Artifacts**: `Guard`, `Haste`, `Ranged`, `Pierce`, plus triggered Artifacts and targeted/AoE Spells.
- **60fps Canvas VFX & Retro Audio**: Per-card spell/attack particle effects, targeting arcs, damage popups, and a toggleable 8-bar D-minor Web Audio battle BGM loop.

## Commands
- `npm run dev` — Start the Vite dev server
- `npm test` — Run unit tests (`vitest run`)
- `npm run lint` — Run ESLint across `src/`
- `npm run build` — Type-check (`tsc`) and build production bundle to `dist/`
- `npm run preview` — Preview the production build locally
- `node scripts/optimize-jpg-assets.mjs` — Optimize `.jpg` art assets under `public/assets/`
- `node scripts/simulate-balance.mjs --games 50 --difficulty ruthless` — Run a 5,500-game round-robin AI balance & diversity simulation

## Architecture
- `src/data/cards.json` — Human-readable card definitions and starter decklists
- `src/engine/` — Pure game rules (`GameEngine.ts`, `AiOpponent.ts`, `cardLoader.ts`, `EventBus.ts`)
- `src/ui/` — Presentation layer (`SetupScreen.ts`, `ArenaUI.ts`, `VfxLayer.ts`, `RetroAudio.ts`, `hud.css`)
- `public/assets/` — Card art, mage portraits, unit spritesheets, and arena background
- `NEXT_STEPS.md` — Current art-upgrade progress and upcoming roadmap
