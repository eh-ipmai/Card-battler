import { AiDifficulty } from '../engine/AiOpponent';
import { getCardCatalog, getCardsDataset } from '../engine/cardLoader';
import {
  CardDefinition,
  Faction,
  StarterDeckDefinition,
} from '../engine/types';

const FACTION_COLOR_LABEL: Record<Faction, string> = {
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
    return {
      mode: parsed.mode === 'local_1v1' ? 'local_1v1' : 'vs_ai',
      aiDifficulty:
        parsed.aiDifficulty === 'chill' ||
        parsed.aiDifficulty === 'tactical' ||
        parsed.aiDifficulty === 'ruthless'
          ? parsed.aiDifficulty
          : 'tactical',
      p1Name:
        typeof parsed.p1Name === 'string' && parsed.p1Name.trim().length > 0
          ? parsed.p1Name.trim().slice(0, 28)
          : fallback.p1Name,
      p1DeckId:
        typeof parsed.p1DeckId === 'string' && validIds.has(parsed.p1DeckId)
          ? parsed.p1DeckId
          : fallback.p1DeckId,
      p2Name:
        typeof parsed.p2Name === 'string' && parsed.p2Name.trim().length > 0
          ? parsed.p2Name.trim().slice(0, 28)
          : fallback.p2Name,
      p2DeckId:
        parsed.p2DeckId === 'random' ||
        (typeof parsed.p2DeckId === 'string' && validIds.has(parsed.p2DeckId))
          ? parsed.p2DeckId
          : fallback.p2DeckId,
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
  private inspectingDeckId: string | null = null;
  private onStartMatch: (config: MatchSetupConfig) => void;

  private boundClick: (e: Event) => void;
  private boundInput: (e: Event) => void;
  private boundKeyDown: (e: KeyboardEvent) => void;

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
    this.boundKeyDown = (e) => {
      if (e.key === 'Escape' && this.inspectingDeckId !== null) {
        this.inspectingDeckId = null;
        this.render();
      }
    };

    this.root.addEventListener('click', this.boundClick);
    this.root.addEventListener('input', this.boundInput);
    window.addEventListener('keydown', this.boundKeyDown);

    this.render();
  }

  destroy(): void {
    this.root.removeEventListener('click', this.boundClick);
    this.root.removeEventListener('input', this.boundInput);
    window.removeEventListener('keydown', this.boundKeyDown);
  }

  private getDeckById(id: string): StarterDeckDefinition {
    return this.decks.find((d) => d.id === id) ?? this.decks[0];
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
          this.render();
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
          this.render();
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
                <div class="curve-bar-wrap">
                  <div class="curve-bar" style="height: ${Math.max(count > 0 ? 18 : 4, pct)}%"></div>
                </div>
                <span class="curve-label">${label}</span>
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
            (card) => `
              <div class="deck-art-mini" title="${escapeHtml(card.name)}">
                <img src="${escapeHtml(assetUrl(card.art_asset))}" alt="" loading="lazy" />
              </div>
            `
          )
          .join('')}
      </div>
    `;
  }

  private renderDeckOption(
    deck: StarterDeckDefinition,
    selected: boolean,
    action: 'select-p1-deck' | 'select-p2-deck'
  ): string {
    return `
      <div class="deck-option-card deck-color-${deck.faction} ${selected ? 'is-selected' : ''}">
        <button
          class="deck-option-select"
          data-setup-action="${action}"
          data-deck-id="${escapeHtml(deck.id)}"
          aria-pressed="${selected ? 'true' : 'false'}"
        >
          <div class="deck-option-top">
            <img
              class="deck-avatar-thumb"
              src="${escapeHtml(assetUrl(deck.avatar_asset))}"
              alt="${escapeHtml(deck.mage_name)}"
            />
            <div class="deck-option-meta">
              <div class="deck-option-badges">
                <span class="deck-color-pill color-${deck.faction}">${FACTION_COLOR_LABEL[deck.faction]}</span>
                ${deck.badge ? `<span class="deck-badge">${escapeHtml(deck.badge)}</span>` : ''}
                <span class="deck-count-pill">${deck.card_ids.length} CARDS</span>
              </div>
              <div class="deck-option-title">${escapeHtml(deck.name)}</div>
              <div class="deck-option-mage">Mage: ${escapeHtml(deck.mage_name)}</div>
            </div>
          </div>
          ${deck.tagline ? `<p class="deck-option-tagline">${escapeHtml(deck.tagline)}</p>` : ''}
          ${this.renderDeckPreviewStrip(deck)}
          ${this.renderManaCurve(deck)}
        </button>
        <div class="deck-option-footer">
          <span class="deck-selected-tag">${selected ? '✦ SELECTED' : 'TAP TO CHOOSE'}</span>
          <button
            class="px-btn deck-inspect-btn"
            data-setup-action="inspect-deck"
            data-deck-id="${escapeHtml(deck.id)}"
          >
            Inspect Cards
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
              <div class="overlay-title">${escapeHtml(deck.name)}</div>
              <p class="mage-sub">
                ${FACTION_COLOR_LABEL[deck.faction]} · ${deck.card_ids.length} Cards · Default Mage: ${escapeHtml(deck.mage_name)}
              </p>
            </div>
            <button class="px-btn" data-setup-action="close-inspect">✕ Close</button>
          </div>
          <div class="inspect-card-list">
            ${entries
              .map(
                ({ card, qty }) => `
                  <div class="inspect-card-row faction-${card.faction}">
                    <img
                      class="inspect-card-thumb"
                      src="${escapeHtml(assetUrl(card.art_asset))}"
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

    this.root.innerHTML = `
      <div class="setup-shell">
        <header class="px-panel setup-hero">
          <div class="setup-hero-badge">✦ SINGLE-COLOR DECKS · 1 FACTION PER DECK ✦</div>
          <h1 class="setup-hero-title">CARD-BATTLER</h1>
          <p class="setup-hero-sub">
            Every deck is strictly mono-color (Light, Ninja, Tech, Fire, Water, Nature, or Shadow) for crisp faction identity. Pick your Mage name, choose a 24-card deck, and duel the AI or a friend!
          </p>

          <div class="mode-bar">
            <div class="mode-group">
              <button
                class="px-btn ${isAi ? 'px-btn-confirm' : ''}"
                data-setup-action="set-mode"
                data-mode="vs_ai"
              >
                🤖 VS AI Opponent
              </button>
              <button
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
          </div>
        </header>

        <div class="setup-grid">
          <section class="px-panel setup-column">
            <div class="setup-col-head">
              <h2>⚔ Player 1 (You)</h2>
              <label class="name-field">
                <span>Mage Name</span>
                <input
                  type="text"
                  maxlength="28"
                  data-field="p1-name"
                  value="${escapeHtml(this.config.p1Name)}"
                  placeholder="Enter your Mage name..."
                />
              </label>
            </div>
            <div class="deck-list">
              ${this.decks
                .map((d) =>
                  this.renderDeckOption(
                    d,
                    this.config.p1DeckId === d.id,
                    'select-p1-deck'
                  )
                )
                .join('')}
            </div>
          </section>

          <section class="px-panel setup-column">
            <div class="setup-col-head">
              <h2>${isAi ? '🤖 AI Rival (Player 2)' : '🛡 Challenger (Player 2)'}</h2>
              <label class="name-field">
                <span>${isAi ? 'Rival Name' : 'Player 2 Name'}</span>
                <input
                  type="text"
                  maxlength="28"
                  data-field="p2-name"
                  value="${escapeHtml(this.config.p2Name)}"
                  placeholder="Enter opponent name..."
                />
              </label>
            </div>
            <div class="deck-list">
              <div class="deck-option-card random-deck-card ${
                this.config.p2DeckId === 'random' ? 'is-selected' : ''
              }">
                <button
                  class="deck-option-select"
                  data-setup-action="select-p2-deck"
                  data-deck-id="random"
                  aria-pressed="${this.config.p2DeckId === 'random' ? 'true' : 'false'}"
                >
                  <div class="deck-option-title">🎲 Random Rival Deck</div>
                  <p class="deck-option-tagline">
                    Surprise me! Pick any of the 24-card decks at random when the duel begins.
                  </p>
                </button>
              </div>
              ${this.decks
                .map((d) =>
                  this.renderDeckOption(
                    d,
                    this.config.p2DeckId === d.id,
                    'select-p2-deck'
                  )
                )
                .join('')}
            </div>
          </section>
        </div>

        <footer class="setup-launch-bar">
          <button class="px-btn px-btn-end setup-launch-btn" data-setup-action="start-match">
            ⚔ ENTER THE COLOSSEUM ⚔
          </button>
        </footer>
      </div>

      ${this.renderInspectModal()}
    `;
  }
}
