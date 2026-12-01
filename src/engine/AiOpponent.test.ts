import { describe, expect, it } from 'vitest';
import { chooseNextAiAction, executeAiStep } from './AiOpponent';
import { buildDeckCards, getCardsDataset } from './cardLoader';
import { GameEngine } from './GameEngine';
import { CardDefinition } from './types';

function makeCard(
  overrides: Partial<CardDefinition> & { id: string }
): CardDefinition {
  return {
    name: overrides.id,
    type: 'Creature',
    faction: 'Tech',
    mana_cost: 1,
    attack: 2,
    health: 2,
    keywords: [],
    trigger: null,
    effect: { action: null, target: null, value: null },
    art_asset: 'assets/cards/rm_001.png',
    animation_cue: 'pixel_hit',
    flavor_text: '',
    ...overrides,
  };
}

describe('AiOpponent — Tactical Decision Engine', () => {
  it('takes legal Main + Combat actions and hands turn back to Player 1', () => {
    const hasteUnit = makeCard({
      id: 'haste_bot',
      mana_cost: 1,
      attack: 2,
      health: 2,
      keywords: ['Haste'],
    });
    const engine = new GameEngine({
      p1: {
        mage_name: 'Human',
        avatar_asset: 'assets/mages/p1_mage.jpg',
        deck: Array.from({ length: 12 }, () => hasteUnit),
      },
      p2: {
        mage_name: 'AI Bot',
        avatar_asset: 'assets/mages/rickard_mage.png',
        deck: Array.from({ length: 12 }, () => hasteUnit),
      },
      shuffleDecks: false,
    });

    engine.endTurn(); // Hand turn to P2 (AI)
    expect(engine.getState().active_player).toBe('p2');

    let steps = 0;
    while (
      engine.getState().active_player === 'p2' &&
      engine.getState().winner === null &&
      steps < 15
    ) {
      executeAiStep(engine, 'p2', 'tactical', () => 0.5);
      steps += 1;
    }

    expect(engine.getState().active_player).toBe('p1');
    expect(engine.getPlayer('p1').hp).toBe(16); // AI used 2/1 Second-Player Surge Mana to summon two Haste bots & strike for 4!
    expect(
      engine.getPlayer('p2').arena.some((c) => c !== null)
    ).toBe(true);
  });

  it('spots immediate lethal burn spell directly at enemy Mage', () => {
    const portalGun = makeCard({
      id: 'swirl_gun',
      name: 'Swirl Portal Gun',
      type: 'Spell',
      mana_cost: 1,
      attack: null,
      health: null,
      effect: { action: 'damage', target: 'single_enemy', value: 3 },
    });
    const guardUnit = makeCard({
      id: 'morthy',
      mana_cost: 1,
      attack: 1,
      health: 3,
      keywords: ['Guard'],
    });
    const engine = new GameEngine({
      p1: {
        mage_name: 'Human',
        avatar_asset: 'assets/mages/p1_mage.jpg',
        deck: Array.from({ length: 10 }, () => guardUnit),
      },
      p2: {
        mage_name: 'Dr. Rickard',
        avatar_asset: 'assets/mages/rickard_mage.png',
        deck: Array.from({ length: 10 }, () => portalGun),
      },
      shuffleDecks: false,
    });

    // Drop P1 to 3 HP and put a Guard on P1 board
    (engine.getPlayer('p1') as { hp: number }).hp = 3;
    expect(engine.playCard(0, 0).ok).toBe(true);
    engine.endTurn(); // P2 turn

    const decision = chooseNextAiAction(engine, 'p2', 'ruthless', () => 0.5);
    expect(decision?.kind).toBe('play_card');
    if (decision?.kind === 'play_card') {
      expect(decision.target).toEqual({ kind: 'mage', player_id: 'p1' });
    }

    executeAiStep(engine, 'p2', 'ruthless', () => 0.5);
    expect(engine.getState().winner).toBe('p2');
  });

  it('does not waste AoE damage spells on an empty opponent arena', () => {
    const fauxAcid = makeCard({
      id: 'faux_acid',
      name: 'Vat of Faux Acid',
      type: 'Spell',
      mana_cost: 1,
      attack: null,
      health: null,
      effect: { action: 'damage', target: 'all_enemies', value: 2 },
    });
    const engine = new GameEngine({
      p1: {
        mage_name: 'Human',
        avatar_asset: 'assets/mages/p1_mage.jpg',
        deck: Array.from({ length: 10 }, () => fauxAcid),
      },
      p2: {
        mage_name: 'AI',
        avatar_asset: 'assets/mages/rickard_mage.png',
        deck: Array.from({ length: 10 }, () => fauxAcid),
      },
      shuffleDecks: false,
    });

    engine.endTurn();
    const decision = chooseNextAiAction(engine, 'p2', 'tactical', () => 0.5);
    expect(decision?.kind).toBe('end_turn');
  });

  it('plays a complete AI vs AI match using Dimension C-138 (Tech) vs Inferno Vanguard (Fire) 24-card decks to a winner', () => {
    const dataset = getCardsDataset();
    const rmDeck = dataset.starter_decks.find(
      (d) => d.id === 'starter_dimension_c138'
    )!;
    const fireDeck = dataset.starter_decks.find(
      (d) => d.id === 'starter_mono_fire'
    )!;

    let seed = 42;
    const seededRng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const engine = new GameEngine({
      p1: {
        mage_name: rmDeck.mage_name,
        avatar_asset: rmDeck.avatar_asset,
        deck: buildDeckCards(rmDeck),
      },
      p2: {
        mage_name: fireDeck.mage_name,
        avatar_asset: fireDeck.avatar_asset,
        deck: buildDeckCards(fireDeck),
      },
      rng: seededRng,
    });

    let guard = 0;
    while (engine.getState().winner === null && guard < 400) {
      const active = engine.getState().active_player;
      executeAiStep(engine, active, 'tactical', seededRng);
      guard += 1;
    }

    expect(engine.getState().winner).not.toBeNull();
    expect(guard).toBeLessThan(400);
  });

  it('plays a complete AI vs AI match using Brickjago (Fire) vs Dimension C-138 (Tech)', () => {
    const dataset = getCardsDataset();
    const ninjaDeck = dataset.starter_decks.find(
      (d) => d.id === 'starter_brickjago'
    )!;
    const rmDeck = dataset.starter_decks.find(
      (d) => d.id === 'starter_dimension_c138'
    )!;

    let seed = 1337;
    const seededRng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const engine = new GameEngine({
      p1: {
        mage_name: ninjaDeck.mage_name,
        avatar_asset: ninjaDeck.avatar_asset,
        deck: buildDeckCards(ninjaDeck),
      },
      p2: {
        mage_name: rmDeck.mage_name,
        avatar_asset: rmDeck.avatar_asset,
        deck: buildDeckCards(rmDeck),
      },
      rng: seededRng,
    });

    let guard = 0;
    while (engine.getState().winner === null && guard < 400) {
      executeAiStep(engine, engine.getState().active_player, 'tactical', seededRng);
      guard += 1;
    }

    expect(engine.getState().winner).not.toBeNull();
    expect(guard).toBeLessThan(400);
  });

  it('plays a complete AI vs AI match using Pocket-Critters (Nature) vs Brickjago (Fire)', () => {
    const dataset = getCardsDataset();
    const pokeDeck = dataset.starter_decks.find(
      (d) => d.id === 'starter_pokecritters'
    )!;
    const ninjaDeck = dataset.starter_decks.find(
      (d) => d.id === 'starter_brickjago'
    )!;

    let seed = 2026;
    const seededRng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const engine = new GameEngine({
      p1: {
        mage_name: pokeDeck.mage_name,
        avatar_asset: pokeDeck.avatar_asset,
        deck: buildDeckCards(pokeDeck),
      },
      p2: {
        mage_name: ninjaDeck.mage_name,
        avatar_asset: ninjaDeck.avatar_asset,
        deck: buildDeckCards(ninjaDeck),
      },
      rng: seededRng,
    });

    let guard = 0;
    while (engine.getState().winner === null && guard < 400) {
      executeAiStep(engine, engine.getState().active_player, 'tactical', seededRng);
      guard += 1;
    }

    expect(engine.getState().winner).not.toBeNull();
    expect(guard).toBeLessThan(400);
  });

  it('plays a complete AI vs AI match using Chronicles of Zeldo (Light) vs Pocket-Critters (Nature)', () => {
    const dataset = getCardsDataset();
    const zeldoDeck = dataset.starter_decks.find(
      (d) => d.id === 'starter_zeldo'
    )!;
    const pokeDeck = dataset.starter_decks.find(
      (d) => d.id === 'starter_pokecritters'
    )!;

    let seed = 9001;
    const seededRng = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const engine = new GameEngine({
      p1: {
        mage_name: zeldoDeck.mage_name,
        avatar_asset: zeldoDeck.avatar_asset,
        deck: buildDeckCards(zeldoDeck),
      },
      p2: {
        mage_name: pokeDeck.mage_name,
        avatar_asset: pokeDeck.avatar_asset,
        deck: buildDeckCards(pokeDeck),
      },
      rng: seededRng,
    });

    let guard = 0;
    while (engine.getState().winner === null && guard < 400) {
      executeAiStep(engine, engine.getState().active_player, 'tactical', seededRng);
      guard += 1;
    }

    expect(engine.getState().winner).not.toBeNull();
    expect(guard).toBeLessThan(400);
  });
});
