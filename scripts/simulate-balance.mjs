#!/usr/bin/env node
/**
 * Large-scale synthetic playtest & deck-diversity simulator for Card-battler.
 *
 * Uses esbuild (bundled with Vite) to load the live TypeScript GameEngine,
 * AiOpponent, and src/data/cards.json directly — no separate build needed.
 *
 * Usage:
 *   node scripts/simulate-balance.mjs [--games 30] [--difficulty ruthless] [--seed 42]
 */

import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');

function parseArgs(argv) {
  const opts = {
    games: 30,
    difficulty: 'ruthless',
    seed: 1337,
    json: false,
    writeMatchups: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--games' && argv[i + 1]) opts.games = Number(argv[++i]);
    else if (argv[i] === '--difficulty' && argv[i + 1]) opts.difficulty = argv[++i];
    else if (argv[i] === '--seed' && argv[i + 1]) opts.seed = Number(argv[++i]);
    else if (argv[i] === '--json') opts.json = true;
    else if (argv[i] === '--write-matchups') opts.writeMatchups = true;
  }
  return opts;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function loadEngineBundle() {
  const tmpEntry = path.join(os.tmpdir(), `cb-sim-entry-${process.pid}.ts`);
  const tmpOut = path.join(os.tmpdir(), `cb-sim-bundle-${process.pid}.mjs`);
  fs.writeFileSync(
    tmpEntry,
    `export { GameEngine } from ${JSON.stringify(path.join(ROOT, 'src/engine/GameEngine.ts'))};
export { executeAiStep } from ${JSON.stringify(path.join(ROOT, 'src/engine/AiOpponent.ts'))};
export { buildDeckCards, getCardCatalog, getCardsDataset } from ${JSON.stringify(path.join(ROOT, 'src/engine/cardLoader.ts'))};
`
  );
  try {
    await build({
      entryPoints: [tmpEntry],
      outfile: tmpOut,
      bundle: true,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    });
    return await import(pathToFileURL(tmpOut).href);
  } finally {
    if (fs.existsSync(tmpEntry)) fs.unlinkSync(tmpEntry);
    if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut);
  }
}

function cardSignature(c) {
  const kws = [...(c.keywords || [])].sort().join('+');
  const eff = c.effect || {};
  return [
    c.type,
    c.mana_cost,
    c.attack ?? '-',
    c.health ?? '-',
    kws || '-',
    c.trigger ?? '-',
    eff.action ?? '-',
    eff.target ?? '-',
    eff.value ?? '-',
  ].join('|');
}

function deckFeatureVector(cards) {
  const n = cards.length || 1;
  const creatures = cards.filter((c) => c.type === 'Creature');
  const spells = cards.filter((c) => c.type === 'Spell');
  const relics = cards.filter((c) => c.type === 'Relic');

  const avgCost = cards.reduce((s, c) => s + c.mana_cost, 0) / n;
  const lowCost = cards.filter((c) => c.mana_cost <= 2).length / n;
  const midCost = cards.filter((c) => c.mana_cost >= 3 && c.mana_cost <= 4).length / n;
  const highCost = cards.filter((c) => c.mana_cost >= 5).length / n;

  const kw = (k) => cards.filter((c) => (c.keywords || []).includes(k)).length / n;
  const eff = (a, t) =>
    cards.filter(
      (c) => c.effect?.action === a && (t === undefined || c.effect?.target === t)
    ).length / n;
  const trig = (tr) => cards.filter((c) => c.trigger === tr).length / n;

  const avgAtk =
    creatures.reduce((s, c) => s + (c.attack ?? 0), 0) / (creatures.length || 1);
  const avgHp =
    creatures.reduce((s, c) => s + (c.health ?? 0), 0) / (creatures.length || 1);

  return {
    summary: {
      avgCost: Number(avgCost.toFixed(2)),
      creatures: creatures.length,
      spells: spells.length,
      relics: relics.length,
      haste: cards.filter((c) => c.keywords.includes('Haste')).length,
      guard: cards.filter((c) => c.keywords.includes('Guard')).length,
      ranged: cards.filter((c) => c.keywords.includes('Ranged')).length,
      pierce: cards.filter((c) => c.keywords.includes('Pierce')).length,
      aoe: cards.filter((c) => c.effect?.target === 'all_enemies').length,
      heal: cards.filter((c) => c.effect?.action === 'heal').length,
      draw: cards.filter((c) => c.effect?.action === 'draw').length,
      buff: cards.filter(
        (c) => c.effect?.action === 'buff_atk' || c.effect?.action === 'buff_hp'
      ).length,
      directDmg: cards.filter(
        (c) =>
          c.effect?.action === 'damage' &&
          (c.effect?.target === 'single_enemy' || c.effect?.target === 'enemy_mage')
      ).length,
      onDestroy: cards.filter((c) => c.trigger === 'onDestroy').length,
      avgAtk: Number(avgAtk.toFixed(2)),
      avgHp: Number(avgHp.toFixed(2)),
    },
    // Weighted vector for cosine similarity (normalized scales)
    vec: [
      avgCost / 5,
      lowCost * 2,
      midCost * 2,
      highCost * 2.5,
      creatures.length / n,
      spells.length / n,
      (relics.length / n) * 2,
      kw('Haste') * 3,
      kw('Guard') * 3,
      kw('Ranged') * 3,
      kw('Pierce') * 3,
      eff('damage', 'all_enemies') * 3,
      eff('damage', 'single_enemy') * 2.5,
      eff('damage', 'enemy_mage') * 2.5,
      eff('heal') * 3,
      eff('draw') * 3,
      eff('buff_atk') * 3,
      eff('buff_hp') * 3,
      trig('onSummon') * 2,
      trig('onDestroy') * 3.5,
      avgAtk / 5,
      avgHp / 6,
    ],
  };
}

function cosineSim(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

function signatureOverlap(cardsA, cardsB) {
  const mapA = new Map();
  const mapB = new Map();
  for (const c of cardsA) {
    const s = cardSignature(c);
    mapA.set(s, (mapA.get(s) || 0) + 1);
  }
  for (const c of cardsB) {
    const s = cardSignature(c);
    mapB.set(s, (mapB.get(s) || 0) + 1);
  }
  let shared = 0;
  for (const [sig, cntA] of mapA.entries()) {
    const cntB = mapB.get(sig) || 0;
    shared += Math.min(cntA, cntB);
  }
  return shared; // out of 24
}

function playSingleGame(GameEngine, executeAiStep, deck1, cards1, deck2, cards2, difficulty, seed) {
  const rng = mulberry32(seed);
  const engine = new GameEngine({
    p1: { mage_name: deck1.mage_name, avatar_asset: deck1.avatar_asset, deck: cards1 },
    p2: { mage_name: deck2.mage_name, avatar_asset: deck2.avatar_asset, deck: cards2 },
    rng,
  });

  const telemetry = {
    p1: { creatures: 0, spells: 0, relics: 0, heals: 0, draws: 0, attacks: 0, pierce: 0 },
    p2: { creatures: 0, spells: 0, relics: 0, heals: 0, draws: 0, attacks: 0, pierce: 0 },
  };

  engine.events.on('ON_CARD_PLAYED', (ev) => {
    const t = telemetry[ev.player];
    if (ev.card.type === 'Creature') t.creatures += 1;
    else if (ev.card.type === 'Spell') t.spells += 1;
    else if (ev.card.type === 'Relic') t.relics += 1;
  });
  engine.events.on('ON_HEAL', (ev) => {
    if (ev.target_id === 'p1' || ev.target_id === 'mage_p1') {
      telemetry.p1.heals += ev.amount;
    } else if (ev.target_id === 'p2' || ev.target_id === 'mage_p2') {
      telemetry.p2.heals += ev.amount;
    }
  });
  engine.events.on('ON_CARD_DRAWN', (ev) => {
    if (!ev.overdrawn) telemetry[ev.player].draws += 1;
  });
  engine.events.on('ON_ATTACK_DECLARED', () => {
    telemetry[engine.getState().active_player].attacks += 1;
  });
  engine.events.on('ON_PIERCE_OVERFLOW', (ev) => {
    const attackerOwner = ev.mage_id === 'p1' ? 'p2' : 'p1';
    telemetry[attackerOwner].pierce += ev.amount;
  });

  let safetySteps = 0;
  const MAX_STEPS = 400;
  while (engine.getState().winner === null && safetySteps < MAX_STEPS) {
    const active = engine.getState().active_player;
    const dec = executeAiStep(engine, active, difficulty, rng);
    if (!dec) break;
    safetySteps += 1;
  }

  const finalState = engine.getState();
  const fatigueEnd =
    finalState.players.p1.fatigue_counter > 0 || finalState.players.p2.fatigue_counter > 0;
  return {
    winner: finalState.winner,
    turns: finalState.turn_number,
    fatigueEnd,
    stalled: finalState.winner === null,
    telemetry,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { GameEngine, executeAiStep, buildDeckCards, getCardCatalog, getCardsDataset } =
    await loadEngineBundle();

  const dataset = getCardsDataset();
  const catalog = getCardCatalog();
  const decks = dataset.starter_decks;
  const deckCards = new Map();
  const deckFeatures = new Map();

  for (const d of decks) {
    const cards = buildDeckCards(d, catalog);
    deckCards.set(d.id, cards);
    deckFeatures.set(d.id, deckFeatureVector(cards));
  }

  // 1. Structural similarity & clone check
  const highClonePairs = [];
  const highCosPairs = [];
  let maxSharedOverall = 0;
  let maxCosOverall = 0;
  for (let i = 0; i < decks.length; i += 1) {
    for (let j = i + 1; j < decks.length; j += 1) {
      const a = decks[i];
      const b = decks[j];
      const shared = signatureOverlap(deckCards.get(a.id), deckCards.get(b.id));
      const cos = cosineSim(deckFeatures.get(a.id).vec, deckFeatures.get(b.id).vec);
      if (shared > maxSharedOverall) maxSharedOverall = shared;
      if (cos > maxCosOverall) maxCosOverall = cos;
      if (shared >= 6) {
        highClonePairs.push({ a: a.id, b: b.id, shared, cos: Number(cos.toFixed(3)) });
      }
      if (cos >= 0.93) {
        highCosPairs.push({ a: a.id, b: b.id, shared, cos: Number(cos.toFixed(3)) });
      }
    }
  }
  highClonePairs.sort((x, y) => y.shared - x.shared || y.cos - x.cos);
  highCosPairs.sort((x, y) => y.cos - x.cos);

  // 2. Round-robin simulation
  const stats = new Map();
  const matchups = new Map(); // `${a}__vs__${b}` -> { winsA, games }
  for (const d of decks) {
    stats.set(d.id, {
      id: d.id,
      name: d.name,
      faction: d.faction,
      wins: 0,
      games: 0,
      p1Wins: 0,
      p1Games: 0,
      p2Wins: 0,
      p2Games: 0,
      totalTurns: 0,
      winTurns: 0,
      creatures: 0,
      spells: 0,
      relics: 0,
      heals: 0,
      draws: 0,
      attacks: 0,
      pierce: 0,
    });
  }

  let totalGames = 0;
  let totalP1Wins = 0;
  let totalTurns = 0;
  let totalFatigue = 0;
  let totalStalled = 0;
  let seedCounter = opts.seed * 100003;

  const t0 = Date.now();
  for (let i = 0; i < decks.length; i += 1) {
    for (let j = 0; j < decks.length; j += 1) {
      if (i === j) continue;
      const d1 = decks[i];
      const d2 = decks[j];
      const c1 = deckCards.get(d1.id);
      const c2 = deckCards.get(d2.id);

      const pairKey = [d1.id, d2.id].sort().join('__vs__');
      if (!matchups.has(pairKey)) {
        const [first, second] = [d1.id, d2.id].sort();
        matchups.set(pairKey, { a: first, b: second, winsA: 0, games: 0 });
      }
      const mRec = matchups.get(pairKey);

      for (let g = 0; g < opts.games; g += 1) {
        const res = playSingleGame(
          GameEngine,
          executeAiStep,
          d1,
          c1,
          d2,
          c2,
          opts.difficulty,
          ++seedCounter
        );
        totalGames += 1;
        totalTurns += res.turns;
        if (res.fatigueEnd) totalFatigue += 1;
        if (res.stalled) totalStalled += 1;

        const s1 = stats.get(d1.id);
        const s2 = stats.get(d2.id);
        s1.games += 1;
        s1.p1Games += 1;
        s2.games += 1;
        s2.p2Games += 1;
        s1.totalTurns += res.turns;
        s2.totalTurns += res.turns;

        for (const k of ['creatures', 'spells', 'relics', 'heals', 'draws', 'attacks', 'pierce']) {
          s1[k] += res.telemetry.p1[k];
          s2[k] += res.telemetry.p2[k];
        }

        mRec.games += 1;
        if (res.winner === 'p1') {
          totalP1Wins += 1;
          s1.wins += 1;
          s1.p1Wins += 1;
          s1.winTurns += res.turns;
          if (mRec.a === d1.id) mRec.winsA += 1;
        } else if (res.winner === 'p2') {
          s2.wins += 1;
          s2.p2Wins += 1;
          s2.winTurns += res.turns;
          if (mRec.a === d2.id) mRec.winsA += 1;
        }
      }
    }
  }
  const elapsedMs = Date.now() - t0;

  const ranked = [...stats.values()]
    .map((s) => ({
      ...s,
      winRate: (s.wins / s.games) * 100,
      p1Rate: (s.p1Wins / s.p1Games) * 100,
      p2Rate: (s.p2Wins / s.p2Games) * 100,
      avgWinTurn: s.wins ? s.winTurns / s.wins : 0,
      avgCreatures: s.creatures / s.games,
      avgSpells: s.spells / s.games,
      avgRelics: s.relics / s.games,
      avgHeals: s.heals / s.games,
      avgDraws: s.draws / s.games,
      avgAttacks: s.attacks / s.games,
      avgPierce: s.pierce / s.games,
    }))
    .sort((a, b) => b.winRate - a.winRate);

  const polarized = [...matchups.values()]
    .map((m) => {
      const rateA = (m.winsA / m.games) * 100;
      const fav = rateA >= 50 ? m.a : m.b;
      const dog = rateA >= 50 ? m.b : m.a;
      const favRate = Math.max(rateA, 100 - rateA);
      return { fav, dog, favRate, games: m.games };
    })
    .filter((m) => m.favRate >= 62)
    .sort((a, b) => b.favRate - a.favRate);

  // Build per-deck best/worst matchup & matchup standard deviation
  const perDeckMatchups = new Map();
  for (const d of decks) perDeckMatchups.set(d.id, []);
  for (const m of matchups.values()) {
    const rateA = (m.winsA / m.games) * 100;
    const rateB = 100 - rateA;
    perDeckMatchups.get(m.a).push({ opp: m.b, rate: rateA });
    perDeckMatchups.get(m.b).push({ opp: m.a, rate: rateB });
  }

  if (opts.writeMatchups) {
    const cardsPath = path.join(ROOT, 'src/data/cards.json');
    const raw = JSON.parse(fs.readFileSync(cardsPath, 'utf8'));
    for (const d of raw.starter_decks) {
      const list = [...(perDeckMatchups.get(d.id) || [])].sort(
        (a, b) => b.rate - a.rate || a.opp.localeCompare(b.opp)
      );
      const vs = {};
      for (const entry of list) {
        vs[entry.opp] = Math.round(entry.rate);
      }
      d.matchups = {
        strong_against: list.slice(0, 3).map((e) => ({
          deck_id: e.opp,
          win_rate: Math.round(e.rate),
        })),
        weak_against: [...list]
          .reverse()
          .slice(0, 3)
          .map((e) => ({
            deck_id: e.opp,
            win_rate: Math.round(e.rate),
          })),
        vs,
      };
    }
    fs.writeFileSync(cardsPath, JSON.stringify(raw, null, 2) + '\n');
    console.log(`Updated matchups metadata for ${raw.starter_decks.length} decks in src/data/cards.json`);
  }

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          totalGames,
          elapsedMs,
          p1WinRate: (totalP1Wins / totalGames) * 100,
          avgTurns: totalTurns / totalGames,
          fatigueRate: (totalFatigue / totalGames) * 100,
          stalled: totalStalled,
          ranked,
          highClonePairs,
          highCosPairs,
          polarized,
        },
        null,
        2
      )
    );
    return;
  }

  console.log(
    `\n=== CARD-BATTLER SYNTHETIC PLAYTEST (${totalGames} games, ${opts.difficulty} AI, ${(elapsedMs / 1000).toFixed(2)}s) ===`
  );
  console.log(
    `P1 win rate: ${((totalP1Wins / totalGames) * 100).toFixed(1)}% | Avg turns: ${(totalTurns / totalGames).toFixed(2)} | Fatigue games: ${((totalFatigue / totalGames) * 100).toFixed(1)}% | Stalled: ${totalStalled}`
  );

  console.log('\n--- WIN RATES & PLAYSTYLE TELEMETRY ---');
  console.log(
    'Deck'.padEnd(28) +
      'Fac'.padEnd(7) +
      'Win%'.padStart(6) +
      'P1%'.padStart(6) +
      'P2%'.padStart(6) +
      'WinT'.padStart(6) +
      'Cr'.padStart(5) +
      'Sp'.padStart(5) +
      'Rl'.padStart(5) +
      'Heal'.padStart(6) +
      'Draw'.padStart(6) +
      'Prc'.padStart(5)
  );
  for (const r of ranked) {
    console.log(
      r.id.replace('starter_', '').padEnd(28) +
        r.faction.padEnd(7) +
        r.winRate.toFixed(1).padStart(6) +
        r.p1Rate.toFixed(1).padStart(6) +
        r.p2Rate.toFixed(1).padStart(6) +
        r.avgWinTurn.toFixed(1).padStart(6) +
        r.avgCreatures.toFixed(1).padStart(5) +
        r.avgSpells.toFixed(1).padStart(5) +
        r.avgRelics.toFixed(1).padStart(5) +
        r.avgHeals.toFixed(1).padStart(6) +
        r.avgDraws.toFixed(1).padStart(6) +
        r.avgPierce.toFixed(1).padStart(5)
    );
  }

  console.log('\n--- DECK STRUCTURAL PROFILES ---');
  console.log(
    'Deck'.padEnd(22) +
      'Avg$'.padStart(5) +
      'C/S/R'.padStart(9) +
      ' Hst Grd Rng Prc'.padStart(16) +
      ' AoE Hel Drw Buf Dmg Dth'.padStart(24) +
      ' Atk/HP'.padStart(10)
  );
  for (const d of decks) {
    const s = deckFeatures.get(d.id).summary;
    console.log(
      d.id.replace('starter_', '').padEnd(22) +
        s.avgCost.toFixed(2).padStart(5) +
        `${s.creatures}/${s.spells}/${s.relics}`.padStart(9) +
        `${String(s.haste).padStart(4)}${String(s.guard).padStart(4)}${String(s.ranged).padStart(4)}${String(s.pierce).padStart(4)}` +
        `${String(s.aoe).padStart(4)}${String(s.heal).padStart(4)}${String(s.draw).padStart(4)}${String(s.buff).padStart(4)}${String(s.directDmg).padStart(4)}${String(s.onDestroy).padStart(4)}` +
        `${s.avgAtk.toFixed(1)}/${s.avgHp.toFixed(1)}`.padStart(10)
    );
  }

  console.log('\n--- MECHANICAL CLONE OVERLAP (>= 6/24 identical card signatures) ---');
  if (highClonePairs.length === 0) {
    console.log('None! All deck pairs share < 6/24 identical mechanical card signatures.');
  } else {
    for (const p of highClonePairs) {
      console.log(
        `  ${p.a.replace('starter_', '')} <-> ${p.b.replace('starter_', '')}: ${p.shared}/24 identical cards (cosine ${p.cos})`
      );
    }
  }

  console.log('\n--- HIGH PROFILE SIMILARITY (cosine >= 0.93) ---');
  if (highCosPairs.length === 0) {
    console.log('None! All deck pairs have cosine similarity < 0.93.');
  } else {
    for (const p of highCosPairs) {
      console.log(
        `  ${p.a.replace('starter_', '')} <-> ${p.b.replace('starter_', '')}: cosine ${p.cos} (${p.shared}/24 identical cards)`
      );
    }
  }

  console.log('\n--- PER-DECK STRONGEST & WEAKEST MATCHUPS (METAGAME WHEEL) ---');
  let avgMatchupSpread = 0;
  for (const r of ranked) {
    const list = [...perDeckMatchups.get(r.id)].sort((a, b) => b.rate - a.rate);
    const best = list[0];
    const best2 = list[1];
    const worst = list[list.length - 1];
    const worst2 = list[list.length - 2];
    const spread = best.rate - worst.rate;
    avgMatchupSpread += spread;
    const short = (id) => id.replace('starter_', '').replace('mono_', '');
    console.log(
      `  ${short(r.id).padEnd(16)} (${r.winRate.toFixed(1)}%) | Strong vs: ${short(best.opp)} ${best.rate.toFixed(0)}%, ${short(best2.opp)} ${best2.rate.toFixed(0)}% | Weak vs: ${short(worst.opp)} ${worst.rate.toFixed(0)}%, ${short(worst2.opp)} ${worst2.rate.toFixed(0)}% | Spread: ${spread.toFixed(0)}pp`
    );
  }
  avgMatchupSpread /= ranked.length;

  console.log('\n--- MOST POLARIZED MATCHUPS (>= 62% win rate) ---');
  if (polarized.length === 0) {
    console.log('None! Every unordered matchup is within 38%-62%.');
  } else {
    for (const m of polarized.slice(0, 18)) {
      console.log(
        `  ${m.fav.replace('starter_', '')} beats ${m.dog.replace('starter_', '')}: ${m.favRate.toFixed(1)}% (${m.games} games)`
      );
    }
  }

  // Spread & diversity summary metrics
  const minWR = ranked[ranked.length - 1].winRate;
  const maxWR = ranked[0].winRate;
  console.log(
    `\nOverall win-rate spread: ${minWR.toFixed(1)}% to ${maxWR.toFixed(1)}% (delta ${(maxWR - minWR).toFixed(1)}pp) | Avg per-deck matchup swing: ${avgMatchupSpread.toFixed(1)}pp | >=62% matchups: ${polarized.length}/55 | Max clone overlap: ${maxSharedOverall}/24 | High-cos pairs (>=0.93): ${highCosPairs.length} (max ${maxCosOverall.toFixed(3)})`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
