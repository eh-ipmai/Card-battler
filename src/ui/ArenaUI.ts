import { AiDifficulty, executeAiStep } from '../engine/AiOpponent';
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
import {
  crunchImageToPixelDataUrl,
  getCachedCrunchUrl,
  hydratePixelCrunchedImages,
  isCrtEnabled,
  isPixelCrunchEnabled,
  setCrtEnabled,
  setPixelCrunchEnabled,
  syncVisualModesFromStorage,
} from './pixelCrunch';
import { RetroAudio } from './RetroAudio';
import { GameMode } from './SetupScreen';
import { SpriteLabModal } from './SpriteLabModal';
import { VfxLayer } from './VfxLayer';

export interface ArenaUIOptions {
  mode: GameMode;
  aiDifficulty: AiDifficulty;
  p1Faction?: Faction;
  p2Faction?: Faction;
  onRematch: () => void;
  onOpenSetup: () => void;
}

type SelectionState =
  | { kind: 'none' }
  | { kind: 'hand_card'; handIndex: number }
  | { kind: 'attacker'; slotIndex: number };

type PendingVfxAction = () => void;

interface CapturedCardFlight {
  rect: DOMRect;
  artUrl: string;
  name: string;
  faction: Faction;
}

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
  private mode: GameMode;
  private aiDifficulty: AiDifficulty;
  private playerFactions: Record<PlayerId, Faction>;
  private onRematch: () => void;
  private onOpenSetup: () => void;
  private audio: RetroAudio;
  private vfx: VfxLayer;
  private magicAuraEl: HTMLDivElement;
  private spriteLab: SpriteLabModal | null = null;
  private scorchedSlots = new Set<string>();
  private arenaBgCrunchedUrl: string | null = null;

  private selection: SelectionState = { kind: 'none' };
  private statusNotice = '';
  private aiStatusLine = '';
  private aiTimerId: number | null = null;
  private aiPeekTimerId: number | null = null;
  private aiPeekCardIndex: number | null = null;
  private showingVersusIntro = true;
  private versusPhase: 'clash' | 'fight' = 'clash';
  private versusTimerIds: number[] = [];
  private showLogs = false;
  private privacyScreenEnabled = false;
  private awaitingPassConfirm = false;
  private eventFeed: string[] = [];
  private unsubscribers: (() => void)[] = [];
  private pendingVfx: PendingVfxAction[] = [];

  // Visual diff trackers for juicy transitions across renders
  private seenHandIds = new Set<string>();
  private prevMageHp: Record<PlayerId, number> = { p1: 20, p2: 20 };
  private prevUnitStats = new Map<string, { atk: number; hp: number }>();
  private capturedFlight: CapturedCardFlight | null = null;

  // Arcade Hit-Combo & Match Tally trackers (pure presentation)
  private turnComboHits = 0;
  private turnComboDamage = 0;
  private matchMaxCombo = 0;
  private matchUnitsDefeated = 0;
  private lastAttackImpact: {
    targetId: string;
    dx: number;
    dy: number;
    faction: Faction;
  } | null = null;

  // Lookup cache for VFX targeting when units are destroyed mid-resolution.
  private entityMeta = new Map<
    string,
    {
      owner: PlayerId;
      slotIndex: number | null;
      faction: Faction;
      ranged: boolean;
      cue: string;
      artUrl: string;
    }
  >();

  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundClick: (e: Event) => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerCancel: () => void;

  constructor(
    root: HTMLElement,
    engine: GameEngine,
    options: ArenaUIOptions
  ) {
    this.root = root;
    this.engine = engine;
    this.mode = options.mode;
    this.aiDifficulty = options.aiDifficulty;
    this.onRematch = options.onRematch;
    this.onOpenSetup = options.onOpenSetup;
    this.audio = new RetroAudio();
    this.vfx = new VfxLayer(document.body);
    this.magicAuraEl = document.createElement('div');
    this.magicAuraEl.className = 'magic-edge-aura';
    this.magicAuraEl.setAttribute('aria-hidden', 'true');
    this.magicAuraEl.innerHTML =
      '<div class="magic-flow-ring"></div><div class="magic-edge-vignette"></div>';
    document.body.appendChild(this.magicAuraEl);

    const initialState = this.engine.getState();
    this.playerFactions = {
      p1: options.p1Faction ?? this.inferMageFaction(initialState.players.p1),
      p2: options.p2Faction ?? this.inferMageFaction(initialState.players.p2),
    };
    this.prevMageHp = {
      p1: initialState.players.p1.hp,
      p2: initialState.players.p2.hp,
    };

    this.subscribeToEngineEvents();

    this.boundKeyDown = (e: KeyboardEvent) => {
      if (
        this.showingVersusIntro &&
        (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ')
      ) {
        e.preventDefault();
        this.finishVersusIntro();
        return;
      }
      if (e.key === 'Escape' && this.selection.kind !== 'none') {
        this.clearSelection();
        this.render();
      }
    };
    this.boundClick = (e: Event) => this.handleClick(e);
    this.boundPointerMove = (e: PointerEvent) => this.handlePointerMove(e);
    this.boundPointerCancel = () => this.vfx.clearTargetingArc();

    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('pointermove', this.boundPointerMove, {
      passive: true,
    });
    window.addEventListener('blur', this.boundPointerCancel);
    this.root.addEventListener('click', this.boundClick);

    syncVisualModesFromStorage();
    const arenaBgRaw = assetUrl('assets/arena_bg.jpg');
    this.arenaBgCrunchedUrl = getCachedCrunchUrl(arenaBgRaw, 200, 6);
    if (!this.arenaBgCrunchedUrl) {
      void crunchImageToPixelDataUrl(arenaBgRaw, 200, 6).then((dataUrl) => {
        this.arenaBgCrunchedUrl = dataUrl;
        const center = this.root.querySelector<HTMLElement>('.arena-center');
        if (center && isPixelCrunchEnabled()) {
          center.style.setProperty('--arena-bg-image', `url('${dataUrl}')`);
        }
      });
    }

    this.render();
    this.syncEntityMeta();
    this.syncCanvasAuras();
    this.recordRenderSnapshot();
    this.audio.startMusic();
    this.startVersusIntro();
  }

  destroy(): void {
    this.clearAiTimer();
    this.clearVersusTimers();
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('blur', this.boundPointerCancel);
    this.root.removeEventListener('click', this.boundClick);
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers = [];
    if (this.spriteLab) {
      this.spriteLab.destroy();
      this.spriteLab = null;
    }
    this.audio.destroy();
    this.vfx.destroy();
    this.magicAuraEl.remove();
  }

  private inferMageFaction(mage: MageEntity): Faction {
    const sample =
      mage.hand[0]?.card ??
      mage.deck[0]?.card ??
      mage.discard[0]?.card ??
      mage.arena.find((c) => c !== null)?.card ??
      mage.relic?.card;
    return sample?.faction ?? 'Fire';
  }

  private clearVersusTimers(): void {
    for (const id of this.versusTimerIds) {
      window.clearTimeout(id);
    }
    this.versusTimerIds = [];
  }

  private startVersusIntro(): void {
    this.clearVersusTimers();
    this.showingVersusIntro = true;
    this.versusPhase = 'clash';
    this.render();

    this.versusTimerIds.push(
      window.setTimeout(() => {
        if (!this.showingVersusIntro) return;
        this.audio.playCombatStart();
        this.vfx.triggerVersusClashBurst(false);
      }, 420),
      window.setTimeout(() => {
        if (!this.showingVersusIntro) return;
        this.versusPhase = 'fight';
        this.audio.playTurnChange();
        this.vfx.triggerVersusClashBurst(true);
        const badge = this.root.querySelector('.vs-center-emblem');
        if (badge) {
          badge.classList.add('is-fight-call');
          badge.innerHTML =
            '<span class="vs-fight-sub">★ MISSION START ★</span><strong>⚔ FIGHT! ⚔</strong>';
        }
      }, 1780),
      window.setTimeout(() => {
        this.finishVersusIntro();
      }, 2680)
    );
  }

  private finishVersusIntro(): void {
    if (!this.showingVersusIntro) return;
    this.clearVersusTimers();
    this.showingVersusIntro = false;
    this.render();
    this.syncCanvasAuras();
    this.maybeScheduleAiTurn();
  }

  private clearAiTimer(): void {
    if (this.aiTimerId !== null) {
      window.clearTimeout(this.aiTimerId);
      this.aiTimerId = null;
    }
    if (this.aiPeekTimerId !== null) {
      window.clearTimeout(this.aiPeekTimerId);
      this.aiPeekTimerId = null;
    }
    this.aiPeekCardIndex = null;
  }

  private isAiTurn(): boolean {
    const state = this.engine.getState();
    return (
      this.mode === 'vs_ai' &&
      state.active_player === 'p2' &&
      state.winner === null
    );
  }

  private maybeScheduleAiTurn(): void {
    this.clearAiTimer();
    if (this.showingVersusIntro || !this.isAiTurn()) {
      this.aiStatusLine = '';
      return;
    }

    const state = this.engine.getState();
    const isMain = state.phase === 'MAIN';
    const aiHandLen = state.players.p2.hand.length;
    const delayMs = isMain ? 780 : 680;

    // Rival lifts & peeks at one of its hidden hand cards before playing!
    if (isMain && aiHandLen > 0) {
      this.aiPeekTimerId = window.setTimeout(() => {
        this.aiPeekTimerId = null;
        if (!this.isAiTurn() || this.showingVersusIntro) return;
        this.aiPeekCardIndex = Math.floor(Math.random() * aiHandLen);
        const backs = this.root.querySelectorAll(
          '[data-opponent-hand="p2"] .card-back-mini'
        );
        backs.forEach((el, idx) => {
          el.classList.toggle('is-ai-peeking', idx === this.aiPeekCardIndex);
        });
      }, 280);
    }

    this.aiTimerId = window.setTimeout(() => {
      this.aiTimerId = null;
      this.aiPeekCardIndex = null;
      if (!this.isAiTurn()) {
        return;
      }

      const decision = executeAiStep(this.engine, 'p2', this.aiDifficulty);
      if (decision) {
        this.aiStatusLine = decision.reason;
      }
      this.renderAndPlayVfx();
      this.maybeScheduleAiTurn();
    }, delayMs);
  }

  private handlePointerMove(e: PointerEvent): void {
    if (this.selection.kind === 'none' || this.engine.getState().winner !== null) {
      this.vfx.clearTargetingArc();
      return;
    }

    const state = this.engine.getState();
    if (this.selection.kind === 'attacker') {
      const slotEl = this.root.querySelector(
        `[data-action="tap-slot"][data-player="${state.active_player}"][data-slot="${this.selection.slotIndex}"]`
      );
      this.vfx.setTargetingArc(slotEl, e.clientX, e.clientY, 'attack');
      return;
    }

    if (this.selection.kind === 'hand_card') {
      const activePlayer = state.players[state.active_player];
      const selected = activePlayer.hand[this.selection.handIndex]?.card;
      if (!selected) {
        this.vfx.clearTargetingArc();
        return;
      }
      const needsTarget =
        selected.type === 'Creature' ||
        selected.type === 'Relic' ||
        cardNeedsPlayTarget(selected);
      if (!needsTarget) {
        this.vfx.clearTargetingArc();
        return;
      }
      const cardEl = this.root.querySelector(
        `[data-action="select-hand"][data-index="${this.selection.handIndex}"]`
      );
      const mode = selected.type === 'Spell' ? 'spell' : 'summon';
      this.vfx.setTargetingArc(cardEl, e.clientX, e.clientY, mode);
    }
  }

  private captureSelectedHandCardFlight(): void {
    this.capturedFlight = null;
    if (this.selection.kind !== 'hand_card') {
      return;
    }
    const state = this.engine.getState();
    const inst =
      state.players[state.active_player].hand[this.selection.handIndex];
    if (!inst) return;
    const cardEl = this.root.querySelector(
      `[data-action="select-hand"][data-index="${this.selection.handIndex}"]`
    );
    if (!cardEl) return;
    this.capturedFlight = {
      rect: cardEl.getBoundingClientRect(),
      artUrl: assetUrl(inst.card.art_asset),
      name: inst.card.name,
      faction: inst.card.faction,
    };
  }

  private syncCanvasAuras(): void {
    const state = this.engine.getState();
    const tracked: { el: Element; faction: Faction; hasGuard: boolean }[] = [];
    const trackedRelics: { el: Element; faction: Faction }[] = [];
    for (const pid of ['p1', 'p2'] as PlayerId[]) {
      const player = state.players[pid];
      player.arena.forEach((creature, slotIndex) => {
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
      if (player.relic) {
        const relicEl = this.root.querySelector(
          `[data-action="tap-relic-slot"][data-player="${pid}"]`
        );
        if (relicEl) {
          trackedRelics.push({
            el: relicEl,
            faction: player.relic.card.faction,
          });
        }
      }
    }
    this.vfx.syncUnitAuras(tracked);
    this.vfx.syncRelicAuras(trackedRelics);
    const arenaEl = this.root.querySelector('.arena-center');
    const battleLineEl = this.root.querySelector('.battle-line');
    const craters = Array.from(this.root.querySelectorAll('.is-scorched-slot'));
    const bottomId: PlayerId =
      this.mode === 'vs_ai' ? 'p1' : state.active_player;
    const topId = getOpponentId(bottomId);
    this.vfx.syncArenaStage(arenaEl, craters, battleLineEl, {
      topLowHp: state.players[topId].hp <= 8 && state.winner === null,
      bottomLowHp: state.players[bottomId].hp <= 8 && state.winner === null,
    });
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
            cue: creature.card.animation_cue,
            artUrl: assetUrl(
              creature.card.standee_asset || creature.card.art_asset
            ),
          });
        }
      }
      if (player.relic) {
        this.entityMeta.set(player.relic.entity_id, {
          owner: pid,
          slotIndex: null,
          faction: player.relic.card.faction,
          ranged: false,
          cue: player.relic.card.animation_cue,
          artUrl: assetUrl(player.relic.card.art_asset),
        });
      }
    }
  }

  private recordRenderSnapshot(): void {
    const state = this.engine.getState();
    const bottomId: PlayerId =
      this.mode === 'vs_ai' ? 'p1' : state.active_player;
    const bottomPlayer = state.players[bottomId];
    for (const inst of bottomPlayer.hand) {
      this.seenHandIds.add(inst.instance_id);
    }

    this.prevMageHp = {
      p1: state.players.p1.hp,
      p2: state.players.p2.hp,
    };

    const nextStats = new Map<string, { atk: number; hp: number }>();
    for (const pid of ['p1', 'p2'] as PlayerId[]) {
      for (const c of state.players[pid].arena) {
        if (c) {
          nextStats.set(c.entity_id, {
            atk: c.current_attack,
            hp: c.current_health,
          });
        }
      }
    }
    this.prevUnitStats = nextStats;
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
    if (meta && meta.slotIndex === null) {
      return this.root.querySelector(
        `[data-action="tap-relic-slot"][data-player="${meta.owner}"]`
      );
    }
    return null;
  }

  private findPlayTargetElement(target?: CardPlayTarget): Element | null {
    if (!target) return null;
    if (target.kind === 'mage') {
      return this.root.querySelector(
        `[data-action="tap-mage"][data-player="${target.player_id}"]`
      );
    }
    return this.root.querySelector(
      `[data-action="tap-slot"][data-player="${target.player_id}"][data-slot="${target.slot_index}"]`
    );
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
      this.engine.events.on(
        'ON_CARD_PLAYED',
        ({ card, player, slot_index, target }) => {
          const where =
            slot_index !== null ? `slot ${slot_index + 1}` : card.type;
          record('ON_CARD_PLAYED', `${player} played ${card.name} (${where})`);
          this.syncEntityMeta();

          let flight = this.capturedFlight;
          this.capturedFlight = null;
          if (!flight && this.mode === 'vs_ai' && player === 'p2') {
            const aiHandEl = this.root.querySelector('[data-opponent-hand="p2"]');
            if (aiHandEl) {
              flight = {
                rect: aiHandEl.getBoundingClientRect(),
                artUrl: assetUrl(card.art_asset),
                name: card.name,
                faction: card.faction,
              };
            }
          }

          if (card.type === 'Creature' && slot_index !== null) {
            this.scorchedSlots.delete(`${player}:${slot_index}`);
            this.audio.playSummon();
            this.pendingVfx.push(() => {
              const slotEl = this.root.querySelector(
                `[data-action="tap-slot"][data-player="${player}"][data-slot="${slot_index}"]`
              );
              const orbEl = this.root.querySelector(
                `[data-mana-orb="${player}"]`
              );
              if (flight) {
                this.vfx.spawnCardFlight(
                  flight.rect,
                  slotEl,
                  flight.artUrl,
                  flight.name,
                  flight.faction
                );
              }
              if (card.mana_cost > 0) {
                this.vfx.spawnManaBurst(orbEl, slotEl);
              }
              this.vfx.spawnSummonBurst(
                slotEl,
                card.faction,
                card.animation_cue
              );
            });
          } else if (card.type === 'Relic') {
            this.audio.playRelic();
            this.pendingVfx.push(() => {
              const relicEl = this.root.querySelector(
                `[data-action="tap-relic-slot"][data-player="${player}"]`
              );
              const orbEl = this.root.querySelector(
                `[data-mana-orb="${player}"]`
              );
              if (flight) {
                this.vfx.spawnCardFlight(
                  flight.rect,
                  relicEl,
                  flight.artUrl,
                  flight.name,
                  flight.faction
                );
              }
              if (card.mana_cost > 0) {
                this.vfx.spawnManaBurst(orbEl, relicEl);
              }
              this.vfx.spawnRelicEquipBurst(relicEl, card.name, card.faction);
            });
          } else {
            this.audio.playSpell();
            this.pendingVfx.push(() => {
              const casterEl = this.root.querySelector(
                `[data-action="tap-mage"][data-player="${player}"]`
              );
              const orbEl = this.root.querySelector(
                `[data-mana-orb="${player}"]`
              );
              const targetEl = this.findPlayTargetElement(target);
              const enemyRowEl = this.root.querySelector(
                `[data-arena-owner="${getOpponentId(player)}"]`
              );
              if (flight) {
                this.vfx.spawnCardFlight(
                  flight.rect,
                  targetEl,
                  flight.artUrl,
                  flight.name,
                  flight.faction
                );
              }
              if (card.mana_cost > 0) {
                this.vfx.spawnManaBurst(orbEl, targetEl);
              }
              this.vfx.spawnSpellAnimation(card, casterEl, targetEl, enemyRowEl);
            });
          }
        }
      ),

      this.engine.events.on(
        'ON_ATTACK_DECLARED',
        ({ attacker_id, target_id }) => {
          record('ON_ATTACK_DECLARED', `${attacker_id} -> ${target_id}`);
          const meta = this.entityMeta.get(attacker_id);
          const isRanged = meta?.ranged ?? false;
          const faction: Faction = meta?.faction ?? 'Fire';
          const cue = meta?.cue;
          this.audio.playAttack(isRanged);

          const attackerPreEl = this.findElementByEntityId(attacker_id);
          const targetPreEl = this.findElementByEntityId(target_id);
          if (attackerPreEl && targetPreEl) {
            const ar = attackerPreEl.getBoundingClientRect();
            const tr = targetPreEl.getBoundingClientRect();
            this.lastAttackImpact = {
              targetId: target_id,
              dx: tr.left + tr.width / 2 - (ar.left + ar.width / 2),
              dy: tr.top + tr.height / 2 - (ar.top + ar.height / 2),
              faction,
            };
          } else {
            this.lastAttackImpact = null;
          }

          this.pendingVfx.push(() => {
            const attackerEl = this.findElementByEntityId(attacker_id);
            const targetEl = this.findElementByEntityId(target_id);
            this.vfx.spawnAttackEffect(
              attackerEl,
              targetEl,
              isRanged,
              faction,
              cue
            );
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
          const isMage = target_id === 'mage_p1' || target_id === 'mage_p2';
          this.audio.playDamage(is_lethal);

          const activePlayer = this.engine.getState().active_player;
          const activeFaction = this.playerFactions[activePlayer];
          const impactMatch =
            this.lastAttackImpact && this.lastAttackImpact.targetId === target_id
              ? this.lastAttackImpact
              : null;
          if (impactMatch) {
            this.lastAttackImpact = null;
          }

          if (amount > 0) {
            this.turnComboHits += 1;
            this.turnComboDamage += amount;
            if (this.turnComboHits > this.matchMaxCombo) {
              this.matchMaxCombo = this.turnComboHits;
            }
          }
          const comboHitsSnapshot = this.turnComboHits;
          const comboDmgSnapshot = this.turnComboDamage;
          const hitFaction = impactMatch?.faction ?? activeFaction;
          const knockbackVec = impactMatch
            ? { dx: impactMatch.dx, dy: impactMatch.dy }
            : undefined;

          this.pendingVfx.push(() => {
            const targetEl = this.findElementByEntityId(target_id);
            this.vfx.spawnDamagePopup(
              targetEl,
              amount,
              is_lethal,
              isMage,
              knockbackVec,
              hitFaction
            );
            if (comboHitsSnapshot >= 2) {
              this.vfx.triggerHitCombo(
                comboHitsSnapshot,
                comboDmgSnapshot,
                hitFaction
              );
            }
            if (is_lethal && isMage) {
              this.vfx.startVictoryCelebration(targetEl);
            }
          });

          if (is_lethal && isMage) {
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
          this.matchUnitsDefeated += 1;
          if (meta && slot_index !== null) {
            this.scorchedSlots.add(`${meta.owner}:${slot_index}`);
          }
          const liveEl = this.findElementByEntityId(entity_id);
          const liveCrest =
            liveEl?.querySelector(
              '.unit-pixel-sprite, .unit-standee-crest, .unit-standee-cutout'
            ) ?? liveEl;
          const capturedRect = liveCrest?.getBoundingClientRect() ?? null;
          const capturedArt = meta?.artUrl ?? '';
          const faction: Faction = meta?.faction ?? 'Fire';
          this.audio.playDestroy();

          this.pendingVfx.push(() => {
            if (capturedRect && capturedRect.width > 0 && capturedArt) {
              this.vfx.spawnDefeatGhost(capturedRect, capturedArt, faction);
            } else {
              const targetEl = this.findElementByEntityId(entity_id);
              this.vfx.spawnShatterBurst(targetEl, faction);
            }
          });
        }
      ),

      this.engine.events.on(
        'ON_TURN_CHANGE',
        ({ active_player, turn_number }) => {
          record('ON_TURN_CHANGE', `Turn ${turn_number} -> ${active_player}`);
          this.turnComboHits = 0;
          this.turnComboDamage = 0;
          this.lastAttackImpact = null;
          const mageName = this.engine.getPlayer(active_player).mage_name;
          this.audio.playTurnChange();

          this.pendingVfx.push(() => {
            this.vfx.clearHitCombo();
            this.vfx.spawnTurnBanner(mageName, turn_number);
            const orbEl = this.root.querySelector(
              `[data-mana-orb="${active_player}"]`
            );
            this.vfx.spawnManaRefill(orbEl);
          });
        }
      ),

      this.engine.events.on('ON_PHASE_CHANGE', ({ phase }) => {
        record('ON_PHASE_CHANGE', `Entered ${phase} phase`);
        this.audio.setBattleIntensity(phase === 'COMBAT' ? 'combat' : 'main');
        if (phase === 'COMBAT') {
          this.audio.playCombatStart();
          this.pendingVfx.push(() => {
            this.vfx.spawnCombatPhaseBanner();
          });
        }
      }),

      this.engine.events.on('ON_HEAL', ({ target_id, amount, source_name }) => {
        record('ON_HEAL', `${source_name} healed ${target_id} +${amount}`);
        this.audio.playHeal();
        this.pendingVfx.push(() => {
          const targetEl = this.findElementByEntityId(target_id);
          this.vfx.spawnHealPopup(targetEl, amount);
        });
      }),

      this.engine.events.on(
        'ON_BUFF',
        ({ target_id, stat, amount, source_name }) => {
          record(
            'ON_BUFF',
            `${source_name} gave ${target_id} +${amount} ${stat.toUpperCase()}`
          );
          this.audio.playBuff();
          this.pendingVfx.push(() => {
            const targetEl = this.findElementByEntityId(target_id);
            this.vfx.spawnBuffPopup(targetEl, stat, amount);
          });
        }
      ),

      this.engine.events.on('ON_CARD_DRAWN', ({ player, card, overdrawn }) => {
        record(
          'ON_CARD_DRAWN',
          `${player} ${overdrawn ? 'overdrew' : 'drew'} ${card.name}`
        );
        this.audio.playDraw();
        this.pendingVfx.push(() => {
          const state = this.engine.getState();
          if (player !== state.active_player) return;
          const deckEl = this.root.querySelector(
            `[data-deck-badge="${player}"]`
          );
          const handCards = this.root.querySelectorAll('.hand-card');
          const lastCard =
            handCards.length > 0 ? handCards[handCards.length - 1] : null;
          this.vfx.spawnCardDrawTrail(deckEl, lastCard, overdrawn);
        });
      }),

      this.engine.events.on(
        'ON_TRIGGER_ACTIVATED',
        ({ source_id, player, card, trigger }) => {
          record(
            'ON_TRIGGER_ACTIVATED',
            `${card.name} triggered ${trigger ?? 'effect'}`
          );
          const enemyId = getOpponentId(player);
          this.pendingVfx.push(() => {
            const sourceEl = this.findElementByEntityId(source_id);
            let targetEl: Element | null = null;
            if (card.effect.target === 'enemy_mage') {
              targetEl = this.root.querySelector(
                `[data-action="tap-mage"][data-player="${enemyId}"]`
              );
            } else if (card.effect.target === 'self') {
              targetEl = this.root.querySelector(
                `[data-action="tap-mage"][data-player="${player}"]`
              );
            }
            this.vfx.spawnTriggerPulse(sourceEl, targetEl, card);
          });
        }
      ),

      this.engine.events.on(
        'ON_PIERCE_OVERFLOW',
        ({ attacker_id, defender_id, mage_id, amount }) => {
          record(
            'ON_PIERCE_OVERFLOW',
            `${attacker_id} pierced through ${defender_id} for ${amount} to ${mage_id}`
          );
          const meta = this.entityMeta.get(attacker_id);
          const faction: Faction = meta?.faction ?? 'Fire';
          this.audio.playPierce();
          this.pendingVfx.push(() => {
            const defEl = this.findElementByEntityId(defender_id);
            const mageEl = this.findElementByEntityId(mage_id);
            this.vfx.spawnPierceBeam(defEl, mageEl, faction, amount);
          });
        }
      )
    );
  }

  private clearSelection(): void {
    this.selection = { kind: 'none' };
    this.statusNotice = '';
    this.vfx.clearTargetingArc();
  }

  private renderAndPlayVfx(): void {
    this.render();
    this.syncCanvasAuras();
    this.flushPendingVfx();
    this.syncEntityMeta();
    this.recordRenderSnapshot();
  }

  private triggerGuardBlockFeedback(defenderPlayerId: PlayerId): void {
    const defender = this.engine.getPlayer(defenderPlayerId);
    const guardSlotIdx = defender.arena.findIndex(
      (c) => c !== null && c.keywords.includes('Guard')
    );
    if (guardSlotIdx >= 0) {
      this.audio.playGuardBlock();
      const guardEl = this.root.querySelector(
        `[data-action="tap-slot"][data-player="${defenderPlayerId}"][data-slot="${guardSlotIdx}"]`
      );
      this.vfx.spawnGuardBlock(guardEl);
    }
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
    if (action !== 'toggle-music' && state.winner === null) {
      this.audio.ensureMusicPlaying();
    }

    switch (action) {
      case 'skip-versus': {
        this.audio.playSelect();
        this.finishVersusIntro();
        return;
      }

      case 'restart': {
        this.audio.playSelect();
        this.vfx.stopVictoryCelebration();
        this.onRematch();
        return;
      }

      case 'open-setup': {
        this.audio.playSelect();
        this.vfx.stopVictoryCelebration();
        this.onOpenSetup();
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

      case 'toggle-music': {
        const nextEnabled = !this.audio.isMusicEnabled();
        this.audio.setMusicEnabled(nextEnabled);
        this.audio.playSelect();
        this.render();
        return;
      }

      case 'toggle-crt': {
        this.audio.playSelect();
        setCrtEnabled(!isCrtEnabled());
        this.render();
        return;
      }

      case 'toggle-pixel-crunch': {
        this.audio.playSelect();
        setPixelCrunchEnabled(!isPixelCrunchEnabled());
        this.render();
        return;
      }

      case 'open-sprite-lab': {
        this.audio.playSelect();
        if (!this.spriteLab) {
          this.spriteLab = new SpriteLabModal(() => {
            this.spriteLab = null;
            this.render();
          });
        }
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
        if (this.isAiTurn()) return;
        this.vfx.spawnUiClickSpark(targetEl, '#ff4747');
        const res = this.engine.enterCombatPhase();
        this.clearSelection();
        if (!res.ok && res.error) {
          this.statusNotice = res.error;
        }
        this.renderAndPlayVfx();
        return;
      }

      case 'end-turn': {
        if (this.isAiTurn()) return;
        this.vfx.spawnUiClickSpark(targetEl, '#ffd43b');
        const res = this.engine.endTurn();
        this.clearSelection();
        if (!res.ok && res.error) {
          this.statusNotice = res.error;
        } else if (
          this.mode === 'local_1v1' &&
          this.privacyScreenEnabled &&
          this.engine.getState().winner === null
        ) {
          this.awaitingPassConfirm = true;
        }
        this.renderAndPlayVfx();
        this.maybeScheduleAiTurn();
        return;
      }

      case 'select-hand': {
        if (this.isAiTurn()) return;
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
        this.vfx.spawnUiClickSpark(targetEl, '#3df2ff');
        this.selection = { kind: 'hand_card', handIndex: index };
        this.statusNotice = '';
        this.render();
        return;
      }

      case 'cast-selected-untargeted': {
        if (this.isAiTurn() || this.selection.kind !== 'hand_card') {
          return;
        }
        this.captureSelectedHandCardFlight();
        const res = this.engine.playCard(this.selection.handIndex);
        this.clearSelection();
        if (!res.ok && res.error) {
          this.statusNotice = res.error;
        }
        this.renderAndPlayVfx();
        return;
      }

      case 'tap-relic-slot': {
        if (this.isAiTurn()) return;
        const owner = targetEl.dataset.player as PlayerId;
        if (
          this.selection.kind === 'hand_card' &&
          owner === state.active_player
        ) {
          const activePlayer = this.engine.getPlayer(state.active_player);
          const selected = activePlayer.hand[this.selection.handIndex];
          if (selected && selected.card.type === 'Relic') {
            this.captureSelectedHandCardFlight();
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
        if (this.isAiTurn()) return;
        const owner = targetEl.dataset.player as PlayerId;
        const slotIndex = Number(targetEl.dataset.slot);
        this.handleSlotTap(owner, slotIndex);
        return;
      }

      case 'tap-mage': {
        if (this.isAiTurn()) return;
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
        this.captureSelectedHandCardFlight();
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
        this.captureSelectedHandCardFlight();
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
        if (!res.ok && res.error) {
          this.statusNotice = res.error;
          if (res.error.toLowerCase().includes('guard')) {
            this.render();
            this.triggerGuardBlockFeedback(owner);
            return;
          }
          this.clearSelection();
          this.render();
          return;
        }
        this.clearSelection();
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
        this.captureSelectedHandCardFlight();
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
      if (!res.ok && res.error) {
        this.statusNotice = res.error;
        if (res.error.toLowerCase().includes('guard')) {
          this.render();
          this.triggerGuardBlockFeedback(owner);
          return;
        }
        this.clearSelection();
        this.render();
        return;
      }
      this.clearSelection();
      this.renderAndPlayVfx();
    }
  }

  private render(): void {
    const state = this.engine.getState();
    const activeId = state.active_player;
    const aiTurn = this.isAiTurn();
    const humanTurn = !aiTurn && state.winner === null;

    // In VS AI mode, Player 1 ALWAYS stays at the bottom so the board never flips!
    const bottomId: PlayerId = this.mode === 'vs_ai' ? 'p1' : activeId;
    const topId: PlayerId = getOpponentId(bottomId);
    const bottomPlayer = state.players[bottomId];
    const topPlayer = state.players[topId];
    const bottomFaction = this.playerFactions[bottomId];
    const topFaction = this.playerFactions[topId];

    this.magicAuraEl.className = `magic-edge-aura magic-faction-${bottomFaction} magic-rival-${topFaction}${
      state.phase === 'COMBAT' ? ' is-combat' : ''
    }`;
    this.vfx.setAmbientMagic(
      bottomFaction,
      topFaction,
      state.phase === 'COMBAT'
    );

    const selectedHandCard =
      humanTurn && this.selection.kind === 'hand_card'
        ? bottomPlayer.hand[this.selection.handIndex]?.card ?? null
        : null;

    const validCombatTargets =
      humanTurn && this.selection.kind === 'attacker'
        ? this.engine.getValidAttackTargets(bottomId)
        : [];

    const validSpellTargets =
      humanTurn &&
      selectedHandCard &&
      selectedHandCard.type === 'Spell' &&
      cardNeedsPlayTarget(selectedHandCard)
        ? this.engine.getValidPlayTargets(bottomId, selectedHandCard)
        : [];

    const isUntargetedSpellSelected =
      selectedHandCard !== null &&
      selectedHandCard.type === 'Spell' &&
      !cardNeedsPlayTarget(selectedHandCard);

    const isRelicSelected =
      selectedHandCard !== null && selectedHandCard.type === 'Relic';

    const topMageValidTarget =
      validCombatTargets.some(
        (t) => t.kind === 'mage' && t.player_id === topId
      ) ||
      validSpellTargets.some(
        (t) => t.kind === 'mage' && t.player_id === topId
      );

    const eligibleAttackerSlots = new Set(
      humanTurn
        ? this.engine.getEligibleAttackers(bottomId).map((c) => c.slot_index)
        : []
    );

    const promptMessage = this.computePromptText(
      bottomPlayer,
      topPlayer,
      selectedHandCard,
      validCombatTargets
    );

    let newCardStaggerIdx = 0;

    this.root.innerHTML = `
      <div class="arena-shell magic-faction-${bottomFaction}">
        <header class="px-panel top-strip">
          <div class="top-strip-left">
            <span class="game-logo">★ CARD-BATTLER ★</span>
            <span class="phase-pill ${state.phase === 'COMBAT' ? 'combat' : ''}">
              TURN ${state.turn_number} · ${state.phase}
            </span>
            ${
              this.mode === 'vs_ai'
                ? `<span class="ai-mode-badge ${aiTurn ? 'thinking' : ''}">
                     🤖 ${
                       aiTurn
                         ? `AI THINKING<span class="ai-dots" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span>`
                         : `VS AI (${this.aiDifficulty.toUpperCase()})`
                     }
                   </span>`
                : ''
            }
          </div>
          <div class="top-strip-right">
            <button
              class="px-btn"
              data-action="toggle-sfx"
              aria-pressed="${this.audio.isEnabled() ? 'true' : 'false'}"
            >
              SFX: ${this.audio.isEnabled() ? 'ON' : 'OFF'}
            </button>
            <button
              class="px-btn"
              data-action="toggle-music"
              aria-pressed="${this.audio.isMusicEnabled() ? 'true' : 'false'}"
            >
              ♫ BGM: ${this.audio.isMusicEnabled() ? 'ON' : 'OFF'}
            </button>
            <button
              class="px-btn ${isPixelCrunchEnabled() ? 'px-btn-confirm' : ''}"
              data-action="toggle-pixel-crunch"
              aria-pressed="${isPixelCrunchEnabled() ? 'true' : 'false'}"
            >
              🎨 PIXEL: ${isPixelCrunchEnabled() ? 'ON' : 'OFF'}
            </button>
            <button
              class="px-btn ${isCrtEnabled() ? 'px-btn-confirm' : ''}"
              data-action="toggle-crt"
              aria-pressed="${isCrtEnabled() ? 'true' : 'false'}"
            >
              📺 CRT: ${isCrtEnabled() ? 'ON' : 'OFF'}
            </button>
            <button class="px-btn px-btn-end" data-action="open-sprite-lab">
              🔥 Sprite Lab
            </button>
            ${
              this.mode === 'local_1v1'
                ? `<button class="px-btn" data-action="toggle-privacy">
                     Privacy: ${this.privacyScreenEnabled ? 'ON' : 'OFF'}
                   </button>`
                : ''
            }
            <button class="px-btn" data-action="toggle-logs">
              ${this.showLogs ? 'Hide' : 'Show'} Log
            </button>
            <button class="px-btn" data-action="open-setup">Decks / Setup</button>
            <button class="px-btn" data-action="restart">Rematch</button>
          </div>
        </header>

        ${this.renderMageBar(topPlayer, false, topId === activeId, topMageValidTarget, false)}

        <main
          class="arena-center ${state.phase === 'COMBAT' ? 'combat-mode' : ''} ${
            isPixelCrunchEnabled() ? 'is-pixel-arena' : ''
          }"
          aria-label="Battle Arena"
          style="--arena-bg-image: url('${escapeHtml(
            isPixelCrunchEnabled() && this.arenaBgCrunchedUrl
              ? this.arenaBgCrunchedUrl
              : assetUrl('assets/arena_bg.jpg')
          )}');"
        >
          <section class="arena-row" data-arena-row="opponent" data-arena-owner="${topId}" aria-label="Opponent Arena Row">
            ${topPlayer.arena
              .map((creature, idx) =>
                this.renderArenaSlot(
                  topId,
                  idx,
                  creature,
                  false,
                  false,
                  validCombatTargets.some(
                    (t) =>
                      t.kind === 'creature' &&
                      t.player_id === topId &&
                      t.slot_index === idx
                  ) ||
                    validSpellTargets.some(
                      (t) =>
                        t.kind === 'creature' &&
                        t.player_id === topId &&
                        t.slot_index === idx
                    ),
                  false
                )
              )
              .join('')}
          </section>

          <div class="battle-line ${aiTurn ? 'ai-turn-line' : ''}">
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
                humanTurn && this.selection.kind !== 'none'
                  ? `<button class="px-btn" data-action="cancel-selection">Cancel</button>`
                  : ''
              }
              ${
                humanTurn && state.phase === 'MAIN'
                  ? `<button class="px-btn px-btn-combat" data-action="enter-combat">⚔ Combat</button>`
                  : ''
              }
              <button class="px-btn px-btn-end" data-action="end-turn" ${
                !humanTurn ? 'disabled' : ''
              }>
                ${aiTurn ? 'AI Turn...' : 'End Turn ⏭'}
              </button>
            </div>
          </div>

          <section class="arena-row" data-arena-row="player" data-arena-owner="${bottomId}" aria-label="Player Arena Row">
            ${bottomPlayer.arena
              .map((creature, idx) => {
                const isSelectedAttacker =
                  humanTurn &&
                  this.selection.kind === 'attacker' &&
                  this.selection.slotIndex === idx;
                const isValidFriendlyTarget =
                  humanTurn &&
                  ((selectedHandCard !== null &&
                    selectedHandCard.type === 'Creature' &&
                    creature === null) ||
                    validSpellTargets.some(
                      (t) =>
                        t.kind === 'creature' &&
                        t.player_id === bottomId &&
                        t.slot_index === idx
                    ));
                const isEligibleAttacker =
                  humanTurn &&
                  state.phase === 'COMBAT' &&
                  this.selection.kind === 'none' &&
                  eligibleAttackerSlots.has(idx);

                return this.renderArenaSlot(
                  bottomId,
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
          ${this.renderMageBar(bottomPlayer, true, bottomId === activeId, false, isRelicSelected)}

          <div class="px-panel hand-tray ${aiTurn ? 'hand-locked' : ''}" aria-label="Active Player Hand">
            ${
              bottomPlayer.hand.length === 0
                ? `<div class="mage-sub">Hand is empty.</div>`
                : bottomPlayer.hand
                    .map((inst, index) => {
                      const card = inst.card;
                      const playable =
                        humanTurn &&
                        state.phase === 'MAIN' &&
                        bottomPlayer.current_mana >= card.mana_cost;
                      const selected =
                        humanTurn &&
                        this.selection.kind === 'hand_card' &&
                        this.selection.handIndex === index;
                      const isNewlyDrawn = !this.seenHandIds.has(
                        inst.instance_id
                      );
                      const delayMs = isNewlyDrawn
                        ? newCardStaggerIdx++ * 70
                        : 0;
                      return `
                        <button
                          class="hand-card faction-${card.faction} ${
                            playable ? 'playable' : 'unplayable'
                          } ${selected ? 'is-selected' : ''} ${
                            isNewlyDrawn ? 'is-newly-drawn' : ''
                          }"
                          style="--deal-delay: ${delayMs}ms;"
                          data-action="select-hand"
                          data-index="${index}"
                          aria-label="${escapeHtml(card.name)}, cost ${card.mana_cost}"
                        >
                          <div class="hand-card-glint" aria-hidden="true"></div>
                          ${selected ? `<span class="arcade-lock-brackets" aria-hidden="true"></span>` : ''}
                          <div>
                            <div class="unit-header">
                              <span class="unit-name">${escapeHtml(card.name)}</span>
                              <span class="card-cost-pill">${card.mana_cost}</span>
                            </div>
                            <div class="card-type-line">${card.faction} · ${card.type}</div>
                            <div class="card-art-frame">
                              ${(() => {
                                const rawArt = assetUrl(card.art_asset);
                                const crunchOn = isPixelCrunchEnabled();
                                const displaySrc = crunchOn
                                  ? getCachedCrunchUrl(rawArt, 64, 6) ?? rawArt
                                  : rawArt;
                                return `<img
                                  class="card-art-img ${crunchOn ? 'is-pixel-crunched' : ''}"
                                  data-crunch-src="${escapeHtml(rawArt)}"
                                  src="${escapeHtml(displaySrc)}"
                                  alt="${escapeHtml(card.name)}"
                                  loading="eager"
                                />`;
                              })()}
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

    hydratePixelCrunchedImages(this.root);
  }

  private renderMageBar(
    mage: MageEntity,
    isBottomPlayer: boolean,
    isCurrentTurnOwner: boolean,
    isValidMageTarget: boolean,
    isRelicSlotTarget: boolean
  ): string {
    const hpPct = Math.max(0, Math.min(100, (mage.hp / mage.max_hp) * 100));
    const prevHp = this.prevMageHp[mage.player_id] ?? mage.hp;
    const prevHpPct = Math.max(0, Math.min(100, (prevHp / mage.max_hp) * 100));
    const tookDamage = mage.hp < prevHp;
    const lowHp = mage.hp <= 6;

    const manaPips = Array.from(
      { length: Math.max(mage.max_mana, mage.current_mana, 1) },
      (_, idx) => {
        const filled = idx < mage.current_mana;
        return `<span class="mana-pip ${filled ? 'filled' : ''}" style="--pip-idx: ${idx};"></span>`;
      }
    ).join('');

    const relicMarkup = mage.relic
      ? `
        <button
          class="relic-slot equipped ${isRelicSlotTarget ? 'is-valid-target' : ''}"
          data-action="tap-relic-slot"
          data-player="${mage.player_id}"
          data-entity-id="${escapeHtml(mage.relic.entity_id)}"
          title="${escapeHtml(describeCardEffect(mage.relic.card))}"
        >
          <img
            class="relic-thumb ${isPixelCrunchEnabled() ? 'is-pixel-crunched' : ''}"
            data-crunch-src="${escapeHtml(assetUrl(mage.relic.card.art_asset))}"
            src="${escapeHtml(
              isPixelCrunchEnabled()
                ? getCachedCrunchUrl(assetUrl(mage.relic.card.art_asset), 64, 6) ??
                    assetUrl(mage.relic.card.art_asset)
                : assetUrl(mage.relic.card.art_asset)
            )}"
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

    const handSummary = isBottomPlayer
      ? `<span class="stat-badge" data-deck-badge="${mage.player_id}">DECK ${mage.deck.length} · GRAVE ${mage.discard.length}</span>`
      : `
        <div class="opponent-hand-backs" data-opponent-hand="${mage.player_id}" title="Opponent Hand (${mage.hand.length} cards)">
          ${Array.from({ length: mage.hand.length }, (_, idx) => `<span class="card-back-mini ${this.aiPeekCardIndex === idx && mage.player_id === 'p2' ? 'is-ai-peeking' : ''}" style="--card-idx: ${idx};"></span>`).join('')}
          <span class="stat-badge" data-deck-badge="${mage.player_id}">HAND ${mage.hand.length} · DECK ${mage.deck.length}</span>
        </div>
      `;

    const roleSubtitle = isValidMageTarget
      ? '⚔ TAP TO STRIKE MAGE!'
      : isCurrentTurnOwner
        ? this.mode === 'vs_ai' && mage.player_id === 'p2'
          ? '🤖 AI TAKING TURN...'
          : 'ACTIVE DUELIST'
        : this.mode === 'vs_ai' && mage.player_id === 'p2'
          ? '🤖 AI RIVAL'
          : 'RIVAL MAGE';

    return `
      <section class="px-panel mage-bar ${isCurrentTurnOwner ? 'active-mage-bar' : ''}" aria-label="${escapeHtml(mage.mage_name)} Status">
        <div class="mage-identity">
          <button
            class="mage-portrait-btn ${isValidMageTarget ? 'is-valid-target' : ''} ${
              lowHp ? 'is-low-hp' : ''
            }"
            data-action="tap-mage"
            data-player="${mage.player_id}"
            aria-label="${escapeHtml(mage.mage_name)} (${mage.hp} HP)"
          >
            <div class="mage-avatar-frame ${mage.player_id}">
              <img
                class="mage-avatar-img ${isPixelCrunchEnabled() ? 'is-pixel-crunched' : ''}"
                data-crunch-src="${escapeHtml(assetUrl(mage.avatar_asset))}"
                src="${escapeHtml(
                  isPixelCrunchEnabled()
                    ? getCachedCrunchUrl(assetUrl(mage.avatar_asset), 64, 6) ??
                        assetUrl(mage.avatar_asset)
                    : assetUrl(mage.avatar_asset)
                )}"
                alt="${escapeHtml(mage.mage_name)}"
              />
            </div>
            <div>
              <div class="mage-class-tag">[LVL ${mage.max_mana} · ${mage.player_id.toUpperCase()}]</div>
              <div class="mage-name">
                ${escapeHtml(mage.mage_name)} ${isCurrentTurnOwner ? '★' : ''}
              </div>
              <div class="mage-sub">
                ${roleSubtitle}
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
              ${
                tookDamage
                  ? `<div class="hp-bar-trail" style="--hp-from: ${prevHpPct}%; --hp-to: ${hpPct}%;"></div>`
                  : ''
              }
              <div class="hp-bar-fill" style="width: ${hpPct}%"></div>
              <div class="hp-bar-segments"></div>
            </div>
          </div>

          <div class="energy-orb-wrap" title="Mana (${mage.current_mana}/${mage.max_mana})">
            <div class="energy-orb" data-mana-orb="${mage.player_id}">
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
      const isScorched = this.scorchedSlots.has(`${owner}:${slotIndex}`);
      return `
        <button
          class="${classes} ${isScorched ? 'is-scorched-slot' : ''}"
          data-action="tap-slot"
          data-player="${owner}"
          data-slot="${slotIndex}"
          aria-label="${isFriendly ? 'Your' : 'Opponent'} Slot ${slotIndex + 1} Empty"
        >
          ${isValidTarget ? `<span class="slot-summon-rune" aria-hidden="true"></span>` : ''}
          ${isScorched ? `<span class="slot-crater-mark" aria-hidden="true"></span>` : ''}
          <span class="slot-empty-text">${
            isValidTarget
              ? '✦ SUMMON HERE'
              : isScorched
                ? `💥 CRATER · SLOT ${slotIndex + 1}`
                : `SLOT ${slotIndex + 1}`
          }</span>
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

    const prevStat = this.prevUnitStats.get(creature.entity_id);
    const atkChangedClass =
      prevStat && creature.current_attack > prevStat.atk
        ? 'stat-pop-up'
        : prevStat && creature.current_attack < prevStat.atk
          ? 'stat-pop-down'
          : '';
    const hpChangedClass =
      prevStat && creature.current_health > prevStat.hp
        ? 'stat-pop-up'
        : prevStat && creature.current_health < prevStat.hp
          ? 'stat-pop-down'
          : '';

    const atkBuffed = creature.current_attack > (creature.card.attack ?? 0);
    const hpBuffed = creature.max_health > (creature.card.health ?? 0);
    const hasHaste = creature.keywords.includes('Haste');
    const hasRanged = creature.keywords.includes('Ranged');
    const hasPierce = creature.keywords.includes('Pierce');
    const animSprite = creature.card.animated_sprite ?? null;
    const hasTransparentStandee = Boolean(creature.card.standee_asset);
    const standeeUrl = assetUrl(
      creature.card.standee_asset || creature.card.art_asset
    );
    const motionProfile = creature.card.motion_profile ?? 'breathe';

    return `
      <button
        class="${classes} is-live-unit ${creature.summoning_sickness ? 'is-sick' : ''} ${
          hasHaste ? 'has-haste' : ''
        } ${hasRanged ? 'has-ranged' : ''} ${hasPierce ? 'has-pierce' : ''} ${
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

        ${hasHaste ? `<span class="kw-micro-haste" aria-hidden="true"></span>` : ''}
        ${hasRanged ? `<span class="kw-micro-ranged" aria-hidden="true"></span>` : ''}

        ${
          isSelected
            ? `<span class="arcade-lock-brackets attacker-lock" aria-hidden="true"></span>`
            : ''
        }
        ${
          isEligibleAttacker
            ? `<span class="attacker-ready-arrow" aria-hidden="true">▼ ⚔</span>`
            : ''
        }

        <div class="unit-standee-rig ${animSprite ? 'is-animated-sprite-rig' : `motion-${motionProfile}`}">
          ${
            creature.summoning_sickness
              ? `<span class="sprite-zzz-group" aria-hidden="true">
                   <span class="sprite-zzz z1">Z</span>
                   <span class="sprite-zzz z2">z</span>
                 </span>`
              : ''
          }
          ${
            animSprite
              ? `<div
                   class="unit-pixel-sprite"
                   data-sprite-state="idle"
                   style="background-image: url('${escapeHtml(assetUrl(animSprite.sheet_asset))}');"
                   role="img"
                   aria-label="${escapeHtml(creature.card.name)}"
                 ></div>`
              : hasTransparentStandee
                ? `<img
                     class="unit-standee-cutout"
                     src="${escapeHtml(standeeUrl)}"
                     alt="${escapeHtml(creature.card.name)}"
                   />`
                : `<div class="unit-standee-crest faction-rim-${creature.card.faction}">
                     <img
                       class="unit-standee-art ${isPixelCrunchEnabled() ? 'is-pixel-crunched' : ''}"
                       data-crunch-src="${escapeHtml(standeeUrl)}"
                       src="${escapeHtml(
                         isPixelCrunchEnabled()
                           ? getCachedCrunchUrl(standeeUrl, 64, 6) ?? standeeUrl
                           : standeeUrl
                       )}"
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
            <span class="stat-chip atk ${atkBuffed ? 'buffed' : ''} ${
              hasPierce ? 'has-pierce-atk' : ''
            } ${atkChangedClass}">⚔ ${creature.current_attack}</span>
            <span class="stat-chip hp ${hpBuffed ? 'buffed' : ''} ${hpChangedClass}">♥ ${creature.current_health}/${creature.max_health}</span>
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

    if (this.showingVersusIntro && state.winner === null) {
      const p1 = state.players.p1;
      const p2 = state.players.p2;
      const f1 = this.playerFactions.p1;
      const f2 = this.playerFactions.p2;
      const crunchOn = isPixelCrunchEnabled();
      const raw1 = assetUrl(p1.avatar_asset);
      const raw2 = assetUrl(p2.avatar_asset);
      const src1 = crunchOn ? getCachedCrunchUrl(raw1, 64, 6) ?? raw1 : raw1;
      const src2 = crunchOn ? getCachedCrunchUrl(raw2, 64, 6) ?? raw2 : raw2;

      return `
        <div
          class="overlay-backdrop vs-intro-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Match Versus Intro"
          data-action="skip-versus"
        >
          <div class="vs-intro-stage">
            <div class="vs-fighter vs-left faction-${f1}">
              <div class="vs-fighter-tag">PLAYER 1 · ${f1.toUpperCase()}</div>
              <div class="vs-portrait-box">
                <img
                  class="vs-portrait-img ${crunchOn ? 'is-pixel-crunched' : ''}"
                  data-crunch-src="${escapeHtml(raw1)}"
                  src="${escapeHtml(src1)}"
                  alt="${escapeHtml(p1.mage_name)}"
                />
              </div>
              <div class="vs-fighter-name">${escapeHtml(p1.mage_name)}</div>
            </div>

            <div class="vs-center-emblem ${
              this.versusPhase === 'fight' ? 'is-fight-call' : ''
            }">
              ${
                this.versusPhase === 'fight'
                  ? `<span class="vs-fight-sub">★ MISSION START ★</span><strong>⚔ FIGHT! ⚔</strong>`
                  : `<span class="vs-fight-sub">★ COLOSSEUM DUEL ★</span><strong>VS</strong>`
              }
            </div>

            <div class="vs-fighter vs-right faction-${f2}">
              <div class="vs-fighter-tag">${
                this.mode === 'vs_ai' ? 'AI RIVAL' : 'PLAYER 2'
              } · ${f2.toUpperCase()}</div>
              <div class="vs-portrait-box">
                <img
                  class="vs-portrait-img ${crunchOn ? 'is-pixel-crunched' : ''}"
                  data-crunch-src="${escapeHtml(raw2)}"
                  src="${escapeHtml(src2)}"
                  alt="${escapeHtml(p2.mage_name)}"
                />
              </div>
              <div class="vs-fighter-name">${escapeHtml(p2.mage_name)}</div>
            </div>
          </div>
          <div class="vs-skip-hint">TAP OR PRESS ANY KEY TO SKIP</div>
        </div>
      `;
    }

    if (state.winner !== null) {
      const winnerMage = state.players[state.winner];
      const winnerFaction = this.playerFactions[state.winner];
      const crunchOn = isPixelCrunchEnabled();
      const rawPortrait = assetUrl(winnerMage.avatar_asset);
      const portraitSrc = crunchOn
        ? getCachedCrunchUrl(rawPortrait, 64, 6) ?? rawPortrait
        : rawPortrait;
      return `
        <div class="overlay-backdrop victory-backdrop" role="dialog" aria-modal="true">
          <div class="px-panel overlay-card victory-modal faction-${winnerFaction}">
            <div class="victory-ribbon">★ COLOSSEUM CHAMPION ★</div>
            <div class="overlay-title victory-slam-title">MISSION COMPLETE!</div>
            <div class="victory-champion-stage">
              <div class="victory-sunburst" aria-hidden="true"></div>
              <div class="victory-portrait-frame">
                <img
                  class="victory-portrait-img ${crunchOn ? 'is-pixel-crunched' : ''}"
                  data-crunch-src="${escapeHtml(rawPortrait)}"
                  src="${escapeHtml(portraitSrc)}"
                  alt="${escapeHtml(winnerMage.mage_name)}"
                />
              </div>
            </div>
            <p class="victory-headline">
              <strong>${escapeHtml(winnerMage.mage_name)}</strong> conquers the Colosseum!
            </p>
            <div class="victory-tally-grid">
              <div class="victory-tally-stamp" style="--stamp-delay: 120ms;">
                <span class="tally-label">TURNS</span>
                <strong class="tally-val">${state.turn_number}</strong>
              </div>
              <div class="victory-tally-stamp" style="--stamp-delay: 240ms;">
                <span class="tally-label">FINAL HP</span>
                <strong class="tally-val">${winnerMage.hp}/${winnerMage.max_hp}</strong>
              </div>
              <div class="victory-tally-stamp" style="--stamp-delay: 360ms;">
                <span class="tally-label">UNITS KO'D</span>
                <strong class="tally-val">${this.matchUnitsDefeated}</strong>
              </div>
              <div class="victory-tally-stamp" style="--stamp-delay: 480ms;">
                <span class="tally-label">MAX COMBO</span>
                <strong class="tally-val">${Math.max(1, this.matchMaxCombo)} HIT</strong>
              </div>
            </div>
            <div class="overlay-btn-row">
              <button class="px-btn px-btn-primary" data-action="restart">⚔ Rematch</button>
              <button class="px-btn px-btn-end" data-action="open-setup">🃏 Change Decks</button>
            </div>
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

    if (this.isAiTurn()) {
      const aiName = state.players.p2.mage_name;
      return this.aiStatusLine
        ? `🤖 ${aiName}: ${this.aiStatusLine}`
        : `🤖 ${aiName} is plotting its next move...`;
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
