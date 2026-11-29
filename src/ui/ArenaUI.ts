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
  GameEventName,
  MageEntity,
  PlayerId,
} from '../engine/types';

type SelectionState =
  | { kind: 'none' }
  | { kind: 'hand_card'; handIndex: number }
  | { kind: 'attacker'; slotIndex: number };

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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
          ? 'Start of Turn: '
          : '';

  const targetText =
    effect.target === 'enemy_mage'
      ? 'enemy Mage'
      : effect.target === 'single_enemy'
        ? 'an enemy'
        : effect.target === 'all_enemies'
          ? 'all enemy creatures'
          : effect.target === 'friendly_creature'
            ? 'a friendly creature'
            : 'your Mage';

  switch (effect.action) {
    case 'damage':
      return `${prefix}Deal ${effect.value} dmg to ${targetText}.`;
    case 'heal':
      return `${prefix}Heal ${targetText} for ${effect.value} HP.`;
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

  private selection: SelectionState = { kind: 'none' };
  private statusNotice = '';
  private showLogs = true;
  private privacyScreenEnabled = false;
  private awaitingPassConfirm = false;
  private eventFeed: string[] = [];
  private unsubscribers: (() => void)[] = [];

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
  }

  destroy(): void {
    window.removeEventListener('keydown', this.boundKeyDown);
    this.root.removeEventListener('click', this.boundClick);
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers = [];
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
      }),
      this.engine.events.on(
        'ON_ATTACK_DECLARED',
        ({ attacker_id, target_id }) => {
          record('ON_ATTACK_DECLARED', `${attacker_id} -> ${target_id}`);
        }
      ),
      this.engine.events.on(
        'ON_DAMAGE_DEALT',
        ({ target_id, amount, is_lethal }) => {
          record(
            'ON_DAMAGE_DEALT',
            `${target_id} took ${amount}${is_lethal ? ' (LETHAL)' : ''}`
          );
        }
      ),
      this.engine.events.on(
        'ON_ENTITY_DESTROYED',
        ({ entity_id, slot_index }) => {
          record(
            'ON_ENTITY_DESTROYED',
            `${entity_id}${slot_index !== null ? ` @ slot ${slot_index + 1}` : ''}`
          );
        }
      ),
      this.engine.events.on(
        'ON_TURN_CHANGE',
        ({ active_player, turn_number }) => {
          record('ON_TURN_CHANGE', `Turn ${turn_number} -> ${active_player}`);
        }
      )
    );
  }

  private clearSelection(): void {
    this.selection = { kind: 'none' };
    this.statusNotice = '';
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
        this.onRestart();
        return;
      }

      case 'toggle-logs': {
        this.showLogs = !this.showLogs;
        this.render();
        return;
      }

      case 'toggle-privacy': {
        this.privacyScreenEnabled = !this.privacyScreenEnabled;
        this.render();
        return;
      }

      case 'confirm-pass': {
        this.awaitingPassConfirm = false;
        this.render();
        return;
      }

      case 'cancel-selection': {
        this.clearSelection();
        this.render();
        return;
      }

      case 'enter-combat': {
        const res = this.engine.enterCombatPhase();
        this.clearSelection();
        if (!res.ok && res.error) {
          this.statusNotice = res.error;
        }
        this.render();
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
        this.render();
        return;
      }

      case 'select-hand': {
        const index = Number(targetEl.dataset.index);
        if (state.phase !== 'MAIN' || state.winner !== null) {
          this.statusNotice = 'Switch to a new turn — cards are played in Main Phase.';
          this.render();
          return;
        }

        if (
          this.selection.kind === 'hand_card' &&
          this.selection.handIndex === index
        ) {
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
          this.statusNotice = `Need ${cardInstance.card.mana_cost} Mana (you have ${activePlayer.current_mana}).`;
          this.render();
          return;
        }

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
        this.render();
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
            this.render();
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

    // 1. Playing a selected card from Hand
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
        this.render();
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
        this.render();
        return;
      }
    }

    // 2. Combat Phase: select attacker or assign target
    if (state.phase === 'COMBAT') {
      if (owner === activeId) {
        if (
          this.selection.kind === 'attacker' &&
          this.selection.slotIndex === slotIndex
        ) {
          this.clearSelection();
          this.render();
          return;
        }

        const creature = this.engine.getPlayer(activeId).arena[slotIndex];
        if (!creature) {
          return;
        }
        if (creature.summoning_sickness) {
          this.statusNotice = `${creature.card.name} has summoning sickness (needs Haste to attack immediately).`;
          this.render();
          return;
        }
        if (creature.has_attacked) {
          this.statusNotice = `${creature.card.name} already attacked this turn.`;
          this.render();
          return;
        }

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
        this.render();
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
        this.render();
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
      this.render();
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
            <strong>CARD-BATTLER [M1 PIXEL PROTOTYPE]</strong>
            <span class="phase-pill ${state.phase === 'COMBAT' ? 'combat' : ''}">
              TURN ${state.turn_number} · ${state.phase} PHASE
            </span>
          </div>
          <div class="top-strip-right">
            <button class="px-btn" data-action="toggle-privacy">
              Privacy: ${this.privacyScreenEnabled ? 'ON' : 'OFF'}
            </button>
            <button class="px-btn" data-action="toggle-logs">
              ${this.showLogs ? 'Hide' : 'Show'} Event Bus
            </button>
            <button class="px-btn" data-action="restart">New Duel</button>
          </div>
        </header>

        ${this.renderMageBar(opponent, false, opponentMageValidTarget, false)}

        <main class="arena-center" aria-label="Battle Arena">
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
            <span class="prompt-text">${escapeHtml(promptMessage)}</span>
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
                  ? `<button class="px-btn px-btn-combat" data-action="enter-combat">Combat Phase</button>`
                  : ''
              }
              <button class="px-btn px-btn-end" data-action="end-turn" ${
                state.winner !== null ? 'disabled' : ''
              }>
                End Turn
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
                            ${this.renderKeywordTags(card.keywords)}
                            <p class="card-effect-text">${escapeHtml(describeCardEffect(card))}</p>
                          </div>
                          ${
                            card.type === 'Creature'
                              ? `<div class="unit-stats-bar">
                                   <span class="atk-val">ATK ${card.attack ?? 0}</span>
                                   <span class="hp-val">HP ${card.health ?? 0}</span>
                                 </div>`
                              : `<div class="unit-stats-bar">
                                   <span class="mage-sub">${card.type === 'Relic' ? 'MAGE RELIC' : 'SPELL'}</span>
                                   <span class="mage-sub">${card.animation_cue}</span>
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
                       <div class="log-heading">Event Bus Hooks (Section 5)</div>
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
    const manaPips = Array.from({ length: mage.max_mana }, (_, idx) => {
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
          <span class="relic-slot-label">Mage Relic</span>
          <span class="relic-slot-name">${escapeHtml(mage.relic.card.name)}</span>
          <span class="mage-sub"> — ${escapeHtml(describeCardEffect(mage.relic.card))}</span>
        </button>
      `
      : `
        <button
          class="relic-slot ${isRelicSlotTarget ? 'is-valid-target' : ''}"
          data-action="tap-relic-slot"
          data-player="${mage.player_id}"
        >
          <span class="relic-slot-label">Mage Relic Slot</span>
          <span class="mage-sub">${isRelicSlotTarget ? 'Tap to Equip Relic' : 'Empty'}</span>
        </button>
      `;

    const handSummary = isActive
      ? `<span class="stat-badge">DECK ${mage.deck.length} · DISC ${mage.discard.length}</span>`
      : `
        <div class="opponent-hand-backs" title="Opponent Hand (${mage.hand.length} cards)">
          ${Array.from({ length: mage.hand.length }, () => `<span class="card-back-mini"></span>`).join('')}
          <span class="stat-badge">HAND ${mage.hand.length} · DECK ${mage.deck.length}</span>
        </div>
      `;

    return `
      <section class="px-panel mage-bar" aria-label="${escapeHtml(mage.mage_name)} Status">
        <div class="mage-identity">
          <button
            class="mage-portrait-btn ${isValidMageTarget ? 'is-valid-target' : ''}"
            data-action="tap-mage"
            data-player="${mage.player_id}"
            aria-label="${escapeHtml(mage.mage_name)} (${mage.hp} HP)"
          >
            <div class="mage-avatar-box ${mage.player_id}">
              ${mage.player_id.toUpperCase()}
            </div>
            <div>
              <div class="mage-name">
                ${escapeHtml(mage.mage_name)} ${isActive ? '★' : ''}
              </div>
              <div class="mage-sub">
                ${isValidMageTarget ? 'TAP TO TARGET MAGE!' : isActive ? 'Active Mage' : 'Opponent Mage'}
              </div>
            </div>
          </button>
          ${relicMarkup}
        </div>

        <div class="mage-stats">
          <span class="stat-badge hp">HP ${mage.hp}/${mage.max_hp}</span>
          <span class="stat-badge mana">
            MANA ${mage.current_mana}/${mage.max_mana}
            <span class="mana-pips">${manaPips}</span>
          </span>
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
    const classes = [
      'arena-slot',
      creature ? `occupied faction-${creature.card.faction}` : 'empty-label',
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
          <span>${isValidTarget ? 'TAP TO SUMMON' : `SLOT ${slotIndex + 1}`}</span>
        </button>
      `;
    }

    const statusLabel = isFriendly
      ? creature.summoning_sickness
        ? 'ZZZ SICK'
        : creature.has_attacked
          ? 'ATTACKED'
          : 'READY'
      : isValidTarget
        ? 'TAP TARGET!'
        : '';

    return `
      <button
        class="${classes}"
        data-action="tap-slot"
        data-player="${owner}"
        data-slot="${slotIndex}"
        aria-label="${escapeHtml(creature.card.name)} ${creature.current_attack} attack ${creature.current_health} health"
      >
        <div>
          <div class="unit-header">
            <span class="unit-name">${escapeHtml(creature.card.name)}</span>
            <span class="unit-status ${statusLabel === 'READY' ? 'ready' : ''}">${statusLabel}</span>
          </div>
          <div class="unit-meta">${creature.card.faction}</div>
          ${this.renderKeywordTags(creature.keywords)}
        </div>
        <div class="unit-stats-bar">
          <span class="atk-val">ATK ${creature.current_attack}</span>
          <span class="hp-val">HP ${creature.current_health}/${creature.max_health}</span>
        </div>
      </button>
    `;
  }

  private renderKeywordTags(keywords: string[]): string {
    if (keywords.length === 0) {
      return '';
    }
    return `
      <div class="keyword-row">
        ${keywords
          .map((kw) => `<span class="kw-tag ${kw}">${escapeHtml(kw)}</span>`)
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
            <div class="overlay-title">VICTORY!</div>
            <p>${escapeHtml(winnerMage.mage_name)} (${state.winner.toUpperCase()}) wins on Turn ${state.turn_number}!</p>
            <button class="px-btn px-btn-primary" data-action="restart">Play Again</button>
          </div>
        </div>
      `;
    }

    if (this.awaitingPassConfirm) {
      const activeMage = state.players[state.active_player];
      return `
        <div class="overlay-backdrop" role="dialog" aria-modal="true">
          <div class="px-panel overlay-card">
            <div class="overlay-title">PASS DEVICE</div>
            <p>Next up: <strong>${escapeHtml(activeMage.mage_name)}</strong> (Turn ${state.turn_number})</p>
            <button class="px-btn px-btn-confirm" data-action="confirm-pass">Ready — Show My Hand</button>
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
      return `${state.players[state.winner].mage_name} wins!`;
    }

    if (this.selection.kind === 'hand_card' && selectedCard) {
      if (selectedCard.type === 'Creature') {
        return `Selected ${selectedCard.name}: tap any glowing green Arena Slot to summon.`;
      }
      if (selectedCard.type === 'Relic') {
        return `Selected Relic ${selectedCard.name}: tap your glowing Mage Relic Slot or "Equip".`;
      }
      if (cardNeedsPlayTarget(selectedCard)) {
        return `Selected Spell ${selectedCard.name}: tap a glowing target.`;
      }
      return `Selected Spell ${selectedCard.name}: tap "Cast ${selectedCard.name}" to resolve.`;
    }

    if (this.selection.kind === 'attacker') {
      const hasGuard = opponent.arena.some(
        (c) => c !== null && c.keywords.includes('Guard')
      );
      if (hasGuard) {
        return `GUARD ACTIVE! Tap a glowing Guard creature to attack (${validCombatTargets.length} valid).`;
      }
      return 'Attacker ready: tap a glowing enemy creature or the Opponent Mage!';
    }

    if (state.phase === 'MAIN') {
      return `${activePlayer.mage_name}: Tap a highlighted card in hand to play, or tap "Combat Phase".`;
    }

    if (state.phase === 'COMBAT') {
      const eligibleCount = this.engine.getEligibleAttackers(
        activePlayer.player_id
      ).length;
      if (eligibleCount === 0) {
        return 'Combat Phase: No eligible attackers left. Tap "End Turn".';
      }
      return `Combat Phase: Tap a glowing friendly creature (${eligibleCount} ready) to attack.`;
    }

    return `${activePlayer.mage_name}'s turn.`;
  }
}
