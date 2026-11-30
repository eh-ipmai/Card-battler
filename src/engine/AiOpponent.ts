import {
  cardNeedsPlayTarget,
  GameEngine,
  getOpponentId,
} from './GameEngine';
import {
  ArenaCreature,
  CardDefinition,
  CardPlayTarget,
  CombatTarget,
  PlayerId,
} from './types';

export type AiDifficulty = 'chill' | 'tactical' | 'ruthless';

export type AiDecision =
  | {
      kind: 'play_card';
      handIndex: number;
      slotIndex?: number;
      target?: CardPlayTarget;
      reason: string;
    }
  | {
      kind: 'enter_combat';
      reason: string;
    }
  | {
      kind: 'attack';
      attackerSlot: number;
      target: CombatTarget;
      reason: string;
    }
  | {
      kind: 'end_turn';
      reason: string;
    };

function threatValue(c: ArenaCreature): number {
  let score = c.current_attack * 2.4 + c.current_health * 1.2;
  if (c.keywords.includes('Ranged')) score += 3.5;
  if (c.keywords.includes('Guard')) score += 2.8;
  if (c.keywords.includes('Pierce')) score += 2.2;
  if (c.card.trigger === 'startOfTurn') score += 3;
  return score;
}

function chooseBestSummonSlot(
  emptySlots: number[],
  enemyArena: (ArenaCreature | null)[],
  hasGuard: boolean
): number {
  if (hasGuard) {
    // Prefer placing a Guard directly opposite an active enemy threat
    let bestSlot = emptySlots[0];
    let bestThreat = -1;
    for (const s of emptySlots) {
      const opp = enemyArena[s];
      const t = opp ? threatValue(opp) : 0;
      if (t > bestThreat) {
        bestThreat = t;
        bestSlot = s;
      }
    }
    if (bestThreat > 0) return bestSlot;
  }

  // Otherwise prefer center-out slots for visual balance
  const preference = [2, 1, 3, 0, 4];
  for (const p of preference) {
    if (emptySlots.includes(p)) return p;
  }
  return emptySlots[0];
}

function scoreCardPlay(
  engine: GameEngine,
  aiId: PlayerId,
  card: CardDefinition,
  target: CardPlayTarget | undefined,
  difficulty: AiDifficulty
): number {
  const ai = engine.getPlayer(aiId);
  const oppId = getOpponentId(aiId);
  const opp = engine.getPlayer(oppId);
  const enemyCreatures = opp.arena.filter((c): c is ArenaCreature => c !== null);
  const friendlyCreatures = ai.arena.filter((c): c is ArenaCreature => c !== null);

  if (card.type === 'Creature') {
    const atk = card.attack ?? 0;
    const hp = card.health ?? 1;
    let score = card.mana_cost * 3.2 + atk * 2.1 + hp * 1.5;

    if (card.keywords.includes('Guard')) {
      const danger = enemyCreatures.reduce((acc, c) => acc + c.current_attack, 0);
      score += ai.hp <= 10 ? 9 : danger >= 4 ? 5.5 : 2.5;
    }
    if (card.keywords.includes('Haste')) {
      score += difficulty === 'ruthless' ? 6.5 : 4.5;
      if (atk >= opp.hp && !enemyCreatures.some((c) => c.keywords.includes('Guard'))) {
        score += 400; // Haste lethal!
      }
    }
    if (card.keywords.includes('Ranged')) score += 4;
    if (card.keywords.includes('Pierce')) score += 3;
    if (card.trigger === 'onSummon') {
      if (card.effect.action === 'draw') score += 5.5;
      if (card.effect.action === 'heal') {
        const missing = ai.max_hp - ai.hp;
        score += Math.min(missing, card.effect.value ?? 0) * 2.4;
      }
      if (card.effect.action === 'damage') {
        const val = card.effect.value ?? 0;
        score += val >= opp.hp ? 500 : val * 3;
      }
    }
    if (card.trigger === 'onDestroy') score += 2.5;
    return score;
  }

  if (card.type === 'Relic') {
    if (ai.relic !== null) {
      // Avoid throwing away an existing relic unless significantly stronger
      return card.mana_cost > ai.relic.card.mana_cost ? 4 : -10;
    }
    let score = 14 + card.mana_cost * 2;
    if (card.effect.action === 'heal' && ai.hp <= 14) score += 6;
    if (card.effect.action === 'damage') score += 5;
    return score;
  }

  // Spell scoring
  const val = card.effect.value ?? 0;
  switch (card.effect.action) {
    case 'damage': {
      if (card.effect.target === 'all_enemies') {
        if (enemyCreatures.length === 0) return -20;
        let total = 0;
        let kills = 0;
        for (const c of enemyCreatures) {
          const dealt = Math.min(c.current_health, val);
          total += dealt * 2.4;
          if (val >= c.current_health) {
            kills += 1;
            total += threatValue(c) * 1.4;
          }
        }
        if (kills === 0 && enemyCreatures.length < 2) return -4;
        return total;
      }

      if (card.effect.target === 'enemy_mage') {
        if (val >= opp.hp) return 1000;
        return val * 3.5;
      }

      if (card.effect.target === 'single_enemy' && target) {
        if (target.kind === 'mage') {
          if (val >= opp.hp) return 1000;
          const lowBonus = opp.hp <= 8 ? 8 : 0;
          return val * (difficulty === 'ruthless' ? 3.8 : 2.6) + lowBonus;
        }
        const defender = opp.arena[target.slot_index];
        if (!defender) return -50;
        const kills = val >= defender.current_health;
        const overkill = Math.max(0, val - defender.current_health);
        let score = threatValue(defender) * (kills ? 1.8 : 0.65) - overkill * 1.4;
        if (kills && defender.keywords.includes('Guard')) score += 6;
        if (kills && defender.card.trigger === 'onDestroy' && ai.hp <= (defender.card.effect.value ?? 0)) {
          score -= 300; // Don't kill ourselves on Dusk Stalker/Scary Larry!
        }
        return score;
      }
      return -10;
    }

    case 'heal': {
      const missing = ai.max_hp - ai.hp;
      if (missing <= 0) return -15;
      const effective = Math.min(missing, val);
      const urgency = ai.hp <= 8 ? 5.5 : ai.hp <= 14 ? 3.2 : 1.6;
      return effective * urgency;
    }

    case 'buff_atk': {
      if (!target || target.kind !== 'creature') return -20;
      const ally = ai.arena[target.slot_index];
      if (!ally) return -20;
      const canStrikeNow = !ally.summoning_sickness && !ally.has_attacked;
      let score = val * 3.4 + (canStrikeNow ? 8 : 1.5);
      if (ally.keywords.includes('Ranged') || ally.keywords.includes('Pierce')) {
        score += 4;
      }
      if (
        canStrikeNow &&
        !enemyCreatures.some((c) => c.keywords.includes('Guard')) &&
        ally.current_attack + val >= opp.hp
      ) {
        score += 600; // Buff for immediate lethal!
      }
      return score;
    }

    case 'buff_hp': {
      if (!target || target.kind !== 'creature') return -20;
      const ally = ai.arena[target.slot_index];
      if (!ally) return -20;
      let score = val * 2.6 + ally.current_attack * 1.2;
      if (ally.keywords.includes('Guard')) score += 6.5;
      if (ally.current_health < ally.max_health) score += 3;
      if (friendlyCreatures.length === 1) score += 2;
      return score;
    }

    case 'draw':
      return ai.hand.length >= 6 ? -5 : val * 7;

    default:
      return 0;
  }
}

export function chooseNextAiAction(
  engine: GameEngine,
  aiPlayerId: PlayerId,
  difficulty: AiDifficulty = 'tactical',
  rng: () => number = Math.random
): AiDecision | null {
  const state = engine.getState();
  if (state.winner !== null || state.active_player !== aiPlayerId) {
    return null;
  }

  const ai = engine.getPlayer(aiPlayerId);
  const oppId = getOpponentId(aiPlayerId);
  const opp = engine.getPlayer(oppId);
  const jitterScale =
    difficulty === 'chill' ? 7 : difficulty === 'tactical' ? 1.8 : 0.25;

  if (state.phase === 'MAIN') {
    const emptySlots = engine.getEmptyArenaSlots(aiPlayerId);
    let bestPlay: (AiDecision & { kind: 'play_card' }) | null = null;
    let bestScore = difficulty === 'chill' ? 4 : 2;

    for (let handIndex = 0; handIndex < ai.hand.length; handIndex += 1) {
      const inst = ai.hand[handIndex];
      const card = inst.card;
      if (ai.current_mana < card.mana_cost) continue;

      if (card.type === 'Creature') {
        if (emptySlots.length === 0) continue;
        const slotIndex = chooseBestSummonSlot(
          emptySlots,
          opp.arena,
          card.keywords.includes('Guard')
        );
        if (!engine.canPlayCard(handIndex, slotIndex).ok) continue;
        const score =
          scoreCardPlay(engine, aiPlayerId, card, undefined, difficulty) +
          (rng() - 0.5) * jitterScale;
        if (score > bestScore) {
          bestScore = score;
          bestPlay = {
            kind: 'play_card',
            handIndex,
            slotIndex,
            reason: `Summon ${card.name} to Slot ${slotIndex + 1}`,
          };
        }
        continue;
      }

      if (card.type === 'Relic' || !cardNeedsPlayTarget(card)) {
        if (!engine.canPlayCard(handIndex).ok) continue;
        const score =
          scoreCardPlay(engine, aiPlayerId, card, undefined, difficulty) +
          (rng() - 0.5) * jitterScale;
        if (score > bestScore) {
          bestScore = score;
          bestPlay = {
            kind: 'play_card',
            handIndex,
            reason: `${card.type === 'Relic' ? 'Equip' : 'Cast'} ${card.name}`,
          };
        }
        continue;
      }

      const validTargets = engine.getValidPlayTargets(aiPlayerId, card);
      for (const target of validTargets) {
        if (!engine.canPlayCard(handIndex, undefined, target).ok) continue;
        const score =
          scoreCardPlay(engine, aiPlayerId, card, target, difficulty) +
          (rng() - 0.5) * jitterScale;
        if (score > bestScore) {
          bestScore = score;
          bestPlay = {
            kind: 'play_card',
            handIndex,
            target,
            reason: `Cast ${card.name}`,
          };
        }
      }
    }

    if (bestPlay) {
      return bestPlay;
    }

    // Check if any unit can attack this turn before entering Combat Phase
    const readyToAttack = ai.arena.some(
      (c) =>
        c !== null &&
        !c.summoning_sickness &&
        !c.has_attacked &&
        c.current_attack > 0
    );
    if (readyToAttack) {
      return { kind: 'enter_combat', reason: 'Entering Combat Phase' };
    }
    return { kind: 'end_turn', reason: 'No further plays; ending turn' };
  }

  if (state.phase === 'COMBAT') {
    const attackers = engine.getEligibleAttackers(aiPlayerId);
    if (attackers.length === 0) {
      return { kind: 'end_turn', reason: 'All attacks finished' };
    }

    const validTargets = engine.getValidAttackTargets(aiPlayerId);
    if (validTargets.length === 0) {
      return { kind: 'end_turn', reason: 'No valid targets' };
    }

    const mageTarget = validTargets.find((t) => t.kind === 'mage');
    const totalReadyAtk = attackers.reduce((s, a) => s + a.current_attack, 0);

    // Guaranteed lethal on enemy Mage!
    if (mageTarget && totalReadyAtk >= opp.hp) {
      const biggest = [...attackers].sort(
        (a, b) => b.current_attack - a.current_attack
      )[0];
      return {
        kind: 'attack',
        attackerSlot: biggest.slot_index,
        target: mageTarget,
        reason: `${biggest.card.name} strikes for lethal!`,
      };
    }

    let bestAttack: (AiDecision & { kind: 'attack' }) | null = null;
    let bestScore = difficulty === 'chill' ? -2 : -3;

    for (const attacker of attackers) {
      const isRanged = attacker.keywords.includes('Ranged');
      const isPierce = attacker.keywords.includes('Pierce');

      for (const target of validTargets) {
        let score = 0;

        if (target.kind === 'mage') {
          score =
            attacker.current_attack * (difficulty === 'ruthless' ? 3.5 : 2.8) +
            (opp.hp <= 8 ? 6 : 0);
        } else {
          const defender = opp.arena[target.slot_index];
          if (!defender) continue;
          const killsDef = attacker.current_attack >= defender.current_health;
          const atkDies = !isRanged && defender.current_attack >= attacker.current_health;

          if (killsDef && !atkDies) {
            // Free kill / value trade!
            score = 18 + threatValue(defender) * 1.5;
          } else if (killsDef && atkDies) {
            // Even or trading up
            score =
              8 + (threatValue(defender) - threatValue(attacker)) * 1.4;
          } else if (!killsDef && !atkDies) {
            // Safe chip damage (especially Ranged or chipping a Guard)
            score =
              (isRanged ? 10 : 3) +
              attacker.current_attack * 1.6 +
              (defender.keywords.includes('Guard') ? 5 : 0);
          } else {
            // Attacker dies without killing defender (usually avoid unless chipping a huge Guard for another attacker!)
            const remainingGuardHp =
              defender.current_health - attacker.current_attack;
            const teammateCanFinish = attackers.some(
              (other) =>
                other.slot_index !== attacker.slot_index &&
                other.current_attack >= remainingGuardHp
            );
            score =
              defender.keywords.includes('Guard') && teammateCanFinish
                ? 4
                : -12;
          }

          if (isPierce && attacker.current_attack > defender.current_health) {
            const overflow = attacker.current_attack - defender.current_health;
            score += overflow >= opp.hp ? 500 : overflow * 3.2;
          }
          if (killsDef && defender.keywords.includes('Guard')) {
            score += 7;
          }
        }

        score += (rng() - 0.5) * jitterScale;

        if (score > bestScore) {
          bestScore = score;
          bestAttack = {
            kind: 'attack',
            attackerSlot: attacker.slot_index,
            target,
            reason:
              target.kind === 'mage'
                ? `${attacker.card.name} attacks ${opp.mage_name}`
                : `${attacker.card.name} attacks Slot ${target.slot_index + 1}`,
          };
        }
      }
    }

    if (bestAttack) {
      return bestAttack;
    }

    return { kind: 'end_turn', reason: 'Holding attackers; ending turn' };
  }

  return null;
}

/**
 * Executes a single AI step safely on the provided GameEngine.
 * Guarantees forward progress so the AI turn can never stall.
 */
export function executeAiStep(
  engine: GameEngine,
  aiPlayerId: PlayerId,
  difficulty: AiDifficulty = 'tactical',
  rng: () => number = Math.random
): AiDecision | null {
  const decision = chooseNextAiAction(engine, aiPlayerId, difficulty, rng);
  if (!decision) return null;

  let res = { ok: false } as { ok: boolean; error?: string };
  switch (decision.kind) {
    case 'play_card':
      res = engine.playCard(
        decision.handIndex,
        decision.slotIndex,
        decision.target
      );
      break;
    case 'enter_combat':
      res = engine.enterCombatPhase();
      break;
    case 'attack':
      res = engine.declareAttack(decision.attackerSlot, decision.target);
      break;
    case 'end_turn':
      res = engine.endTurn();
      break;
  }

  if (!res.ok) {
    // Defensive fallback to guarantee turn progress
    engine.endTurn();
    return { kind: 'end_turn', reason: 'Fallback end turn' };
  }

  return decision;
}
