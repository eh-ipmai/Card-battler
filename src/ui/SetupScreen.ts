import { AiDifficulty } from '../engine/AiOpponent';
import { getCardCatalog, getCardsDataset } from '../engine/cardLoader';
import {
  CardDefinition,
  Faction,
  StarterDeckDefinition,
} from '../engine/types';
import {
  getCachedCrunchUrl,
  hydratePixelCrunchedImages,
  isCrtEnabled,
  isPixelCrunchEnabled,
  setCrtEnabled,
  setPixelCrunchEnabled,
  syncVisualModesFromStorage,
} from './pixelCrunch';
import { SpriteLabModal } from './SpriteLabModal';

const FACTION_COLOR_LABEL: Record<Faction, string> = {
  Fire: '🔥 FIRE',
  Water: '💧 WATER',
  Nature: '🌿 NATURE',
  Tech: '⚙ TECH',
  Shadow: '🌙 SHADOW',
  Ninja: '🥷 NINJA',
  Light: '✨ LIGHT',
};

const FACTION_FULL_LABEL: Record<Faction, string> = {
  Fire: '🔥 MONO-FIRE',
  Water: '💧 MONO-WATER',
  Nature: '🌿 MONO-NATURE',
  Tech: '⚙ MONO-TECH',
  Shadow: '🌙 MONO-SHADOW',
  Ninja: '🥷 MONO-NINJA',
  Light: '✨ MONO-LIGHT',
};

export type GameMode = 'vs_ai' | 'local_1v1';

export interface MatchSetupConfig {
  mode: GameMode;
  aiDifficulty: AiDifficulty;
  p1Name: string;
  p1DeckId: string;
  p2Name: string;
  p2DeckId: string; // deck id or 'random'
}

const STORAGE_KEY = 'card_battler_setup_v1';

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

export function loadSavedSetup(decks: StarterDeckDefinition[]): MatchSetupConfig {
  const defaultP1 = decks[0];
  const defaultP2 = decks[1] ?? decks[0];
  const fallback: MatchSetupConfig = {
    mode: 'vs_ai',
    aiDifficulty: 'tactical',
    p1Name: defaultP1.mage_name,
    p1DeckId: defaultP1.id,
    p2Name: `AI · ${defaultP2.mage_name}`,
    p2DeckId: defaultP2.id,
  };

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<MatchSetupConfig>;
    const validIds = new Set(decks.map((d) => d.id));
    const resolvedMode: GameMode =
      parsed.mode === 'local_1v1' ? 'local_1v1' : 'vs_ai';
    const resolvedP1DeckId =
      typeof parsed.p1DeckId === 'string' && validIds.has(parsed.p1DeckId)
        ? parsed.p1DeckId
        : fallback.p1DeckId;
    const resolvedP2DeckId =
      parsed.p2DeckId === 'random' ||
      (typeof parsed.p2DeckId === 'string' && validIds.has(parsed.p2DeckId))
        ? parsed.p2DeckId
        : fallback.p2DeckId;

    const p1Deck = decks.find((d) => d.id === resolvedP1DeckId) ?? defaultP1;
    const p2Deck =
      resolvedP2DeckId === 'random'
        ? null
        : decks.find((d) => d.id === resolvedP2DeckId) ?? defaultP2;

    const allDefaultNames = new Set(decks.map((d) => d.mage_name));
    const expectedP1Name = p1Deck.mage_name;
    const expectedP2Base = p2Deck ? p2Deck.mage_name : 'Mystery Rival';
    const expectedP2Name =
      resolvedMode === 'vs_ai' ? `AI · ${expectedP2Base}` : expectedP2Base;

    const rawP1Name =
      typeof parsed.p1Name === 'string' ? parsed.p1Name.trim().slice(0, 28) : '';
    const isStaleP1Default =
      allDefaultNames.has(rawP1Name) && rawP1Name !== expectedP1Name;

    const rawP2Name =
      typeof parsed.p2Name === 'string' ? parsed.p2Name.trim().slice(0, 28) : '';
    const strippedP2 = rawP2Name.replace(/^AI · /, '');
    const isStaleP2Default =
      (allDefaultNames.has(strippedP2) || strippedP2 === 'Mystery Rival') &&
      strippedP2 !== expectedP2Base;

    return {
      mode: resolvedMode,
      aiDifficulty:
        parsed.aiDifficulty === 'chill' ||
        parsed.aiDifficulty === 'tactical' ||
        parsed.aiDifficulty === 'ruthless'
          ? parsed.aiDifficulty
          : 'tactical',
      p1Name: rawP1Name && !isStaleP1Default ? rawP1Name : expectedP1Name,
      p1DeckId: resolvedP1DeckId,
      p2Name: rawP2Name && !isStaleP2Default ? rawP2Name : expectedP2Name,
      p2DeckId: resolvedP2DeckId,
    };
  } catch {
    return fallback;
  }
}

function saveSetup(config: MatchSetupConfig): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

export class SetupScreen {
  private root: HTMLElement;
  private decks: StarterDeckDefinition[];
  private catalog: Map<string, CardDefinition>;
  private config: MatchSetupConfig;
  private p1CustomName = false;
  private p2CustomName = false;
  private openDropdown: 'p1' | 'p2' | null = null;
  private inspectingDeckId: string | null = null;
  private justLockedSide: 'p1' | 'p2' | null = null;
  private activeTimers = new Set<number>();
  private spriteLab: SpriteLabModal | null = null;
  private onStartMatch: (config: MatchSetupConfig) => void;

  private boundClick: (e: Event) => void;
  private boundInput: (e: Event) => void;
  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundDocClick: (e: Event) => void;

  constructor(
    root: HTMLElement,
    initialConfig: MatchSetupConfig | null,
    onStartMatch: (config: MatchSetupConfig) => void
  ) {
    this.root = root;
    this.decks = getCardsDataset().starter_decks;
    this.catalog = getCardCatalog();
    this.config = initialConfig
      ? { ...initialConfig }
      : loadSavedSetup(this.decks);
    this.onStartMatch = onStartMatch;

    this.boundClick = (e) => this.handleClick(e);
    this.boundInput = (e) => this.handleInput(e);
    this.boundDocClick = (e) => {
      if (this.openDropdown === null) return;
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.mage-pulldown')) {
        this.openDropdown = null;
        this.render();
      }
    };
    this.boundKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (this.inspectingDeckId !== null) {
          this.inspectingDeckId = null;
          this.render();
        } else if (this.openDropdown !== null) {
          this.openDropdown = null;
          this.render();
        }
      }
    };

    this.root.addEventListener('click', this.boundClick);
    this.root.addEventListener('input', this.boundInput);
    document.addEventListener('click', this.boundDocClick);
    window.addEventListener('keydown', this.boundKeyDown);

    syncVisualModesFromStorage();
    this.render();
  }

  destroy(): void {
    for (const id of this.activeTimers) {
      window.clearTimeout(id);
    }
    this.activeTimers.clear();
    if (this.spriteLab) {
      this.spriteLab.destroy();
      this.spriteLab = null;
    }
    this.root.removeEventListener('click', this.boundClick);
    this.root.removeEventListener('input', this.boundInput);
    document.removeEventListener('click', this.boundDocClick);
    window.removeEventListener('keydown', this.boundKeyDown);
  }

  private getDeckById(id: string): StarterDeckDefinition {
    return this.decks.find((d) => d.id === id) ?? this.decks[0];
  }

  private getCanonicalMageName(id: string): string {
    const deck = this.decks.find((d) => d.id === id);
    if (!deck) return id;
    return deck.mage_name;
  }

  private getDeckFullTitle(id: string): string {
    const deck = this.decks.find((d) => d.id === id);
    if (!deck) return id;
    return `${deck.mage_name} (${deck.name})`;
  }

  private getHeadToHeadRate(deck: StarterDeckDefinition, opponentDeckId: string | null): number | null {
    if (!opponentDeckId || opponentDeckId === 'random') return null;
    if (deck.id === opponentDeckId) return 50;
    const rate = deck.matchups?.vs?.[opponentDeckId];
    return typeof rate === 'number' ? rate : null;
  }

  private renderMatchupScout(
    deck: StarterDeckDefinition,
    opponentDeckId: string | null
  ): string {
    const matchups = deck.matchups;
    if (!matchups) return '';

    const renderPills = (
      entries: { deck_id: string; win_rate: number }[],
      kind: 'strong' | 'weak'
    ) =>
      entries
        .map((entry) => {
          const oppName = this.getCanonicalMageName(entry.deck_id);
          const oppFull = this.getDeckFullTitle(entry.deck_id);
          const isCurrentOpp = opponentDeckId === entry.deck_id;
          return `
            <span
              class="matchup-pill matchup-${kind} ${isCurrentOpp ? 'matchup-is-opponent' : ''}"
              title="Simulated ${entry.win_rate}% win rate vs ${escapeHtml(oppFull)}"
            >
              <span class="matchup-opp-name">${escapeHtml(oppName)}</span>
              <span class="matchup-pct">${entry.win_rate}%</span>
            </span>
          `;
        })
        .join('');

    return `
      <div class="matchup-scout" aria-label="Deck Matchup Scout">
        <div class="matchup-row">
          <span class="matchup-row-label matchup-label-strong">▲ Strong vs</span>
          <div class="matchup-pills">${renderPills(matchups.strong_against, 'strong')}</div>
        </div>
        <div class="matchup-row">
          <span class="matchup-row-label matchup-label-weak">▼ Weak vs</span>
          <div class="matchup-pills">${renderPills(matchups.weak_against, 'weak')}</div>
        </div>
      </div>
    `;
  }

  private renderHeadToHeadBanner(): string {
    if (this.config.p2DeckId === 'random') {
      return `
        <div class="px-panel matchup-forecast-bar is-even">
          <span class="forecast-label">🎲 MYSTERY MATCHUP</span>
          <span class="forecast-summary">
            Rival deck is hidden until battle starts — check your Strong/Weak matchups above!
          </span>
        </div>
      `;
    }

    const p1Deck = this.getDeckById(this.config.p1DeckId);
    const p2Deck = this.getDeckById(this.config.p2DeckId);
    const p1Name = this.getCanonicalMageName(p1Deck.id);
    const p2Name = this.getCanonicalMageName(p2Deck.id);
    const p1Rate = this.getHeadToHeadRate(p1Deck, p2Deck.id) ?? 50;
    const p2Rate = 100 - p1Rate;

    const isMirror = p1Deck.id === p2Deck.id;
    const tierClass = isMirror
      ? 'is-even'
      : p1Rate >= 58
        ? 'is-favorable'
        : p1Rate <= 42
          ? 'is-underdog'
          : 'is-even';

    const verdict = isMirror
      ? '⚔ Mirror Match (50 / 50)'
      : p1Rate >= 65
        ? '▲ Strong Advantage for Player 1'
        : p1Rate >= 58
          ? '▲ Favorable for Player 1'
          : p1Rate <= 35
            ? '▼ Tough Counter-Matchup for Player 1'
            : p1Rate <= 42
              ? '▼ Underdog Matchup for Player 1'
              : '⚖ Evenly Matched Duel';

    return `
      <div class="px-panel matchup-forecast-bar ${tierClass}" aria-label="Head-to-Head Matchup Forecast">
        <div class="forecast-head">
          <span class="forecast-side forecast-p1">${escapeHtml(p1Name)} <strong>${p1Rate}%</strong></span>
          <span class="forecast-verdict">${verdict}</span>
          <span class="forecast-side forecast-p2"><strong>${p2Rate}%</strong> ${escapeHtml(p2Name)}</span>
        </div>
        <div class="forecast-meter" aria-hidden="true">
          <div class="forecast-meter-p1" style="width: ${p1Rate}%"></div>
          <div class="forecast-meter-p2" style="width: ${p2Rate}%"></div>
        </div>
      </div>
    `;
  }

  private handleInput(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    if (!input) return;
    if (input.dataset.field === 'p1-name') {
      this.config.p1Name = input.value.slice(0, 28);
      this.p1CustomName = true;
    } else if (input.dataset.field === 'p2-name') {
      this.config.p2Name = input.value.slice(0, 28);
      this.p2CustomName = true;
    }
  }

  private handleClick(event: Event): void {
    const btn = (event.target as HTMLElement | null)?.closest<HTMLElement>(
      '[data-setup-action]'
    );
    if (!btn) return;
    const action = btn.dataset.setupAction;

    switch (action) {
      case 'toggle-pulldown': {
        event.stopPropagation();
        const who = btn.dataset.player as 'p1' | 'p2';
        if (who === 'p1' || who === 'p2') {
          this.openDropdown = this.openDropdown === who ? null : who;
          this.render();
        }
        return;
      }

      case 'set-mode': {
        const mode = btn.dataset.mode as GameMode;
        if (mode === 'vs_ai' || mode === 'local_1v1') {
          this.config.mode = mode;
          if (!this.p2CustomName) {
            const d2 =
              this.config.p2DeckId === 'random'
                ? null
                : this.getDeckById(this.config.p2DeckId);
            const base = d2 ? d2.mage_name : 'Mystery Rival';
            this.config.p2Name = mode === 'vs_ai' ? `AI · ${base}` : base;
          }
          this.render();
        }
        return;
      }

      case 'set-difficulty': {
        const diff = btn.dataset.difficulty as AiDifficulty;
        if (diff === 'chill' || diff === 'tactical' || diff === 'ruthless') {
          this.config.aiDifficulty = diff;
          this.render();
        }
        return;
      }

      case 'select-p1-deck': {
        const deckId = btn.dataset.deckId;
        if (deckId) {
          this.config.p1DeckId = deckId;
          if (!this.p1CustomName) {
            this.config.p1Name = this.getDeckById(deckId).mage_name;
          }
          this.openDropdown = null;
          this.justLockedSide = 'p1';
          this.render();
          this.justLockedSide = null;
        }
        return;
      }

      case 'select-p2-deck': {
        const deckId = btn.dataset.deckId;
        if (deckId) {
          this.config.p2DeckId = deckId;
          if (!this.p2CustomName) {
            const base =
              deckId === 'random'
                ? 'Mystery Rival'
                : this.getDeckById(deckId).mage_name;
            this.config.p2Name =
              this.config.mode === 'vs_ai' ? `AI · ${base}` : base;
          }
          this.openDropdown = null;
          this.justLockedSide = 'p2';
          this.render();
          this.justLockedSide = null;
        }
        return;
      }

      case 'poke-lobby-sprite': {
        const sprite = btn.querySelector<HTMLElement>('.lobby-live-sprite');
        if (sprite) {
          sprite.dataset.spriteState = 'attack';
          sprite.style.animation = 'none';
          void sprite.offsetWidth;
          sprite.style.animation = '';
          btn.classList.remove('is-attack-poked');
          void btn.offsetWidth;
          btn.classList.add('is-attack-poked');
          const id = window.setTimeout(() => {
            this.activeTimers.delete(id);
            if (sprite.isConnected) {
              sprite.dataset.spriteState = 'idle';
            }
            btn.classList.remove('is-attack-poked');
          }, 480);
          this.activeTimers.add(id);
        }
        return;
      }

      case 'inspect-deck': {
        const deckId = btn.dataset.deckId;
        if (deckId) {
          this.inspectingDeckId = deckId;
          this.render();
        }
        return;
      }

      case 'close-inspect': {
        this.inspectingDeckId = null;
        this.render();
        return;
      }

      case 'toggle-crt': {
        setCrtEnabled(!isCrtEnabled());
        this.render();
        return;
      }

      case 'toggle-pixel-crunch': {
        setPixelCrunchEnabled(!isPixelCrunchEnabled());
        this.render();
        return;
      }

      case 'open-sprite-lab': {
        if (!this.spriteLab) {
          this.spriteLab = new SpriteLabModal(() => {
            this.spriteLab = null;
            this.render();
          });
        }
        return;
      }

      case 'start-match': {
        const p1Deck = this.getDeckById(this.config.p1DeckId);
        const cleanConfig: MatchSetupConfig = {
          ...this.config,
          p1Name: this.config.p1Name.trim() || p1Deck.mage_name,
          p2Name:
            this.config.p2Name.trim() ||
            (this.config.mode === 'vs_ai' ? 'AI Rival' : 'Player 2'),
        };
        saveSetup(cleanConfig);
        this.onStartMatch(cleanConfig);
        return;
      }
    }
  }

  private getDeckBreakdown(deck: StarterDeckDefinition): {
    creatures: number;
    spells: number;
    relics: number;
    avgMana: string;
  } {
    let creatures = 0;
    let spells = 0;
    let relics = 0;
    let manaTotal = 0;
    let count = 0;

    for (const id of deck.card_ids) {
      const card = this.catalog.get(id);
      if (!card) continue;
      if (card.type === 'Creature') creatures += 1;
      else if (card.type === 'Spell') spells += 1;
      else if (card.type === 'Relic') relics += 1;
      manaTotal += card.mana_cost;
      count += 1;
    }

    return {
      creatures,
      spells,
      relics,
      avgMana: count > 0 ? (manaTotal / count).toFixed(1) : '0.0',
    };
  }

  private renderManaCurve(deck: StarterDeckDefinition): string {
    const buckets = [0, 0, 0, 0, 0, 0]; // 1, 2, 3, 4, 5, 6+
    for (const id of deck.card_ids) {
      const card = this.catalog.get(id);
      if (!card) continue;
      const idx = Math.max(0, Math.min(5, card.mana_cost - 1));
      buckets[idx] += 1;
    }
    const maxCount = Math.max(1, ...buckets);
    return `
      <div class="mana-curve" aria-label="Mana Curve">
        ${buckets
          .map((count, i) => {
            const pct = Math.round((count / maxCount) * 100);
            const label = i === 5 ? '6+' : String(i + 1);
            return `
              <div class="curve-col" title="${count} cards at ${label} MP">
                <span class="curve-count">${count > 0 ? count : ''}</span>
                <div class="curve-bar-wrap">
                  <div class="curve-bar" style="height: ${Math.max(count > 0 ? 18 : 4, pct)}%"></div>
                </div>
                <span class="curve-label">${label} MP</span>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  private renderDeckPreviewStrip(deck: StarterDeckDefinition): string {
    const seen = new Set<string>();
    const featured: CardDefinition[] = [];
    for (const id of deck.card_ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const card = this.catalog.get(id);
      if (card) featured.push(card);
      if (featured.length >= 4) break;
    }
    return `
      <div class="deck-art-strip" aria-hidden="true">
        ${featured
          .map(
            (card) => {
              const raw = assetUrl(card.art_asset);
              const crunchOn = isPixelCrunchEnabled();
              const src = crunchOn ? getCachedCrunchUrl(raw, 64, 6) ?? raw : raw;
              return `
              <div class="deck-art-mini" title="${escapeHtml(card.name)}">
                <img
                  class="${crunchOn ? 'is-pixel-crunched' : ''}"
                  data-crunch-src="${escapeHtml(raw)}"
                  src="${escapeHtml(src)}"
                  alt=""
                  loading="lazy"
                />
              </div>
            `;
            }
          )
          .join('')}
      </div>
    `;
  }

  private renderMagePulldown(
    who: 'p1' | 'p2',
    selectedDeckId: string,
    opponentDeckId: string | null,
    allowRandom: boolean
  ): string {
    const isOpen = this.openDropdown === who;
    const isRandom = allowRandom && selectedDeckId === 'random';
    const selectedDeck = isRandom ? null : this.getDeckById(selectedDeckId);
    const selectAction = who === 'p1' ? 'select-p1-deck' : 'select-p2-deck';

    const triggerColorClass = selectedDeck
      ? `pulldown-color-${selectedDeck.faction}`
      : 'pulldown-color-random';

    const triggerLabel = selectedDeck
      ? `${escapeHtml(selectedDeck.mage_name)} <span class="mage-pulldown-deck">· ${escapeHtml(selectedDeck.name.split(':')[0].trim())}</span>`
      : 'Mystery Rival';

    const triggerPill = selectedDeck
      ? `<span class="deck-color-pill color-${selectedDeck.faction}">${FACTION_COLOR_LABEL[selectedDeck.faction]}</span>`
      : `<span class="deck-color-pill color-random">🎲 RANDOM</span>`;

    return `
      <div class="mage-pulldown ${isOpen ? 'is-open' : ''}">
        <span class="mage-pulldown-label">Choose Mage &amp; Magic Color</span>
        <button
          type="button"
          class="mage-pulldown-trigger ${triggerColorClass}"
          data-setup-action="toggle-pulldown"
          data-player="${who}"
          aria-haspopup="listbox"
          aria-expanded="${isOpen ? 'true' : 'false'}"
        >
          <span class="mage-pulldown-current">
            <span class="mage-pulldown-name">${triggerLabel}</span>
            ${triggerPill}
          </span>
          <span class="mage-pulldown-caret" aria-hidden="true">${isOpen ? '▲' : '▼'}</span>
        </button>

        ${
          isOpen
            ? `
              <div class="mage-pulldown-menu" role="listbox" aria-label="${who === 'p1' ? 'Player 1' : 'Player 2'} Mage Roster">
                ${
                  allowRandom
                    ? `
                      <button
                        type="button"
                        role="option"
                        aria-selected="${isRandom ? 'true' : 'false'}"
                        class="mage-pulldown-option option-color-random ${isRandom ? 'is-active' : ''}"
                        data-setup-action="${selectAction}"
                        data-deck-id="random"
                      >
                        <span class="mage-option-main">
                          <span class="mage-option-check">${isRandom ? '✦' : ''}</span>
                          <span class="mage-option-name">Mystery Rival</span>
                        </span>
                        <span class="deck-color-pill color-random">🎲 RANDOM</span>
                      </button>
                    `
                    : ''
                }
                ${this.decks
                  .map((deck) => {
                    const active = !isRandom && selectedDeckId === deck.id;
                    const h2h = this.getHeadToHeadRate(deck, opponentDeckId);
                    const h2hBadge =
                      h2h === null
                        ? ''
                        : deck.id === opponentDeckId
                          ? `<span class="option-matchup-pill tier-even" title="Mirror matchup">⚔ 50%</span>`
                          : h2h >= 58
                            ? `<span class="option-matchup-pill tier-strong" title="Strong vs opponent (${h2h}%)">▲ ${h2h}%</span>`
                            : h2h <= 42
                              ? `<span class="option-matchup-pill tier-weak" title="Weak vs opponent (${h2h}%)">▼ ${h2h}%</span>`
                              : `<span class="option-matchup-pill tier-even" title="Even vs opponent (${h2h}%)">≈ ${h2h}%</span>`;
                    return `
                      <button
                        type="button"
                        role="option"
                        aria-selected="${active ? 'true' : 'false'}"
                        class="mage-pulldown-option option-color-${deck.faction} ${active ? 'is-active' : ''}"
                        data-setup-action="${selectAction}"
                        data-deck-id="${escapeHtml(deck.id)}"
                      >
                        <span class="mage-option-main">
                          <span class="mage-option-check">${active ? '✦' : ''}</span>
                          <span class="mage-option-text">
                            <span class="mage-option-name">${escapeHtml(deck.mage_name)}</span>
                            <span class="mage-option-deck">${escapeHtml(deck.name)}</span>
                          </span>
                        </span>
                        <span class="mage-option-pills">
                          ${h2hBadge}
                          <span class="deck-color-pill color-${deck.faction}">${FACTION_COLOR_LABEL[deck.faction]}</span>
                        </span>
                      </button>
                    `;
                  })
                  .join('')}
              </div>
            `
            : ''
        }
      </div>
    `;
  }

  private renderAnimatedSquadStrip(deck: StarterDeckDefinition): string {
    const seen = new Set<string>();
    const animated: CardDefinition[] = [];
    for (const id of deck.card_ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const card = this.catalog.get(id);
      if (card?.animated_sprite) {
        animated.push(card);
      }
    }
    if (animated.length === 0) return '';
    return `
      <div class="showcase-subhead">★ Live Metal Slug Sprites (Tap to Attack!)</div>
      <div class="lobby-sprite-squad">
        ${animated
          .map(
            (card) => `
              <button
                type="button"
                class="lobby-sprite-btn"
                data-setup-action="poke-lobby-sprite"
                title="Tap to preview ${escapeHtml(card.name)} attack!"
              >
                <div
                  class="unit-pixel-sprite lobby-live-sprite"
                  data-sprite-state="idle"
                  style="background-image: url('${escapeHtml(assetUrl(card.animated_sprite!.sheet_asset))}');"
                  role="img"
                  aria-label="${escapeHtml(card.name)}"
                ></div>
                <span class="lobby-sprite-name">${escapeHtml(card.name.split(' ').slice(-1)[0])}</span>
              </button>
            `
          )
          .join('')}
      </div>
    `;
  }

  private renderSelectedMageShowcase(
    who: 'p1' | 'p2',
    selectedDeckId: string,
    opponentDeckId: string | null,
    allowRandom: boolean
  ): string {
    const lockClass = this.justLockedSide === who ? 'is-just-locked' : '';
    if (allowRandom && selectedDeckId === 'random') {
      return `
        <div class="mage-showcase deck-option-card random-deck-card is-selected ${lockClass}">
          <div class="mage-showcase-banner">
            <div class="random-emblem" aria-hidden="true">🎲</div>
            <div class="deck-option-meta">
              <div class="deck-option-badges">
                <span class="deck-color-pill color-random">🎲 MYSTERY COLOR</span>
                <span class="deck-count-pill">24 CARDS</span>
              </div>
              <div class="deck-option-title">Random Rival Deck</div>
              <div class="deck-option-mage">Mage: Drawn from all ${this.decks.length} Mages</div>
            </div>
          </div>
          <p class="deck-option-tagline">
            Surprise duel! When you enter the Colosseum, a random mono-color Mage and their full 24-card deck will step forward to challenge you.
          </p>
        </div>
      `;
    }

    const deck = this.getDeckById(selectedDeckId);
    const stats = this.getDeckBreakdown(deck);

    return `
      <div class="mage-showcase deck-option-card deck-color-${deck.faction} is-selected ${lockClass}">
        <div class="mage-showcase-banner">
          <div class="lobby-portrait-stage">
            <img
              class="mage-showcase-portrait lobby-portrait-live ${isPixelCrunchEnabled() ? 'is-pixel-crunched' : ''}"
              data-crunch-src="${escapeHtml(assetUrl(deck.avatar_asset))}"
              src="${escapeHtml(
                isPixelCrunchEnabled()
                  ? getCachedCrunchUrl(assetUrl(deck.avatar_asset), 64, 6) ??
                      assetUrl(deck.avatar_asset)
                  : assetUrl(deck.avatar_asset)
              )}"
              alt="${escapeHtml(deck.mage_name)}"
            />
            <span class="lobby-portrait-slash" aria-hidden="true"></span>
          </div>
          <div class="deck-option-meta">
            <div class="deck-option-badges">
              <span class="deck-color-pill color-${deck.faction}">${FACTION_FULL_LABEL[deck.faction]}</span>
              ${deck.badge ? `<span class="deck-badge">${escapeHtml(deck.badge)}</span>` : ''}
              <span class="deck-count-pill">${deck.card_ids.length} CARDS</span>
            </div>
            <div class="deck-option-title">${escapeHtml(deck.mage_name)}</div>
            <div class="deck-option-mage">Deck: ${escapeHtml(deck.name)}</div>
          </div>
        </div>

        ${deck.tagline ? `<p class="deck-option-tagline">${escapeHtml(deck.tagline)}</p>` : ''}

        ${this.renderAnimatedSquadStrip(deck)}

        <div class="mage-showcase-stats">
          <span class="showcase-stat-pill">⚔ ${stats.creatures} Units</span>
          <span class="showcase-stat-pill">✦ ${stats.spells} Spells</span>
          <span class="showcase-stat-pill">★ ${stats.relics} Relics</span>
          <span class="showcase-stat-pill">💧 Avg ${stats.avgMana} MP</span>
        </div>

        ${
          deck.matchups
            ? `
              <div class="showcase-subhead">Matchup Scout (Simulated Win Rates)</div>
              ${this.renderMatchupScout(deck, opponentDeckId)}
            `
            : ''
        }

        <div class="showcase-subhead">Signature Cards</div>
        ${this.renderDeckPreviewStrip(deck)}

        <div class="showcase-subhead">Mana Curve</div>
        ${this.renderManaCurve(deck)}

        <div class="deck-option-footer">
          <span class="deck-selected-tag">✦ DECK READY FOR BATTLE</span>
          <button
            type="button"
            class="px-btn deck-inspect-btn"
            data-setup-action="inspect-deck"
            data-deck-id="${escapeHtml(deck.id)}"
          >
            📜 Inspect All ${deck.card_ids.length} Cards
          </button>
        </div>
      </div>
    `;
  }

  private renderInspectModal(): string {
    if (!this.inspectingDeckId) return '';
    const deck = this.getDeckById(this.inspectingDeckId);
    const grouped = new Map<string, { card: CardDefinition; qty: number }>();
    for (const id of deck.card_ids) {
      const card = this.catalog.get(id);
      if (!card) continue;
      const existing = grouped.get(id);
      if (existing) {
        existing.qty += 1;
      } else {
        grouped.set(id, { card, qty: 1 });
      }
    }

    const entries = [...grouped.values()].sort(
      (a, b) => a.card.mana_cost - b.card.mana_cost || a.card.name.localeCompare(b.card.name)
    );

    return `
      <div class="overlay-backdrop" role="dialog" aria-modal="true">
        <div class="px-panel overlay-card inspect-modal">
          <div class="inspect-header">
            <div>
              <div class="overlay-title">${escapeHtml(deck.mage_name)}</div>
              <p class="mage-sub">
                Deck: ${escapeHtml(deck.name)} · ${FACTION_FULL_LABEL[deck.faction]} · ${deck.card_ids.length} Cards
              </p>
            </div>
            <button type="button" class="px-btn" data-setup-action="close-inspect">✕ Close</button>
          </div>
          ${this.renderMatchupScout(deck, null)}
          <div class="inspect-card-list">
            ${entries
              .map(
                ({ card, qty }) => `
                  <div class="inspect-card-row faction-${card.faction}">
                    <img
                      class="inspect-card-thumb ${isPixelCrunchEnabled() ? 'is-pixel-crunched' : ''}"
                      data-crunch-src="${escapeHtml(assetUrl(card.art_asset))}"
                      src="${escapeHtml(
                        isPixelCrunchEnabled()
                          ? getCachedCrunchUrl(assetUrl(card.art_asset), 64, 6) ??
                              assetUrl(card.art_asset)
                          : assetUrl(card.art_asset)
                      )}"
                      alt="${escapeHtml(card.name)}"
                    />
                    <div class="inspect-card-info">
                      <div class="inspect-card-head">
                        <span class="card-cost-pill">${card.mana_cost}</span>
                        <strong>${escapeHtml(card.name)}</strong>
                        <span class="inspect-qty">×${qty}</span>
                      </div>
                      <div class="card-type-line">
                        ${card.faction} · ${card.type}${
                          card.type === 'Creature'
                            ? ` · ⚔${card.attack ?? 0} / ♥${card.health ?? 0}`
                            : ''
                        }${
                          card.keywords.length > 0
                            ? ` · ${card.keywords.join(', ')}`
                            : ''
                        }
                      </div>
                      <div class="inspect-flavor">${escapeHtml(card.flavor_text)}</div>
                    </div>
                  </div>
                `
              )
              .join('')}
          </div>
        </div>
      </div>
    `;
  }

  private render(): void {
    const isAi = this.config.mode === 'vs_ai';
    const p1Deck = this.getDeckById(this.config.p1DeckId);

    this.root.innerHTML = `
      <div class="setup-shell setup-glow-${p1Deck.faction}">
        <header class="px-panel setup-hero">
          <div class="setup-hero-badge">✦ SINGLE-COLOR DECKS · ${this.decks.length} MAGES AVAILABLE ✦</div>
          <h1 class="setup-hero-title">CARD-BATTLER</h1>
          <p class="setup-hero-sub">
            Open each Mage pulldown to choose a duelist by name and magic color—their full portrait, signature cards, and 24-card deck unfold below!
          </p>

          <div class="mode-bar">
            <div class="mode-group">
              <button
                type="button"
                class="px-btn ${isAi ? 'px-btn-confirm' : ''}"
                data-setup-action="set-mode"
                data-mode="vs_ai"
              >
                🤖 VS AI Opponent
              </button>
              <button
                type="button"
                class="px-btn ${!isAi ? 'px-btn-confirm' : ''}"
                data-setup-action="set-mode"
                data-mode="local_1v1"
              >
                👥 Local 1v1 Pass &amp; Play
              </button>
            </div>

            ${
              isAi
                ? `
                  <div class="difficulty-group" aria-label="AI Difficulty">
                    <span class="difficulty-label">AI Skill:</span>
                    ${(['chill', 'tactical', 'ruthless'] as AiDifficulty[])
                      .map(
                        (diff) => `
                          <button
                            type="button"
                            class="px-btn diff-btn ${
                              this.config.aiDifficulty === diff ? 'px-btn-end' : ''
                            }"
                            data-setup-action="set-difficulty"
                            data-difficulty="${diff}"
                          >
                            ${diff === 'chill' ? 'Chill' : diff === 'tactical' ? 'Tactical' : 'Ruthless'}
                          </button>
                        `
                      )
                      .join('')}
                  </div>
                `
                : ''
            }
            <div class="mode-group">
              <button
                type="button"
                class="px-btn px-btn-end"
                data-setup-action="open-sprite-lab"
              >
                🔥 Metal Slug Sprite Lab
              </button>
              <button
                type="button"
                class="px-btn ${isPixelCrunchEnabled() ? 'px-btn-confirm' : ''}"
                data-setup-action="toggle-pixel-crunch"
              >
                🎨 PIXEL: ${isPixelCrunchEnabled() ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                class="px-btn ${isCrtEnabled() ? 'px-btn-confirm' : ''}"
                data-setup-action="toggle-crt"
              >
                📺 CRT: ${isCrtEnabled() ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>
        </header>

        <div class="setup-grid">
          <section class="px-panel setup-column ${this.openDropdown === 'p1' ? 'has-open-pulldown' : ''}">
            <div class="setup-col-head">
              <h2>⚔ Player 1 (You)</h2>
              <label class="name-field">
                <span>Custom Display Name</span>
                <input
                  type="text"
                  maxlength="28"
                  data-field="p1-name"
                  value="${escapeHtml(this.config.p1Name)}"
                  placeholder="Enter your Mage name..."
                />
              </label>
            </div>
            ${this.renderMagePulldown('p1', this.config.p1DeckId, this.config.p2DeckId, false)}
            ${this.renderSelectedMageShowcase('p1', this.config.p1DeckId, this.config.p2DeckId, false)}
          </section>

          <section class="px-panel setup-column ${this.openDropdown === 'p2' ? 'has-open-pulldown' : ''}">
            <div class="setup-col-head">
              <h2>${isAi ? '🤖 AI Rival (Player 2)' : '🛡 Challenger (Player 2)'}</h2>
              <label class="name-field">
                <span>${isAi ? 'Rival Display Name' : 'Player 2 Display Name'}</span>
                <input
                  type="text"
                  maxlength="28"
                  data-field="p2-name"
                  value="${escapeHtml(this.config.p2Name)}"
                  placeholder="Enter opponent name..."
                />
              </label>
            </div>
            ${this.renderMagePulldown('p2', this.config.p2DeckId, this.config.p1DeckId, true)}
            ${this.renderSelectedMageShowcase('p2', this.config.p2DeckId, this.config.p1DeckId, true)}
          </section>
        </div>

        ${this.renderHeadToHeadBanner()}

        <footer class="setup-launch-bar">
          <button type="button" class="px-btn px-btn-end setup-launch-btn" data-setup-action="start-match">
            ⚔ ENTER THE COLOSSEUM ⚔
          </button>
        </footer>
      </div>

      ${this.renderInspectModal()}
    `;

    hydratePixelCrunchedImages(this.root);
  }
}
