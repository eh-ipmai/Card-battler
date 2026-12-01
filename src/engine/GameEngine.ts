import { assertMonoColorDeck } from './cardLoader';
import { EventBus } from './EventBus';
import {
  ArenaCreature,
  CardDefinition,
  CardEffect,
  CardInstance,
  CardPlayTarget,
  CombatTarget,
  GameState,
  MageEntity,
  PlayerId,
} from './types';

export const MAX_MAGE_HP = 20;
export const P2_STARTING_HP_BONUS = 2;
export const P2_FIRST_TURN_BONUS_MANA = 1;
export const MAX_MANA_CAP = 10;
export const MAX_HAND_SIZE = 7;
export const ARENA_SLOT_COUNT = 5;
export const STARTING_HAND_P1 = 3;
export const STARTING_HAND_P2 = 4;

export interface PlayerConfig {
  mage_name: string;
  avatar_asset: string;
  deck: CardDefinition[];
}

export interface GameEngineOptions {
  p1: PlayerConfig;
  p2: PlayerConfig;
  rng?: () => number;
  shuffleDecks?: boolean;
  eventBus?: EventBus;
}

export interface ActionResult {
  ok: boolean;
  error?: string;
}

export function getOpponentId(playerId: PlayerId): PlayerId {
  return playerId === 'p1' ? 'p2' : 'p1';
}

export function cardNeedsPlayTarget(card: CardDefinition): boolean {
  if (card.type === 'Spell') {
    return (
      card.effect.target === 'single_enemy' ||
      card.effect.target === 'friendly_creature'
    );
  }
  if (card.trigger === 'onSummon') {
    return (
      card.effect.target === 'single_enemy' ||
      card.effect.target === 'friendly_creature'
    );
  }
  return false;
}

/**
 * Deterministic 1v1 Card Battler Rules Engine.
 * Mutates internal state first and then emits standardized events via EventBus.
 */
export class GameEngine {
  readonly events: EventBus;
  private state: GameState;
  private rng: () => number;
  private nextEntityCounter = 1;

  constructor(options: GameEngineOptions) {
    assertMonoColorDeck(options.p1.deck, undefined, options.p1.mage_name);
    assertMonoColorDeck(options.p2.deck, undefined, options.p2.mage_name);

    this.events = options.eventBus ?? new EventBus();
    this.rng = options.rng ?? Math.random;

    const p1Deck = this.createDeckInstances('p1', options.p1.deck);
    const p2Deck = this.createDeckInstances('p2', options.p2.deck);

    if (options.shuffleDecks !== false) {
      this.shuffleInPlace(p1Deck);
      this.shuffleInPlace(p2Deck);
    }

    this.state = {
      turn_number: 1,
      active_player: 'p1',
      phase: 'START',
      winner: null,
      players: {
        p1: this.createMage('p1', options.p1, p1Deck),
        p2: this.createMage('p2', options.p2, p2Deck),
      },
      action_log: [],
    };

    // Deal opening hands (P1 gets 3, P2 gets 4 to offset going second).
    for (let i = 0; i < STARTING_HAND_P1; i += 1) {
      this.drawCardForPlayer('p1', true);
    }
    for (let i = 0; i < STARTING_HAND_P2; i += 1) {
      this.drawCardForPlayer('p2', true);
    }

    this.beginActiveTurn();
  }

  getState(): Readonly<GameState> {
    return this.state;
  }

  getPlayer(playerId: PlayerId): Readonly<MageEntity> {
    return this.state.players[playerId];
  }

  getEmptyArenaSlots(playerId: PlayerId): number[] {
    const slots: number[] = [];
    const arena = this.state.players[playerId].arena;
    for (let i = 0; i < arena.length; i += 1) {
      if (arena[i] === null) {
        slots.push(i);
      }
    }
    return slots;
  }

  getEligibleAttackers(playerId: PlayerId): ArenaCreature[] {
    if (
      this.state.winner !== null ||
      this.state.active_player !== playerId ||
      this.state.phase !== 'COMBAT'
    ) {
      return [];
    }
    return this.state.players[playerId].arena.filter(
      (creature): creature is ArenaCreature =>
        creature !== null &&
        !creature.summoning_sickness &&
        !creature.has_attacked &&
        creature.current_attack > 0
    );
  }

  getValidAttackTargets(attackingPlayer: PlayerId): CombatTarget[] {
    if (this.state.winner !== null) {
      return [];
    }
    const defendingPlayer = getOpponentId(attackingPlayer);
    const defenderArena = this.state.players[defendingPlayer].arena;

    const guardTargets: CombatTarget[] = [];
    const allCreatureTargets: CombatTarget[] = [];

    for (let i = 0; i < defenderArena.length; i += 1) {
      const creature = defenderArena[i];
      if (!creature) {
        continue;
      }
      const target: CombatTarget = {
        kind: 'creature',
        player_id: defendingPlayer,
        slot_index: i,
      };
      allCreatureTargets.push(target);
      if (creature.keywords.includes('Guard')) {
        guardTargets.push(target);
      }
    }

    // Strict Guard enforcement: must target a Guard unit if any exist.
    if (guardTargets.length > 0) {
      return guardTargets;
    }

    return [
      ...allCreatureTargets,
      { kind: 'mage', player_id: defendingPlayer },
    ];
  }

  getValidPlayTargets(
    playerId: PlayerId,
    card: CardDefinition
  ): CardPlayTarget[] {
    const targetKind = card.effect.target;
    if (!targetKind) {
      return [];
    }

    const opponentId = getOpponentId(playerId);

    if (targetKind === 'single_enemy') {
      const targets: CardPlayTarget[] = [];
      this.state.players[opponentId].arena.forEach((creature, slotIndex) => {
        if (creature) {
          targets.push({
            kind: 'creature',
            player_id: opponentId,
            slot_index: slotIndex,
          });
        }
      });
      targets.push({ kind: 'mage', player_id: opponentId });
      return targets;
    }

    if (targetKind === 'friendly_creature') {
      const targets: CardPlayTarget[] = [];
      this.state.players[playerId].arena.forEach((creature, slotIndex) => {
        if (creature) {
          targets.push({
            kind: 'creature',
            player_id: playerId,
            slot_index: slotIndex,
          });
        }
      });
      return targets;
    }

    return [];
  }

  canPlayCard(
    handIndex: number,
    slotIndex?: number,
    target?: CardPlayTarget
  ): ActionResult {
    if (this.state.winner !== null) {
      return { ok: false, error: 'Game is already over.' };
    }
    if (this.state.phase !== 'MAIN') {
      return {
        ok: false,
        error: 'Cards can only be played during the Main Phase.',
      };
    }

    const player = this.state.players[this.state.active_player];
    const cardInstance = player.hand[handIndex];
    if (!cardInstance) {
      return { ok: false, error: 'Selected card is not in hand.' };
    }

    const card = cardInstance.card;
    if (player.current_mana < card.mana_cost) {
      return {
        ok: false,
        error: `Not enough Mana (need ${card.mana_cost}, have ${player.current_mana}).`,
      };
    }

    if (card.type === 'Creature') {
      if (
        slotIndex === undefined ||
        slotIndex < 0 ||
        slotIndex >= ARENA_SLOT_COUNT
      ) {
        return { ok: false, error: 'Choose an Arena slot (0-4) to summon.' };
      }
      if (player.arena[slotIndex] !== null) {
        return { ok: false, error: 'That Arena slot is already occupied.' };
      }
    }

    if (cardNeedsPlayTarget(card)) {
      const validTargets = this.getValidPlayTargets(player.player_id, card);
      if (validTargets.length === 0) {
        return { ok: false, error: 'No valid targets available for this card.' };
      }
      if (
        !target ||
        !validTargets.some(
          (t) =>
            t.kind === target.kind &&
            t.player_id === target.player_id &&
            (t.kind === 'mage' ||
              (target.kind === 'creature' && t.slot_index === target.slot_index))
        )
      ) {
        return { ok: false, error: 'Invalid target selected for this card.' };
      }
    }

    return { ok: true };
  }

  playCard(
    handIndex: number,
    slotIndex?: number,
    target?: CardPlayTarget
  ): ActionResult {
    const check = this.canPlayCard(handIndex, slotIndex, target);
    if (!check.ok) {
      return check;
    }

    const playerId = this.state.active_player;
    const player = this.state.players[playerId];
    const [cardInstance] = player.hand.splice(handIndex, 1);
    const card = cardInstance.card;

    player.current_mana -= card.mana_cost;

    if (card.type === 'Creature') {
      const chosenSlot = slotIndex as number;
      const attack = card.attack ?? 0;
      const health = card.health ?? 1;
      const creature: ArenaCreature = {
        entity_id: cardInstance.instance_id,
        owner: playerId,
        slot_index: chosenSlot,
        card,
        current_attack: attack,
        current_health: health,
        max_health: health,
        keywords: [...card.keywords],
        summoning_sickness: !card.keywords.includes('Haste'),
        has_attacked: false,
        temp_attack_buff: 0,
        temp_health_buff: 0,
      };
      player.arena[chosenSlot] = creature;
      this.logAction(
        `${player.mage_name} summoned ${card.name} to Slot ${chosenSlot + 1}.`
      );
      this.events.emit('ON_CARD_PLAYED', {
        card,
        player: playerId,
        slot_index: chosenSlot,
        target,
      });

      if (card.trigger === 'onSummon') {
        this.events.emit('ON_TRIGGER_ACTIVATED', {
          source_id: creature.entity_id,
          player: playerId,
          card,
          trigger: 'onSummon',
        });
        this.resolveEffect(playerId, card.effect, target, card.name);
      }
      return { ok: true };
    }

    if (card.type === 'Relic') {
      const previousRelic = player.relic;
      if (previousRelic) {
        player.relic = null;
        player.discard.push({
          instance_id: previousRelic.entity_id,
          card: previousRelic.card,
        });
        this.logAction(
          `${player.mage_name} replaced Relic ${previousRelic.card.name}.`
        );
        this.events.emit('ON_ENTITY_DESTROYED', {
          entity_id: previousRelic.entity_id,
          slot_index: null,
        });
        if (previousRelic.card.trigger === 'onDestroy') {
          this.events.emit('ON_TRIGGER_ACTIVATED', {
            source_id: previousRelic.entity_id,
            player: playerId,
            card: previousRelic.card,
            trigger: 'onDestroy',
          });
          this.resolveEffect(
            playerId,
            previousRelic.card.effect,
            undefined,
            previousRelic.card.name
          );
        }
      }

      player.relic = {
        entity_id: cardInstance.instance_id,
        owner: playerId,
        card,
      };
      this.logAction(`${player.mage_name} equipped Relic ${card.name}.`);
      this.events.emit('ON_CARD_PLAYED', {
        card,
        player: playerId,
        slot_index: null,
        target,
      });

      if (card.trigger === 'onSummon') {
        this.events.emit('ON_TRIGGER_ACTIVATED', {
          source_id: player.relic.entity_id,
          player: playerId,
          card,
          trigger: 'onSummon',
        });
        this.resolveEffect(playerId, card.effect, target, card.name);
      }
      return { ok: true };
    }

    // Spell
    player.discard.push(cardInstance);
    this.logAction(`${player.mage_name} cast ${card.name}.`);
    this.events.emit('ON_CARD_PLAYED', {
      card,
      player: playerId,
      slot_index: null,
      target,
    });
    this.resolveEffect(playerId, card.effect, target, card.name);
    return { ok: true };
  }

  enterCombatPhase(): ActionResult {
    if (this.state.winner !== null) {
      return { ok: false, error: 'Game is already over.' };
    }
    if (this.state.phase !== 'MAIN') {
      return {
        ok: false,
        error: 'Can only enter Combat Phase from Main Phase.',
      };
    }

    this.state.phase = 'COMBAT';
    this.logAction(
      `${this.state.players[this.state.active_player].mage_name} entered Combat Phase.`
    );
    this.events.emit('ON_PHASE_CHANGE', {
      active_player: this.state.active_player,
      phase: 'COMBAT',
    });
    return { ok: true };
  }

  declareAttack(
    attackerSlotIndex: number,
    target: CombatTarget
  ): ActionResult {
    if (this.state.winner !== null) {
      return { ok: false, error: 'Game is already over.' };
    }
    if (this.state.phase !== 'COMBAT') {
      return {
        ok: false,
        error: 'Attacks can only be declared during Combat Phase.',
      };
    }

    const attackerPlayerId = this.state.active_player;
    const defenderPlayerId = getOpponentId(attackerPlayerId);
    const attacker = this.state.players[attackerPlayerId].arena[attackerSlotIndex];

    if (!attacker) {
      return { ok: false, error: 'No creature in that Arena slot.' };
    }
    if (attacker.summoning_sickness) {
      return {
        ok: false,
        error: `${attacker.card.name} has summoning sickness and cannot attack yet.`,
      };
    }
    if (attacker.has_attacked) {
      return {
        ok: false,
        error: `${attacker.card.name} has already attacked this turn.`,
      };
    }
    if (attacker.current_attack <= 0) {
      return {
        ok: false,
        error: `${attacker.card.name} has 0 ATK and cannot attack.`,
      };
    }

    const validTargets = this.getValidAttackTargets(attackerPlayerId);
    const isValid = validTargets.some(
      (candidate) =>
        candidate.kind === target.kind &&
        candidate.player_id === target.player_id &&
        (candidate.kind === 'mage' ||
          (target.kind === 'creature' &&
            candidate.slot_index === target.slot_index))
    );

    if (!isValid) {
      return {
        ok: false,
        error: 'Invalid attack target (a Guard creature must be targeted first).',
      };
    }

    attacker.has_attacked = true;

    if (target.kind === 'mage') {
      const targetId = `mage_${defenderPlayerId}`;
      this.logAction(
        `${attacker.card.name} attacks ${this.state.players[defenderPlayerId].mage_name} for ${attacker.current_attack}!`
      );
      this.events.emit('ON_ATTACK_DECLARED', {
        attacker_id: attacker.entity_id,
        target_id: targetId,
      });
      this.damageMage(defenderPlayerId, attacker.current_attack);
      return { ok: true };
    }

    const defender = this.state.players[defenderPlayerId].arena[target.slot_index];
    if (!defender) {
      return { ok: false, error: 'Target creature is no longer in the Arena.' };
    }

    const attackerAtk = attacker.current_attack;
    const defenderAtk = defender.current_attack;
    const defenderHpBefore = defender.current_health;
    const hasRanged = attacker.keywords.includes('Ranged');
    const hasPierce = attacker.keywords.includes('Pierce');

    this.logAction(
      `${attacker.card.name} (${attackerAtk}/${attacker.current_health}) attacks ${defender.card.name} (${defenderAtk}/${defender.current_health}).`
    );
    this.events.emit('ON_ATTACK_DECLARED', {
      attacker_id: attacker.entity_id,
      target_id: defender.entity_id,
    });

    // Simultaneous damage exchange (state mutated before emitting events).
    defender.current_health -= attackerAtk;
    const defenderLethal = defender.current_health <= 0;

    let attackerTookCounterDamage = false;
    let attackerLethal = false;
    if (!hasRanged && defenderAtk > 0) {
      attacker.current_health -= defenderAtk;
      attackerTookCounterDamage = true;
      attackerLethal = attacker.current_health <= 0;
    }

    this.events.emit('ON_DAMAGE_DEALT', {
      target_id: defender.entity_id,
      amount: attackerAtk,
      is_lethal: defenderLethal,
    });

    if (attackerTookCounterDamage) {
      this.events.emit('ON_DAMAGE_DEALT', {
        target_id: attacker.entity_id,
        amount: defenderAtk,
        is_lethal: attackerLethal,
      });
    }

    // Pierce overflow damage directly to defending Mage.
    if (hasPierce && attackerAtk > defenderHpBefore) {
      const overflow = attackerAtk - defenderHpBefore;
      this.logAction(
        `Pierce deals ${overflow} overflow damage to ${this.state.players[defenderPlayerId].mage_name}!`
      );
      this.events.emit('ON_PIERCE_OVERFLOW', {
        attacker_id: attacker.entity_id,
        defender_id: defender.entity_id,
        mage_id: `mage_${defenderPlayerId}`,
        amount: overflow,
      });
      this.damageMage(defenderPlayerId, overflow);
    }

    // Destroy defeated creatures after simultaneous exchange.
    if (defenderLethal) {
      this.destroyCreature(defenderPlayerId, defender.slot_index);
    }
    if (attackerLethal) {
      this.destroyCreature(attackerPlayerId, attacker.slot_index);
    }

    return { ok: true };
  }

  /**
   * Apply a temporary single-turn buff that automatically expires in the End Phase.
   */
  applyTemporaryBuff(
    playerId: PlayerId,
    slotIndex: number,
    attackDelta: number,
    healthDelta: number
  ): ActionResult {
    const creature = this.state.players[playerId].arena[slotIndex];
    if (!creature) {
      return { ok: false, error: 'Target creature not found.' };
    }
    creature.current_attack += attackDelta;
    creature.temp_attack_buff += attackDelta;
    creature.current_health += healthDelta;
    creature.max_health += healthDelta;
    creature.temp_health_buff += healthDelta;
    return { ok: true };
  }

  endTurn(): ActionResult {
    if (this.state.winner !== null) {
      return { ok: false, error: 'Game is already over.' };
    }
    if (this.state.phase !== 'MAIN' && this.state.phase !== 'COMBAT') {
      return {
        ok: false,
        error: 'Can only end turn during Main or Combat Phase.',
      };
    }

    // END Phase: clean up temporary single-turn buffs.
    this.state.phase = 'END';
    const currentPlayer = this.state.players[this.state.active_player];
    for (const creature of currentPlayer.arena) {
      if (!creature) {
        continue;
      }
      if (creature.temp_attack_buff !== 0) {
        creature.current_attack = Math.max(
          0,
          creature.current_attack - creature.temp_attack_buff
        );
        creature.temp_attack_buff = 0;
      }
      if (creature.temp_health_buff !== 0) {
        creature.max_health = Math.max(
          1,
          creature.max_health - creature.temp_health_buff
        );
        creature.current_health = Math.min(
          creature.current_health,
          creature.max_health
        );
        creature.temp_health_buff = 0;
      }
    }

    // Pass turn control to opponent.
    this.state.active_player = getOpponentId(this.state.active_player);
    this.state.turn_number += 1;

    this.beginActiveTurn();
    return { ok: true };
  }

  private beginActiveTurn(): void {
    const activeId = this.state.active_player;
    const activePlayer = this.state.players[activeId];

    // START Phase
    this.state.phase = 'START';
    activePlayer.max_mana = Math.min(MAX_MANA_CAP, activePlayer.max_mana + 1);
    const isP2OpeningTurn =
      activeId === 'p2' && this.state.turn_number === 2;
    activePlayer.current_mana =
      activePlayer.max_mana +
      (isP2OpeningTurn ? P2_FIRST_TURN_BONUS_MANA : 0);

    for (const creature of activePlayer.arena) {
      if (creature) {
        creature.summoning_sickness = false;
        creature.has_attacked = false;
      }
    }

    this.logAction(
      `--- Turn ${this.state.turn_number}: ${activePlayer.mage_name} (${activePlayer.current_mana}/${activePlayer.max_mana} Mana${isP2OpeningTurn ? ' · +1 Second-Player Surge' : ''}) ---`
    );
    this.events.emit('ON_TURN_CHANGE', {
      active_player: activeId,
      turn_number: this.state.turn_number,
    });

    // Trigger startOfTurn abilities on friendly creatures & equipped Mage Relic.
    for (const creature of [...activePlayer.arena]) {
      if (
        this.state.winner !== null ||
        !creature ||
        creature.card.trigger !== 'startOfTurn'
      ) {
        continue;
      }
      this.events.emit('ON_TRIGGER_ACTIVATED', {
        source_id: creature.entity_id,
        player: activeId,
        card: creature.card,
        trigger: 'startOfTurn',
      });
      this.resolveEffect(
        activeId,
        creature.card.effect,
        undefined,
        creature.card.name
      );
    }

    if (
      this.state.winner === null &&
      activePlayer.relic &&
      activePlayer.relic.card.trigger === 'startOfTurn'
    ) {
      this.events.emit('ON_TRIGGER_ACTIVATED', {
        source_id: activePlayer.relic.entity_id,
        player: activeId,
        card: activePlayer.relic.card,
        trigger: 'startOfTurn',
      });
      this.resolveEffect(
        activeId,
        activePlayer.relic.card.effect,
        undefined,
        activePlayer.relic.card.name
      );
    }

    if (this.state.winner !== null) {
      return;
    }

    // DRAW Phase
    this.state.phase = 'DRAW';
    this.drawCardForPlayer(activeId, false);

    if (this.state.winner !== null) {
      return;
    }

    // MAIN Phase (Action Window)
    this.state.phase = 'MAIN';
  }

  private drawCardForPlayer(playerId: PlayerId, isOpeningHand: boolean): void {
    const player = this.state.players[playerId];
    const nextCard = player.deck.shift();

    if (!nextCard) {
      if (isOpeningHand) {
        return;
      }
      player.fatigue_counter += 1;
      const fatigueDmg = player.fatigue_counter;
      this.logAction(
        `${player.mage_name} has no cards left and takes ${fatigueDmg} fatigue damage!`
      );
      this.damageMage(playerId, fatigueDmg);
      return;
    }

    if (player.hand.length >= MAX_HAND_SIZE) {
      player.discard.push(nextCard);
      this.logAction(
        `${player.mage_name}'s hand is full (7). ${nextCard.card.name} was discarded.`
      );
      if (!isOpeningHand) {
        this.events.emit('ON_CARD_DRAWN', {
          player: playerId,
          card: nextCard.card,
          overdrawn: true,
        });
      }
      return;
    }

    player.hand.push(nextCard);
    if (!isOpeningHand) {
      this.events.emit('ON_CARD_DRAWN', {
        player: playerId,
        card: nextCard.card,
        overdrawn: false,
      });
    }
  }

  private resolveEffect(
    sourcePlayerId: PlayerId,
    effect: CardEffect,
    target: CardPlayTarget | undefined,
    sourceName: string
  ): void {
    if (!effect.action || effect.value === null) {
      return;
    }

    const opponentId = getOpponentId(sourcePlayerId);
    const amount = effect.value;

    switch (effect.action) {
      case 'damage': {
        if (effect.target === 'enemy_mage') {
          this.logAction(
            `${sourceName} deals ${amount} damage to ${this.state.players[opponentId].mage_name}.`
          );
          this.damageMage(opponentId, amount);
          return;
        }
        if (effect.target === 'single_enemy' && target) {
          if (target.kind === 'mage') {
            this.logAction(
              `${sourceName} deals ${amount} damage to ${this.state.players[target.player_id].mage_name}.`
            );
            this.damageMage(target.player_id, amount);
            return;
          }
          const creature =
            this.state.players[target.player_id].arena[target.slot_index];
          if (creature) {
            creature.current_health -= amount;
            const isLethal = creature.current_health <= 0;
            this.logAction(
              `${sourceName} deals ${amount} damage to ${creature.card.name}.`
            );
            this.events.emit('ON_DAMAGE_DEALT', {
              target_id: creature.entity_id,
              amount,
              is_lethal: isLethal,
            });
            if (isLethal) {
              this.destroyCreature(target.player_id, target.slot_index);
            }
          }
          return;
        }
        if (effect.target === 'all_enemies') {
          const enemyArena = this.state.players[opponentId].arena;
          const hitList: { creature: ArenaCreature; isLethal: boolean }[] = [];
          for (const creature of enemyArena) {
            if (!creature) {
              continue;
            }
            creature.current_health -= amount;
            hitList.push({
              creature,
              isLethal: creature.current_health <= 0,
            });
          }
          if (hitList.length > 0) {
            this.logAction(
              `${sourceName} deals ${amount} damage to all enemy creatures.`
            );
          }
          for (const entry of hitList) {
            this.events.emit('ON_DAMAGE_DEALT', {
              target_id: entry.creature.entity_id,
              amount,
              is_lethal: entry.isLethal,
            });
          }
          for (const entry of hitList) {
            if (entry.isLethal) {
              this.destroyCreature(opponentId, entry.creature.slot_index);
            }
          }
        }
        return;
      }

      case 'heal': {
        if (effect.target === 'self') {
          const mage = this.state.players[sourcePlayerId];
          const before = mage.hp;
          mage.hp = Math.min(mage.max_hp, mage.hp + amount);
          const healed = mage.hp - before;
          if (healed > 0) {
            this.logAction(
              `${sourceName} heals ${mage.mage_name} for ${healed} HP.`
            );
            this.events.emit('ON_HEAL', {
              target_id: `mage_${sourcePlayerId}`,
              amount: healed,
              source_name: sourceName,
            });
          }
          return;
        }
        if (
          effect.target === 'friendly_creature' &&
          target &&
          target.kind === 'creature'
        ) {
          const creature =
            this.state.players[target.player_id].arena[target.slot_index];
          if (creature) {
            const before = creature.current_health;
            creature.current_health = Math.min(
              creature.max_health,
              creature.current_health + amount
            );
            const healed = creature.current_health - before;
            this.logAction(
              `${sourceName} heals ${creature.card.name} for ${amount} HP.`
            );
            if (healed > 0) {
              this.events.emit('ON_HEAL', {
                target_id: creature.entity_id,
                amount: healed,
                source_name: sourceName,
              });
            }
          }
        }
        return;
      }

      case 'draw': {
        for (let i = 0; i < amount; i += 1) {
          if (this.state.winner !== null) {
            break;
          }
          this.drawCardForPlayer(sourcePlayerId, false);
        }
        this.logAction(
          `${sourceName} draws ${amount} card${amount === 1 ? '' : 's'} for ${this.state.players[sourcePlayerId].mage_name}.`
        );
        return;
      }

      case 'buff_atk': {
        if (
          effect.target === 'friendly_creature' &&
          target &&
          target.kind === 'creature'
        ) {
          const creature =
            this.state.players[target.player_id].arena[target.slot_index];
          if (creature) {
            creature.current_attack += amount;
            this.logAction(
              `${sourceName} gives ${creature.card.name} +${amount} ATK.`
            );
            this.events.emit('ON_BUFF', {
              target_id: creature.entity_id,
              stat: 'atk',
              amount,
              source_name: sourceName,
            });
          }
        }
        return;
      }

      case 'buff_hp': {
        if (
          effect.target === 'friendly_creature' &&
          target &&
          target.kind === 'creature'
        ) {
          const creature =
            this.state.players[target.player_id].arena[target.slot_index];
          if (creature) {
            creature.max_health += amount;
            creature.current_health += amount;
            this.logAction(
              `${sourceName} gives ${creature.card.name} +${amount} HP.`
            );
            this.events.emit('ON_BUFF', {
              target_id: creature.entity_id,
              stat: 'hp',
              amount,
              source_name: sourceName,
            });
          }
        }
        return;
      }
    }
  }

  private damageMage(playerId: PlayerId, amount: number): void {
    if (amount <= 0) {
      return;
    }
    const mage = this.state.players[playerId];
    mage.hp -= amount;
    const isLethal = mage.hp <= 0;

    if (isLethal && this.state.winner === null) {
      this.state.winner = getOpponentId(playerId);
      this.logAction(
        `${this.state.players[this.state.winner].mage_name} wins the duel!`
      );
    }

    this.events.emit('ON_DAMAGE_DEALT', {
      target_id: `mage_${playerId}`,
      amount,
      is_lethal: isLethal,
    });
  }

  private destroyCreature(playerId: PlayerId, slotIndex: number): void {
    const player = this.state.players[playerId];
    const creature = player.arena[slotIndex];
    if (!creature) {
      return;
    }

    player.arena[slotIndex] = null;
    player.discard.push({
      instance_id: creature.entity_id,
      card: creature.card,
    });
    this.logAction(`${creature.card.name} was destroyed!`);

    this.events.emit('ON_ENTITY_DESTROYED', {
      entity_id: creature.entity_id,
      slot_index: slotIndex,
    });

    if (creature.card.trigger === 'onDestroy') {
      this.events.emit('ON_TRIGGER_ACTIVATED', {
        source_id: creature.entity_id,
        player: playerId,
        card: creature.card,
        trigger: 'onDestroy',
      });
      this.resolveEffect(
        playerId,
        creature.card.effect,
        undefined,
        creature.card.name
      );
    }
  }

  private createMage(
    playerId: PlayerId,
    config: PlayerConfig,
    deck: CardInstance[]
  ): MageEntity {
    const startingHp =
      MAX_MAGE_HP + (playerId === 'p2' ? P2_STARTING_HP_BONUS : 0);
    return {
      player_id: playerId,
      mage_name: config.mage_name,
      hp: startingHp,
      max_hp: startingHp,
      current_mana: 0,
      max_mana: 0,
      avatar_asset: config.avatar_asset,
      fatigue_counter: 0,
      relic: null,
      deck,
      hand: [],
      arena: Array.from({ length: ARENA_SLOT_COUNT }, () => null),
      discard: [],
    };
  }

  private createDeckInstances(
    playerId: PlayerId,
    cards: CardDefinition[]
  ): CardInstance[] {
    return cards.map((card) => ({
      instance_id: `${playerId}_${card.id}_${this.nextEntityCounter++}`,
      card,
    }));
  }

  private shuffleInPlace<T>(items: T[]): void {
    for (let i = items.length - 1; i > 0; i -= 1) {
      const j = Math.floor(this.rng() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
  }

  private logAction(message: string): void {
    this.state.action_log.unshift(message);
    if (this.state.action_log.length > 40) {
      this.state.action_log.length = 40;
    }
  }
}
