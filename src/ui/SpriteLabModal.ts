import { getCardCatalog } from '../engine/cardLoader';
import { CardDefinition } from '../engine/types';
import {
  crunchImageToPixelDataUrl,
  isCrtEnabled,
  setCrtEnabled,
} from './pixelCrunch';
import { RetroAudio } from './RetroAudio';
import { VfxLayer } from './VfxLayer';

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

type ArtCrunchMode = 'crunch64' | 'crunch48' | 'original';
type BoardVisualMode = 'sprite' | 'crest';
type SpriteRowState = 'idle' | 'attack' | 'hurt';

/**
 * Interactive 3-Phase Vertical-Slice Test Lab for all cards with high-craft
 * 80x80 Neo Geo / Metal Slug 12-frame animated spritesheets.
 */
export class SpriteLabModal {
  private overlay: HTMLDivElement;
  private animatedCards: CardDefinition[];
  private card: CardDefinition;
  private vfx: VfxLayer;
  private audio: RetroAudio;
  private onClose: () => void;

  private artMode: ArtCrunchMode = 'crunch64';
  private boardMode: BoardVisualMode = 'sprite';
  private spriteState: SpriteRowState = 'idle';
  private currentArtUrl: string;
  private isExploded = false;
  private activeTimers = new Set<number>();

  private boundClick: (e: Event) => void;
  private boundKeyDown: (e: KeyboardEvent) => void;

  constructor(onClose: () => void) {
    const catalog = getCardCatalog();
    const allAnimated = Array.from(catalog.values()).filter((c) =>
      Boolean(c.animated_sprite)
    );
    // Prioritize Red-Cap Plumber sprites first, then Ember Imp
    allAnimated.sort((a, b) => {
      const aMb = a.id.startsWith('mb_') ? 0 : 1;
      const bMb = b.id.startsWith('mb_') ? 0 : 1;
      if (aMb !== bMb) return aMb - bMb;
      return a.id.localeCompare(b.id);
    });
    this.animatedCards =
      allAnimated.length > 0 ? allAnimated : [Array.from(catalog.values())[0]];
    this.card = this.animatedCards[0];
    this.currentArtUrl = assetUrl(this.card.art_asset);
    this.onClose = onClose;

    this.audio = new RetroAudio();
    this.vfx = new VfxLayer(document.body);

    this.overlay = document.createElement('div');
    this.overlay.className = 'overlay-backdrop sprite-lab-backdrop';
    this.overlay.setAttribute('role', 'dialog');
    this.overlay.setAttribute('aria-modal', 'true');
    this.overlay.setAttribute('aria-label', 'Metal Slug 3-Phase Sprite Lab');
    document.body.appendChild(this.overlay);

    this.boundClick = (e) => this.handleClick(e);
    this.boundKeyDown = (e) => {
      if (e.key === 'Escape') {
        this.destroy();
      }
    };
    this.overlay.addEventListener('click', this.boundClick);
    window.addEventListener('keydown', this.boundKeyDown);

    this.render();
    void this.refreshCardArt();
  }

  destroy(): void {
    for (const id of this.activeTimers) {
      window.clearTimeout(id);
    }
    this.activeTimers.clear();
    this.overlay.removeEventListener('click', this.boundClick);
    window.removeEventListener('keydown', this.boundKeyDown);
    this.overlay.remove();
    this.vfx.destroy();
    this.audio.destroy();
    this.onClose();
  }

  private schedule(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.activeTimers.delete(id);
      fn();
    }, ms);
    this.activeTimers.add(id);
  }

  private async refreshCardArt(): Promise<void> {
    const orig = assetUrl(this.card.art_asset);
    if (this.artMode === 'original') {
      this.currentArtUrl = orig;
    } else {
      const grid = this.artMode === 'crunch48' ? 48 : 64;
      const levels = this.artMode === 'crunch48' ? 5 : 6;
      this.currentArtUrl = await crunchImageToPixelDataUrl(orig, grid, levels);
    }
    const imgs = this.overlay.querySelectorAll<HTMLImageElement>('[data-lab-art]');
    imgs.forEach((img) => {
      img.src = this.currentArtUrl;
      img.classList.toggle('is-pixel-crunched', this.artMode !== 'original');
    });
  }

  private setLiveSpriteState(next: SpriteRowState, resetAfterMs?: number): void {
    this.spriteState = next;
    const sprite = this.overlay.querySelector<HTMLElement>('[data-lab-sprite]');
    if (sprite) {
      sprite.dataset.spriteState = next;
      sprite.style.animation = 'none';
      void sprite.offsetWidth;
      sprite.style.animation = '';
    }
    this.updateRowIndicator();

    if (resetAfterMs) {
      this.schedule(() => {
        if (!this.isExploded) {
          this.setLiveSpriteState('idle');
        }
      }, resetAfterMs);
    }
  }

  private updateRowIndicator(): void {
    const chips = this.overlay.querySelectorAll<HTMLElement>('[data-sheet-row]');
    chips.forEach((chip) => {
      chip.classList.toggle('is-active', chip.dataset.sheetRow === this.spriteState);
    });
  }

  private handleClick(event: Event): void {
    const target = event.target as HTMLElement | null;
    if (target === this.overlay) {
      this.destroy();
      return;
    }
    const btn = target?.closest<HTMLElement>('[data-lab-action]');
    if (!btn) return;
    const action = btn.dataset.labAction;

    switch (action) {
      case 'close':
        this.audio.playSelect();
        this.destroy();
        return;

      case 'select-card': {
        const cardId = btn.dataset.cardId;
        const found = this.animatedCards.find((c) => c.id === cardId);
        if (found) {
          this.audio.playSelect();
          this.card = found;
          this.currentArtUrl = assetUrl(found.art_asset);
          this.isExploded = false;
          this.spriteState = 'idle';
          this.render();
          void this.refreshCardArt();
        }
        return;
      }

      case 'toggle-crt':
        this.audio.playSelect();
        setCrtEnabled(!isCrtEnabled());
        this.render();
        void this.refreshCardArt();
        return;

      case 'set-art-mode': {
        this.audio.playSelect();
        const mode = btn.dataset.mode as ArtCrunchMode;
        if (mode === 'crunch64' || mode === 'crunch48' || mode === 'original') {
          this.artMode = mode;
          this.render();
          void this.refreshCardArt();
        }
        return;
      }

      case 'set-board-mode': {
        this.audio.playSelect();
        const mode = btn.dataset.mode as BoardVisualMode;
        if (mode === 'sprite' || mode === 'crest') {
          this.boardMode = mode;
          this.isExploded = false;
          this.spriteState = 'idle';
          this.render();
          void this.refreshCardArt();
        }
        return;
      }

      case 'anim-idle':
        this.audio.playSelect();
        this.isExploded = false;
        this.render();
        void this.refreshCardArt();
        this.setLiveSpriteState('idle');
        return;

      case 'anim-attack': {
        const slotEl = this.overlay.querySelector('[data-lab-slot]');
        const dummyEl = this.overlay.querySelector('[data-lab-dummy]');
        if (!slotEl || !dummyEl) return;
        this.isExploded = false;
        this.audio.playAttack(this.card.keywords.includes('Ranged'));
        this.setLiveSpriteState('attack', 440);
        this.vfx.spawnAttackEffect(
          slotEl,
          dummyEl,
          this.card.keywords.includes('Ranged'),
          this.card.faction,
          this.card.animation_cue
        );
        this.schedule(() => {
          this.audio.playDamage(false);
          this.vfx.spawnDamagePopup(dummyEl, this.card.attack ?? 3, false, false);
        }, 120);
        return;
      }

      case 'anim-hurt': {
        const slotEl = this.overlay.querySelector('[data-lab-slot]');
        if (!slotEl) return;
        this.isExploded = false;
        this.audio.playDamage(false);
        this.setLiveSpriteState('hurt', 440);
        this.vfx.spawnDamagePopup(slotEl, 2, false, false);
        return;
      }

      case 'anim-summon': {
        const slotEl = this.overlay.querySelector('[data-lab-slot]');
        if (!slotEl) return;
        this.isExploded = false;
        this.render();
        void this.refreshCardArt();
        const freshSlot = this.overlay.querySelector('[data-lab-slot]');
        this.audio.playSummon();
        this.vfx.spawnSummonBurst(freshSlot, this.card.faction, this.card.animation_cue);
        return;
      }

      case 'anim-ko': {
        const slotEl = this.overlay.querySelector('[data-lab-slot]');
        if (!slotEl || this.isExploded) return;
        const unitVisual =
          slotEl.querySelector('.unit-pixel-sprite, .unit-standee-crest') ?? slotEl;
        const rect = unitVisual.getBoundingClientRect();
        this.audio.playDestroy();
        this.isExploded = true;
        this.vfx.spawnDamagePopup(slotEl, Math.max(3, this.card.health ?? 3), true, false);
        this.vfx.spawnDefeatGhost(rect, this.currentArtUrl, this.card.faction);
        this.render();
        void this.refreshCardArt();
        this.schedule(() => {
          this.isExploded = false;
          this.spriteState = 'idle';
          this.render();
          void this.refreshCardArt();
          const freshSlot = this.overlay.querySelector('[data-lab-slot]');
          if (freshSlot) {
            this.vfx.spawnSummonBurst(freshSlot, this.card.faction, this.card.animation_cue);
          }
        }, 950);
        return;
      }
    }
  }

  private renderKeywords(): string {
    if (this.card.keywords.length === 0) return '';
    const icons: Record<string, string> = {
      Guard: '🛡',
      Haste: '⚡',
      Ranged: '🎯',
      Pierce: '🔱',
    };
    return `<div class="keyword-row">${this.card.keywords
      .map((kw) => `<span class="kw-tag ${kw}">${icons[kw] ?? ''} ${escapeHtml(kw)}</span>`)
      .join('')}</div>`;
  }

  private render(): void {
    const crtOn = isCrtEnabled();
    const sheetUrl = assetUrl(
      this.card.animated_sprite?.sheet_asset ?? 'assets/sprites/fire_001_metalslug.png'
    );
    const crunchedClass = this.artMode !== 'original' ? 'is-pixel-crunched' : '';
    const deckHint = this.card.id.startsWith('mb_')
      ? 'Pick <strong>Marv, Red-Cap Plumber</strong> (<em>Super Plumber Bros</em>)'
      : 'Pick <strong>Pyro Mage</strong> (<em>Inferno Vanguard</em>)';

    this.overlay.innerHTML = `
      <div class="px-panel overlay-card sprite-lab-modal">
        <div class="sprite-lab-header">
          <div>
            <div class="sprite-lab-tag">★ PHASE 1 + 2 + 3 METAL SLUG SHOWCASE ★</div>
            <div class="overlay-title">${escapeHtml(this.card.name.toUpperCase())}</div>
          </div>
          <div class="sprite-lab-top-actions">
            <button class="px-btn ${crtOn ? 'px-btn-confirm' : ''}" data-lab-action="toggle-crt">
              📺 CRT: ${crtOn ? 'ON' : 'OFF'}
            </button>
            <button class="px-btn px-btn-combat" data-lab-action="close">✕ CLOSE</button>
          </div>
        </div>

        <div class="sprite-lab-toggle-row" aria-label="Choose Animated Metal Slug Sprite">
          ${this.animatedCards
            .map(
              (c) => `
                <button
                  class="px-btn ${c.id === this.card.id ? 'px-btn-end' : ''}"
                  data-lab-action="select-card"
                  data-card-id="${escapeHtml(c.id)}"
                >
                  ${c.id === this.card.id ? '★ ' : ''}${escapeHtml(c.name)}
                </button>
              `
            )
            .join('')}
        </div>

        <div class="sprite-lab-grid">
          <!-- LEFT: PHASE 2 HAND CARD PIXEL-CRUNCH COMPARISON -->
          <div class="sprite-lab-panel">
            <div class="sprite-lab-section-title">PHASE 2 · CARD ART CRUNCH</div>
            <div class="sprite-lab-card-wrap">
              <div class="hand-card faction-${this.card.faction} playable sprite-lab-card-preview">
                <div>
                  <div class="unit-header">
                    <span class="unit-name">${escapeHtml(this.card.name)}</span>
                    <span class="card-cost-pill">${this.card.mana_cost}</span>
                  </div>
                  <div class="card-type-line">${this.card.faction} · ${this.card.type}</div>
                  <div class="card-art-frame">
                    <img
                      class="card-art-img ${crunchedClass}"
                      data-lab-art="card"
                      src="${escapeHtml(this.currentArtUrl)}"
                      alt="${escapeHtml(this.card.name)}"
                    />
                  </div>
                  ${this.renderKeywords()}
                  <p class="card-effect-text">${escapeHtml(this.card.flavor_text)}</p>
                </div>
                <div class="unit-stats-bar">
                  <span class="stat-chip atk">⚔ ${this.card.attack ?? 0}</span>
                  <span class="stat-chip hp">♥ ${this.card.health ?? 0}</span>
                </div>
              </div>
            </div>

            <div class="sprite-lab-toggle-row">
              <button
                class="px-btn ${this.artMode === 'crunch64' ? 'px-btn-end' : ''}"
                data-lab-action="set-art-mode"
                data-mode="crunch64"
              >64px NEO GEO</button>
              <button
                class="px-btn ${this.artMode === 'crunch48' ? 'px-btn-end' : ''}"
                data-lab-action="set-art-mode"
                data-mode="crunch48"
              >48px ULTRA</button>
              <button
                class="px-btn ${this.artMode === 'original' ? 'px-btn-end' : ''}"
                data-lab-action="set-art-mode"
                data-mode="original"
              >512px ORIG</button>
            </div>
          </div>

          <!-- RIGHT: PHASE 1 + PHASE 3 LIVE BATTLEFIELD STAGE -->
          <div class="sprite-lab-panel">
            <div class="sprite-lab-section-title">PHASE 1 + 3 · LIVE ANIMATED BOARD SPRITE</div>
            <div class="sprite-lab-stage">
              <div class="arena-slot occupied faction-${this.card.faction} is-live-unit facing-friendly sprite-lab-unit-slot" data-lab-slot="true">
                <div class="unit-card-pedestal faction-${this.card.faction}">
                  <div class="pedestal-rune-ring"></div>
                </div>
                <div class="unit-standee-rig ${this.boardMode === 'crest' ? 'motion-stalk' : 'is-animated-sprite-rig'}">
                  ${
                    this.isExploded
                      ? `<div class="sprite-lab-exploded-gap"></div>`
                      : this.boardMode === 'sprite'
                        ? `<div
                             class="unit-pixel-sprite"
                             data-lab-sprite="true"
                             data-sprite-state="${this.spriteState}"
                             style="background-image: url('${escapeHtml(sheetUrl)}');"
                             role="img"
                             aria-label="Animated ${escapeHtml(this.card.name)} pixel sprite"
                           ></div>`
                        : `<div class="unit-standee-crest faction-rim-${this.card.faction}">
                             <img
                               class="unit-standee-art ${crunchedClass}"
                               data-lab-art="crest"
                               src="${escapeHtml(this.currentArtUrl)}"
                               alt="${escapeHtml(this.card.name)}"
                             />
                           </div>`
                  }
                  <div class="unit-ground-shadow"></div>
                </div>
                <div class="unit-plate">
                  <div class="unit-header">
                    <span class="unit-name">${escapeHtml(this.card.name)}</span>
                    <span class="unit-status-chip inline ready">READY</span>
                  </div>
                  ${this.renderKeywords()}
                  <div class="unit-stats-bar">
                    <span class="stat-chip atk">⚔ ${this.card.attack ?? 0}</span>
                    <span class="stat-chip hp">♥ ${this.card.health ?? 0}/${this.card.health ?? 0}</span>
                  </div>
                </div>
              </div>

              <div class="sprite-lab-vs">VS</div>

              <div class="sprite-lab-dummy" data-lab-dummy="true">
                <div class="sprite-lab-dummy-icon">🎯</div>
                <div class="sprite-lab-dummy-label">REBEL<br/>TARGET</div>
              </div>
            </div>

            <div class="sprite-lab-toggle-row">
              <button
                class="px-btn ${this.boardMode === 'sprite' ? 'px-btn-confirm' : ''}"
                data-lab-action="set-board-mode"
                data-mode="sprite"
              >★ PHASE 3 SPRITE</button>
              <button
                class="px-btn ${this.boardMode === 'crest' ? 'px-btn-primary' : ''}"
                data-lab-action="set-board-mode"
                data-mode="crest"
              >OLD STATIC BOX</button>
            </div>

            <div class="sprite-lab-actions">
              <button class="px-btn" data-lab-action="anim-idle">▶ IDLE</button>
              <button class="px-btn px-btn-combat" data-lab-action="anim-attack">⚔ ATTACK!</button>
              <button class="px-btn px-btn-primary" data-lab-action="anim-hurt">💥 HIT!</button>
              <button class="px-btn px-btn-confirm" data-lab-action="anim-summon">⬇ SUMMON</button>
              <button class="px-btn px-btn-end" data-lab-action="anim-ko">🔥 K.O. BLAST!</button>
            </div>
          </div>
        </div>

        <!-- BOTTOM: RAW 12-FRAME SPRITESHEET INSPECTOR -->
        <div class="sprite-lab-sheet-bar">
          <div class="sprite-lab-sheet-meta">
            <span class="sprite-lab-section-title">80×80 · 12-FRAME NEO GEO SPRITESHEET (320×240)</span>
            <div class="sprite-lab-row-pills">
              <span class="sprite-row-pill ${this.spriteState === 'idle' ? 'is-active' : ''}" data-sheet-row="idle">ROW 0 · IDLE (4F)</span>
              <span class="sprite-row-pill ${this.spriteState === 'attack' ? 'is-active' : ''}" data-sheet-row="attack">ROW 1 · ATTACK (4F)</span>
              <span class="sprite-row-pill ${this.spriteState === 'hurt' ? 'is-active' : ''}" data-sheet-row="hurt">ROW 2 · HURT (4F)</span>
            </div>
            <p class="sprite-lab-hint">
              Live in real matches! ${deckHint} and summon <strong>${escapeHtml(this.card.name)}</strong> (${this.card.mana_cost} MP).
            </p>
          </div>
          <img
            class="sprite-lab-sheet-img"
            src="${escapeHtml(sheetUrl)}"
            alt="${escapeHtml(this.card.name)} 12-frame pixel spritesheet"
          />
        </div>
      </div>
    `;
  }
}
