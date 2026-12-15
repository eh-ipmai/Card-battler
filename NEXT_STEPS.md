# NEXT_STEPS.md — Card-Battler Continuation Guide

Use this file when restarting the Codespace or starting a new AI session so work resumes smoothly with zero lost context.

## Current Project State (Committed & Deployed on `main`)
- **11 Pure Single-Color 24-Card Decks** (strictly enforced by `assertMonoColorDeck` in `src/engine/cardLoader.ts` & `src/engine/GameEngine.ts` since Mana is universal +1/turn):
  1. `starter_space_skirmish` (**Space Skirmish: Episode IV-ish** — `Shadow` / **Dark Invader**)
  2. `starter_plumber_kingdom` (**Super Plumber Bros: Spore Kingdom** — `Fire` / **Marv, Red-Cap Plumber**)
  3. `starter_ring_fellowship` (**Lord of the Bling: Second Breakfast** — `Light` / **Grandalf the Mildly Gray**)
  4. `starter_zeldo` (**Chronicles of Zeldo: Pot-Smasher's Quest** — `Light` / **Lonk, Hero of Pottery**)
  5. `starter_pokecritters` (**Pocket-Critters: Tall Grass League** — `Nature` / **Trainer Ashy Ketch-All**)
  6. `starter_brickjago` (**Brickjago: Spin-Fu Monastery** — `Ninja` / **Sensei Woo**)
  7. `starter_dimension_c138` (**Dimension C-138: Doc & Marty's Garage** — `Tech` / **Dr. Rickard Burpchez**)
  8. `starter_mono_fire` (**Inferno Vanguard** — `Fire` / **Pyro Mage**)
  9. `starter_mono_water` (**Tidecaller Armada** — `Water` / **Frost Mage**)
  10. `starter_mono_nature` (**Verdant Grove** — `Nature` / **Grove Mage**)
  11. `starter_mono_shadow` (**Nightshade Syndicate** — `Shadow` / **Umbra Mage**)
- **Match Setup Lobby** (`src/ui/SetupScreen.ts`): Choose VS AI (`Chill` / `Tactical` / `Ruthless`) or Local 1v1 Pass & Play, edit Mage names, inspect full 24-card decklists & mana curves.
- **Tactical AI Engine** (`src/engine/AiOpponent.ts`): Paced step-by-step AI opponent while keeping Player 1 locked at the bottom of the screen.
- **60fps Canvas & DOM VFX Engine + Toggleable Chiptune Battle BGM** (`src/ui/VfxLayer.ts` + `src/ui/RetroAudio.ts` + `src/ui/hud.css`): Signature per-card VFX cues, flying card arcs, defeat shatter ghosts, live targeting energy curve, delayed HP drain trails, Guard block feedback, victory fireworks, and an 8-bar D-minor Web Audio chiptune battle music loop with Combat-phase intensity shift and `♫ BGM: ON/OFF` toggle.
- **Validation**: `npm run lint && npm test && npm run build` passes cleanly (28/28 tests).

---

## Priority #1 — High-Craft 80×80 Metal Slug Spritesheets (18 Wired: Plumber 9/9 ✅, Space Skirmish 8/9 🚧)

**Pipeline**: Generate 1 single wide 3-pose chroma-key strip (`LEFT=Idle | CENTER=Attack | RIGHT=Hurt`) per creature via `image-generator` (using original steampunk/dieselpunk/arcade designs cleanly distinct from third-party IP), then assemble with `node scripts/build-metalslug-sheet.mjs --strip <jpg> --key <magenta|cyan|green> --out public/assets/sprites/<id>_metalslug.png` and add `animated_sprite` (`80×80`, `4×3`) to `src/data/cards.json`.

### Upgraded to High-Craft 80×80 12-Frame Metal Slug Spritesheets (18 Total)
- **Inferno Vanguard (`starter_mono_fire`) — 1/9**:
  - `fire_001` (**Ember Imp**)
- **Super Plumber Bros (`starter_plumber_kingdom`) — 9/9 ✅ Complete**:
  - `mb_001` (**Grumpy Walking Shroom**), `mb_002` (**Green-Cap Nervous Bro**), `mb_003` (**Helmet Shell-Turtle**), `mb_004` (**Tongue-Flick Green Dino**), `mb_005` (**Chomp-Pipe Flesh-Plant**), `mb_006` (**Parasol Monarch Peach-y**), `mb_007` (**Chained Barking Iron-Ball**), `mb_008` (**Spiky Lava Turtle-King**), `mb_009` (**Rainbow Star Plumber**)
- **Space Skirmish (`starter_space_skirmish`) — 8/9 🚧 (1 Left)**:
  - Done: `sw_001` (**Bucket-Helm Trooper**), `sw_002` (**Trash-Can Astromech**), `sw_003` (**Fuzzball Co-Pilot**), `sw_004` (**Scoundrel Smuggler**), `sw_005` (**Swamp Frog Master**), `sw_006` (**Laser-Sword Farmboy**), `sw_007` (**Jetpack Bounty Dude**), `sw_009` (**Wrinkle-Emperor Zap**)
  - **Remaining (1)**: `sw_008` (**Dark Asthma Lord**) — prompt saved in [`scripts/metalslug-manifest.json`](scripts/metalslug-manifest.json); paused on `2026-12-15T02:39Z` due to `HTTP 429 RESOURCE_EXHAUSTED` (quota resets ~`06:14Z`).

### Next Sprite-Sheet Deck Candidates (After `sw_008`)
- **Inferno Vanguard (`starter_mono_fire`)** — already has `fire_001` (Ember Imp); next creatures `fire_002..fire_010` are 100% original dark-fantasy fire monsters.
- **Nightshade Syndicate (`starter_mono_shadow`)**, **Tidecaller Armada (`starter_mono_water`)**, or **Verdant Grove (`starter_mono_nature`)**.

---

## Priority #2 — Finish Tide-Crab-Tier 32-Bit AI Pixel Art for Remaining Cards & New Mages

**Visual Quality Benchmark**: [`public/assets/cards/water_001.jpg`](public/assets/cards/water_001.jpg) (**Tide Crab**) — ultra-crisp 32-bit dark-fantasy pixel art with luminous runes/rim light, dramatic environment, fine dithering, bold centered silhouette, zero text/borders.

### Already Upgraded to Tide-Crab-Tier `.jpg` Art
- **8/11 Mage Portraits** (`p1_mage.jpg`, `p2_mage.jpg`, `zeldo_mage.jpg`, `pokecritters_mage.jpg`, `brickjago_mage.jpg`, `rickard_mage.jpg`, `water_mage.jpg`, `shadow_mage.jpg`).
- **37/151 Cards** (`fire_001..005`, `tech_001..003`, `shadow_001`, `water_001`, `nj_001`, `zl_001..014` [complete], `pk_001..009`, `pk_011..013`).
- All `.jpg` art assets are web-optimized (512×512 progressive JPEG via [`scripts/optimize-jpg-assets.mjs`](scripts/optimize-jpg-assets.mjs) and auto-optimized on save inside [`scripts/ai-art-workflow.py`](scripts/ai-art-workflow.py)).

### Remaining to Upgrade (114 `.png` Cards + 3 `.png` Mages)
Image generation paused on `2026-12-01T22:00Z` due to the 5-hour image-generation quota (`HTTP 429 RESOURCE_EXHAUSTED` on `pk_010`). All remaining prompts are saved in order inside [`scripts/ai-art-workflow.py`](scripts/ai-art-workflow.py):
- **Pocket-Critters (2 left)**: `pk_010`, `pk_014`
- **Brickjago (13 left)**: `nj_002..014`
- **Dimension C-138 (14 left)**: `rm_001..014`
- **Water (11 left)**: `water_002..012`
- **Nature (12 left)**: `nature_001..012`
- **Fire (7 left)**: `fire_006..012`
- **Shadow (11 left)**: `shadow_002..012`
- **Tech (2 left)**: `tech_004..005`
- **New Parody Mage Portraits (3 left)**: `space_skirmish_mage`, `plumber_mage`, `ring_fellowship_mage`
- **Space Skirmish (14 left)**: `sw_001..014`
- **Super Plumber Bros (14 left)**: `mb_001..014`
- **Lord of the Bling (14 left)**: `lr_001..014`

### How to Resume Immediately After Restart / Quota Reset
1. Tell your assistant: **"Run `scripts/ai-art-workflow.py` using `run_workflow` to continue upgrading the remaining `.png` cards to Tide-Crab-tier `.jpg` pixel art."**
   - The script automatically skips any asset already saved as `.jpg`, stops cleanly if quota hits `429` again (each 5-hour quota window upgrades ~10–12 assets), deletes replaced `.png` files, and updates `src/data/cards.json`.
2. After each batch finishes:
   ```bash
   npm run lint && npm test && npm run build
   ```
3. Commit and push to `origin main` for automatic GitHub Pages deployment!

---

## Future Feature Ideas (After Art Pass)
- **Custom Single-Color Deck Builder**: Let players mix-and-match any cards within a single Faction/Color (e.g., combining `Shadow` cards from Space Skirmish + Nightshade Syndicate, `Fire` from Super Plumber Bros + Inferno Vanguard, or `Light` from Lord of the Bling + Chronicles of Zeldo) and save custom decks in `localStorage`.
- **Mobile / iPad Safari QA Pass**: Verify Setup Lobby scroll & Arena card tap targets on iPad Portrait and Landscape viewports.
