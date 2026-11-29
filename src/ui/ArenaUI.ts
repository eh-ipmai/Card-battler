import {
  cardNeedsPlayTarget,
  GameEngine,
  getOpponentId,
} from '../engine/GameEngine';
import {
  ArenaCreature,
  CardDefinition,
  CardPlayTarget,
  CombatTarget,
  Faction,
  GameEventName,
  MageEntity,
  PlayerId,
} from '../engine/types';
import { RetroAudio } from './RetroAudio';
import { VfxLayer } from './VfxLayer';

type SelectionState =
  | { kind: 'none' }
  | { kind: 'hand_card'; handIndex: number }
  | { kind: 'attacker'; slotIndex: number };

type PendingVfxAction = () => void;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function assetUrl(relativePath: string): string {
  return `./${relativePath.replace(/^\.?\//, '')}`;
}

function describeCardEffect(card: CardDefinition): string {
  const { trigger, effect } = card;
  if (!effect.action || effect.value === null) {
    return card.flavor_text;
  }

  const prefix =
    trigger === 'onSummon'
      ? 'On Summon: '
      : trigger === 'onDestroy'
        ? 'On Destroy: '
        : trigger === 'startOfTurn'
          ? 'Start Turn: '
          : '';

  const targetText =
    effect.target === 'enemy_mage'
      ? 'enemy Mage'
      : effect.target === 'single_enemy'
        ? 'an enemy'
        : effect.target === 'all_enemies'
          ? 'all enemy units'
          : effect.target === 'friendly_creature'
            ? 'a friendly unit'
            : 'your Mage';

  switch (effect.action) {
    case 'damage':
      return `${prefix}Deal ${effect.value} dmg to ${targetText}.`;
    case 'heal':
      return `${prefix}Heal ${targetText} +${effect.value} HP.`;
    case 'draw':
      return `${prefix}Draw ${effect.value} card${effect.value === 1 ? '' : 's'}.`;
    case 'buff_atk':
      return `${prefix}Give ${targetText} +${effect.value} ATK.`;
    case 'buff_hp':
      return `${prefix}Give ${targetText} +${effect.value} HP.`;
    default:
      return card.flavor_text;
  }
}

export class ArenaUI {
  private root: HTMLElement;
  private engine: GameEngine;
  private onRestart: () => void;
  private audio: RetroAudio;
  private vfx: VfxLayer;

  private selection: SelectionState = { kind: 'none' };
  private statusNotice = '';
  private showLogs = false;
  private privacyScreenEnabled = false;
  private awaitingPassConfirm = false;
  private eventFeed: string[] = [];
  private unsubscribers: (() => void)[] = [];
  private pendingVfx: PendingVfxAction[] = [];

  // Lookup cache for VFX targeting when units are destroyed mid-resolution.
  private entityMeta = new Map<
    string,
    { owner: PlayerId; slotIndex: number | null; faction: Faction; ranged: boolean }
  >();

  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundClick: (e: Event) => void;

  constructor(
    root: HTMLElement,
    engine: GameEngine,
    onRestart: () => void
  ) {
    this.root = root;
    this.engine = engine;
    this.onRestart = onRestart;
    this.audio = new RetroAudio();
    this.vfx = new VfxLayer(document.body);

    this.subscribeToEngineEvents();

    this.boundKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && this.selection.kind !== 'none') {
        this.clearSelection();
        this.render();
      }
    };
    this.boundClick = (e: Event) => this.handleClick(e);

    window.addEventListener('keydown', this.boundKeyDown);
    this.root.addEventListener('click', this.boundClick);

    this.render();
    this.syncEntityMeta();
    this.syncCanvasAuras();
  }

  destroy(): void {
    window.removeEventListener('keydown', this.boundKeyDown);
    this.root.removeEventListener('click', this.boundClick);
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers = [];
    this.vfx.destroy();
  }

  private syncCanvasAuras(): void {
    const state = this.engine.getState();
    const tracked: { el: Element; faction: Faction; hasGuard: boolean }[] = [];
    for (const pid of ['p1', 'p2'] as PlayerId[]) {
      state.players[pid].arena.forEach((creature, slotIndex) => {
        if (!creature) return;
        const slotEl = this.root.querySelector(
          `[data-action="tap-slot"][data-player="${pid}"][data-slot="${slotIndex}"]`
        );
        if (slotEl) {
          tracked.push({
            el: slotEl,
            faction: creature.card.faction,
            hasGuard: creature.keywords.includes('Guard'),
          });
        }
      });
    }
    this.vfx.syncUnitAuras(tracked);
  }

  private syncEntityMeta(): void {
    const state = this.engine.getState();
    for (const pid of ['p1', 'p2'] as PlayerId[]) {
      const player = state.players[pid];
      for (const creature of player.arena) {
        if (creature) {
          this.entityMeta.set(creature.entity_id, {
            owner: pid,
            slotIndex: creature.slot_index,
            faction: creature.card.faction,
            ranged: creature.keywords.includes('Ranged'),
          });
        }
      }
      if (player.relic) {
        this.entityMeta.set(player.relic.entity_id, {
          owner: pid,
          slotIndex: null,
          faction: player.relic.card.faction,
          ranged: false,
        });
      }
    }
  }

  private findElementByEntityId(entityId: string): Element | null {
    if (entityId === 'mage_p1' || entityId === 'mage_p2') {
      const pid = entityId === 'mage_p1' ? 'p1' : 'p2';
      return this.root.querySelector(`[data-action="tap-mage"][data-player="${pid}"]`);
    }
    const direct = this.root.querySelector(`[data-entity-id="${entityId}"]`);
    if (direct) return direct;
    const meta = this.entityMeta.get(entityId);
    if (meta && meta.slotIndex !== null) {
      return this.root.querySelector(
        `[data-action="tap-slot"][data-player="${meta.owner}"][data-slot="${meta.slotIndex}"]`
      );
    }
    return null;
  }

  private flushPendingVfx(): void {
    const queue = this.pendingVfx.splice(0, this.pendingVfx.length);
    for (const run of queue) {
      run();
    }
  }

  private subscribeToEngineEvents(): void {
    const record = (name: GameEventName, detail: string) => {
      this.eventFeed.unshift(`[${name}] ${detail}`);
      if (this.eventFeed.length > 30) {
        this.eventFeed.length = 30;
      }
    };

    this.unsubscribers.push(
      this.engine.events.on('ON_CARD_PLAYED', ({ card, player, slot_index }) => {
        const where =
          slot_index !== null ? `slot ${slot_index + 1}` : card.type;
        record('ON_CARD_PLAYED', `${player} played ${card.name} (${where})`);
        this.syncEntityMeta();

        if (card.type === 'Creature' && slot_index !== null) {
          this.audio.playSummon();
          this.pendingVfx.push(() => {
            const slotEl = this.root.querySelector(
              `[data-action="tap-slot"][data-player="${player}"][data-slot="${slot_index}"]`
            );
            this.vfx.spawnSummonBurst(slotEl, card.faction);
          });
        } else if (card.type === 'Relic') {
          this.audio.playRelic();
          this.pendingVfx.push(() => {
            const relicEl = this.root.querySelector(
              `[data-action="tap-relic-slot"][data-player="${player}"]`
            );
            this.vfx.spawnSummonBurst(relicEl, card.faction);
          });
        } else {
          this.audio.playSpell();
          this.pendingVfx.push(() => {
            this.vfx.spawnSpellBanner(card.name, card.faction);
          });
        }
      }),

      this.engine.events.on(
        'ON_ATTACK_DECLARED',
        ({ attacker_id, target_id }) => {
          record('ON_ATTACK_DECLARED', `${attacker_id} -> ${target_id}`);
          const meta = this.entityMeta.get(attacker_id);
          const isRanged = meta?.ranged ?? false;
          const faction: Faction = meta?.faction ?? 'Fire';
          this.audio.playAttack(isRanged);

          this.pendingVfx.push(() => {
            const attackerEl = this.findElementByEntityId(attacker_id);
            const targetEl = this.findElementByEntityId(target_id);
            this.vfx.spawnAttackEffect(attackerEl, targetEl, isRanged, faction);
          });
        }
      ),

      this.engine.events.on(
        'ON_DAMAGE_DEALT',
        ({ target_id, amount, is_lethal }) => {
          record(
            'ON_DAMAGE_DEALT',
            `${target_id} took ${amount}${is_lethal ? ' (LETHAL)' : ''}`
          );
          this.audio.playDamage(is_lethal);

          this.pendingVfx.push(() => {
            const targetEl = this.findElementByEntityId(target_id);
            this.vfx.spawnDamagePopup(targetEl, amount, is_lethal);
          });

          if (
            is_lethal &&
            (target_id === 'mage_p1' || target_id === 'mage_p2')
          ) {
            this.audio.playVictory();
          }
        }
      ),

      this.engine.events.on(
        'ON_ENTITY_DESTROYED',
        ({ entity_id, slot_index }) => {
          record(
            'ON_ENTITY_DESTROYED',
            `${entity_id}${slot_index !== null ? ` @ slot ${slot_index + 1}` : ''}`
          );
          const meta = this.entityMeta.get(entity_id);
          this.audio.playDestroy();

          this.pendingVfx.push(() => {
            const targetEl = this.findElementByEntityId(entity_id);
            this.vfx.spawnShatterBurst(targetEl, meta?.faction ?? 'Fire');
          });
        }
      ),

      this.engine.events.on(
        'ON_TURN_CHANGE',
        ({ active_player, turn_number }) => {
          record('ON_TURN_CHANGE', `Turn ${turn_number} -> ${active_player}`);
          const mageName = this.engine.getPlayer(active_player).mage_name;
          this.audio.playTurnChange();

          this.pendingVfx.push(() => {
            this.vfx.spawnTurnBanner(mageName, turn_number);
          });
        }
      )
    );
  }

  private clearSelection(): void {
    this.selection = { kind: 'none' };
    this.statusNotice = '';
  }

  private renderAndPlayVfx(): void {
    this.render();
    this.syncCanvasAuras();
    this.flushPendingVfx();
    this.syncEntityMeta();
  }

  private handleClick(event: Event): void {
    const targetEl = (event.target as HTMLElement | null)?.closest<HTMLElement>(
      '[data-action]'
    );
    if (!targetEl) {
      return;
    }

    const action = targetEl.dataset.action;
    if (!action) {
      return;
    }

    const state = this.engine.getState();

    switch (action) {
      case 'restart': {
        this.audio.playSelect();
        this.onRestart();
        return;
      }

      case 'toggle-sfx': {
        this.audio.setEnabled(!this.audio.isEnabled());
        if (this.audio.isEnabled()) {
          this.audio.playSelect();
        }
        this.render();
        return;
      }

      case 'toggle-logs': {
        this.audio.playSelect();
        this.showLogs = !this.showLogs;
        this.render();
        return;
      }

      case 'toggle-privacy': {
        this.audio.playSelect();
        this.privacyScreenEnabled = !this.privacyScreenEnabled;
        this.render();
        return;
      }

      case 'confirm-pass': {
        this.audio.playSelect();
        this.awaitingPassConfirm = false;
        this.render();
        return;
      }

      case 'cancel-selection': {
        this.audio.playSelect();
        this.clearSelection();
        this.render();
        return;
      }

      case 'enter-combat': {
        this.audio.playSelect();
        const res = this.engine.enterCombatPhase();
        this.clearSelection();
        if (!res.ok && res.error) {
          this.statusNotice = res.error;
        }
        this.renderAndPlayVfx();
        return;
      }

      case 'end-turn': {
        const res = this.engine.endTurn();
        this.clearSelection();
        if (!res.ok && res.error) {
          this.statusNotice = res.error;
        } else if (
          this.privacyScreenEnabled &&
          this.engine.getState().winner === null
        ) {
          this.awaitingPassConfirm = true;
        }
        this.renderAndPlayVfx();
        return;
      }

      case 'select-hand': {
        const index = Number(targetEl.dataset.index);
        if (state.phase !== 'MAIN' || state.winner !== null) {
          this.statusNotice =
            'Cards can only be played during the Main Phase.';
          this.render();
          return;
        }

        if (
          this.selection.kind === 'hand_card' &&
          this.selection.handIndex === index
        ) {
          this.audio.playSelect();
          this.clearSelection();
          this.render();
          return;
        }

        const activePlayer = this.engine.getPlayer(state.active_player);
        const cardInstance = activePlayer.hand[index];
        if (!cardInstance) {
          return;
        }

        if (activePlayer.current_mana < cardInstance.card.mana_cost) {
          this.statusNotice = `Need ${cardInstance.card.mana_cost} MP (you have ${activePlayer.current_mana}).`;
          this.render();
          return;
        }

        this.audio.playSelect();
        this.selection = { kind: 'hand_card', handIndex: index };
        this.statusNotice = '';
        this.render();
        return;
      }

      case 'cast-selected-untargeted': {
        if (this.selection.kind !== 'hand_card') {
          return;
        }
        const res = this.engine.playCard(this.selection.handIndex);
        this.clearSelection();
        if (!res.ok && res.error) {
          this.statusNotice = res.error;
        }
        this.renderAndPlayVfx();
        return;
      }

      case 'tap-relic-slot': {
        const owner = targetEl.dataset.player as PlayerId;
        if (
          this.selection.kind === 'hand_card' &&
          owner === state.active_player
        ) {
          const activePlayer = this.engine.getPlayer(state.active_player);
          const selected = activePlayer.hand[this.selection.handIndex];
          if (selected && selected.card.type === 'Relic') {
            const res = this.engine.playCard(this.selection.handIndex);
            this.clearSelection();
            if (!res.ok && res.error) {
              this.statusNotice = res.error;
            }
            this.renderAndPlayVfx();
          }
        }
        return;
      }

      case 'tap-slot': {
        const owner = targetEl.dataset.player as PlayerId;
        const slotIndex = Number(targetEl.dataset.slot);
        this.handleSlotTap(owner, slotIndex);
        return;
      }

      case 'tap-mage': {
        const owner = targetEl.dataset.player as PlayerId;
        this.handleMageTap(owner);
        return;
      }
    }
  }

  private handleSlotTap(owner: PlayerId, slotIndex: number): void {
    const state = this.engine.getState();
    if (state.winner !== null) {
      return;
    }

    const activeId = state.active_player;

    if (this.selection.kind === 'hand_card' && state.phase === 'MAIN') {
      const activePlayer = this.engine.getPlayer(activeId);
      const selected = activePlayer.hand[this.selection.handIndex];
      if (!selected) {
        this.clearSelection();
        this.render();
        return;
      }

      if (selected.card.type === 'Creature' && owner === activeId) {
        const res = this.engine.playCard(this.selection.handIndex, slotIndex);
        this.clearSelection();
        if (!res.ok && res.error) {
          this.statusNotice = res.error;
        }
        this.renderAndPlayVfx();
        return;
      }

      if (
        selected.card.type === 'Spell' &&
        cardNeedsPlayTarget(selected.card)
      ) {
        const playTarget: CardPlayTarget = {
          kind: 'creature',
          player_id: owner,
          slot_index: slotIndex,
        };
        const res = this.engine.playCard(
          this.selection.handIndex,
          undefined,
          playTarget
        );
        this.clearSelection();
        if (!res.ok && res.error) {
          this.statusNotice = res.error;
        }
        this.renderAndPlayVfx();
        return;
      }
    }

    if (state.phase === 'COMBAT') {
      if (owner === activeId) {
        if (
          this.selection.kind === 'attacker' &&
          this.selection.slotIndex === slotIndex
        ) {
          this.audio.playSelect();
          this.clearSelection();
          this.render();
          return;
        }

        const creature = this.engine.getPlayer(activeId).arena[slotIndex];
        if (!creature) {
          return;
        }
        if (creature.summoning_sickness) {
          this.statusNotice = `${creature.card.name} has summoning sickness (needs Haste to strike on Turn 1).`;
          this.render();
          return;
        }
        if (creature.has_attacked) {
          this.statusNotice = `${creature.card.name} already struck this turn.`;
          this.render();
          return;
        }

        this.audio.playSelect();
        this.selection = { kind: 'attacker', slotIndex };
        this.statusNotice = '';
        this.render();
        return;
      }

      if (this.selection.kind === 'attacker' && owner !== activeId) {
        const target: CombatTarget = {
          kind: 'creature',
          player_id: owner,
          slot_index: slotIndex,
        };
        const res = this.engine.declareAttack(this.selection.slotIndex, target);
        this.clearSelection();
        if (!res.ok && res.error) {
          this.statusNotice = res.error;
        }
        this.renderAndPlayVfx();
      }
    }
  }

  private handleMageTap(owner: PlayerId): void {
    const state = this.engine.getState();
    if (state.winner !== null) {
      return;
    }

    const activeId = state.active_player;

    if (
      this.selection.kind === 'hand_card' &&
      state.phase === 'MAIN' &&
      owner !== activeId
    ) {
      const selected = this.engine.getPlayer(activeId).hand[
        this.selection.handIndex
      ];
      if (selected && selected.card.type === 'Spell') {
        const res = this.engine.playCard(
          this.selection.handIndex,
          undefined,
          { kind: 'mage', player_id: owner }
        );
        this.clearSelection();
        if (!res.ok && res.error) {
          this.statusNotice = res.error;
        }
        this.renderAndPlayVfx();
        return;
      }
    }

    if (
      this.selection.kind === 'attacker' &&
      state.phase === 'COMBAT' &&
      owner !== activeId
    ) {
      const res = this.engine.declareAttack(this.selection.slotIndex, {
        kind: 'mage',
        player_id: owner,
      });
      this.clearSelection();
      if (!res.ok && res.error) {
        this.statusNotice = res.error;
      }
      this.renderAndPlayVfx();
    }
  }

  private render(): void {
    const state = this.engine.getState();
    const activeId = state.active_player;
    const opponentId = getOpponentId(activeId);
    const activePlayer = state.players[activeId];
    const opponent = state.players[opponentId];

    const selectedHandCard =
      this.selection.kind === 'hand_card'
        ? activePlayer.hand[this.selection.handIndex]?.card ?? null
        : null;

    const validCombatTargets =
      this.selection.kind === 'attacker'
        ? this.engine.getValidAttackTargets(activeId)
        : [];

    const validSpellTargets =
      selectedHandCard &&
      selectedHandCard.type === 'Spell' &&
      cardNeedsPlayTarget(selectedHandCard)
        ? this.engine.getValidPlayTargets(activeId, selectedHandCard)
        : [];

    const isUntargetedSpellSelected =
      selectedHandCard !== null &&
      selectedHandCard.type === 'Spell' &&
      !cardNeedsPlayTarget(selectedHandCard);

    const isRelicSelected =
      selectedHandCard !== null && selectedHandCard.type === 'Relic';

    const opponentMageValidTarget =
      validCombatTargets.some(
        (t) => t.kind === 'mage' && t.player_id === opponentId
      ) ||
      validSpellTargets.some(
        (t) => t.kind === 'mage' && t.player_id === opponentId
      );

    const eligibleAttackerSlots = new Set(
      this.engine.getEligibleAttackers(activeId).map((c) => c.slot_index)
    );

    const promptMessage = this.computePromptText(
      activePlayer,
      opponent,
      selectedHandCard,
      validCombatTargets
    );

    this.root.innerHTML = `
      <div class="arena-shell">
        <header class="px-panel top-strip">
          <div class="top-strip-left">
            <span class="game-logo">[SYSTEM] CARD-BATTLER</span>
            <span class="phase-pill ${state.phase === 'COMBAT' ? 'combat' : ''}">
              TURN ${state.turn_number} · ${state.phase}
            </span>
          </div>
          <div class="top-strip-right">
            <button class="px-btn" data-action="toggle-sfx">
              SFX: ${this.audio.isEnabled() ? 'ON' : 'OFF'}
            </button>
            <button class="px-btn" data-action="toggle-privacy">
              Privacy: ${this.privacyScreenEnabled ? 'ON' : 'OFF'}
            </button>
            <button class="px-btn" data-action="toggle-logs">
              ${this.showLogs ? 'Hide' : 'Show'} Log
            </button>
            <button class="px-btn" data-action="restart">New Duel</button>
          </div>
        </header>

        ${this.renderMageBar(opponent, false, opponentMageValidTarget, false)}

        <main
          class="arena-center"
          aria-label="Battle Arena"
          style="--arena-bg-image: url('${escapeHtml(assetUrl('assets/arena_bg.jpg'))}');"
        >
          <section class="arena-row" aria-label="Opponent Arena Row">
            ${opponent.arena
              .map((creature, idx) =>
                this.renderArenaSlot(
                  opponentId,
                  idx,
                  creature,
                  false,
                  false,
                  validCombatTargets.some(
                    (t) =>
                      t.kind === 'creature' &&
                      t.player_id === opponentId &&
                      t.slot_index === idx
                  ) ||
                    validSpellTargets.some(
                      (t) =>
                        t.kind === 'creature' &&
                        t.player_id === opponentId &&
                        t.slot_index === idx
                    ),
                  false
                )
              )
              .join('')}
          </section>

          <div class="battle-line">
            <span class="prompt-text">&gt; ${escapeHtml(promptMessage)}</span>
            <div class="prompt-actions">
              ${
                isUntargetedSpellSelected
                  ? `<button class="px-btn px-btn-confirm" data-action="cast-selected-untargeted">Cast ${escapeHtml(selectedHandCard.name)}</button>`
                  : ''
              }
              ${
                isRelicSelected
                  ? `<button class="px-btn px-btn-confirm" data-action="cast-selected-untargeted">Equip ${escapeHtml(selectedHandCard.name)}</button>`
                  : ''
              }
              ${
                this.selection.kind !== 'none'
                  ? `<button class="px-btn" data-action="cancel-selection">Cancel</button>`
                  : ''
              }
              ${
                state.phase === 'MAIN' && state.winner === null
                  ? `<button class="px-btn px-btn-combat" data-action="enter-combat">⚔ Combat</button>`
                  : ''
              }
              <button class="px-btn px-btn-end" data-action="end-turn" ${
                state.winner !== null ? 'disabled' : ''
              }>
                End Turn ⏭
              </button>
            </div>
          </div>

          <section class="arena-row" aria-label="Player Arena Row">
            ${activePlayer.arena
              .map((creature, idx) => {
                const isSelectedAttacker =
                  this.selection.kind === 'attacker' &&
                  this.selection.slotIndex === idx;
                const isValidFriendlyTarget =
                  (selectedHandCard !== null &&
                    selectedHandCard.type === 'Creature' &&
                    creature === null) ||
                  validSpellTargets.some(
                    (t) =>
                      t.kind === 'creature' &&
                      t.player_id === activeId &&
                      t.slot_index === idx
                  );
                const isEligibleAttacker =
                  state.phase === 'COMBAT' &&
                  this.selection.kind === 'none' &&
                  eligibleAttackerSlots.has(idx);

                return this.renderArenaSlot(
                  activeId,
                  idx,
                  creature,
                  true,
                  isSelectedAttacker,
                  isValidFriendlyTarget,
                  isEligibleAttacker
                );
              })
              .join('')}
          </section>
        </main>

        <section class="bottom-section">
          ${this.renderMageBar(activePlayer, true, false, isRelicSelected)}

          <div class="px-panel hand-tray" aria-label="Active Player Hand">
            ${
              activePlayer.hand.length === 0
                ? `<div class="mage-sub">Hand is empty.</div>`
                : activePlayer.hand
                    .map((inst, index) => {
                      const card = inst.card;
                      const playable =
                        state.phase === 'MAIN' &&
                        state.winner === null &&
                        activePlayer.current_mana >= card.mana_cost;
                      const selected =
                        this.selection.kind === 'hand_card' &&
                        this.selection.handIndex === index;
                      return `
                        <button
                          class="hand-card faction-${card.faction} ${
                            playable ? 'playable' : 'unplayable'
                          } ${selected ? 'is-selected' : ''}"
                          data-action="select-hand"
                          data-index="${index}"
                          aria-label="${escapeHtml(card.name)}, cost ${card.mana_cost}"
                        >
                          <div>
                            <div class="unit-header">
                              <span class="unit-name">${escapeHtml(card.name)}</span>
                              <span class="card-cost-pill">${card.mana_cost}</span>
                            </div>
                            <div class="card-type-line">${card.faction} · ${card.type}</div>
                            <div class="card-art-frame">
                              <img
                                class="card-art-img"
                                src="${escapeHtml(assetUrl(card.art_asset))}"
                                alt="${escapeHtml(card.name)}"
                                loading="eager"
                              />
                            </div>
                            ${this.renderKeywordTags(card.keywords)}
                            <p class="card-effect-text">${escapeHtml(describeCardEffect(card))}</p>
                          </div>
                          ${
                            card.type === 'Creature'
                              ? `<div class="unit-stats-bar">
                                   <span class="stat-chip atk">⚔ ${card.attack ?? 0}</span>
                                   <span class="stat-chip hp">♥ ${card.health ?? 0}</span>
                                 </div>`
                              : `<div class="unit-stats-bar">
                                   <span class="mage-sub">${card.type === 'Relic' ? '★ MAGE RELIC' : '✦ SPELL'}</span>
                                   <span class="mage-sub">MP ${card.mana_cost}</span>
                                 </div>`
                          }
                        </button>
                      `;
                    })
                    .join('')
            }
          </div>

          ${
            this.showLogs
              ? `<section class="px-panel log-drawer" aria-label="Game and Event Log">
                   <div class="log-grid">
                     <div>
                       <div class="log-heading">Battle Log</div>
                       <ul class="log-list">
                         ${state.action_log
                           .slice(0, 8)
                           .map((line) => `<li>${escapeHtml(line)}</li>`)
                           .join('')}
                       </ul>
                     </div>
                     <div>
                       <div class="log-heading">Event Bus Hooks</div>
                       <ul class="log-list">
                         ${this.eventFeed
                           .slice(0, 8)
                           .map((line) => `<li>${escapeHtml(line)}</li>`)
                           .join('')}
                       </ul>
                     </div>
                   </div>
                 </section>`
              : ''
          }
        </section>
      </div>

      ${this.renderOverlays()}
    `;
  }

  private renderMageBar(
    mage: MageEntity,
    isActive: boolean,
    isValidMageTarget: boolean,
    isRelicSlotTarget: boolean
  ): string {
    const hpPct = Math.max(0, Math.min(100, (mage.hp / mage.max_hp) * 100));
    const lowHp = mage.hp <= 6;

    const manaPips = Array.from({ length: Math.max(mage.max_mana, 1) }, (_, idx) => {
      const filled = idx < mage.current_mana;
      return `<span class="mana-pip ${filled ? 'filled' : ''}"></span>`;
    }).join('');

    const relicMarkup = mage.relic
      ? `
        <button
          class="relic-slot equipped ${isRelicSlotTarget ? 'is-valid-target' : ''}"
          data-action="tap-relic-slot"
          data-player="${mage.player_id}"
          title="${escapeHtml(describeCardEffect(mage.relic.card))}"
        >
          <img
            class="relic-thumb"
            src="${escapeHtml(assetUrl(mage.relic.card.art_asset))}"
            alt="${escapeHtml(mage.relic.card.name)}"
          />
          <div>
            <span class="relic-slot-label">Equipped Relic</span>
            <span class="relic-slot-name">${escapeHtml(mage.relic.card.name)}</span>
            <span class="relic-slot-desc">${escapeHtml(describeCardEffect(mage.relic.card))}</span>
          </div>
        </button>
      `
      : `
        <button
          class="relic-slot ${isRelicSlotTarget ? 'is-valid-target' : ''}"
          data-action="tap-relic-slot"
          data-player="${mage.player_id}"
        >
          <div>
            <span class="relic-slot-label">Mage Relic Slot</span>
            <span class="mage-sub">${isRelicSlotTarget ? 'TAP TO EQUIP RELIC!' : 'Empty Slot'}</span>
          </div>
        </button>
      `;

    const handSummary = isActive
      ? `<span class="stat-badge">DECK ${mage.deck.length} · GRAVE ${mage.discard.length}</span>`
      : `
        <div class="opponent-hand-backs" title="Opponent Hand (${mage.hand.length} cards)">
          ${Array.from({ length: mage.hand.length }, () => `<span class="card-back-mini"></span>`).join('')}
          <span class="stat-badge">HAND ${mage.hand.length} · DECK ${mage.deck.length}</span>
        </div>
      `;

    return `
      <section class="px-panel mage-bar ${isActive ? 'active-mage-bar' : ''}" aria-label="${escapeHtml(mage.mage_name)} Status">
        <div class="mage-identity">
          <button
            class="mage-portrait-btn ${isValidMageTarget ? 'is-valid-target' : ''}"
            data-action="tap-mage"
            data-player="${mage.player_id}"
            aria-label="${escapeHtml(mage.mage_name)} (${mage.hp} HP)"
          >
            <div class="mage-avatar-frame ${mage.player_id}">
              <img
                class="mage-avatar-img"
                src="${escapeHtml(assetUrl(mage.avatar_asset))}"
                alt="${escapeHtml(mage.mage_name)}"
              />
            </div>
            <div>
              <div class="mage-class-tag">[LVL ${mage.max_mana} · ${mage.player_id.toUpperCase()}]</div>
              <div class="mage-name">
                ${escapeHtml(mage.mage_name)} ${isActive ? '★' : ''}
              </div>
              <div class="mage-sub">
                ${isValidMageTarget ? '⚔ TAP TO STRIKE MAGE!' : isActive ? 'ACTIVE DUELIST' : 'RIVAL MAGE'}
              </div>
            </div>
          </button>
          ${relicMarkup}
        </div>

        <div class="mage-stats">
          <div class="rpg-meter hp ${lowHp ? 'low-hp' : ''}">
            <div class="rpg-meter-head">
              <span>♥ HP</span>
              <span>${mage.hp}/${mage.max_hp}</span>
            </div>
            <div class="hp-bar-track">
              <div class="hp-bar-fill" style="width: ${hpPct}%"></div>
              <div class="hp-bar-segments"></div>
            </div>
          </div>

          <div class="energy-orb-wrap" title="Mana (${mage.current_mana}/${mage.max_mana})">
            <div class="energy-orb">
              <span>${mage.current_mana}/${mage.max_mana}</span>
            </div>
            <div class="rpg-meter mana">
              <div class="rpg-meter-head">
                <span>✦ MANA</span>
                <span>${mage.current_mana}/${mage.max_mana}</span>
              </div>
              <div class="mana-pips">${manaPips}</div>
            </div>
          </div>

          ${handSummary}
        </div>
      </section>
    `;
  }

  private renderArenaSlot(
    owner: PlayerId,
    slotIndex: number,
    creature: ArenaCreature | null,
    isFriendly: boolean,
    isSelected: boolean,
    isValidTarget: boolean,
    isEligibleAttacker: boolean
  ): string {
    const hasGuard = creature !== null && creature.keywords.includes('Guard');
    const classes = [
      'arena-slot',
      creature ? `occupied faction-${creature.card.faction}` : 'empty-label',
      hasGuard ? 'has-guard' : '',
      isSelected ? 'is-selected' : '',
      isValidTarget ? 'is-valid-target' : '',
      isEligibleAttacker ? 'is-eligible-attacker' : '',
    ]
      .filter(Boolean)
      .join(' ');

    if (!creature) {
      return `
        <button
          class="${classes}"
          data-action="tap-slot"
          data-player="${owner}"
          data-slot="${slotIndex}"
          aria-label="${isFriendly ? 'Your' : 'Opponent'} Slot ${slotIndex + 1} Empty"
        >
          <span>${isValidTarget ? '✦ SUMMON HERE' : `SLOT ${slotIndex + 1}`}</span>
        </button>
      `;
    }

    const statusLabel = isFriendly
      ? creature.summoning_sickness
        ? 'ZZZ'
        : creature.has_attacked
          ? 'DONE'
          : 'READY'
      : isValidTarget
        ? 'TARGET!'
        : '';

    const atkBuffed = creature.current_attack > (creature.card.attack ?? 0);
    const hpBuffed = creature.max_health > (creature.card.health ?? 0);
    const hasTransparentStandee = Boolean(creature.card.standee_asset);
    const standeeUrl = assetUrl(
      creature.card.standee_asset || creature.card.art_asset
    );
    const motionProfile = creature.card.motion_profile ?? 'breathe';

    return `
      <button
        class="${classes} is-live-unit ${creature.summoning_sickness ? 'is-sick' : ''} ${
          isFriendly ? 'facing-friendly' : 'facing-opponent'
        }"
        data-action="tap-slot"
        data-player="${owner}"
        data-slot="${slotIndex}"
        data-entity-id="${escapeHtml(creature.entity_id)}"
        aria-label="${escapeHtml(creature.card.name)} ${creature.current_attack} attack ${creature.current_health} health"
      >
        <div class="unit-card-pedestal faction-${creature.card.faction}">
          <div class="pedestal-rune-ring"></div>
        </div>

        <div class="unit-standee-rig motion-${motionProfile}">
          ${
            creature.summoning_sickness
              ? `<span class="sprite-zzz" aria-hidden="true">Z z</span>`
              : ''
          }
          ${
            hasTransparentStandee
              ? `<img
                   class="unit-standee-cutout"
                   src="${escapeHtml(standeeUrl)}"
                   alt="${escapeHtml(creature.card.name)}"
                 />`
              : `<div class="unit-standee-crest faction-rim-${creature.card.faction}">
                   <img
                     class="unit-standee-art"
                     src="${escapeHtml(standeeUrl)}"
                     alt="${escapeHtml(creature.card.name)}"
                   />
                   <div class="standee-sheen" aria-hidden="true"></div>
                 </div>`
          }
          <div class="unit-ground-shadow" aria-hidden="true"></div>
        </div>

        ${hasGuard ? `<div class="guard-barrier" aria-hidden="true">🛡 GUARD</div>` : ''}

        <div class="unit-plate">
          <div class="unit-header">
            <span class="unit-name">${escapeHtml(creature.card.name)}</span>
            ${
              statusLabel
                ? `<span class="unit-status-chip inline ${
                    statusLabel === 'READY'
                      ? 'ready'
                      : statusLabel === 'TARGET!'
                        ? 'target-chip'
                        : ''
                  }">${statusLabel}</span>`
                : ''
            }
          </div>
          ${this.renderKeywordTags(creature.keywords)}
          <div class="unit-stats-bar">
            <span class="stat-chip atk ${atkBuffed ? 'buffed' : ''}">⚔ ${creature.current_attack}</span>
            <span class="stat-chip hp ${hpBuffed ? 'buffed' : ''}">♥ ${creature.current_health}/${creature.max_health}</span>
          </div>
        </div>
      </button>
    `;
  }

  private renderKeywordTags(keywords: string[]): string {
    if (keywords.length === 0) {
      return '';
    }
    const icons: Record<string, string> = {
      Guard: '🛡',
      Haste: '⚡',
      Ranged: '🎯',
      Pierce: '🔱',
    };
    return `
      <div class="keyword-row">
        ${keywords
          .map(
            (kw) =>
              `<span class="kw-tag ${kw}">${icons[kw] ?? ''} ${escapeHtml(kw)}</span>`
          )
          .join('')}
      </div>
    `;
  }

  private renderOverlays(): string {
    const state = this.engine.getState();

    if (state.winner !== null) {
      const winnerMage = state.players[state.winner];
      return `
        <div class="overlay-backdrop" role="dialog" aria-modal="true">
          <div class="px-panel overlay-card">
            <div class="overlay-title">[ VICTORY! ]</div>
            <p><strong>${escapeHtml(winnerMage.mage_name)}</strong> triumphs in the Colosseum on Turn ${state.turn_number}!</p>
            <button class="px-btn px-btn-primary" data-action="restart">⚔ Play Again</button>
          </div>
        </div>
      `;
    }

    if (this.awaitingPassConfirm) {
      const activeMage = state.players[state.active_player];
      return `
        <div class="overlay-backdrop" role="dialog" aria-modal="true">
          <div class="px-panel overlay-card">
            <div class="overlay-title">[ PASS DEVICE ]</div>
            <p>Hand over to <strong>${escapeHtml(activeMage.mage_name)}</strong> (Turn ${state.turn_number})</p>
            <button class="px-btn px-btn-confirm" data-action="confirm-pass">Ready — Reveal Hand</button>
          </div>
        </div>
      `;
    }

    return '';
  }

  private computePromptText(
    activePlayer: MageEntity,
    opponent: MageEntity,
    selectedCard: CardDefinition | null,
    validCombatTargets: CombatTarget[]
  ): string {
    if (this.statusNotice) {
      return this.statusNotice;
    }

    const state = this.engine.getState();
    if (state.winner !== null) {
      return `${state.players[state.winner].mage_name} wins the duel!`;
    }

    if (this.selection.kind === 'hand_card' && selectedCard) {
      if (selectedCard.type === 'Creature') {
        return `SUMMON ${selectedCard.name}: tap any glowing green Arena Slot!`;
      }
      if (selectedCard.type === 'Relic') {
        return `EQUIP ${selectedCard.name}: tap your glowing Mage Relic Slot or "Equip"!`;
      }
      if (cardNeedsPlayTarget(selectedCard)) {
        return `CAST ${selectedCard.name}: tap a glowing target!`;
      }
      return `CAST ${selectedCard.name}: tap "Cast ${selectedCard.name}" to unleash!`;
    }

    if (this.selection.kind === 'attacker') {
      const hasGuard = opponent.arena.some(
        (c) => c !== null && c.keywords.includes('Guard')
      );
      if (hasGuard) {
        return `GUARD BLOCKING! Strike a glowing Guard defender first (${validCombatTargets.length} valid).`;
      }
      return 'ATTACK READY: tap a glowing enemy creature or strike the Rival Mage!';
    }

    if (state.phase === 'MAIN') {
      return `${activePlayer.mage_name}: Tap a gold-framed card to summon/cast, or enter Combat!`;
    }

    if (state.phase === 'COMBAT') {
      const eligibleCount = this.engine.getEligibleAttackers(
        activePlayer.player_id
      ).length;
      if (eligibleCount === 0) {
        return 'COMBAT PHASE: No units ready to strike. Tap "End Turn".';
      }
      return `COMBAT PHASE: Tap a glowing unit (${eligibleCount} ready) to declare an attack!`;
    }

    return `${activePlayer.mage_name}'s turn.`;
  }
}
