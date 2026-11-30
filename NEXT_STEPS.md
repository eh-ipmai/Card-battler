# NEXT_STEPS.md — Card-Battler Continuation Guide

Use this file when restarting the Codespace or starting a new AI session so work resumes smoothly with zero lost context.

## Current Project State (Committed & Deployed on `main`)
- **8 Pure Single-Color 24-Card Decks** (strictly enforced by `assertMonoColorDeck` in `src/engine/cardLoader.ts` & `src/engine/GameEngine.ts` since Mana is universal +1/turn):
  1. `starter_zeldo` (**Chronicles of Zeldo: Pot-Smasher's Quest** — `Light` / **Lonk, Hero of Pottery**)
  2. `starter_pokecritters` (**Pocket-Critters: Tall Grass League** — `Nature` / **Trainer Ashy Ketch-All**)
  3. `starter_brickjago` (**Brickjago: Spin-Fu Monastery** — `Ninja` / **Sensei Woo**)
  4. `starter_dimension_c138` (**Dimension C-138: Doc & Marty's Garage** — `Tech` / **Dr. Rickard Burpchez**)
  5. `starter_mono_fire` (**Inferno Vanguard** — `Fire` / **Pyro Mage**)
  6. `starter_mono_water` (**Tidecaller Armada** — `Water` / **Frost Mage**)
  7. `starter_mono_nature` (**Verdant Grove** — `Nature` / **Grove Mage**)
  8. `starter_mono_shadow` (**Nightshade Syndicate** — `Shadow` / **Umbra Mage**)
- **Match Setup Lobby** (`src/ui/SetupScreen.ts`): Choose VS AI (`Chill` / `Tactical` / `Ruthless`) or Local 1v1 Pass & Play, edit Mage names, inspect full 24-card decklists & mana curves.
- **Tactical AI Engine** (`src/engine/AiOpponent.ts`): Paced step-by-step AI opponent while keeping Player 1 locked at the bottom of the screen.
- **60fps Canvas & DOM VFX Engine** (`src/ui/VfxLayer.ts` + `src/ui/RetroAudio.ts` + `src/ui/hud.css`): Signature per-card VFX cues, flying card arcs, defeat shatter ghosts, live targeting energy curve, delayed HP drain trails, Guard block feedback, and victory fireworks.
- **Validation**: `npm run lint && npm test && npm run build` passes cleanly (26/26 tests).

---

## Priority #1 — Finish Tide-Crab-Tier 32-Bit AI Pixel Art for Remaining Cards

**Visual Quality Benchmark**: [`public/assets/cards/water_001.jpg`](public/assets/cards/water_001.jpg) (**Tide Crab**) — ultra-crisp 32-bit dark-fantasy pixel art with luminous runes/rim light, dramatic environment, fine dithering, bold centered silhouette, zero text/borders.

### Already Upgraded to Tide-Crab-Tier `.jpg` Art
- **All 8/8 Mage Portraits** (`p1_mage.jpg`, `p2_mage.jpg`, `zeldo_mage.jpg`, `pokecritters_mage.jpg`, `brickjago_mage.jpg`, `rickard_mage.jpg`, `water_mage.jpg`, `shadow_mage.jpg`) — **100% DONE!**
- **15/109 Cards** (`fire_001..005`, `tech_001..003`, `shadow_001`, `water_001`, `nj_001`, `zl_001`, `zl_002`, `zl_003`, `zl_008`).

### Remaining to Upgrade (94 `.png` Cards)
Image generation paused on `2026-11-30T21:35Z` due to the 5-hour image-generation quota (`HTTP 429 RESOURCE_EXHAUSTED`). All 94 remaining prompts are saved in order inside [`scripts/ai-art-workflow.py`](scripts/ai-art-workflow.py):
- **Chronicles of Zeldo (10 left)**: `zl_004..007`, `zl_009..014`
- **Pocket-Critters (14 left)**: `pk_001..014`
- **Brickjago (13 left)**: `nj_002..014`
- **Dimension C-138 (14 left)**: `rm_001..014`
- **Water (11 left)**: `water_002..012`
- **Nature (12 left)**: `nature_001..012`
- **Fire (7 left)**: `fire_006..012`
- **Shadow (11 left)**: `shadow_002..012`
- **Tech (2 left)**: `tech_004..005`

### How to Resume Immediately After Restart / Quota Reset
1. Tell your assistant: **"Run `scripts/ai-art-workflow.py` using `run_workflow` to continue upgrading the remaining `.png` cards to Tide-Crab-tier `.jpg` pixel art."**
   - The script automatically skips any card already saved as `.jpg`, stops cleanly if quota hits `429` again (each 5-hour quota window upgrades ~10–12 cards), deletes replaced `.png` files, and updates `src/data/cards.json`.
2. After each batch finishes:
   ```bash
   npm run lint && npm test && npm run build
   ```
3. Commit and push to `origin main` for automatic GitHub Pages deployment!

---

## Future Feature Ideas (After Art Pass)
- **Custom Single-Color Deck Builder**: Let players mix-and-match any cards within a single Faction/Color (e.g., combining `Tech` cards from Dimension C-138 + classic Tech cards, or `Nature` Pocket-Critters + Verdant Grove) and save custom decks in `localStorage`.
- **More Parody Mono-Color Decks**: e.g., Offbrand Star Wars (`Shadow` or `Tech`), Offbrand Mario (`Fire`), or Offbrand Lord of the Rings (`Light`).
- **Sound & Music Polish**: Optional toggleable chiptune background battle loop in `RetroAudio.ts`.
- **Mobile / iPad Safari QA Pass**: Verify Setup Lobby scroll & Arena card tap targets on iPad Portrait and Landscape viewports.
