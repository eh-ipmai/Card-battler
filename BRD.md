# Business Requirements Document (BRD): Card-Battler

## 1. Product Vision & MVP Scope

- **Core Concept:** A 1v1 browser-based animated tactical card battler where two opposing Mages summon creatures, equip relics, and cast spells into a central arena.
- **Visual Direction:** **64-Bit / Hi-Bit Pixel-Driven LitRPG Aesthetic** (*Octopath Traveler* / *Sea of Stars* / *Slay the Spire* fusion) — crisp high-resolution pixel-driven character art (`256×256`+ detail), finely sculpted 1:1 filigree iron & antique-gold 9-slice frames with faceted corner gems, warm HD-2D colosseum torchlight atmosphere, glowing Mana energy orbs, and a **60fps HTML5 `<canvas>` elemental VFX & particle engine**.
- **Live Summoned Units:** Cards exist as collectible cards in the Hand; once summoned into an Arena Slot, creatures come alive as **animated Living Character Standees standing on top of their glowing elemental rune pedestal** (`breathe`, `hover`, `stalk`, or `heavy` 60fps motion profiles + continuous elemental Canvas particles + attack wind-up/lunge/projectile/shatter animations). Supports plug-and-play transparent character PNGs (`standee_asset`, e.g., kids' drawings or free itch.io packs) or optional multi-frame sprite sheets.
- **Target Platform & Input:** Browser-first (optimized for **iPad Safari touchscreens** and desktop browsers). All interactions use **tap-to-select, tap-to-target** logic (no drag-and-drop physics).
- **In-Scope for v1 (MVP):**
  - 1v1 local Pass-and-Play and 1P vs. Rule-Based AI (AI in Milestone 2).
  - Two pre-built 15-to-20 card starter decks (sourced from the kids' Card Design Worksheets).
  - Deterministic state engine with event hooks for visual animations.
  - Minimalist functional HUD (HP counters, Mana bar, Mage Relic slot, Phase/End Turn controls, Hand tray).
- **Out-of-Scope for v1 (Deferred to v2+):**
  - Online multiplayer / WebSocket matchmaking.
  - Custom deckbuilder UI, user accounts, or persistent progression.
  - Complex stack-based instant-speed interrupts during the opponent's turn.

---

## 2. Core Game Rules & Turn Architecture

### Starting Conditions
- **Mage HP:** 20 per player.
- **Starting Hand:** Player 1 starts with **3 cards**; Player 2 draws **1 extra starting card (4 cards total)** to offset going second.
- **Deck Size:** 15–20 cards (max 2 copies of any card).
- **Mana System:** Auto-incrementing Mana pool. Each player starts at `1/1` Mana on their first turn and gains `+1` Max Mana at the start of each of their turns up to a cap of `10`. All Mana refills at the start of the active player's turn.

### Win / Loss Conditions
- A player wins immediately when the opposing Mage's HP reaches `<= 0`.
- If a player attempts to draw from an empty deck, they take **1 fatigue damage** (increasing by `+1` per subsequent empty draw: 1, 2, 3…).

### Strict Turn Phases (Sequential State Machine)

1. **Start Phase (`START`):**
   - Increment active player's `max_mana` by `+1` (up to 10) and refill `current_mana = max_mana`.
   - Clear summoning sickness and reset attack flags on all friendly creatures in the arena.
   - Trigger any `startOfTurn` abilities (creatures and equipped Mage Relic).
2. **Draw Phase (`DRAW`):**
   - Active player draws 1 card (max hand size: **7**; excess drawn cards are discarded).
   - Empty deck triggers escalating fatigue damage.
3. **Main Phase (`MAIN` — Action Window):**
   - Active player may play Creature, Spell, or Relic cards in any order while `current_mana >= card.mana_cost`.
   - Summoned creatures enter an empty friendly arena slot with summoning sickness (cannot attack this turn unless they have `Haste`).
   - Relics equip onto the active player's **dedicated Mage Relic slot** (replacing any previously equipped Relic, which triggers its `onDestroy` effect if any and moves to Discard).
4. **Combat Phase (`COMBAT`):**
   - Active player selects eligible attackers and assigns targets (enemy creatures or the enemy Mage).
   - **Guard Enforcement:** If the defending player controls any creature with `Guard`, attackers must target a `Guard` creature before targeting non-Guard creatures or the enemy Mage.
   - **Damage Resolution:** Simultaneous damage exchange (`Defender.HP -= Attacker.ATK`, `Attacker.HP -= Defender.ATK`, unless Attacker has `Ranged`). Apply `Pierce` overflow damage to the defending Mage if applicable.
5. **End Phase (`END`):**
   - Clean up temporary single-turn buffs and pass turn control to the opponent.

---

## 3. Arena Geometry & Entity Model

- **Board Layout:** Two opposing rows of **5 Arena Slots** each (`Player_Slots[0..4]` and `Opponent_Slots[0..4]`), plus **1 dedicated Mage Relic Slot** per player.
- **Zones:**
  - **Deck** (ordered array, hidden)
  - **Hand** (ordered array, max 7, visible to owner)
  - **Arena** (5 creature slots per side, public)
  - **Mage Relic Slot** (1 slot per Mage, public)
  - **Discard / Graveyard** (ordered array, public)

### Mage Entity Schema

```json
{
  "player_id": "p1",
  "mage_name": "[Kid-Defined Name]",
  "hp": 20,
  "max_hp": 20,
  "current_mana": 1,
  "max_mana": 1,
  "avatar_asset": "assets/mages/p1_mage.png"
}
```

---

## 4. Card Data Schema & Keyword Dictionary

All cards designed on the kids' worksheets are stored in `src/data/cards.json` using this strict contract:

```json
{
  "id": "string (unique, e.g., fire_001)",
  "name": "string",
  "type": "Creature | Spell | Relic",
  "faction": "Fire | Water | Nature | Tech | Shadow",
  "mana_cost": 1,
  "attack": 2,
  "health": 2,
  "keywords": ["Haste", "Guard", "Ranged", "Pierce"],
  "trigger": "onSummon | onDestroy | startOfTurn | null",
  "effect": {
    "action": "damage | heal | draw | buff_atk | buff_hp | null",
    "target": "enemy_mage | single_enemy | all_enemies | friendly_creature | self | null",
    "value": 2
  },
  "art_asset": "assets/cards/fire_001.jpg",
  "standee_asset": "assets/standees/fire_001.png (optional transparent character cutout)",
  "motion_profile": "breathe | hover | stalk | heavy",
  "animation_cue": "string (visual direction for VFX)",
  "flavor_text": "string"
}
```

### Approved v1 Keyword Logic
- **Haste:** Bypasses summoning sickness on the turn played.
- **Guard:** Taunt effect; must be targeted before non-Guard units or the Mage.
- **Ranged:** Attacker takes `0` counter-damage when initiating combat.
- **Pierce:** If `Attacker.ATK > Defender.HP`, deal `(Attacker.ATK - Defender.HP)` directly to the defending Mage.

---

## 5. Decoupled Logic & Arena Animation Hooks

The Rules Engine **always mutates state first** and then emits standardized events via an Event Bus. Visual animations must never calculate damage or alter game state.

| Event Hook | Payload | Expected Visual / Arena Behavior |
|---|---|---|
| `ON_CARD_PLAYED` | `{ card, player, slot_index }` | Card moves from Hand to Arena/Relic slot (or center stage for Spells); plays summon/elemental cue. |
| `ON_ATTACK_DECLARED` | `{ attacker_id, target_id }` | Attacker sprite lunges toward target (or fires projectile if `Ranged`). |
| `ON_DAMAGE_DEALT` | `{ target_id, amount, is_lethal }` | Floating red damage number pops up; target flashes white/shakes; HP bar updates. |
| `ON_ENTITY_DESTROYED` | `{ entity_id, slot_index }` | Shatter/dissolve pixel effect; sprite clears from Arena slot and moves to Discard pile. |
| `ON_TURN_CHANGE` | `{ active_player, turn_number }` | Banner flash ("Your Turn"); Mana crystals refill with glow animation. |

---

## 6. Placeholder HUD & UI Constraints (Deferring Final Polish)

- **v1 Layout Wireframe Rules:**
  - **Top Bar:** Opponent Mage portrait, HP badge, Mana counter, equipped Relic badge, and Deck/Hand counts.
  - **Center Arena:** Two 5-slot grids separated by a battle line; active spell/effect splash zone in the center.
  - **Bottom Bar:** Player Mage portrait, HP badge, Mana crystals, equipped Relic slot, Hand tray (max 7 cards), and high-contrast Phase / End Turn buttons.
- **Custom HUD Override Slot:** Keep all HUD styling isolated in `src/ui/hud.css` so custom 32-bit pixel frames, fonts, and health bar artwork can be swapped in during Milestone 4 without touching the game engine.

---

## 7. Phased Build Plan

- **Milestone 1 (Headless Engine + Colored Pixel Boxes):** State machine, turn phases, mana curve, Relic slot, combat math, all 4 keywords, Event Bus hooks, and tap-to-select/tap-to-target arena prototype.
- **Milestone 2 (Starter Deck Ingestion + Rule-Based AI):** Populate `cards.json` from the kids' worksheets and add a heuristic AI opponent.
- **Milestone 3 (Kids' 32-Bit Art & Animation Hooks):** Wire up `art_asset` PNGs and attach pixel sprite animations/particles to the 5 Event Bus hooks.
- **Milestone 4 (Custom HUD Pass):** Apply custom 32-bit pixel HUD frames, elemental borders, and retro sound effects.
