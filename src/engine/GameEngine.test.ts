import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildDeckCards, getCardCatalog, getCardsDataset } from './cardLoader';
import { EventBus } from './EventBus';
import { GameEngine } from './GameEngine';
import { CardDefinition } from './types';

function makeCard(overrides: Partial<CardDefinition> & { id: string }): CardDefinition {
  return {
    name: overrides.id,
    type: 'Creature',
    faction: 'Fire',
    mana_cost: 1,
    attack: 2,
    health: 2,
    keywords: [],
    trigger: null,
    effect: { action: null, target: null, value: null },
    art_asset: `assets/cards/${overrides.id}.png`,
    animation_cue: 'pixel_hit',
    flavor_text: '',
    ...overrides,
  };
}

function createTestEngine(
  p1Cards: CardDefinition[],
  p2Cards: CardDefinition[],
  eventBus?: EventBus
): GameEngine {
  return new GameEngine({
    p1: {
      mage_name: 'Pyro Mage',
      avatar_asset: 'assets/mages/p1.png',
      deck: p1Cards,
    },
    p2: {
      mage_name: 'Grove Mage',
      avatar_asset: 'assets/mages/p2.png',
      deck: p2Cards,
    },
    shuffleDecks: false,
    eventBus,
  });
}

describe('cards.json dataset and starter decks', () => {
  it('loads valid single-color 20-to-30 card starter decks across all 5 factions (including Dimension C-138) with at most 2 copies per card', () => {
    const dataset = getCardsDataset();
    const catalog = getCardCatalog();

    expect(dataset.starter_decks.length).toBeGreaterThanOrEqual(11);
    expect(
      dataset.starter_decks.some(
        (d) => d.id === 'starter_space_skirmish' && d.faction === 'Shadow'
      )
    ).toBe(true);
    expect(
      dataset.starter_decks.some(
        (d) => d.id === 'starter_plumber_kingdom' && d.faction === 'Fire'
      )
    ).toBe(true);
    expect(
      dataset.starter_decks.some(
        (d) => d.id === 'starter_ring_fellowship' && d.faction === 'Light'
      )
    ).toBe(true);
    expect(
      dataset.starter_decks.some(
        (d) => d.id === 'starter_zeldo' && d.faction === 'Light'
      )
    ).toBe(true);
    expect(
      dataset.starter_decks.some(
        (d) => d.id === 'starter_pokecritters' && d.faction === 'Nature'
      )
    ).toBe(true);
    expect(
      dataset.starter_decks.some(
        (d) => d.id === 'starter_dimension_c138' && d.faction === 'Tech'
      )
    ).toBe(true);
    expect(
      dataset.starter_decks.some(
        (d) => d.id === 'starter_brickjago' && d.faction === 'Ninja'
      )
    ).toBe(true);
    const factionsCovered = new Set(dataset.starter_decks.map((d) => d.faction));
    expect(factionsCovered).toEqual(
      new Set(['Tech', 'Fire', 'Water', 'Nature', 'Shadow', 'Ninja', 'Light'])
    );

    for (const deck of dataset.starter_decks) {
      const cards = buildDeckCards(deck, catalog);
      expect(cards.length).toBeGreaterThanOrEqual(20);
      expect(cards.length).toBeLessThanOrEqual(30);
      const counts = new Map<string, number>();
      for (const card of cards) {
        expect(card.faction).toBe(deck.faction);
      }
      for (const id of deck.card_ids) {
        const next = (counts.get(id) ?? 0) + 1;
        expect(next).toBeLessThanOrEqual(2);
        counts.set(id, next);
      }
      expect(fs.existsSync(path.resolve('public', deck.avatar_asset))).toBe(true);
      expect(deck.matchups).toBeDefined();
      expect(deck.matchups?.strong_against.length).toBe(3);
      expect(deck.matchups?.weak_against.length).toBe(3);
      expect(Object.keys(deck.matchups?.vs ?? {}).length).toBe(
        dataset.starter_decks.length - 1
      );
    }

    for (const card of dataset.cards) {
      expect(fs.existsSync(path.resolve('public', card.art_asset))).toBe(true);
      if (card.type === 'Creature') {
        expect(card.sprite_sheet).toBeTruthy();
        expect(
          fs.existsSync(path.resolve('public', card.sprite_sheet as string))
        ).toBe(true);
      }
    }
    expect(fs.existsSync(path.resolve('public/assets/arena_bg.jpg'))).toBe(true);

    // Guard against orphaned/leftover .png or .jpg files in cards/ and mages/
    const referencedCards = new Set(
      dataset.cards.map((c) => path.basename(c.art_asset))
    );
    const actualCards = fs
      .readdirSync(path.resolve('public/assets/cards'))
      .filter((f) => /\.(png|jpe?g)$/i.test(f));
    expect(actualCards.filter((f) => !referencedCards.has(f))).toEqual([]);

    const referencedMages = new Set(
      dataset.starter_decks.map((d) => path.basename(d.avatar_asset))
    );
    const actualMages = fs
      .readdirSync(path.resolve('public/assets/mages'))
      .filter((f) => /\.(png|jpe?g)$/i.test(f));
    expect(actualMages.filter((f) => !referencedMages.has(f))).toEqual([]);

    for (const uiFrame of [
      'arena_frame.png',
      'panel_iron.png',
      'panel_gold.png',
      'slot_empty.png',
      'slot_target.png',
      'card_frame_iron.png',
      'card_frame_gold.png',
      'btn_steel.png',
      'btn_crimson.png',
      'btn_gold.png',
      'btn_emerald.png',
    ]) {
      expect(fs.existsSync(path.resolve('src/assets/ui', uiFrame))).toBe(true);
    }

    // Guard against mechanical deck cloning: no two starter decks may share >= 6/24 identical card signatures
    const sigOf = (c: CardDefinition): string =>
      [
        c.type,
        c.mana_cost,
        c.attack ?? '-',
        c.health ?? '-',
        [...c.keywords].sort().join('+') || '-',
        c.trigger ?? '-',
        c.effect.action ?? '-',
        c.effect.target ?? '-',
        c.effect.value ?? '-',
      ].join('|');

    const builtDecks = dataset.starter_decks.map((d) => ({
      id: d.id,
      cards: buildDeckCards(d, catalog),
    }));
    for (let i = 0; i < builtDecks.length; i += 1) {
      for (let j = i + 1; j < builtDecks.length; j += 1) {
        const countA = new Map<string, number>();
        for (const c of builtDecks[i].cards) {
          const s = sigOf(c);
          countA.set(s, (countA.get(s) ?? 0) + 1);
        }
        const countB = new Map<string, number>();
        for (const c of builtDecks[j].cards) {
          const s = sigOf(c);
          countB.set(s, (countB.get(s) ?? 0) + 1);
        }
        let overlap = 0;
        for (const [s, nA] of countA.entries()) {
          overlap += Math.min(nA, countB.get(s) ?? 0);
        }
        expect(
          overlap,
          `${builtDecks[i].id} and ${builtDecks[j].id} share ${overlap}/24 identical card signatures`
        ).toBeLessThan(6);
      }
    }
  });
});

describe('GameEngine — Starting conditions, Mana curve, Hand cap & Fatigue', () => {
  it('deals 3 opening cards to P1 (20 HP, 1/1 Mana) and 4 to P2 with Second-Player Surge (22 HP, 2/1 Mana on Turn 2, 2/2 on Turn 4)', () => {
    const filler = Array.from({ length: 15 }, (_, i) =>
      makeCard({ id: `c_${i}` })
    );
    const engine = createTestEngine(filler, filler);
    const state = engine.getState();

    expect(state.players.p1.hp).toBe(20);
    expect(state.players.p1.max_hp).toBe(20);
    expect(state.players.p2.hp).toBe(22);
    expect(state.players.p2.max_hp).toBe(22);
    expect(state.players.p1.hand.length).toBe(4);
    expect(state.players.p2.hand.length).toBe(4);
    expect(state.players.p1.current_mana).toBe(1);
    expect(state.players.p1.max_mana).toBe(1);
    expect(state.phase).toBe('MAIN');

    engine.endTurn();
    expect(engine.getState().active_player).toBe('p2');
    expect(engine.getPlayer('p2').hand.length).toBe(5);
    expect(engine.getPlayer('p2').current_mana).toBe(2);
    expect(engine.getPlayer('p2').max_mana).toBe(1);

    // Next P2 turn (Turn 4) returns to standard mana progression (2/2)
    engine.endTurn();
    engine.endTurn();
    expect(engine.getState().active_player).toBe('p2');
    expect(engine.getPlayer('p2').current_mana).toBe(2);
    expect(engine.getPlayer('p2').max_mana).toBe(2);
  });

  it('caps Max Mana at 10, discards draws over hand size 7, and escalates fatigue on empty deck', () => {
    const p1Deck = Array.from({ length: 8 }, (_, i) =>
      makeCard({ id: `p1_${i}` })
    );
    const p2Deck = Array.from({ length: 20 }, (_, i) =>
      makeCard({ id: `p2_${i}` })
    );
    const engine = createTestEngine(p1Deck, p2Deck);

    // Advance 12 full rounds (24 endTurns) to test hand cap, fatigue, and mana cap.
    for (let i = 0; i < 12; i += 1) {
      if (engine.getState().winner !== null) break;
      engine.endTurn(); // p1 -> p2
      if (engine.getState().winner !== null) break;
      engine.endTurn(); // p2 -> p1
    }

    const p1 = engine.getPlayer('p1');
    const p2 = engine.getPlayer('p2');

    // Hand never exceeds 7; excess cards go to discard.
    expect(p1.hand.length).toBeLessThanOrEqual(7);
    expect(p2.hand.length).toBeLessThanOrEqual(7);
    expect(p2.discard.length).toBeGreaterThan(0);

    // Mana never exceeds 10.
    expect(p1.max_mana).toBeLessThanOrEqual(10);
    expect(p2.max_mana).toBeLessThanOrEqual(10);

    // P1 ran out of cards and took escalating fatigue (1 + 2 + 3 + ...).
    expect(p1.fatigue_counter).toBeGreaterThan(0);
    expect(p1.hp).toBeLessThan(20);
  });
});

describe('GameEngine — Strict Turn Phase Enforcement', () => {
  it('blocks playing cards in Combat Phase and blocks attacking in Main Phase', () => {
    const hasteUnit = makeCard({
      id: 'haste_imp',
      mana_cost: 1,
      attack: 2,
      health: 1,
      keywords: ['Haste'],
    });
    const deck = Array.from({ length: 10 }, () => hasteUnit);
    const engine = createTestEngine(deck, deck);

    // Summon in Main Phase
    expect(engine.playCard(0, 0).ok).toBe(true);

    // Attack rejected during Main Phase
    expect(
      engine.declareAttack(0, { kind: 'mage', player_id: 'p2' }).ok
    ).toBe(false);

    // Enter Combat Phase
    expect(engine.enterCombatPhase().ok).toBe(true);
    expect(engine.getState().phase).toBe('COMBAT');

    // Playing cards rejected during Combat Phase
    expect(engine.playCard(0, 1).ok).toBe(false);

    // Haste attack succeeds in Combat Phase (22 -> 20)
    expect(
      engine.declareAttack(0, { kind: 'mage', player_id: 'p2' }).ok
    ).toBe(true);
    expect(engine.getPlayer('p2').hp).toBe(20);
  });
});

describe('GameEngine — Approved v1 Keywords (Haste, Guard, Ranged, Pierce)', () => {
  it('Haste bypasses summoning sickness while non-Haste units must wait a turn', () => {
    const normalUnit = makeCard({ id: 'normal', mana_cost: 1, attack: 2, health: 2 });
    const hasteUnit = makeCard({
      id: 'haste',
      mana_cost: 1,
      attack: 2,
      health: 1,
      keywords: ['Haste'],
    });
    const engine = createTestEngine(
      [normalUnit, hasteUnit, normalUnit, normalUnit, normalUnit],
      Array.from({ length: 10 }, () => normalUnit)
    );

    // Summon normal unit on Turn 1 -> cannot attack
    expect(engine.playCard(0, 0).ok).toBe(true);
    engine.enterCombatPhase();
    expect(
      engine.declareAttack(0, { kind: 'mage', player_id: 'p2' }).ok
    ).toBe(false);

    // Pass to P2 and back to P1 (now 2 Mana, normalUnit no longer sick)
    engine.endTurn();
    engine.endTurn();

    expect(engine.playCard(0, 1).ok).toBe(true); // hasteUnit into slot 1
    engine.enterCombatPhase();

    // Both slot 0 (cleared sickness) and slot 1 (Haste) can attack!
    expect(
      engine.declareAttack(0, { kind: 'mage', player_id: 'p2' }).ok
    ).toBe(true);
    expect(
      engine.declareAttack(1, { kind: 'mage', player_id: 'p2' }).ok
    ).toBe(true);
    expect(engine.getPlayer('p2').hp).toBe(18);
  });

  it('Guard forces attackers to target Guard units before non-Guard units or the Mage', () => {
    const hasteStriker = makeCard({
      id: 'striker',
      mana_cost: 1,
      attack: 3,
      health: 3,
      keywords: ['Haste'],
    });
    const guardWall = makeCard({
      id: 'guard_wall',
      mana_cost: 1,
      attack: 1,
      health: 3,
      keywords: ['Guard'],
    });
    const squishy = makeCard({ id: 'squishy', mana_cost: 1, attack: 1, health: 1 });

    const engine = createTestEngine(
      Array.from({ length: 10 }, () => hasteStriker),
      [guardWall, squishy, squishy, squishy, squishy, squishy]
    );

    // Turn 1: P1 passes; Turn 2: P2 summons Guard in slot 0
    engine.endTurn();
    expect(engine.playCard(0, 0).ok).toBe(true);
    engine.endTurn();

    // Turn 3 (P1, 2 Mana): P1 summons two Haste strikers
    expect(engine.playCard(0, 0).ok).toBe(true);
    expect(engine.playCard(0, 1).ok).toBe(true);
    engine.enterCombatPhase();

    // Attacking P2 Mage directly is blocked by Guard
    expect(
      engine.declareAttack(0, { kind: 'mage', player_id: 'p2' }).ok
    ).toBe(false);

    // Attacking the Guard unit succeeds and kills it (3 ATK vs 3 HP)
    expect(
      engine.declareAttack(0, {
        kind: 'creature',
        player_id: 'p2',
        slot_index: 0,
      }).ok
    ).toBe(true);
    expect(engine.getPlayer('p2').arena[0]).toBeNull();

    // Now that Guard is gone, second striker can hit P2 Mage directly! (22 -> 19)
    expect(
      engine.declareAttack(1, { kind: 'mage', player_id: 'p2' }).ok
    ).toBe(true);
    expect(engine.getPlayer('p2').hp).toBe(19);
  });

  it('Ranged deals full attack damage while taking 0 counter-damage', () => {
    const archer = makeCard({
      id: 'archer',
      mana_cost: 1,
      attack: 2,
      health: 2,
      keywords: ['Ranged', 'Haste'],
    });
    const bruiser = makeCard({
      id: 'bruiser',
      mana_cost: 1,
      attack: 5,
      health: 4,
    });

    const engine = createTestEngine(
      Array.from({ length: 10 }, () => archer),
      Array.from({ length: 10 }, () => bruiser)
    );

    engine.endTurn();
    expect(engine.playCard(0, 0).ok).toBe(true); // P2 summons 5/4 bruiser
    engine.endTurn();

    expect(engine.playCard(0, 0).ok).toBe(true); // P1 summons 2/2 Ranged Haste archer
    engine.enterCombatPhase();
    expect(
      engine.declareAttack(0, {
        kind: 'creature',
        player_id: 'p2',
        slot_index: 0,
      }).ok
    ).toBe(true);

    // Bruiser took 2 damage (4 -> 2); Archer took 0 counter-damage (stays 2/2)!
    expect(engine.getPlayer('p2').arena[0]?.current_health).toBe(2);
    expect(engine.getPlayer('p1').arena[0]?.current_health).toBe(2);
  });

  it('Pierce deals overflow damage (Attacker.ATK - Defender.HP) directly to defending Mage', () => {
    const rhino = makeCard({
      id: 'rhino',
      mana_cost: 1,
      attack: 6,
      health: 4,
      keywords: ['Pierce', 'Haste'],
    });
    const chump = makeCard({
      id: 'chump',
      mana_cost: 1,
      attack: 1,
      health: 2,
    });

    const engine = createTestEngine(
      Array.from({ length: 10 }, () => rhino),
      Array.from({ length: 10 }, () => chump)
    );

    engine.endTurn();
    expect(engine.playCard(0, 0).ok).toBe(true); // P2 summons 1/2 chump
    engine.endTurn();

    expect(engine.playCard(0, 0).ok).toBe(true); // P1 summons 6/4 Pierce Haste rhino
    engine.enterCombatPhase();
    expect(
      engine.declareAttack(0, {
        kind: 'creature',
        player_id: 'p2',
        slot_index: 0,
      }).ok
    ).toBe(true);

    // Chump destroyed; 6 - 2 = 4 overflow Pierce damage hits P2 Mage (22 -> 18)
    expect(engine.getPlayer('p2').arena[0]).toBeNull();
    expect(engine.getPlayer('p2').hp).toBe(18);
    // Rhino took 1 counter-damage from chump (4 -> 3)
    expect(engine.getPlayer('p1').arena[0]?.current_health).toBe(3);
  });
});

describe('GameEngine — Mage Relic Slot, Triggers, Spells, Temp Buffs & EventBus', () => {
  it('equips Relics onto the dedicated Mage Relic slot, triggers startOfTurn, and replaces old Relics cleanly', () => {
    const emberCrown = makeCard({
      id: 'ember_crown',
      name: 'Ember Crown',
      type: 'Relic',
      mana_cost: 1,
      attack: null,
      health: null,
      trigger: 'startOfTurn',
      effect: { action: 'damage', target: 'enemy_mage', value: 2 },
    });
    const cursedIdol = makeCard({
      id: 'cursed_idol',
      name: 'Cursed Idol',
      type: 'Relic',
      mana_cost: 1,
      attack: null,
      health: null,
      trigger: 'onDestroy',
      effect: { action: 'damage', target: 'enemy_mage', value: 3 },
    });
    const filler = makeCard({ id: 'filler' });

    const bus = new EventBus();
    const destroyedEvents: string[] = [];
    bus.on('ON_ENTITY_DESTROYED', (e) => destroyedEvents.push(e.entity_id));

    const engine = createTestEngine(
      [cursedIdol, emberCrown, filler, filler, filler, filler],
      Array.from({ length: 10 }, () => filler),
      bus
    );

    // Turn 1: P1 equips Cursed Idol
    expect(engine.playCard(0).ok).toBe(true);
    expect(engine.getPlayer('p1').relic?.card.id).toBe('cursed_idol');

    // Pass to P2 and back to P1 (2 Mana)
    engine.endTurn();
    engine.endTurn();

    // P1 replaces Cursed Idol with Ember Crown -> triggers Cursed Idol's onDestroy (3 dmg: 22 -> 19)
    expect(engine.playCard(0).ok).toBe(true);
    expect(engine.getPlayer('p1').relic?.card.id).toBe('ember_crown');
    expect(destroyedEvents.length).toBe(1);
    expect(engine.getPlayer('p2').hp).toBe(19);

    // Next P1 turn -> Ember Crown startOfTurn deals 2 more damage (19 -> 17)
    engine.endTurn();
    engine.endTurn();
    expect(engine.getPlayer('p2').hp).toBe(17);
  });

  it('mutates state before emitting EventBus events and cleans up temporary buffs at End Phase', () => {
    const unit = makeCard({
      id: 'fighter',
      mana_cost: 1,
      attack: 2,
      health: 2,
      keywords: ['Haste'],
    });
    const bus = new EventBus();
    let observedSlotOccupiedDuringEvent = false;
    let observedDamageAlreadyApplied = false;

    const engine = createTestEngine(
      Array.from({ length: 10 }, () => unit),
      Array.from({ length: 10 }, () => unit),
      bus
    );

    bus.on('ON_CARD_PLAYED', ({ slot_index }) => {
      if (slot_index !== null) {
        observedSlotOccupiedDuringEvent =
          engine.getPlayer('p1').arena[slot_index] !== null;
      }
    });

    bus.on('ON_DAMAGE_DEALT', ({ target_id }) => {
      if (target_id === 'mage_p2') {
        observedDamageAlreadyApplied = engine.getPlayer('p2').hp === 18;
      }
    });

    expect(engine.playCard(0, 0).ok).toBe(true);
    expect(observedSlotOccupiedDuringEvent).toBe(true);

    // Apply temporary +2/+1 buff for this turn
    engine.applyTemporaryBuff('p1', 0, 2, 1);
    expect(engine.getPlayer('p1').arena[0]?.current_attack).toBe(4);
    expect(engine.getPlayer('p1').arena[0]?.max_health).toBe(3);

    engine.enterCombatPhase();
    expect(
      engine.declareAttack(0, { kind: 'mage', player_id: 'p2' }).ok
    ).toBe(true);
    expect(observedDamageAlreadyApplied).toBe(true);

    // End Turn cleans up temporary single-turn buffs back to 2/2
    engine.endTurn();
    expect(engine.getPlayer('p1').arena[0]?.current_attack).toBe(2);
    expect(engine.getPlayer('p1').arena[0]?.max_health).toBe(2);
    expect(engine.getPlayer('p1').arena[0]?.current_health).toBe(2);
  });

  it('triggers onDestroy effects when a creature is destroyed by a Spell', () => {
    const firebolt = makeCard({
      id: 'firebolt',
      type: 'Spell',
      mana_cost: 1,
      attack: null,
      health: null,
      effect: { action: 'damage', target: 'single_enemy', value: 3 },
    });
    const stalker = makeCard({
      id: 'dusk_stalker',
      mana_cost: 1,
      attack: 3,
      health: 2,
      trigger: 'onDestroy',
      effect: { action: 'damage', target: 'enemy_mage', value: 2 },
    });

    const engine = createTestEngine(
      Array.from({ length: 10 }, () => firebolt),
      Array.from({ length: 10 }, () => stalker)
    );

    engine.endTurn();
    expect(engine.playCard(0, 0).ok).toBe(true); // P2 summons Dusk Stalker
    engine.endTurn();

    // P1 casts Firebolt on P2's Dusk Stalker -> Stalker dies & deals 2 to P1 Mage!
    expect(
      engine.playCard(0, undefined, {
        kind: 'creature',
        player_id: 'p2',
        slot_index: 0,
      }).ok
    ).toBe(true);
    expect(engine.getPlayer('p2').arena[0]).toBeNull();
    expect(engine.getPlayer('p1').hp).toBe(18);
  });

  it('rejects multi-color decks in both buildDeckCards and GameEngine', () => {
    const fireCard = makeCard({ id: 'only_fire', faction: 'Fire' });
    const waterCard = makeCard({ id: 'only_water', faction: 'Water' });
    const catalog = new Map([
      [fireCard.id, fireCard],
      [waterCard.id, waterCard],
    ]);

    expect(() =>
      buildDeckCards(
        {
          id: 'bad_mix',
          name: 'Mixed Deck',
          faction: 'Fire',
          mage_name: 'Mixer',
          avatar_asset: 'assets/mages/p1_mage.jpg',
          card_ids: ['only_fire', 'only_water'],
        },
        catalog
      )
    ).toThrow(/single-color/i);

    expect(() =>
      createTestEngine([fireCard, waterCard], [fireCard, fireCard])
    ).toThrow(/single-color/i);
  });

  it('emits rich animation EventBus hooks for phase change, buffs, heals, draws, triggers, and pierce overflow', () => {
    const buffSpell = makeCard({
      id: 'overclock',
      type: 'Spell',
      faction: 'Fire',
      mana_cost: 1,
      attack: null,
      health: null,
      effect: { action: 'buff_atk', target: 'friendly_creature', value: 2 },
    });
    const sprout = makeCard({
      id: 'sprout',
      type: 'Creature',
      faction: 'Fire',
      mana_cost: 1,
      attack: 2,
      health: 2,
      trigger: 'onSummon',
      effect: { action: 'heal', target: 'self', value: 2 },
    });
    const pierceRhino = makeCard({
      id: 'rhino',
      type: 'Creature',
      faction: 'Fire',
      mana_cost: 1,
      attack: 5,
      health: 4,
      keywords: ['Pierce', 'Haste'],
    });
    const pingSpell = makeCard({
      id: 'ping',
      type: 'Spell',
      faction: 'Fire',
      mana_cost: 1,
      attack: null,
      health: null,
      effect: { action: 'damage', target: 'enemy_mage', value: 3 },
    });
    const chump = makeCard({
      id: 'chump',
      mana_cost: 1,
      attack: 1,
      health: 2,
    });

    const bus = new EventBus();
    const phases: string[] = [];
    const buffs: string[] = [];
    const heals: number[] = [];
    const draws: string[] = [];
    const triggers: string[] = [];
    const pierces: number[] = [];

    bus.on('ON_PHASE_CHANGE', (e) => phases.push(e.phase));
    bus.on('ON_BUFF', (e) => buffs.push(`${e.stat}+${e.amount}`));
    bus.on('ON_HEAL', (e) => heals.push(e.amount));
    bus.on('ON_CARD_DRAWN', (e) => draws.push(`${e.player}:${e.card.id}`));
    bus.on('ON_TRIGGER_ACTIVATED', (e) => triggers.push(`${e.trigger}:${e.card.id}`));
    bus.on('ON_PIERCE_OVERFLOW', (e) => pierces.push(e.amount));

    const engine = createTestEngine(
      [pierceRhino, buffSpell, sprout, chump, chump, chump],
      [chump, pingSpell, chump, chump, chump, chump],
      bus
    );

    // Turn 1: P1 summons pierceRhino (1 mana)
    expect(engine.playCard(0, 0).ok).toBe(true);
    engine.endTurn();

    // Turn 2: P2 summons chump (1 mana) -> passes
    expect(engine.playCard(0, 0).ok).toBe(true);
    engine.endTurn();

    // Turn 3 (P1, 2 mana): buff pierceRhino with Overclock (+2 ATK -> 7 ATK)
    expect(
      engine.playCard(0, undefined, {
        kind: 'creature',
        player_id: 'p1',
        slot_index: 0,
      }).ok
    ).toBe(true);
    expect(buffs).toEqual(['atk+2']);

    // Enter Combat & Pierce attack P2 chump (7 ATK vs 2 HP -> 5 overflow!)
    expect(engine.enterCombatPhase().ok).toBe(true);
    expect(phases).toContain('COMBAT');
    expect(
      engine.declareAttack(0, {
        kind: 'creature',
        player_id: 'p2',
        slot_index: 0,
      }).ok
    ).toBe(true);
    expect(pierces).toEqual([5]);
    engine.endTurn();

    // Turn 4 (P2, 2 mana): P2 casts pingSpell (-3 to P1 Mage -> 17 HP)
    expect(engine.playCard(0).ok).toBe(true);
    engine.endTurn();

    // Turn 5 (P1): P1 summons Spring Sprout -> triggers onSummon heal (+2 HP -> 19 HP)
    expect(engine.playCard(0, 1).ok).toBe(true);
    expect(triggers).toContain('onSummon:sprout');
    expect(heals).toEqual([2]);
    expect(draws.length).toBeGreaterThanOrEqual(4);
  });
});
