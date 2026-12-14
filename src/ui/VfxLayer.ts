import { CardDefinition, Faction } from '../engine/types';

interface Palette {
  primary: string;
  secondary: string;
  core: string;
}

const FACTION_PALETTE: Record<Faction, Palette> = {
  Fire: { primary: '#ff5a1f', secondary: '#ffb703', core: '#fff3b0' },
  Water: { primary: '#22a7ff', secondary: '#7ce8ff', core: '#e6fcff' },
  Nature: { primary: '#2fd657', secondary: '#a8ff60', core: '#f0ffd6' },
  Tech: { primary: '#ffb81c', secondary: '#38f2ff', core: '#ffffff' },
  Shadow: { primary: '#9d4edd', secondary: '#ff4df2', core: '#f8d7ff' },
  Ninja: { primary: '#e63946', secondary: '#ffd454', core: '#fff6cc' },
  Light: { primary: '#ffd454', secondary: '#5cf2ff', core: '#ffffff' },
};

const PIXEL_SCALE = 3;
const VFX_STEP_SECONDS = 1 / 16;

type ParticleShape =
  | 'circle'
  | 'shard'
  | 'diamond'
  | 'ring'
  | 'leaf'
  | 'plus'
  | 'spark'
  | 'star'
  | 'smoke'
  | 'debris';

interface ExplosionPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  delay: number;
  kind: 'fire' | 'smoke' | 'dust' | 'frost' | 'void' | 'nature' | 'plasma' | 'holy';
  tint?: string;
}

interface HitStarburst {
  x: number;
  y: number;
  radius: number;
  outerColor: string;
  innerColor: string;
  life: number;
  maxLife: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  gravity: number;
  drag: number;
  shape: ParticleShape;
  rot: number;
  vrot: number;
  glow: boolean;
}

interface ShockwaveRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  color: string;
  lineWidth: number;
  life: number;
  maxLife: number;
}

interface SlashArc {
  x: number;
  y: number;
  angle: number;
  radius: number;
  color: string;
  core: string;
  life: number;
  maxLife: number;
}

interface LightningBolt {
  points: { x: number; y: number }[];
  color: string;
  coreWidth?: number;
  life: number;
  maxLife: number;
}

interface CrackleZone {
  x: number;
  y: number;
  w: number;
  h: number;
  palette: Palette;
  elapsed: number;
  duration: number;
  tickAccum: number;
}

type ProjectileStyle =
  | 'orb'
  | 'fireball'
  | 'fire_arrow'
  | 'ice_lance'
  | 'shadow_bolt'
  | 'heal_orb'
  | 'pierce_lance'
  | 'mana_wisp'
  | 'card_draw'
  | 'pokeball';

interface Projectile {
  fromX: number;
  fromY: number;
  ctrlX: number;
  ctrlY: number;
  toX: number;
  toY: number;
  elapsed: number;
  duration: number;
  palette: Palette;
  style: ProjectileStyle;
  onArrive?: () => void;
}

interface EnergyBeam {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  color: string;
  core: string;
  width: number;
  life: number;
  maxLife: number;
}

type RuneKind = 'gear' | 'vines' | 'radar' | 'shield' | 'vortex' | 'crown';

interface SpinningRune {
  x: number;
  y: number;
  radius: number;
  kind: RuneKind;
  color: string;
  secondary: string;
  life: number;
  maxLife: number;
  spin: number;
}

interface WaveSweep {
  x: number;
  y: number;
  width: number;
  height: number;
  life: number;
  maxLife: number;
  tint: 'water' | 'acid' | 'spinjitzu';
}

interface TargetingState {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  color: string;
  secondary: string;
  active: boolean;
}

export interface TrackedUnitAura {
  el: Element;
  faction: Faction;
  hasGuard: boolean;
}

export interface TrackedRelicAura {
  el: Element;
  faction: Faction;
}

export interface ArenaDangerState {
  topLowHp: boolean;
  bottomLowHp: boolean;
}

/**
 * Low-res stepped pixel-art HTML5 Canvas + DOM overlay VFX engine
 * inspired by Metal Slug / SNK Neo Geo arcade action.
 * Driven strictly by Rules Engine EventBus hooks; never mutates game state.
 */
export class VfxLayer {
  private stage: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private activeTimers = new Set<number>();

  private particles: Particle[] = [];
  private puffs: ExplosionPuff[] = [];
  private starbursts: HitStarburst[] = [];
  private rings: ShockwaveRing[] = [];
  private slashes: SlashArc[] = [];
  private bolts: LightningBolt[] = [];
  private crackleZones: CrackleZone[] = [];
  private projectiles: Projectile[] = [];
  private beams: EnergyBeam[] = [];
  private runes: SpinningRune[] = [];
  private waves: WaveSweep[] = [];
  private trackedUnits: TrackedUnitAura[] = [];
  private trackedRelics: TrackedRelicAura[] = [];
  private trackedArenaEl: Element | null = null;
  private trackedBattleLineEl: Element | null = null;
  private trackedCraters: Element[] = [];
  private arenaDanger: ArenaDangerState = {
    topLowHp: false,
    bottomLowHp: false,
  };
  private comboEl: HTMLDivElement | null = null;
  private comboHideTimer: number | null = null;
  private confettiAccumulator = 0;
  private clashLineAccumulator = 0;

  private targeting: TargetingState = {
    fromX: 0,
    fromY: 0,
    toX: 0,
    toY: 0,
    color: '#3df2ff',
    secondary: '#ffd454',
    active: false,
  };

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private stepAccumulator = 0;
  private elapsedClock = 0;
  private auraAccumulator = 0;
  private ambientAccumulator = 0;
  private brazierAccumulator = 0;
  private craterAccumulator = 0;
  private fireworkAccumulator = 0;
  private speedLineTimer = 0;
  private speedLineColor = '#ffd454';
  private superFlashTimer = 0;
  private victoryFireworksActive = false;
  private playerMagicFaction: Faction = 'Fire';
  private rivalMagicFaction: Faction = 'Nature';
  private combatMagicIntensity = false;
  private hitStopMs = 0;
  private boundResize: () => void;

  constructor(container: HTMLElement) {
    this.stage = document.createElement('div');
    this.stage.className = 'vfx-stage';
    this.stage.setAttribute('aria-hidden', 'true');

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'vfx-canvas';
    this.stage.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');

    container.appendChild(this.stage);

    this.boundResize = () => this.resizeCanvas();
    window.addEventListener('resize', this.boundResize);
    this.resizeCanvas();
    this.startLoop();
  }

  syncUnitAuras(units: TrackedUnitAura[]): void {
    this.trackedUnits = units;
  }

  syncRelicAuras(relics: TrackedRelicAura[]): void {
    this.trackedRelics = relics;
  }

  syncArenaStage(
    arenaEl: Element | null,
    craterEls: Element[],
    battleLineEl: Element | null = null,
    danger: ArenaDangerState = { topLowHp: false, bottomLowHp: false }
  ): void {
    this.trackedArenaEl = arenaEl;
    this.trackedCraters = craterEls;
    this.trackedBattleLineEl = battleLineEl;
    this.arenaDanger = danger;
  }

  setAmbientMagic(
    playerFaction: Faction,
    rivalFaction: Faction,
    combatMode = false
  ): void {
    this.playerMagicFaction = playerFaction;
    this.rivalMagicFaction = rivalFaction;
    this.combatMagicIntensity = combatMode;
  }

  setTargetingArc(
    fromEl: Element | null,
    toX: number,
    toY: number,
    mode: 'attack' | 'spell' | 'summon'
  ): void {
    if (!fromEl || !fromEl.isConnected) {
      this.targeting.active = false;
      return;
    }
    const from = this.getCenter(fromEl);
    this.targeting.fromX = from.x;
    this.targeting.fromY = from.y;
    this.targeting.toX = toX;
    this.targeting.toY = toY;
    this.targeting.color =
      mode === 'attack'
        ? '#ff4757'
        : mode === 'spell'
          ? '#3df2ff'
          : '#57f074';
    this.targeting.secondary =
      mode === 'attack' ? '#ffd454' : '#ffffff';
    this.targeting.active = true;
  }

  clearTargetingArc(): void {
    this.targeting.active = false;
  }

  startVictoryCelebration(defeatedMageEl: Element | null): void {
    this.victoryFireworksActive = true;
    this.fireworkAccumulator = 0.25;
    if (defeatedMageEl) {
      const { x, y } = this.getCenter(defeatedMageEl);
      this.hitStopMs = 115;
      this.speedLineTimer = 0.72;
      this.speedLineColor = '#ffd43b';
      // Classic Metal Slug 5-blast Boss Chain-Explosion Finisher!
      const offsets = [
        { dx: 0, dy: 0, delay: 0, scale: 'boss' as const },
        { dx: -68, dy: 16, delay: 140, scale: 'pillar' as const },
        { dx: 74, dy: -12, delay: 270, scale: 'pillar' as const },
        { dx: -36, dy: -26, delay: 410, scale: 'medium' as const },
        { dx: 24, dy: 18, delay: 560, scale: 'boss' as const },
      ];
      for (const blast of offsets) {
        this.schedule(() => {
          this.spawnMetalSlugExplosion(
            x + blast.dx,
            y + blast.dy,
            blast.scale,
            undefined,
            this.playerMagicFaction
          );
          this.rings.push({
            x: x + blast.dx,
            y: y + blast.dy,
            radius: 12,
            maxRadius: blast.scale === 'boss' ? 175 : 115,
            color: blast.scale === 'boss' ? '#fff36b' : '#ff7b1c',
            lineWidth: 9,
            life: 0,
            maxLife: 0.48,
          });
          this.screenShake(true);
        }, blast.delay);
      }
    }
    // Immediate celebratory twin Metal Slug fireworks
    this.launchFirework(window.innerWidth * 0.25, window.innerHeight * 0.32);
    this.launchFirework(window.innerWidth * 0.75, window.innerHeight * 0.28);
  }

  stopVictoryCelebration(): void {
    this.victoryFireworksActive = false;
  }

  destroy(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.boundResize);
    for (const id of this.activeTimers) {
      window.clearTimeout(id);
    }
    this.activeTimers.clear();
    this.particles = [];
    this.puffs = [];
    this.starbursts = [];
    this.rings = [];
    this.slashes = [];
    this.bolts = [];
    this.crackleZones = [];
    this.projectiles = [];
    this.beams = [];
    this.runes = [];
    this.waves = [];
    this.trackedUnits = [];
    this.trackedRelics = [];
    this.trackedArenaEl = null;
    this.trackedBattleLineEl = null;
    this.trackedCraters = [];
    this.arenaDanger = { topLowHp: false, bottomLowHp: false };
    this.clearHitCombo();
    this.victoryFireworksActive = false;
    this.targeting.active = false;
    this.stage.remove();
  }

  private resizeCanvas(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.max(1, Math.ceil(w / PIXEL_SCALE));
    this.canvas.height = Math.max(1, Math.ceil(h / PIXEL_SCALE));
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    if (this.ctx) {
      this.ctx.setTransform(1 / PIXEL_SCALE, 0, 0, 1 / PIXEL_SCALE, 0, 0);
      this.ctx.imageSmoothingEnabled = false;
    }
  }

  private startLoop(): void {
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      const rawDt = Math.min(0.06, Math.max(0.001, (now - this.lastTimestamp) / 1000));
      this.lastTimestamp = now;

      if (this.hitStopMs > 0) {
        this.hitStopMs = Math.max(0, this.hitStopMs - rawDt * 1000);
        this.renderCanvas();
      } else {
        this.stepAccumulator += rawDt;
        if (this.stepAccumulator >= VFX_STEP_SECONDS) {
          const stepDt = Math.min(0.11, this.stepAccumulator);
          this.stepAccumulator = this.stepAccumulator % VFX_STEP_SECONDS;
          this.elapsedClock += stepDt;
          this.update(stepDt);
          this.renderCanvas();
        } else if (this.targeting.active) {
          this.renderCanvas();
        }
      }

      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private px(v: number): number {
    return Math.round(v / PIXEL_SCALE) * PIXEL_SCALE;
  }

  private drawPixelDisc(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    fill: string,
    outline?: string
  ): void {
    const p = PIXEL_SCALE;
    const rPx = Math.max(1, Math.round(radius / p));
    const gx = Math.round(cx / p) * p;
    const gy = Math.round(cy / p) * p;

    if (outline) {
      ctx.fillStyle = outline;
      const outR = rPx + 1;
      for (let dy = -outR; dy <= outR; dy += 1) {
        const span = Math.floor(Math.sqrt(Math.max(0, outR * outR - dy * dy)));
        ctx.fillRect(gx - span * p, gy + dy * p, (span * 2 + 1) * p, p);
      }
    }

    ctx.fillStyle = fill;
    for (let dy = -rPx; dy <= rPx; dy += 1) {
      const span = Math.floor(Math.sqrt(Math.max(0, rPx * rPx - dy * dy)));
      ctx.fillRect(gx - span * p, gy + dy * p, (span * 2 + 1) * p, p);
    }
  }

  private drawPixelRing(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    thickness: number,
    color: string
  ): void {
    const p = PIXEL_SCALE;
    const outer = Math.max(2, Math.round(radius / p));
    const thickPx = Math.max(1, Math.round(thickness / p));
    const inner = Math.max(0, outer - thickPx);
    const gx = Math.round(cx / p) * p;
    const gy = Math.round(cy / p) * p;
    ctx.fillStyle = color;

    for (let dy = -outer; dy <= outer; dy += 1) {
      const outSpan = Math.floor(Math.sqrt(Math.max(0, outer * outer - dy * dy)));
      if (Math.abs(dy) >= inner) {
        ctx.fillRect(gx - outSpan * p, gy + dy * p, (outSpan * 2 + 1) * p, p);
      } else {
        const inSpan = Math.floor(Math.sqrt(Math.max(0, inner * inner - dy * dy)));
        const side = Math.max(1, outSpan - inSpan);
        ctx.fillRect(gx - outSpan * p, gy + dy * p, side * p, p);
        ctx.fillRect(gx + (inSpan + 1) * p, gy + dy * p, side * p, p);
      }
    }
  }

  private drawPixelLine(
    ctx: CanvasRenderingContext2D,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    width: number,
    color: string
  ): void {
    const p = PIXEL_SCALE;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(dist / p));
    const size = Math.max(p, Math.round(width / p) * p);
    const half = Math.floor(size / (2 * p)) * p;
    ctx.fillStyle = color;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const sx = Math.round((x0 + dx * t) / p) * p;
      const sy = Math.round((y0 + dy * t) / p) * p;
      ctx.fillRect(sx - half, sy - half, size, size);
    }
  }

  private drawPixelStarburst(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    radius: number,
    outerColor: string,
    innerColor: string
  ): void {
    const p = PIXEL_SCALE;
    const gx = this.px(cx);
    const gy = this.px(cy);
    const r = Math.max(p * 3, this.px(radius));
    const diag = Math.max(p * 2, this.px(radius * 0.68));

    // Black pixel backing outline
    this.drawPixelLine(ctx, gx - r - p, gy, gx + r + p, gy, p * 3, '#120d16');
    this.drawPixelLine(ctx, gx, gy - r - p, gx, gy + r + p, p * 3, '#120d16');
    this.drawPixelLine(ctx, gx - diag - p, gy - diag - p, gx + diag + p, gy + diag + p, p * 2, '#120d16');
    this.drawPixelLine(ctx, gx - diag - p, gy + diag + p, gx + diag + p, gy - diag - p, p * 2, '#120d16');

    // Outer fiery/arcade spikes
    this.drawPixelLine(ctx, gx - r, gy, gx + r, gy, p * 2, outerColor);
    this.drawPixelLine(ctx, gx, gy - r, gx, gy + r, p * 2, outerColor);
    this.drawPixelLine(ctx, gx - diag, gy - diag, gx + diag, gy + diag, p, outerColor);
    this.drawPixelLine(ctx, gx - diag, gy + diag, gx + diag, gy - diag, p, outerColor);

    // Inner bright core
    const coreR = Math.max(p * 2, this.px(radius * 0.48));
    this.drawPixelDisc(ctx, gx, gy, coreR, innerColor);
    this.drawPixelDisc(ctx, gx, gy, Math.max(p, coreR * 0.55), '#ffffff');
  }

  private pushPuff(puff: ExplosionPuff): void {
    if (this.puffs.length >= 160) {
      this.puffs.shift();
    }
    this.puffs.push(puff);
  }

  private factionToExplosionKind(
    faction?: Faction
  ): 'fire' | 'frost' | 'void' | 'nature' | 'plasma' | 'holy' {
    switch (faction) {
      case 'Water':
        return 'frost';
      case 'Nature':
        return 'nature';
      case 'Tech':
        return 'plasma';
      case 'Shadow':
        return 'void';
      case 'Light':
        return 'holy';
      case 'Ninja':
      case 'Fire':
      default:
        return 'fire';
    }
  }

  private spawnMetalSlugExplosion(
    x: number,
    y: number,
    scale: 'small' | 'medium' | 'pillar' | 'boss',
    tint?: string,
    faction?: Faction
  ): void {
    const puffKind = this.factionToExplosionKind(faction);
    const fPal = faction ? FACTION_PALETTE[faction] : FACTION_PALETTE.Fire;

    this.starbursts.push({
      x,
      y,
      radius:
        scale === 'boss'
          ? 74
          : scale === 'pillar'
            ? 58
            : scale === 'medium'
              ? 46
              : 30,
      outerColor: tint ?? fPal.primary,
      innerColor: fPal.secondary,
      life: 0,
      maxLife: scale === 'small' ? 0.18 : 0.28,
    });

    // Faction-signature extra magical accents on medium/pillar/boss detonations!
    if (scale !== 'small') {
      if (faction === 'Tech') {
        // EMP radial chain lightning bursting outward!
        for (let b = 0; b < 5; b += 1) {
          const a = (Math.PI * 2 * b) / 5 + Math.random() * 0.4;
          const len = scale === 'pillar' || scale === 'boss' ? 92 : 68;
          this.spawnMiniLightning(
            x,
            y,
            x + Math.cos(a) * len,
            y + Math.sin(a) * len,
            b % 2 === 0 ? '#38f2ff' : '#ffb81c',
            20,
            0.24
          );
        }
      } else if (faction === 'Light') {
        // Descending golden sky pillar on holy explosion!
        this.beams.push({
          x0: x,
          y0: Math.max(0, y - 220),
          x1: x,
          y1: y + 18,
          color: '#ffd43b',
          core: '#ffffff',
          width: scale === 'boss' ? 32 : 20,
          life: 0,
          maxLife: 0.34,
        });
      } else if (faction === 'Water') {
        // Double cryo shatter rings!
        this.rings.push({
          x,
          y,
          radius: 10,
          maxRadius: scale === 'boss' ? 140 : 96,
          color: '#7ce8ff',
          lineWidth: 6,
          life: 0,
          maxLife: 0.34,
        });
      }
    }

    if (scale === 'pillar' || scale === 'boss') {
      // Iconic Metal Slug tall rising multi-puff magical column!
      const columns = scale === 'boss' ? 3 : 1;
      for (let col = 0; col < columns; col += 1) {
        const colOffsetX =
          columns === 1 ? 0 : (col - 1) * 44 + (Math.random() - 0.5) * 14;
        const tiers = scale === 'boss' ? 9 : 7;
        for (let i = 0; i < tiers; i += 1) {
          const progress = i / Math.max(1, tiers - 1);
          const puffX = x + colOffsetX + (Math.random() - 0.5) * (34 - progress * 10);
          const puffY = y + 26 - progress * (scale === 'boss' ? 115 : 88);
          this.pushPuff({
            x: puffX,
            y: puffY,
            vx: (Math.random() - 0.5) * 32,
            vy: -24 - progress * 46,
            radius: 10,
            maxRadius: 24 + (1 - progress * 0.35) * 18 + Math.random() * 8,
            life: 0,
            maxLife: 0.44 + Math.random() * 0.24,
            delay: i * 0.025 + col * 0.04,
            kind: puffKind,
            tint,
          });
        }
        // Dark billowing smoke/mist crown on top
        for (let s = 0; s < 5; s += 1) {
          this.pushPuff({
            x: x + colOffsetX + (Math.random() - 0.5) * 46,
            y: y - 30 - Math.random() * 44,
            vx: (Math.random() - 0.5) * 48,
            vy: -38 - Math.random() * 42,
            radius: 10,
            maxRadius: 20 + Math.random() * 14,
            life: 0,
            maxLife: 0.52 + Math.random() * 0.26,
            delay: 0.08 + s * 0.03,
            kind: faction === 'Water' ? 'frost' : 'smoke',
          });
        }
      }
    } else {
      const fireCount = scale === 'medium' ? 8 : 4;
      const spread = scale === 'medium' ? 32 : 16;
      for (let i = 0; i < fireCount; i += 1) {
        const a = (Math.PI * 2 * i) / fireCount + (Math.random() - 0.5) * 0.45;
        const dist = (0.35 + Math.random() * 0.65) * spread;
        this.pushPuff({
          x: x + Math.cos(a) * dist,
          y: y + Math.sin(a) * dist,
          vx: Math.cos(a) * (35 + Math.random() * 45),
          vy: Math.sin(a) * (35 + Math.random() * 45) - 24,
          radius: 8,
          maxRadius: (scale === 'medium' ? 22 : 14) + Math.random() * 10,
          life: 0,
          maxLife: (scale === 'medium' ? 0.4 : 0.28) + Math.random() * 0.14,
          delay: i * 0.015,
          kind: puffKind,
          tint,
        });
      }
      const smokeCount = scale === 'medium' ? 5 : 2;
      for (let s = 0; s < smokeCount; s += 1) {
        this.pushPuff({
          x: x + (Math.random() - 0.5) * spread * 1.4,
          y: y - 6 + (Math.random() - 0.5) * spread,
          vx: (Math.random() - 0.5) * 55,
          vy: -32 - Math.random() * 48,
          radius: 7,
          maxRadius: (scale === 'medium' ? 18 : 12) + Math.random() * 8,
          life: 0,
          maxLife: 0.42 + Math.random() * 0.22,
          delay: 0.05 + s * 0.02,
          kind: faction === 'Water' ? 'frost' : 'smoke',
        });
      }
    }

    // Flying faction-colored magical shrapnel / crystals / leaves / shuriken!
    const debrisCount =
      scale === 'boss' ? 24 : scale === 'pillar' ? 16 : scale === 'medium' ? 10 : 5;
    const debrisColors = [fPal.core, fPal.secondary, fPal.primary, '#6f6b80', '#2b2736'];
    const debrisShape: ParticleShape =
      faction === 'Water'
        ? 'diamond'
        : faction === 'Nature'
          ? 'leaf'
          : faction === 'Ninja' || faction === 'Light'
            ? 'star'
            : 'debris';
    for (let d = 0; d < debrisCount; d += 1) {
      const angle = -Math.PI * (0.1 + Math.random() * 0.8);
      const speed = 130 + Math.random() * (scale === 'small' ? 150 : 280);
      this.pushParticle({
        x: x + (Math.random() - 0.5) * 18,
        y: y + (Math.random() - 0.5) * 18,
        vx: Math.cos(angle) * speed * (Math.random() < 0.5 ? 1 : -1) * 0.9,
        vy: -120 - Math.random() * (scale === 'small' ? 140 : 260),
        size: d % 3 === 0 ? 5 : 4,
        color: debrisColors[d % debrisColors.length],
        alpha: 1,
        life: 0,
        maxLife: 0.48 + Math.random() * 0.34,
        gravity: 620,
        drag: 0.97,
        shape: d % 3 === 0 ? 'spark' : debrisShape,
        rot: 0,
        vrot: 0,
        glow: false,
      });
    }
  }

  private spawnSkyMeteorBarrage(
    enemyRowEl: Element | null,
    faction: Faction
  ): void {
    const palette = FACTION_PALETTE[faction];
    const rect = enemyRowEl
      ? enemyRowEl.getBoundingClientRect()
      : {
          left: window.innerWidth * 0.15,
          top: window.innerHeight * 0.25,
          width: window.innerWidth * 0.7,
          height: 150,
        };
    const strikes = 4;
    for (let i = 0; i < strikes; i += 1) {
      const frac = (i + 0.5) / strikes;
      const toX = rect.left + rect.width * frac + (Math.random() - 0.5) * 28;
      const toY = rect.top + rect.height * 0.52 + (Math.random() - 0.5) * 24;
      const fromX = toX - 110 + (Math.random() - 0.5) * 40;
      const fromY = Math.max(-40, rect.top - 240);
      const projStyle: ProjectileStyle =
        faction === 'Water'
          ? 'ice_lance'
          : faction === 'Shadow'
            ? 'shadow_bolt'
            : 'fireball';

      this.projectiles.push({
        fromX,
        fromY,
        ctrlX: (fromX + toX) / 2 - 20,
        ctrlY: (fromY + toY) / 2 - 20,
        toX,
        toY,
        elapsed: -i * 0.085,
        duration: 0.24,
        palette,
        style: projStyle,
        onArrive: () => {
          this.spawnMetalSlugExplosion(toX, toY, 'pillar', palette.primary, faction);
          this.rings.push({
            x: toX,
            y: toY,
            radius: 10,
            maxRadius: 108,
            color: palette.secondary,
            lineWidth: 7,
            life: 0,
            maxLife: 0.36,
          });
          this.screenShake(true);
        },
      });
    }
  }

  private spawnLandingDust(x: number, y: number, width: number): void {
    const halfW = Math.max(28, width * 0.38);
    for (const dir of [-1, 1]) {
      for (let i = 0; i < 4; i += 1) {
        this.pushPuff({
          x: x + dir * (10 + i * 10),
          y: y + (Math.random() - 0.5) * 8,
          vx: dir * (72 + i * 28 + Math.random() * 35),
          vy: -18 - Math.random() * 32,
          radius: 7,
          maxRadius: 15 + Math.random() * 9,
          life: 0,
          maxLife: 0.36 + Math.random() * 0.16,
          delay: i * 0.02,
          kind: 'dust',
        });
      }
    }
    // Little pixel stone chips kicked up from the stomp
    for (let c = 0; c < 8; c += 1) {
      const dir = c % 2 === 0 ? -1 : 1;
      this.pushParticle({
        x: x + dir * (Math.random() * halfW),
        y,
        vx: dir * (70 + Math.random() * 140),
        vy: -110 - Math.random() * 120,
        size: 3.5,
        color: c % 2 === 0 ? '#e8d5b5' : '#8a7459',
        alpha: 1,
        life: 0,
        maxLife: 0.36 + Math.random() * 0.2,
        gravity: 540,
        drag: 0.96,
        shape: 'debris',
        rot: 0,
        vrot: 0,
        glow: false,
      });
    }
  }

  private schedule(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.activeTimers.delete(id);
      fn();
    }, ms);
    this.activeTimers.add(id);
  }

  private getCenter(el: Element): { x: number; y: number } {
    const rect = el.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
  }

  private pushParticle(p: Particle): void {
    if (this.particles.length >= 380) {
      this.particles.shift();
    }
    this.particles.push(p);
  }

  private launchFirework(x: number, y: number): void {
    const colors = ['#ffd454', '#ff7b1c', '#3df2ff', '#57f074', '#ff4757'];
    const c1 = colors[Math.floor(Math.random() * colors.length)];
    const c2 = colors[Math.floor(Math.random() * colors.length)];

    this.spawnMetalSlugExplosion(x, y, 'small', c1);

    this.rings.push({
      x,
      y,
      radius: 6,
      maxRadius: 96,
      color: c1,
      lineWidth: 6,
      life: 0,
      maxLife: 0.48,
    });

    const count = 18;
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.18;
      const speed = 100 + Math.random() * 180;
      this.pushParticle({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 40,
        size: 4 + Math.random() * 2.5,
        color: i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? c1 : c2,
        alpha: 1,
        life: 0,
        maxLife: 0.62 + Math.random() * 0.4,
        gravity: 220,
        drag: 0.95,
        shape: i % 2 === 0 ? 'star' : 'spark',
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 9,
        glow: true,
      });
    }
  }

  private emitAmbientAuras(dt: number): void {
    this.auraAccumulator += dt;
    if (this.auraAccumulator < 0.085) {
      return;
    }
    this.auraAccumulator = 0;

    for (const unit of this.trackedUnits) {
      if (!unit.el.isConnected) continue;
      const rect = unit.el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;

      const palette = FACTION_PALETTE[unit.faction];
      const cx = rect.left + rect.width * (0.18 + Math.random() * 0.64);
      const cy = rect.top + rect.height * (0.32 + Math.random() * 0.48);

      if (unit.faction === 'Tech' && Math.random() < 0.45) {
        this.spawnMiniLightning(
          rect.left + rect.width * 0.2,
          rect.top + rect.height * (0.25 + Math.random() * 0.35),
          rect.left + rect.width * 0.8,
          rect.top + rect.height * (0.25 + Math.random() * 0.35),
          palette.secondary
        );
      }

      const isShadow = unit.faction === 'Shadow';
      const isWater = unit.faction === 'Water';
      const isNature = unit.faction === 'Nature';

      const shape: ParticleShape = isWater
        ? 'ring'
        : isNature
          ? 'leaf'
          : unit.faction === 'Tech'
            ? 'diamond'
            : 'circle';

      this.pushParticle({
        x: cx,
        y: cy,
        vx: (Math.random() - 0.5) * (isShadow ? 34 : isNature ? 26 : 18),
        vy: isWater ? -24 - Math.random() * 24 : -26 - Math.random() * 34,
        size: isShadow ? 4 + Math.random() * 4 : isWater ? 3 + Math.random() * 3.5 : 2.8 + Math.random() * 3,
        color: Math.random() < 0.55 ? palette.primary : palette.secondary,
        alpha: 0.88,
        life: 0,
        maxLife: 0.6 + Math.random() * 0.5,
        gravity: isWater ? -8 : isNature ? 14 : -14,
        drag: 0.96,
        shape,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 4.5,
        glow: true,
      });

      if (unit.hasGuard && Math.random() < 0.4) {
        this.pushParticle({
          x: rect.left + rect.width * (0.15 + Math.random() * 0.7),
          y: rect.bottom - 14,
          vx: (Math.random() - 0.5) * 12,
          vy: -24 - Math.random() * 18,
          size: 3.4,
          color: '#ffd24a',
          alpha: 0.95,
          life: 0,
          maxLife: 0.55,
          gravity: 0,
          drag: 0.95,
          shape: 'star',
          rot: 0,
          vrot: 4,
          glow: true,
        });
      }
    }
  }

  private spawnMiniLightning(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    color: string,
    jitter = 14,
    maxLife = 0.14
  ): void {
    const segments = 6;
    const pts: { x: number; y: number }[] = [{ x: x0, y: y0 }];
    for (let i = 1; i < segments; i += 1) {
      const t = i / segments;
      pts.push({
        x: x0 + (x1 - x0) * t + (Math.random() - 0.5) * jitter,
        y: y0 + (y1 - y0) * t + (Math.random() - 0.5) * jitter,
      });
    }
    pts.push({ x: x1, y: y1 });
    this.bolts.push({ points: pts, color, life: 0, maxLife });

    if (Math.random() < 0.65 && pts.length >= 4) {
      const mid = pts[2 + Math.floor(Math.random() * 2)];
      const branchAngle = Math.random() * Math.PI * 2;
      const branchLen = 14 + Math.random() * 24;
      const bPts = [
        { x: mid.x, y: mid.y },
        {
          x: mid.x + Math.cos(branchAngle) * branchLen * 0.5 + (Math.random() - 0.5) * 8,
          y: mid.y + Math.sin(branchAngle) * branchLen * 0.5 + (Math.random() - 0.5) * 8,
        },
        {
          x: mid.x + Math.cos(branchAngle) * branchLen,
          y: mid.y + Math.sin(branchAngle) * branchLen,
        },
      ];
      this.bolts.push({
        points: bPts,
        color: '#ffffff',
        coreWidth: 1,
        life: 0,
        maxLife: maxLife * 0.8,
      });
    }
  }

  private updateCrackleZones(dt: number): void {
    for (let i = this.crackleZones.length - 1; i >= 0; i -= 1) {
      const z = this.crackleZones[i];
      z.elapsed += dt;
      if (z.elapsed >= z.duration) {
        this.crackleZones.splice(i, 1);
        continue;
      }

      z.tickAccum += dt;
      const intensity = 1 - z.elapsed / z.duration;
      if (z.tickAccum < 0.042) {
        continue;
      }
      z.tickAccum = 0;

      const halfW = z.w * 0.52;
      const halfH = z.h * 0.52;
      const arcCount = intensity > 0.45 ? 2 : 1;
      for (let a = 0; a < arcCount; a += 1) {
        const a1 = Math.random() * Math.PI * 2;
        const a2 = a1 + (0.6 + Math.random() * 1.4) * (Math.random() < 0.5 ? 1 : -1);
        const x0 = z.x + Math.cos(a1) * halfW * (0.65 + Math.random() * 0.4);
        const y0 = z.y + Math.sin(a1) * halfH * (0.65 + Math.random() * 0.4);
        const x1 = z.x + Math.cos(a2) * halfW * (0.65 + Math.random() * 0.45);
        const y1 = z.y + Math.sin(a2) * halfH * (0.65 + Math.random() * 0.45);
        const arcColor =
          Math.random() < 0.55
            ? z.palette.secondary
            : Math.random() < 0.7
              ? '#5cf2ff'
              : z.palette.primary;
        this.spawnMiniLightning(x0, y0, x1, y1, arcColor, 18, 0.13);
      }

      const sparkCount = Math.ceil(4 * intensity) + 1;
      for (let s = 0; s < sparkCount; s += 1) {
        const sx = z.x + (Math.random() - 0.5) * z.w * 1.1;
        const sy = z.y + (Math.random() - 0.5) * z.h * 1.05;
        const outAngle = Math.atan2(sy - z.y, sx - z.x) + (Math.random() - 0.5) * 0.9;
        const speed = 55 + Math.random() * 135;
        this.pushParticle({
          x: sx,
          y: sy,
          vx: Math.cos(outAngle) * speed,
          vy: Math.sin(outAngle) * speed - 24,
          size: 1.6 + Math.random() * 2.4,
          color:
            s % 3 === 0
              ? '#ffffff'
              : s % 2 === 0
                ? z.palette.secondary
                : '#5cf2ff',
          alpha: 1,
          life: 0,
          maxLife: 0.22 + Math.random() * 0.24,
          gravity: 120,
          drag: 0.91,
          shape: s % 2 === 0 ? 'spark' : 'diamond',
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 16,
          glow: true,
        });
      }
    }
  }

  private getFactionMagicShape(faction: Faction): ParticleShape {
    switch (faction) {
      case 'Water':
        return Math.random() < 0.65 ? 'ring' : 'circle';
      case 'Nature':
        return Math.random() < 0.7 ? 'leaf' : 'plus';
      case 'Tech':
        return Math.random() < 0.55 ? 'diamond' : 'spark';
      case 'Shadow':
        return Math.random() < 0.6 ? 'circle' : 'star';
      case 'Ninja':
        return Math.random() < 0.55 ? 'star' : 'shard';
      case 'Light':
        return Math.random() < 0.7 ? 'star' : 'diamond';
      case 'Fire':
      default:
        return Math.random() < 0.55 ? 'circle' : 'spark';
    }
  }

  private emitColosseumAtmosphere(dt: number): void {
    this.ambientAccumulator += dt;
    const interval = this.combatMagicIntensity ? 0.052 : 0.078;
    if (this.ambientAccumulator < interval) {
      return;
    }
    this.ambientAccumulator = 0;

    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w === 0 || h === 0) return;

    // 78% player's errant magic flowing along bottom/left/right viewport edges;
    // 22% subtle rival magic whispering along the top edge.
    const isRivalEdge = Math.random() < 0.22;
    const faction = isRivalEdge ? this.rivalMagicFaction : this.playerMagicFaction;
    const palette = FACTION_PALETTE[faction];

    let x: number;
    let y: number;
    let vx: number;
    let vy: number;

    if (isRivalEdge) {
      // Drifting gently downward/sideways along the top screen edge
      x = Math.random() * w;
      y = 4 + Math.random() * Math.min(64, h * 0.1);
      vx = (Math.random() - 0.5) * 28;
      vy = 10 + Math.random() * 20;
    } else {
      const edgeRoll = Math.random();
      const marginX = Math.max(26, Math.min(110, w * 0.095));
      const marginY = Math.max(26, Math.min(95, h * 0.1));

      if (edgeRoll < 0.38) {
        // Left margin rising & curling gently inward
        x = 4 + Math.random() * marginX;
        y = h * (0.2 + Math.random() * 0.78);
        vx = 8 + Math.random() * 22;
        vy = -18 - Math.random() * 34;
      } else if (edgeRoll < 0.76) {
        // Right margin rising & curling gently inward
        x = w - 4 - Math.random() * marginX;
        y = h * (0.2 + Math.random() * 0.78);
        vx = -(8 + Math.random() * 22);
        vy = -18 - Math.random() * 34;
      } else {
        // Bottom margin drifting upward around the player's hand
        x = w * (0.04 + Math.random() * 0.92);
        y = h - 4 - Math.random() * marginY;
        vx = (Math.random() - 0.5) * 26;
        vy = -22 - Math.random() * 36;
      }
    }

    const boost = this.combatMagicIntensity ? 1.25 : 1;
    const shape = this.getFactionMagicShape(faction);
    const colorRoll = Math.random();
    const color =
      colorRoll < 0.52
        ? palette.primary
        : colorRoll < 0.88
          ? palette.secondary
          : palette.core;

    this.pushParticle({
      x,
      y,
      vx: vx * boost,
      vy: vy * boost,
      size: (isRivalEdge ? 1.8 : 2.2) + Math.random() * (this.combatMagicIntensity ? 3.2 : 2.4),
      color,
      alpha: isRivalEdge ? 0.5 : this.combatMagicIntensity ? 0.82 : 0.68,
      life: 0,
      maxLife: 1.45 + Math.random() * 1.25,
      gravity: isRivalEdge ? 5 : faction === 'Nature' ? 4 : -9,
      drag: 0.988,
      shape,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 3.4,
      glow: true,
    });

    // Occasional errant electric arc along screen corners for Tech or Combat intensity
    if (
      !isRivalEdge &&
      ((faction === 'Tech' && Math.random() < 0.24) ||
        (this.combatMagicIntensity && Math.random() < 0.08))
    ) {
      const leftCorner = Math.random() < 0.5;
      const sx = leftCorner ? 12 + Math.random() * 34 : w - 12 - Math.random() * 34;
      const sy = h * (0.45 + Math.random() * 0.45);
      this.spawnMiniLightning(
        sx,
        sy,
        sx + (leftCorner ? 44 : -44),
        sy - 36 - Math.random() * 44,
        palette.secondary,
        16,
        0.18
      );
    }
  }

  private emitArenaStageLife(dt: number): void {
    // 1. Rising embers & curling smoke wisps from the 4 giant corner arcade braziers
    if (this.trackedArenaEl && this.trackedArenaEl.isConnected) {
      this.brazierAccumulator += dt;
      const bInterval = this.combatMagicIntensity ? 0.085 : 0.15;
      if (this.brazierAccumulator >= bInterval) {
        this.brazierAccumulator = 0;
        const rect = this.trackedArenaEl.getBoundingClientRect();
        if (rect.width > 120 && rect.height > 120) {
          const insetX = 8;
          const insetY = 16;
          const corners = [
            { x: rect.left + insetX, y: rect.top + insetY + 12 },
            { x: rect.right - insetX, y: rect.top + insetY + 12 },
            { x: rect.left + insetX, y: rect.bottom - insetY },
            { x: rect.right - insetX, y: rect.bottom - insetY },
          ];
          const pick = corners[Math.floor(Math.random() * corners.length)];
          const flameTopY = pick.y - (this.combatMagicIntensity ? 38 : 28);

          // Bright rising pixel embers
          for (let k = 0; k < (this.combatMagicIntensity ? 2 : 1); k += 1) {
            this.pushParticle({
              x: pick.x + (Math.random() - 0.5) * 24,
              y: flameTopY + (Math.random() - 0.5) * 10,
              vx: (Math.random() - 0.5) * 42,
              vy: -55 - Math.random() * (this.combatMagicIntensity ? 82 : 48),
              size: 2.8 + Math.random() * 2.2,
              color:
                Math.random() < 0.35
                  ? '#ffffff'
                  : Math.random() < 0.72
                    ? '#fff36b'
                    : '#ff7b1c',
              alpha: 1,
              life: 0,
              maxLife: 0.5 + Math.random() * 0.42,
              gravity: -22,
              drag: 0.96,
              shape: Math.random() < 0.55 ? 'spark' : 'diamond',
              rot: 0,
              vrot: 0,
              glow: false,
            });
          }

          // Occasional Metal Slug pixel smoke wisp drifting off the roaring flame tip
          if (Math.random() < (this.combatMagicIntensity ? 0.38 : 0.22)) {
            this.pushPuff({
              x: pick.x + (Math.random() - 0.5) * 14,
              y: flameTopY - 12,
              vx: (Math.random() - 0.5) * 20,
              vy: -28 - Math.random() * 22,
              radius: 5,
              maxRadius: 11 + Math.random() * 4,
              life: 0,
              maxLife: 0.55 + Math.random() * 0.2,
              delay: 0,
              kind: 'smoke',
            });
          }
        }
      }
    }

    // 2. Slow billowing charcoal smoke & ember pops from scorched blast craters
    if (this.trackedCraters.length > 0) {
      this.craterAccumulator += dt;
      if (this.craterAccumulator >= 0.34) {
        this.craterAccumulator = 0;
        const crater =
          this.trackedCraters[
            Math.floor(Math.random() * this.trackedCraters.length)
          ];
        if (crater && crater.isConnected) {
          const rect = crater.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            const cx = rect.left + rect.width * (0.35 + Math.random() * 0.3);
            const cy = rect.top + rect.height * 0.55;
            this.pushPuff({
              x: cx,
              y: cy,
              vx: (Math.random() - 0.5) * 18,
              vy: -24 - Math.random() * 20,
              radius: 5,
              maxRadius: 11 + Math.random() * 5,
              life: 0,
              maxLife: 0.58 + Math.random() * 0.22,
              delay: 0,
              kind: 'smoke',
            });
            if (Math.random() < 0.5) {
              this.pushParticle({
                x: cx,
                y: cy,
                vx: (Math.random() - 0.5) * 42,
                vy: -55 - Math.random() * 45,
                size: 2.8,
                color: Math.random() < 0.5 ? '#ff7b1c' : '#ffd43b',
                alpha: 1,
                life: 0,
                maxLife: 0.4,
                gravity: 120,
                drag: 0.95,
                shape: 'spark',
                rot: 0,
                vrot: 0,
                glow: false,
              });
            }
          }
        }
      }
    }
  }

  private renderArenaBraziers(ctx: CanvasRenderingContext2D): void {
    if (!this.trackedArenaEl || !this.trackedArenaEl.isConnected) return;
    const rect = this.trackedArenaEl.getBoundingClientRect();
    if (rect.width < 140 || rect.height < 140) return;

    const p = PIXEL_SCALE;
    const insetX = 8;
    const insetY = 16;
    const corners = [
      { x: rect.left + insetX, y: rect.top + insetY + 12, phase: 0 },
      { x: rect.right - insetX, y: rect.top + insetY + 12, phase: 2 },
      { x: rect.left + insetX, y: rect.bottom - insetY, phase: 5 },
      { x: rect.right - insetX, y: rect.bottom - insetY, phase: 7 },
    ];
    const frameBase = Math.floor(
      this.elapsedClock * (this.combatMagicIntensity ? 14 : 10)
    );
    const combatBoost = this.combatMagicIntensity ? p * 3 : 0;

    // 8-frame lively hand-tuned flame dance tables
    const centerHeights = [10, 12, 14, 11, 13, 15, 12, 10];
    const centerSways = [0, -1, -1, 0, 1, 1, 0, -1];
    const leftHeights = [6, 8, 7, 9, 6, 7, 9, 7];
    const rightHeights = [7, 6, 9, 7, 8, 6, 7, 9];

    for (const c of corners) {
      const gx = this.px(c.x);
      const gy = this.px(c.y);
      const f = (frameBase + c.phase) % 8;
      const sway = centerSways[f] * p;
      const cTall = centerHeights[f] * p + combatBoost;
      const lTall = leftHeights[f] * p + Math.floor(combatBoost * 0.6 / p) * p;
      const rTall = rightHeights[f] * p + Math.floor(combatBoost * 0.6 / p) * p;

      // 1. Subtle stepped pulsing warm firelight halo around the brazier
      const haloR = (f % 2 === 0 ? 11 : 13) * p + combatBoost;
      ctx.save();
      ctx.globalAlpha = this.combatMagicIntensity ? 0.22 : 0.14;
      this.drawPixelDisc(ctx, gx, gy - p * 4, haloR, '#ff7b1c');
      ctx.globalAlpha = this.combatMagicIntensity ? 0.18 : 0.1;
      this.drawPixelDisc(ctx, gx, gy - p * 5, Math.max(p * 4, haloR - p * 4), '#ffd43b');
      ctx.restore();

      // 2. Three roaring independent pixel flame tongues (back-to-front layered!)
      // Left leaping tongue
      const lx = gx - p * 4;
      const lSway = (f % 3 === 0 ? -p : 0);
      ctx.fillStyle = '#140b16';
      ctx.fillRect(lx - p * 3 + lSway, gy - lTall - p * 2, p * 6, lTall + p * 2);
      ctx.fillStyle = '#c92218';
      ctx.fillRect(lx - p * 2 + lSway, gy - lTall - p, p * 4, lTall + p);
      ctx.fillStyle = '#ff7b1c';
      ctx.fillRect(lx - p + lSway, gy - lTall, p * 3, lTall);
      ctx.fillStyle = '#fff36b';
      ctx.fillRect(lx, gy - Math.max(p * 2, lTall - p * 2), p * 2, Math.max(p * 2, lTall - p * 2));

      // Right leaping tongue
      const rx = gx + p * 4;
      const rSway = (f % 3 === 1 ? p : 0);
      ctx.fillStyle = '#140b16';
      ctx.fillRect(rx - p * 3 + rSway, gy - rTall - p * 2, p * 6, rTall + p * 2);
      ctx.fillStyle = '#c92218';
      ctx.fillRect(rx - p * 2 + rSway, gy - rTall - p, p * 4, rTall + p);
      ctx.fillStyle = '#ff7b1c';
      ctx.fillRect(rx - p * 2 + rSway, gy - rTall, p * 3, rTall);
      ctx.fillStyle = '#fff36b';
      ctx.fillRect(rx - p, gy - Math.max(p * 2, rTall - p * 2), p * 2, Math.max(p * 2, rTall - p * 2));

      // Giant central roaring flame plume!
      ctx.fillStyle = '#140b16';
      ctx.fillRect(gx - p * 6, gy - p * 5, p * 12, p * 5);
      ctx.fillRect(gx - p * 5 + sway, gy - cTall + p * 2, p * 10, cTall - p * 2);
      ctx.fillRect(gx - p * 3 + sway, gy - cTall - p * 2, p * 6, p * 5);
      ctx.fillRect(gx - p + sway * 2, gy - cTall - p * 4, p * 2, p * 3);

      // Deep crimson base & outer flame silhouette
      ctx.fillStyle = '#d92626';
      ctx.fillRect(gx - p * 5, gy - p * 4, p * 10, p * 4);
      ctx.fillRect(gx - p * 4 + sway, gy - cTall + p * 2, p * 8, cTall - p * 2);
      ctx.fillRect(gx - p * 2 + sway, gy - cTall - p, p * 4, p * 4);

      // Hot fiery orange mid body
      ctx.fillStyle = '#ff7b1c';
      ctx.fillRect(gx - p * 4, gy - p * 4, p * 8, p * 4);
      ctx.fillRect(gx - p * 3 + sway, gy - cTall + p * 3, p * 6, Math.max(p * 2, cTall - p * 3));
      ctx.fillRect(gx - p + sway * 2, gy - cTall - p * 2, p * 2, p * 4);

      // Bright canary yellow inner blaze
      const yelH = Math.max(p * 3, cTall - p * 5);
      ctx.fillStyle = '#fff36b';
      ctx.fillRect(gx - p * 3, gy - p * 3, p * 6, p * 3);
      ctx.fillRect(gx - p * 2 + sway, gy - yelH, p * 4, yelH);
      ctx.fillRect(gx - p + sway, gy - yelH - p * 2, p * 2, p * 2);

      // Blinding white-hot center core
      const whtH = Math.max(p * 2, Math.floor(yelH * 0.55 / p) * p);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(gx - p * 2, gy - p * 2, p * 4, p * 2);
      ctx.fillRect(gx - p + Math.round(sway * 0.5 / p) * p, gy - whtH, p * 2, whtH);

      // Detached animated flame lick snapping off the top tip!
      if (f === 2 || f === 5 || f === 6) {
        const lickY = gy - cTall - p * (f === 5 ? 7 : 5);
        const lickX = gx + sway * 2 + (f === 6 ? p * 2 : -p);
        ctx.fillStyle = '#140b16';
        ctx.fillRect(lickX - p * 2, lickY - p * 2, p * 4, p * 4);
        ctx.fillStyle = f === 5 ? '#fff36b' : '#ff7b1c';
        ctx.fillRect(lickX - p, lickY - p, p * 2, p * 2);
      }

      // 3. Giant Riveted Iron & Brass Pedestal Fire-Bowl (drawn cleanly in front of flame base)
      // Outer thick ink outline
      ctx.fillStyle = '#090a10';
      ctx.fillRect(gx - p * 8, gy - p * 2, p * 16, p * 4);
      ctx.fillRect(gx - p * 6, gy + p * 2, p * 12, p * 3);
      ctx.fillRect(gx - p * 4, gy + p * 5, p * 8, p * 3);
      ctx.fillRect(gx - p * 6, gy + p * 7, p * 12, p * 2);

      // Glowing ember coal lip right inside the rim
      ctx.fillStyle = f % 2 === 0 ? '#ff7b1c' : '#ffd43b';
      ctx.fillRect(gx - p * 6, gy - p, p * 12, p);

      // Sculpted top steel rim + bright highlight
      ctx.fillStyle = '#677699';
      ctx.fillRect(gx - p * 7, gy, p * 14, p);
      ctx.fillStyle = '#3c465e';
      ctx.fillRect(gx - p * 7, gy + p, p * 14, p);

      // Tapered riveted cauldron belly
      ctx.fillStyle = '#272f42';
      ctx.fillRect(gx - p * 5, gy + p * 2, p * 10, p * 2);
      ctx.fillStyle = '#181d2b';
      ctx.fillRect(gx - p * 3, gy + p * 4, p * 6, p * 2);

      // Brass rivets & pedestal base highlight
      ctx.fillStyle = '#ffd43b';
      ctx.fillRect(gx - p * 5, gy + p, p, p);
      ctx.fillRect(gx, gy + p, p, p);
      ctx.fillRect(gx + p * 4, gy + p, p, p);
      ctx.fillStyle = '#536080';
      ctx.fillRect(gx - p * 5, gy + p * 7, p * 10, p);
    }
  }

  private renderArenaBattleLine(ctx: CanvasRenderingContext2D): void {
    if (!this.trackedBattleLineEl || !this.trackedBattleLineEl.isConnected) return;
    const rect = this.trackedBattleLineEl.getBoundingClientRect();
    if (rect.width < 120 || rect.height < 12) return;

    const p = PIXEL_SCALE;
    const yTop = this.px(rect.top - p);
    const yBot = this.px(rect.bottom);
    const left = this.px(rect.left + 8);
    const right = this.px(rect.right - 8);
    const width = Math.max(p * 4, right - left);

    const pPal = FACTION_PALETTE[this.playerMagicFaction];
    const rPal = FACTION_PALETTE[this.rivalMagicFaction];
    const tick = Math.floor(
      this.elapsedClock * (this.combatMagicIntensity ? 16 : 8)
    );

    if (this.combatMagicIntensity) {
      // Racing twin electric energy bolts along top & bottom edges of the battle seam!
      const boltLen = p * 12;
      for (let i = 0; i < 3; i += 1) {
        const fracTop = ((tick * 0.075 + i / 3) % 1);
        const bxTop = this.px(left + fracTop * (width - boltLen));
        ctx.fillStyle = '#120e16';
        ctx.fillRect(bxTop - p, yTop - p, boltLen + p * 2, p * 3);
        ctx.fillStyle = rPal.primary;
        ctx.fillRect(bxTop, yTop, boltLen, p);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(bxTop + boltLen - p * 4, yTop, p * 4, p);

        const fracBot = 1 - ((tick * 0.075 + i / 3 + 0.16) % 1);
        const bxBot = this.px(left + fracBot * (width - boltLen));
        ctx.fillStyle = '#120e16';
        ctx.fillRect(bxBot - p, yBot - p, boltLen + p * 2, p * 3);
        ctx.fillStyle = pPal.primary;
        ctx.fillRect(bxBot, yBot, boltLen, p);
        ctx.fillStyle = '#fff36b';
        ctx.fillRect(bxBot, yBot, p * 4, p);
      }

      // Flashing crimson-gold side chevrons framing the combat seam
      const blink = tick % 2 === 0;
      ctx.fillStyle = '#120e16';
      ctx.fillRect(left - p * 3, yTop + p * 2, p * 3, Math.max(p * 3, yBot - yTop - p * 4));
      ctx.fillRect(right, yTop + p * 2, p * 3, Math.max(p * 3, yBot - yTop - p * 4));
      ctx.fillStyle = blink ? '#ff4757' : '#ffd43b';
      ctx.fillRect(left - p * 2, yTop + p * 3, p, Math.max(p, yBot - yTop - p * 6));
      ctx.fillRect(right + p, yTop + p * 3, p, Math.max(p, yBot - yTop - p * 6));
    } else {
      // Subtle stepped marching faction pips along the seam during MAIN phase
      const step = p * 10;
      const offset = (tick * p * 2) % step;
      for (let x = left + offset; x < right - p * 2; x += step) {
        ctx.fillStyle = '#120e16';
        ctx.fillRect(x - p, yBot - p, p * 4, p * 3);
        ctx.fillStyle = pPal.secondary;
        ctx.fillRect(x, yBot, p * 2, p);
      }
    }
  }

  private renderLowHpDangerCanvas(ctx: CanvasRenderingContext2D): void {
    if (
      (!this.arenaDanger.topLowHp && !this.arenaDanger.bottomLowHp) ||
      !this.trackedArenaEl ||
      !this.trackedArenaEl.isConnected
    ) {
      return;
    }

    const rect = this.trackedArenaEl.getBoundingClientRect();
    if (rect.width < 160 || rect.height < 140) return;

    const p = PIXEL_SCALE;
    const tick = Math.floor(this.elapsedClock * 10);
    const left = this.px(rect.left + 32);
    const right = this.px(rect.right - 32);
    const stride = p * 8;
    const shift = (tick * p * 2) % stride;
    const isFlash = tick % 2 === 0;

    const drawTape = (y: number) => {
      for (let x = left; x < right - p * 4; x += stride) {
        const sx = this.px(x + shift);
        if (sx + p * 4 > right) continue;
        ctx.fillStyle = '#120e16';
        ctx.fillRect(sx - p, y - p, p * 6, p * 3);
        ctx.fillStyle = isFlash ? '#ff2d44' : '#ffd43b';
        ctx.fillRect(sx, y, p * 4, p);
      }
    };

    if (this.arenaDanger.topLowHp) {
      drawTape(this.px(rect.top + p * 2));
    }
    if (this.arenaDanger.bottomLowHp) {
      drawTape(this.px(rect.bottom - p * 3));
    }
  }

  private renderTrackedRelicOrbits(ctx: CanvasRenderingContext2D): void {
    if (this.trackedRelics.length === 0) return;
    const p = PIXEL_SCALE;
    const tickAngle = Math.floor(this.elapsedClock * 10) * 0.42;

    for (const relic of this.trackedRelics) {
      if (!relic.el.isConnected) continue;
      const rect = relic.el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const rx = rect.width * 0.56;
      const ry = rect.height * 0.58;
      const pal = FACTION_PALETTE[relic.faction];

      for (let i = 0; i < 3; i += 1) {
        const a = tickAngle + (Math.PI * 2 * i) / 3;
        const ox = this.px(cx + Math.cos(a) * rx);
        const oy = this.px(cy + Math.sin(a) * ry);
        ctx.fillStyle = '#120e16';
        ctx.fillRect(ox - p * 2, oy - p * 2, p * 4, p * 4);
        ctx.fillStyle = i === 0 ? '#ffffff' : i === 1 ? pal.secondary : pal.primary;
        ctx.fillRect(ox - p, oy - p, p * 2, p * 2);
      }
    }
  }

  spawnRelicEquipBurst(
    relicEl: Element | null,
    relicName: string,
    faction: Faction
  ): void {
    if (!relicEl) return;
    const { x, y } = this.getCenter(relicEl);
    const pal = FACTION_PALETTE[faction];

    this.speedLineTimer = Math.max(this.speedLineTimer, 0.34);
    this.speedLineColor = pal.secondary;

    // Golden-faction vertical ascension pillar!
    this.beams.push({
      x0: x,
      y0: y + 54,
      x1: x,
      y1: Math.max(0, y - 165),
      color: pal.primary,
      core: '#fff8c2',
      width: 24,
      life: 0,
      maxLife: 0.44,
    });
    this.runes.push({
      x,
      y,
      radius: 58,
      kind: 'crown',
      color: '#ffd43b',
      secondary: pal.secondary,
      life: 0,
      maxLife: 0.72,
      spin: 4.4,
    });
    this.rings.push({
      x,
      y,
      radius: 8,
      maxRadius: 96,
      color: '#ffd43b',
      lineWidth: 6,
      life: 0,
      maxLife: 0.42,
    });
    this.starbursts.push({
      x,
      y,
      radius: 44,
      outerColor: '#ffd43b',
      innerColor: '#ffffff',
      life: 0,
      maxLife: 0.24,
    });

    const pill = document.createElement('div');
    pill.className = 'vfx-callout-pill relic-equip';
    pill.style.borderColor = pal.primary;
    pill.textContent = `★ EQUIPPED: ${relicName.toUpperCase()}!`;
    pill.style.left = `${x}px`;
    pill.style.top = `${y - 38}px`;
    this.stage.appendChild(pill);
    this.schedule(() => pill.remove(), 1100);

    this.spawnImpactBurst(x, y, pal, 24, faction);
  }

  triggerHitCombo(
    hits: number,
    totalDamage: number,
    faction: Faction = 'Fire'
  ): void {
    if (hits < 2) return;
    const pal = FACTION_PALETTE[faction];

    if (this.comboHideTimer !== null) {
      window.clearTimeout(this.comboHideTimer);
      this.activeTimers.delete(this.comboHideTimer);
      this.comboHideTimer = null;
    }

    if (!this.comboEl || !this.comboEl.isConnected) {
      this.comboEl = document.createElement('div');
      this.comboEl.className = 'vfx-combo-counter';
      this.stage.appendChild(this.comboEl);
    }

    const tier =
      hits >= 5
        ? { cls: 'tier-ultra', rank: 'UNSTOPPABLE!!' }
        : hits === 4
          ? { cls: 'tier-super', rank: 'HEAVY MACHINE!' }
          : hits === 3
            ? { cls: 'tier-great', rank: 'GREAT!!' }
            : { cls: 'tier-good', rank: 'NICE COMBO!' };

    this.comboEl.className = `vfx-combo-counter ${tier.cls}`;
    this.comboEl.style.setProperty('--combo-accent', pal.primary);
    this.comboEl.innerHTML = `
      <div class="vfx-combo-hits"><strong>${hits}</strong><span>HITS!</span></div>
      <div class="vfx-combo-rank">${tier.rank}</div>
      <div class="vfx-combo-dmg">${totalDamage} DMG TOTAL</div>
    `;
    // Retrigger stepped slam animation
    this.comboEl.classList.remove('is-slamming');
    void this.comboEl.offsetWidth;
    this.comboEl.classList.add('is-slamming');

    const rect = this.comboEl.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    for (let i = 0; i < Math.min(14, 6 + hits * 2); i += 1) {
      const a = (Math.PI * 2 * i) / Math.min(14, 6 + hits * 2) + Math.random() * 0.2;
      const spd = 95 + Math.random() * 120;
      this.pushParticle({
        x: cx,
        y: cy,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 20,
        size: 3.4,
        color: i % 2 === 0 ? '#fff36b' : pal.primary,
        alpha: 1,
        life: 0,
        maxLife: 0.34,
        gravity: 160,
        drag: 0.92,
        shape: i % 2 === 0 ? 'star' : 'spark',
        rot: 0,
        vrot: 0,
        glow: false,
      });
    }

    if (hits >= 4) {
      this.speedLineTimer = Math.max(this.speedLineTimer, 0.32);
      this.speedLineColor = '#ffd43b';
    }

    this.comboHideTimer = window.setTimeout(() => {
      if (this.comboHideTimer !== null) {
        this.activeTimers.delete(this.comboHideTimer);
        this.comboHideTimer = null;
      }
      this.clearHitCombo();
    }, 2400);
    this.activeTimers.add(this.comboHideTimer);
  }

  clearHitCombo(): void {
    if (this.comboHideTimer !== null) {
      window.clearTimeout(this.comboHideTimer);
      this.activeTimers.delete(this.comboHideTimer);
      this.comboHideTimer = null;
    }
    if (this.comboEl) {
      this.comboEl.remove();
      this.comboEl = null;
    }
  }

  spawnImpactWord(
    x: number,
    y: number,
    word: string,
    accentColor = '#ffd43b'
  ): void {
    const el = document.createElement('div');
    el.className = 'vfx-impact-word';
    el.textContent = word;
    const tilt = (Math.random() < 0.5 ? -1 : 1) * (5 + Math.floor(Math.random() * 7));
    el.style.left = `${x + (Math.random() - 0.5) * 34}px`;
    el.style.top = `${y - 34}px`;
    el.style.setProperty('--impact-word-tilt', `${tilt}deg`);
    el.style.setProperty('--impact-word-color', accentColor);
    this.stage.appendChild(el);
    this.schedule(() => el.remove(), 680);
  }

  spawnUiClickSpark(el: Element | null, color = '#ffd43b'): void {
    if (!el || !el.isConnected) return;
    const { x, y } = this.getCenter(el);
    for (let i = 0; i < 6; i += 1) {
      const a = (Math.PI * 2 * i) / 6 + (Math.random() - 0.5) * 0.4;
      const spd = 75 + Math.random() * 75;
      this.pushParticle({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 20,
        size: 3.0,
        color: i % 2 === 0 ? '#ffffff' : color,
        alpha: 1,
        life: 0,
        maxLife: 0.22 + Math.random() * 0.1,
        gravity: 160,
        drag: 0.9,
        shape: i % 2 === 0 ? 'star' : 'spark',
        rot: 0,
        vrot: 0,
        glow: false,
      });
    }
  }

  private renderArcadeSpeedLines(ctx: CanvasRenderingContext2D): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const p = PIXEL_SCALE;

    if (this.superFlashTimer > 0) {
      ctx.fillStyle = 'rgba(8, 10, 18, 0.42)';
      ctx.fillRect(0, 0, w, h);
    }

    if (this.speedLineTimer <= 0) return;
    const tick = Math.floor(this.elapsedClock * 20);
    const stripes = 14;
    for (let i = 0; i < stripes; i += 1) {
      const y = this.px(((i + 0.5) / stripes) * h + ((tick * 17 + i * 29) % 24) - 12);
      const len = this.px(110 + ((i * 67 + tick * 43) % 240));
      const x = this.px(((tick * 130 + i * 197) % (w + len)) - len);
      const thick = i % 3 === 0 ? p * 2 : p;
      ctx.fillStyle = i % 2 === 0 ? this.speedLineColor : '#ffffff';
      ctx.fillRect(x, y, len, thick);
    }
  }

  private update(dt: number): void {
    this.emitColosseumAtmosphere(dt);
    this.emitAmbientAuras(dt);
    this.emitArenaStageLife(dt);
    this.updateCrackleZones(dt);

    if (this.speedLineTimer > 0) {
      this.speedLineTimer = Math.max(0, this.speedLineTimer - dt);
    }
    if (this.superFlashTimer > 0) {
      this.superFlashTimer = Math.max(0, this.superFlashTimer - dt);
    }

    if (this.victoryFireworksActive) {
      this.fireworkAccumulator -= dt;
      if (this.fireworkAccumulator <= 0) {
        this.fireworkAccumulator = 0.55 + Math.random() * 0.45;
        this.launchFirework(
          window.innerWidth * (0.15 + Math.random() * 0.7),
          window.innerHeight * (0.16 + Math.random() * 0.45)
        );
      }

      // Continuous stepped Neo Geo victory confetti fountain!
      this.confettiAccumulator -= dt;
      if (this.confettiAccumulator <= 0) {
        this.confettiAccumulator = 0.08;
        const confettiColors = [
          '#ffd43b',
          '#ff5a1f',
          '#3df2ff',
          '#57f074',
          '#ff4df2',
          '#ffffff',
        ];
        for (let c = 0; c < 3; c += 1) {
          this.pushParticle({
            x: Math.random() * window.innerWidth,
            y: -12,
            vx: (Math.random() - 0.5) * 90,
            vy: 85 + Math.random() * 110,
            size: 3.4 + Math.random() * 2.6,
            color: confettiColors[Math.floor(Math.random() * confettiColors.length)],
            alpha: 1,
            life: 0,
            maxLife: 2.2 + Math.random() * 1.1,
            gravity: 55,
            drag: 0.99,
            shape: c % 2 === 0 ? 'debris' : 'star',
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 10,
            glow: false,
          });
        }
      }
    }

    // Center battle-line sparks during COMBAT phase
    if (
      this.combatMagicIntensity &&
      this.trackedBattleLineEl &&
      this.trackedBattleLineEl.isConnected
    ) {
      this.clashLineAccumulator += dt;
      if (this.clashLineAccumulator >= 0.14) {
        this.clashLineAccumulator = 0;
        const br = this.trackedBattleLineEl.getBoundingClientRect();
        if (br.width > 120) {
          const sx = br.left + 18 + Math.random() * (br.width - 36);
          const sy = br.top + br.height * 0.5;
          const usePlayer = Math.random() < 0.5;
          const pal = FACTION_PALETTE[
            usePlayer ? this.playerMagicFaction : this.rivalMagicFaction
          ];
          this.pushParticle({
            x: sx,
            y: sy,
            vx: (Math.random() - 0.5) * 70,
            vy: (usePlayer ? -1 : 1) * (32 + Math.random() * 48),
            size: 2.6 + Math.random() * 1.6,
            color: Math.random() < 0.35 ? '#ffffff' : pal.secondary,
            alpha: 1,
            life: 0,
            maxLife: 0.28 + Math.random() * 0.18,
            gravity: 0,
            drag: 0.92,
            shape: 'spark',
            rot: 0,
            vrot: 0,
            glow: false,
          });
        }
      }
    }

    // Update Metal Slug explosion puffs & dust clouds
    for (let i = this.puffs.length - 1; i >= 0; i -= 1) {
      const pf = this.puffs[i];
      if (pf.delay > 0) {
        pf.delay -= dt;
        continue;
      }
      pf.life += dt;
      if (pf.life >= pf.maxLife) {
        this.puffs.splice(i, 1);
        continue;
      }
      const t = pf.life / pf.maxLife;
      pf.vx *= 0.9;
      pf.vy *= 0.92;
      if (pf.kind === 'smoke' || pf.kind === 'fire') {
        pf.vy -= 42 * dt;
      }
      pf.x += pf.vx * dt;
      pf.y += pf.vy * dt;
      // Snappy expand then hold size as it turns into smoke ring
      const expand = t < 0.35 ? t / 0.35 : 1 + (t - 0.35) * 0.25;
      pf.radius = Math.max(PIXEL_SCALE * 2, pf.maxRadius * expand);
    }

    // Update arcade hit starbursts
    for (let i = this.starbursts.length - 1; i >= 0; i -= 1) {
      const sb = this.starbursts[i];
      sb.life += dt;
      if (sb.life >= sb.maxLife) {
        this.starbursts.splice(i, 1);
      }
    }

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vx *= p.drag;
      p.vy *= p.drag;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
      p.alpha = 1 - p.life / p.maxLife;
    }

    // Update shockwave rings
    for (let i = this.rings.length - 1; i >= 0; i -= 1) {
      const r = this.rings[i];
      r.life += dt;
      if (r.life >= r.maxLife) {
        this.rings.splice(i, 1);
        continue;
      }
      const progress = r.life / r.maxLife;
      const eased = 1 - Math.pow(1 - progress, 3);
      r.radius = r.maxRadius * eased;
    }

    // Update melee slash arcs
    for (let i = this.slashes.length - 1; i >= 0; i -= 1) {
      const s = this.slashes[i];
      s.life += dt;
      if (s.life >= s.maxLife) {
        this.slashes.splice(i, 1);
      }
    }

    // Update lightning bolts
    for (let i = this.bolts.length - 1; i >= 0; i -= 1) {
      const b = this.bolts[i];
      b.life += dt;
      if (b.life >= b.maxLife) {
        this.bolts.splice(i, 1);
      }
    }

    // Update energy beams
    for (let i = this.beams.length - 1; i >= 0; i -= 1) {
      const beam = this.beams[i];
      beam.life += dt;
      if (beam.life >= beam.maxLife) {
        this.beams.splice(i, 1);
      }
    }

    // Update spinning runes
    for (let i = this.runes.length - 1; i >= 0; i -= 1) {
      const rune = this.runes[i];
      rune.life += dt;
      if (rune.life >= rune.maxLife) {
        this.runes.splice(i, 1);
      }
    }

    // Update tidal wave sweeps
    for (let i = this.waves.length - 1; i >= 0; i -= 1) {
      const w = this.waves[i];
      w.life += dt;
      if (w.life >= w.maxLife) {
        this.waves.splice(i, 1);
        continue;
      }
      const t = w.life / w.maxLife;
      const frontX = w.x + w.width * t;
      for (let k = 0; k < 3; k += 1) {
        const isAcid = w.tint === 'acid';
        const isSpin = w.tint === 'spinjitzu';
        this.pushParticle({
          x: frontX + (Math.random() - 0.5) * 32,
          y: w.y + (Math.random() - 0.5) * w.height * 0.85,
          vx: 80 + Math.random() * 140,
          vy: -60 - Math.random() * 90,
          size: 3 + Math.random() * 4.5,
          color: isSpin
            ? k === 0
              ? '#fff3b0'
              : k === 1
                ? '#ffd454'
                : '#ff5a1f'
            : isAcid
              ? k === 0
                ? '#e6ff99'
                : '#4dff5e'
              : k === 0
                ? '#e6fcff'
                : '#4cc9ff',
          alpha: 0.95,
          life: 0,
          maxLife: 0.34 + Math.random() * 0.25,
          gravity: 280,
          drag: 0.95,
          shape: isSpin ? 'star' : k === 0 ? 'ring' : 'circle',
          rot: Math.random() * Math.PI,
          vrot: isSpin ? 12 : 0,
          glow: true,
        });
      }
    }

    // Update arcing projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const proj = this.projectiles[i];
      proj.elapsed += dt;
      if (proj.elapsed < 0) {
        continue;
      }
      const t = Math.max(0, Math.min(1, proj.elapsed / proj.duration));
      const inv = 1 - t;
      const x =
        inv * inv * proj.fromX +
        2 * inv * t * proj.ctrlX +
        t * t * proj.toX;
      const y =
        inv * inv * proj.fromY +
        2 * inv * t * proj.ctrlY +
        t * t * proj.toY;

      const trailCount =
        proj.style === 'fireball'
          ? 5
          : proj.style === 'mana_wisp' || proj.style === 'card_draw'
            ? 2
            : 3;

      const trailShape: ParticleShape =
        proj.style === 'heal_orb'
          ? Math.random() < 0.5
            ? 'plus'
            : 'leaf'
          : proj.style === 'ice_lance'
            ? 'diamond'
            : proj.style === 'fire_arrow' || proj.style === 'pierce_lance'
              ? 'spark'
              : 'circle';

      if (
        proj.style === 'fireball' ||
        proj.style === 'shadow_bolt' ||
        proj.style === 'ice_lance'
      ) {
        this.pushPuff({
          x: x + (Math.random() - 0.5) * 8,
          y: y + (Math.random() - 0.5) * 8,
          vx: (Math.random() - 0.5) * 28,
          vy: -16 - Math.random() * 20,
          radius: 6,
          maxRadius: proj.style === 'fireball' ? 14 : 11,
          life: 0,
          maxLife: 0.28,
          delay: 0,
          kind:
            proj.style === 'fireball'
              ? 'fire'
              : proj.style === 'ice_lance'
                ? 'frost'
                : 'void',
          tint: proj.palette.primary,
        });
      }

      for (let k = 0; k < trailCount; k += 1) {
        this.pushParticle({
          x: x + (Math.random() - 0.5) * (proj.style === 'fireball' ? 14 : 6),
          y: y + (Math.random() - 0.5) * (proj.style === 'fireball' ? 14 : 6),
          vx: (Math.random() - 0.5) * 55,
          vy: (Math.random() - 0.5) * 55,
          size:
            proj.style === 'fireball'
              ? 4 + Math.random() * 5.5
              : 2.6 + Math.random() * 3.5,
          color: k === 0 ? proj.palette.core : k === 1 ? proj.palette.secondary : proj.palette.primary,
          alpha: 1,
          life: 0,
          maxLife: 0.22 + Math.random() * 0.16,
          gravity: proj.style === 'heal_orb' ? -30 : 20,
          drag: 0.92,
          shape: trailShape,
          rot: Math.random() * Math.PI,
          vrot: 6,
          glow: true,
        });
      }

      if (t >= 1) {
        if (proj.onArrive) {
          proj.onArrive();
        } else if (proj.style !== 'mana_wisp' && proj.style !== 'card_draw') {
          this.spawnImpactBurst(
            proj.toX,
            proj.toY,
            proj.palette,
            proj.style === 'fireball' ? 38 : 22
          );
        } else {
          this.rings.push({
            x: proj.toX,
            y: proj.toY,
            radius: 4,
            maxRadius: 34,
            color: proj.palette.secondary,
            lineWidth: 3,
            life: 0,
            maxLife: 0.24,
          });
        }
        this.projectiles.splice(i, 1);
      }
    }
  }

  private renderMetalSlugPuffs(ctx: CanvasRenderingContext2D): void {
    const p = PIXEL_SCALE;
    for (const pf of this.puffs) {
      if (pf.delay > 0) continue;
      const t = pf.life / pf.maxLife;
      const gx = this.px(pf.x);
      const gy = this.px(pf.y);
      const r = Math.max(p * 2, this.px(pf.radius));

      if (pf.kind === 'dust') {
        if (t < 0.65) {
          this.drawPixelDisc(ctx, gx, gy, r, '#8a7459', '#1c1510');
          this.drawPixelDisc(ctx, gx - p, gy - p, Math.max(p, r * 0.68), '#c7b08e');
          this.drawPixelDisc(ctx, gx - p * 2, gy - p * 2, Math.max(p, r * 0.36), '#f0dfc2');
        } else {
          this.drawPixelRing(ctx, gx, gy, r, p * 2, '#9e886c');
        }
        continue;
      }

      if (pf.kind === 'smoke') {
        if (t < 0.68) {
          this.drawPixelDisc(ctx, gx, gy, r, '#383445', '#120f17');
          this.drawPixelDisc(ctx, gx - p, gy - p, Math.max(p, r * 0.66), '#625c73');
          if (t < 0.35) {
            this.drawPixelDisc(ctx, gx - p * 2, gy - p * 2, Math.max(p, r * 0.35), '#8c859e');
          }
        } else {
          this.drawPixelRing(ctx, gx, gy, r, p * 2, '#4a4559');
        }
        continue;
      }

      if (pf.kind === 'frost') {
        // Crystalline Neo Geo ice magic cloud + frost shard sparkle!
        if (t < 0.64) {
          this.drawPixelDisc(ctx, gx, gy, r, '#1a75d2', '#0b1830');
          this.drawPixelDisc(ctx, gx - p, gy - p, Math.max(p, r * 0.72), '#6ae6ff');
          this.drawPixelDisc(ctx, gx - p * 2, gy - p * 2, Math.max(p, r * 0.38), '#ffffff');
        } else {
          this.drawPixelRing(ctx, gx, gy, r, p * 2, '#7ce8ff');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(gx - p, gy - p, p * 2, p * 2);
        }
        continue;
      }

      if (pf.kind === 'void') {
        // Sinister Neo Geo shadow-flame wisp puff!
        if (t < 0.66) {
          this.drawPixelDisc(ctx, gx, gy, r, '#3c1566', '#10061c');
          this.drawPixelDisc(ctx, gx - p, gy - p, Math.max(p, r * 0.7), '#a64dff');
          if (t < 0.42) {
            this.drawPixelDisc(ctx, gx - p * 2, gy - p * 2, Math.max(p, r * 0.36), '#ff66f5');
          }
        } else {
          this.drawPixelRing(ctx, gx, gy, r, p * 2, '#9d4edd');
        }
        continue;
      }

      if (pf.kind === 'nature') {
        // Emerald-gold solar spore bloom explosion puff!
        if (t < 0.22) {
          this.drawPixelDisc(ctx, gx, gy, r, '#e6ff8a', '#0c2412');
          this.drawPixelDisc(ctx, gx - p, gy - p, Math.max(p, r * 0.65), '#ffffff');
        } else if (t < 0.65) {
          this.drawPixelDisc(ctx, gx, gy, r, '#157a2c', '#0c2412');
          this.drawPixelDisc(ctx, gx - p, gy - p, Math.max(p, r * 0.75), '#38e054');
          this.drawPixelDisc(ctx, gx - p * 2, gy - p * 2, Math.max(p, r * 0.42), '#e6ff8a');
        } else {
          this.drawPixelRing(ctx, gx, gy, r, p * 2, '#38e054');
        }
        continue;
      }

      if (pf.kind === 'plasma') {
        // High-voltage EMP cyan/gold plasma cloud!
        if (t < 0.24) {
          this.drawPixelDisc(ctx, gx, gy, r, '#ffffff', '#0b1830');
        } else if (t < 0.66) {
          this.drawPixelDisc(ctx, gx, gy, r, '#1868c4', '#0b1830');
          this.drawPixelDisc(ctx, gx - p, gy - p, Math.max(p, r * 0.74), '#38f2ff');
          this.drawPixelDisc(ctx, gx - p * 2, gy - p * 2, Math.max(p, r * 0.42), '#ffd43b');
        } else {
          this.drawPixelRing(ctx, gx, gy, r, p * 2, '#38f2ff');
        }
        continue;
      }

      if (pf.kind === 'holy') {
        // Radiant golden-white holy nova cloud!
        if (t < 0.26) {
          this.drawPixelDisc(ctx, gx, gy, r, '#ffffff', '#291a04');
        } else if (t < 0.68) {
          this.drawPixelDisc(ctx, gx, gy, r, '#e68a00', '#291a04');
          this.drawPixelDisc(ctx, gx - p, gy - p, Math.max(p, r * 0.76), '#ffd43b');
          this.drawPixelDisc(ctx, gx - p * 2, gy - p * 2, Math.max(p, r * 0.45), '#ffffff');
        } else {
          this.drawPixelRing(ctx, gx, gy, r, p * 2, '#ffd43b');
        }
        continue;
      }

      // Classic Metal Slug 4-stage hard-banded fire explosion puff!
      if (t < 0.22) {
        this.drawPixelDisc(ctx, gx, gy, r, '#fff36b', '#140e18');
        this.drawPixelDisc(ctx, gx - p, gy - p, Math.max(p, r * 0.68), '#ffffff');
      } else if (t < 0.48) {
        const bodyColor = pf.tint && pf.tint !== '#ff5a1f' ? pf.tint : '#ff7b1c';
        this.drawPixelDisc(ctx, gx, gy, r, '#c9261c', '#140e18');
        this.drawPixelDisc(ctx, gx - p, gy - p, Math.max(p, r * 0.8), bodyColor);
        this.drawPixelDisc(ctx, gx - p * 2, gy - p * 2, Math.max(p, r * 0.5), '#fff36b');
        this.drawPixelDisc(ctx, gx - p * 2, gy - p * 2, Math.max(p, r * 0.25), '#ffffff');
      } else if (t < 0.74) {
        this.drawPixelDisc(ctx, gx, gy, r, '#3a3547', '#120f17');
        this.drawPixelDisc(ctx, gx - p, gy - p, Math.max(p, r * 0.64), '#5e586e');
        this.drawPixelDisc(ctx, gx + p, gy + p, Math.max(p, r * 0.46), '#ff5a1f');
        if (t < 0.6) {
          this.drawPixelDisc(ctx, gx, gy, Math.max(p, r * 0.24), '#ffd454');
        }
      } else {
        this.drawPixelRing(ctx, gx, gy, r, p * 2, '#4d475c');
      }
    }
  }

  private renderCanvas(): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const p = PIXEL_SCALE;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, window.innerWidth + p * 2, window.innerHeight + p * 2);

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';

    // Super-flash backdrop & screen-wide arcade speed-lines
    this.renderArcadeSpeedLines(ctx);

    // 4 Corner flickering Metal Slug pixel braziers on the Arena Colosseum
    this.renderArenaBraziers(ctx);

    // Living center clash seam, low-HP hazard chevrons, and orbiting Relic runes
    this.renderArenaBattleLine(ctx);
    this.renderLowHpDangerCanvas(ctx);
    this.renderTrackedRelicOrbits(ctx);

    // Chunky stepped pixel wave sweeps (Tidal Wave / Acid Wave / Spinjitzu)
    for (const w of this.waves) {
      const t = w.life / w.maxLife;
      const frontX = this.px(w.x + w.width * t);
      const waveW = this.px(110);
      const isAcid = w.tint === 'acid';
      const isSpin = w.tint === 'spinjitzu';
      const darkCol = isSpin ? '#b82514' : isAcid ? '#19802c' : '#10509e';
      const midCol = isSpin ? '#ff7b1c' : isAcid ? '#38e054' : '#28a0f5';
      const crestCol = isSpin ? '#fff36b' : isAcid ? '#d8ff7a' : '#e6fcff';

      const halfH = Math.floor(w.height * 0.48 / p) * p;
      const slices = 12;
      const sliceH = Math.max(p * 2, Math.floor((halfH * 2) / slices / p) * p);
      for (let s = 0; s < slices; s += 1) {
        const norm = (s + 0.5) / slices - 0.5;
        const bulge = Math.round((1 - norm * norm * 3.2) * 32 / p) * p;
        const sy = this.px(w.y - halfH + s * sliceH);
        ctx.fillStyle = '#120e16';
        ctx.fillRect(frontX - waveW - p, sy - p, waveW + bulge + p * 2, sliceH + p);
        ctx.fillStyle = darkCol;
        ctx.fillRect(frontX - waveW, sy, waveW + bulge, sliceH);
        ctx.fillStyle = midCol;
        ctx.fillRect(frontX - Math.floor(waveW * 0.55 / p) * p, sy, Math.floor(waveW * 0.55 / p) * p + bulge, sliceH);
        ctx.fillStyle = crestCol;
        ctx.fillRect(frontX + bulge - p * 4, sy, p * 4, sliceH);
      }
    }

    // Chunky pixelated spinning runes (gears, vines, radar, shield domes, vortex, crown)
    for (const rune of this.runes) {
      const t = rune.life / rune.maxLife;
      if (t > 0.85 && Math.floor(this.elapsedClock * 20) % 2 === 0) continue;
      const gx = this.px(rune.x);
      const gy = this.px(rune.y);
      const rot = Math.round((this.elapsedClock * rune.spin) / 0.4) * 0.4;

      if (rune.kind === 'gear') {
        this.drawPixelRing(ctx, gx, gy, rune.radius * 0.72, p * 2, '#120e16');
        this.drawPixelRing(ctx, gx, gy, rune.radius * 0.7, p, rune.color);
        for (let i = 0; i < 8; i += 1) {
          const a = rot + (Math.PI * 2 * i) / 8;
          this.drawPixelLine(
            ctx,
            gx + Math.cos(a) * rune.radius * 0.62,
            gy + Math.sin(a) * rune.radius * 0.62,
            gx + Math.cos(a) * rune.radius,
            gy + Math.sin(a) * rune.radius,
            p * 2,
            rune.secondary
          );
        }
      } else if (rune.kind === 'shield') {
        const scale = 0.72 + 0.38 * Math.min(1, t * 2.5);
        const r = rune.radius * scale;
        const pts: { x: number; y: number }[] = [];
        for (let s = 0; s < 6; s += 1) {
          const a = (Math.PI * 2 * s) / 6 - Math.PI / 2;
          pts.push({ x: gx + Math.cos(a) * r, y: gy + Math.sin(a) * r });
        }
        for (let s = 0; s < 6; s += 1) {
          const next = pts[(s + 1) % 6];
          this.drawPixelLine(ctx, pts[s].x, pts[s].y, next.x, next.y, p * 3, '#120e16');
          this.drawPixelLine(ctx, pts[s].x, pts[s].y, next.x, next.y, p * 2, rune.color);
        }
      } else if (rune.kind === 'radar') {
        const expandR = rune.radius * (0.35 + 0.85 * t);
        this.drawPixelRing(ctx, gx, gy, expandR, p, rune.color);
        this.drawPixelRing(ctx, gx, gy, expandR * 0.55, p, rune.secondary);
        this.drawPixelLine(
          ctx,
          gx,
          gy,
          gx + Math.cos(rot) * expandR,
          gy + Math.sin(rot) * expandR,
          p * 2,
          '#ffffff'
        );
      } else if (rune.kind === 'crown') {
        for (let i = 0; i < 8; i += 1) {
          const a = rot + (Math.PI * 2 * i) / 8;
          this.drawPixelLine(
            ctx,
            gx + Math.cos(a) * rune.radius * 0.35,
            gy + Math.sin(a) * rune.radius * 0.35,
            gx + Math.cos(a) * rune.radius,
            gy + Math.sin(a) * rune.radius,
            p * 2,
            i % 2 === 0 ? rune.color : rune.secondary
          );
        }
      } else {
        // Vines & Vortex: chunky segmented pixel arcs
        const arms = rune.kind === 'vines' ? 3 : 4;
        for (let arm = 0; arm < arms; arm += 1) {
          const base = rot + (Math.PI * 2 * arm) / arms;
          let prevX = gx;
          let prevY = gy;
          for (let step = 1; step <= 6; step += 1) {
            const frac = step / 6;
            const r = rune.radius * (0.25 + 0.75 * frac);
            const a = base + frac * 1.9;
            const nx = gx + Math.cos(a) * r;
            const ny = gy + Math.sin(a) * r;
            this.drawPixelLine(ctx, prevX, prevY, nx, ny, p * 2, rune.color);
            prevX = nx;
            prevY = ny;
          }
        }
      }
    }

    // Chunky pixel shockwave rings
    for (const r of this.rings) {
      const t = r.life / r.maxLife;
      const thick = Math.max(p, Math.round(r.lineWidth * (1 - t * 0.65) / p) * p);
      this.drawPixelRing(ctx, r.x, r.y, r.radius + p, thick + p, '#120e16');
      this.drawPixelRing(ctx, r.x, r.y, r.radius, thick, t < 0.25 ? '#ffffff' : r.color);
    }

    // Energy beams (thick arcade laser/tracer streaks with black outline!)
    for (const beam of this.beams) {
      const t = beam.life / beam.maxLife;
      const wOuter = Math.max(p * 3, this.px(beam.width * (1 - t * 0.45)));
      const wCore = Math.max(p, this.px(beam.width * 0.38 * (1 - t * 0.35)));
      this.drawPixelLine(ctx, beam.x0, beam.y0, beam.x1, beam.y1, wOuter + p * 2, '#120e16');
      this.drawPixelLine(ctx, beam.x0, beam.y0, beam.x1, beam.y1, wOuter, beam.color);
      this.drawPixelLine(ctx, beam.x0, beam.y0, beam.x1, beam.y1, wCore, t < 0.35 ? '#ffffff' : beam.core);
    }

    // Metal Slug multi-puff explosions, charcoal smoke & landing dust!
    this.renderMetalSlugPuffs(ctx);

    // Melee slash arcs (chunky stepped arcade crescent slashes)
    for (const s of this.slashes) {
      const t = s.life / s.maxLife;
      const sweep = Math.PI * 0.88;
      const start = s.angle - sweep / 2 + t * 0.4;
      const end = start + sweep * (1 - t * 0.35);
      const segs = 7;
      for (let i = 0; i < segs; i += 1) {
        const a0 = start + ((end - start) * i) / segs;
        const a1 = start + ((end - start) * (i + 1)) / segs;
        const x0 = s.x + Math.cos(a0) * s.radius;
        const y0 = s.y + Math.sin(a0) * s.radius;
        const x1 = s.x + Math.cos(a1) * s.radius;
        const y1 = s.y + Math.sin(a1) * s.radius;
        const thick = i === 0 || i === segs - 1 ? p * 2 : p * 4;
        this.drawPixelLine(ctx, x0, y0, x1, y1, thick + p * 2, '#120e16');
        this.drawPixelLine(ctx, x0, y0, x1, y1, thick, s.color);
        this.drawPixelLine(ctx, x0, y0, x1, y1, Math.max(p, thick - p * 2), '#ffffff');
      }
    }

    // Jagged arcade pixel lightning bolts
    for (const b of this.bolts) {
      const coreW = b.coreWidth ? Math.max(p, this.px(b.coreWidth)) : p;
      for (let i = 0; i < b.points.length - 1; i += 1) {
        const p0 = b.points[i];
        const p1 = b.points[i + 1];
        this.drawPixelLine(ctx, p0.x, p0.y, p1.x, p1.y, coreW + p * 2, '#120e16');
        this.drawPixelLine(ctx, p0.x, p0.y, p1.x, p1.y, coreW + p, b.color);
        this.drawPixelLine(ctx, p0.x, p0.y, p1.x, p1.y, coreW, '#ffffff');
      }
    }

    // Active projectiles (crisp outlined pixel ordnance!)
    for (const proj of this.projectiles) {
      if (proj.elapsed < 0) continue;
      const t = Math.max(0, Math.min(1, proj.elapsed / proj.duration));
      const inv = 1 - t;
      const x =
        inv * inv * proj.fromX +
        2 * inv * t * proj.ctrlX +
        t * t * proj.toX;
      const y =
        inv * inv * proj.fromY +
        2 * inv * t * proj.ctrlY +
        t * t * proj.toY;
      const dx = 2 * inv * (proj.ctrlX - proj.fromX) + 2 * t * (proj.toX - proj.ctrlX);
      const dy = 2 * inv * (proj.ctrlY - proj.fromY) + 2 * t * (proj.toY - proj.ctrlY);
      const dist = Math.max(1, Math.hypot(dx, dy));
      const ux = dx / dist;
      const uy = dy / dist;

      if (proj.style === 'fire_arrow' || proj.style === 'ice_lance' || proj.style === 'pierce_lance') {
        const len = proj.style === 'pierce_lance' ? 28 : 22;
        const tailX = x - ux * len;
        const tailY = y - uy * len;
        this.drawPixelLine(ctx, tailX, tailY, x + ux * 6, y + uy * 6, p * 4, '#120e16');
        this.drawPixelLine(ctx, tailX, tailY, x + ux * 4, y + uy * 4, p * 2, proj.palette.primary);
        this.drawPixelDisc(ctx, x + ux * 4, y + uy * 4, p * 2, '#ffffff');
      } else if (proj.style === 'fireball') {
        this.drawPixelDisc(ctx, x, y, 16, '#d92b1e', '#140e18');
        this.drawPixelDisc(ctx, x - p, y - p, 11, '#ff8c1a');
        this.drawPixelDisc(ctx, x - p * 2, y - p * 2, 6, '#fff36b');
        this.drawPixelDisc(ctx, x - p * 2, y - p * 2, 3, '#ffffff');
      } else if (proj.style === 'pokeball') {
        const gx = this.px(x);
        const gy = this.px(y);
        this.drawPixelDisc(ctx, gx, gy, 13, '#ffffff', '#120e16');
        // Red top half
        ctx.fillStyle = '#ff3344';
        ctx.fillRect(gx - p * 4, gy - p * 4, p * 8, p * 4);
        ctx.fillRect(gx - p * 3, gy - p * 5, p * 6, p);
        // Black belt & center button
        ctx.fillStyle = '#120e16';
        ctx.fillRect(gx - p * 4, gy - p, p * 8, p * 2);
        this.drawPixelDisc(ctx, gx, gy, p * 2, '#fff7c2', '#120e16');
      } else {
        const r = proj.style === 'mana_wisp' || proj.style === 'card_draw' ? 7 : 10;
        this.drawPixelDisc(ctx, x, y, r, proj.palette.primary, '#120e16');
        this.drawPixelDisc(ctx, x - p, y - p, Math.max(p, r * 0.5), '#ffffff');
      }
    }

    // Crisp pixel particles, shrapnel & sparks
    for (const pt of this.particles) {
      // Flicker out cleanly in final 20% instead of soft alpha fade
      if (pt.alpha < 0.22 && Math.floor(this.elapsedClock * 24) % 2 === 0) continue;
      const gx = this.px(pt.x);
      const gy = this.px(pt.y);
      const sz = Math.max(p, Math.round((pt.size * 1.4) / p) * p);

      if (pt.shape === 'debris') {
        ctx.fillStyle = '#120e16';
        ctx.fillRect(gx - sz / 2 - p, gy - sz / 2 - p, sz + p * 2, sz + p * 2);
        ctx.fillStyle = pt.color;
        ctx.fillRect(gx - sz / 2, gy - sz / 2, sz, sz);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(gx - sz / 2, gy - sz / 2, p, p);
      } else if (pt.shape === 'smoke') {
        this.drawPixelDisc(ctx, gx, gy, sz, pt.color, '#120e16');
      } else if (pt.shape === 'ring') {
        this.drawPixelRing(ctx, gx, gy, Math.max(p * 2, sz), p, pt.color);
      } else if (pt.shape === 'plus') {
        ctx.fillStyle = '#120e16';
        ctx.fillRect(gx - sz - p, gy - p * 2, sz * 2 + p * 2, p * 4);
        ctx.fillRect(gx - p * 2, gy - sz - p, p * 4, sz * 2 + p * 2);
        ctx.fillStyle = pt.color;
        ctx.fillRect(gx - sz, gy - p, sz * 2, p * 2);
        ctx.fillRect(gx - p, gy - sz, p * 2, sz * 2);
      } else if (pt.shape === 'star') {
        ctx.fillStyle = pt.color;
        ctx.fillRect(gx - sz, gy - p / 2, sz * 2, p);
        ctx.fillRect(gx - p / 2, gy - sz, p, sz * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(gx - p / 2, gy - p / 2, p, p);
      } else if (pt.shape === 'spark') {
        const speed = Math.max(1, Math.hypot(pt.vx, pt.vy));
        const tx = gx - (pt.vx / speed) * sz * 2.2;
        const ty = gy - (pt.vy / speed) * sz * 2.2;
        this.drawPixelLine(ctx, gx, gy, tx, ty, p, pt.color);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(gx, gy, p, p);
      } else if (pt.shape === 'diamond') {
        ctx.fillStyle = '#120e16';
        ctx.fillRect(gx - p * 2, gy - p * 2, p * 4, p * 4);
        ctx.fillStyle = pt.color;
        ctx.fillRect(gx - p, gy - p * 2, p * 2, p * 4);
        ctx.fillRect(gx - p * 2, gy - p, p * 4, p * 2);
      } else if (pt.shape === 'leaf') {
        ctx.fillStyle = pt.color;
        ctx.fillRect(gx - sz, gy - p, sz * 2, p * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(gx - p, gy - p, p, p);
      } else {
        ctx.fillStyle = '#120e16';
        ctx.fillRect(gx - p, gy - p, sz + p, sz + p);
        ctx.fillStyle = pt.color;
        ctx.fillRect(gx, gy, sz, sz);
      }
    }

    // Crisp Metal Slug / Capcom arcade starburst flashes on top of impacts!
    for (const sb of this.starbursts) {
      const t = sb.life / sb.maxLife;
      const curR = sb.radius * (t < 0.35 ? 0.65 + (t / 0.35) * 0.5 : 1.15 - (t - 0.35) * 0.9);
      this.drawPixelStarburst(ctx, sb.x, sb.y, curR, sb.outerColor, sb.innerColor);
    }

    // Chunky arcade pixel targeting path & Metal Slug lock-on crosshair!
    if (this.targeting.active) {
      const { fromX, fromY, toX, toY, color, secondary } = this.targeting;
      const midX = (fromX + toX) / 2;
      const midY = Math.min(fromY, toY) - 66;
      const dots = 12;
      const blinkOffset = (this.elapsedClock * 3) % 1;

      for (let i = 0; i < dots; i += 1) {
        const t = (i + blinkOffset) / dots;
        if (t > 1) continue;
        const inv = 1 - t;
        const dx = this.px(inv * inv * fromX + 2 * inv * t * midX + t * t * toX);
        const dy = this.px(inv * inv * fromY + 2 * inv * t * midY + t * t * toY);
        ctx.fillStyle = '#120e16';
        ctx.fillRect(dx - p * 2, dy - p * 2, p * 4, p * 4);
        ctx.fillStyle = i % 2 === 0 ? color : secondary;
        ctx.fillRect(dx - p, dy - p, p * 2, p * 2);
      }

      // Chunky 4-corner arcade lock-on bracket reticle
      const tx = this.px(toX);
      const ty = this.px(toY);
      const pulse = Math.floor(this.elapsedClock * 10) % 2 === 0 ? p * 6 : p * 5;
      const arm = p * 3;
      const drawBracket = (bx: number, by: number, sx: number, sy: number) => {
        ctx.fillStyle = '#120e16';
        ctx.fillRect(bx - p, by - p, (sx > 0 ? arm : -arm) + (sx > 0 ? p * 2 : -p * 2), p * 3);
        ctx.fillRect(bx - p, by - p, p * 3, (sy > 0 ? arm : -arm) + (sy > 0 ? p * 2 : -p * 2));
        ctx.fillStyle = color;
        ctx.fillRect(bx, by, sx > 0 ? arm : -arm, p);
        ctx.fillRect(bx, by, p, sy > 0 ? arm : -arm);
      };
      drawBracket(tx - pulse, ty - pulse, 1, 1);
      drawBracket(tx + pulse, ty - pulse, -1, 1);
      drawBracket(tx - pulse, ty + pulse, 1, -1);
      drawBracket(tx + pulse, ty + pulse, -1, -1);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(tx - p, ty - p, p * 2, p * 2);
    }

    ctx.restore();
  }

  private spawnImpactBurst(
    x: number,
    y: number,
    palette: Palette,
    count: number,
    faction?: Faction
  ): void {
    this.starbursts.push({
      x,
      y,
      radius: count >= 34 ? 46 : 30,
      outerColor: palette.primary,
      innerColor: palette.secondary,
      life: 0,
      maxLife: 0.2,
    });
    if (count >= 28) {
      this.spawnMetalSlugExplosion(x, y, 'small', palette.primary, faction);
    }
    this.rings.push({
      x,
      y,
      radius: 8,
      maxRadius: 72,
      color: palette.secondary,
      lineWidth: 6,
      life: 0,
      maxLife: 0.28,
    });
    const capped = Math.min(count, 24);
    for (let i = 0; i < capped; i += 1) {
      const angle = (Math.PI * 2 * i) / capped + (Math.random() - 0.5) * 0.35;
      const speed = 120 + Math.random() * 240;
      this.pushParticle({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 35,
        size: 3 + Math.random() * 3.2,
        color:
          i % 3 === 0
            ? palette.core
            : i % 2 === 0
              ? palette.primary
              : palette.secondary,
        alpha: 1,
        life: 0,
        maxLife: 0.36 + Math.random() * 0.26,
        gravity: 340,
        drag: 0.94,
        shape: i % 3 === 0 ? 'spark' : i % 2 === 0 ? 'debris' : 'diamond',
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 12,
        glow: false,
      });
    }
  }

  screenShake(heavy = false): void {
    const shell = document.querySelector('.arena-shell');
    if (!shell) return;
    const cls = heavy ? 'vfx-screen-shake-heavy' : 'vfx-screen-shake';
    shell.classList.remove('vfx-screen-shake', 'vfx-screen-shake-heavy');
    void (shell as HTMLElement).offsetWidth;
    shell.classList.add(cls);
    this.schedule(() => shell.classList.remove(cls), heavy ? 360 : 220);
  }

  spawnDamageVignette(heavy = false): void {
    const flash = document.createElement('div');
    flash.className = `vfx-damage-vignette ${heavy ? 'heavy' : ''}`;
    this.stage.appendChild(flash);
    this.schedule(() => flash.remove(), heavy ? 480 : 320);
  }

  spawnDamagePopup(
    targetEl: Element | null,
    amount: number,
    isLethal: boolean,
    isMage = false,
    knockbackVec?: { dx: number; dy: number },
    faction?: Faction
  ): void {
    if (!targetEl) return;
    const { x, y } = this.getCenter(targetEl);

    if (isLethal || amount >= 4) {
      this.hitStopMs = isLethal ? 90 : 58;
      this.spawnMetalSlugExplosion(x, y, isLethal ? 'medium' : 'small', undefined, faction);
    } else {
      this.hitStopMs = Math.max(this.hitStopMs, 32);
      this.starbursts.push({
        x,
        y,
        radius: 32,
        outerColor: '#ff7b1c',
        innerColor: '#fff36b',
        life: 0,
        maxLife: 0.18,
      });
    }

    // Comic/arcade onomatopoeia word & directional hit-spark spray!
    if (isLethal) {
      this.spawnImpactWord(x, y - 6, isMage ? 'FINISH!!' : 'K.O.!!', '#ffd43b');
    } else if (amount >= 5) {
      this.spawnImpactWord(x, y - 6, 'SMASH!!', '#ff5a1f');
    } else if (amount >= 3) {
      const words = ['WHAM!', 'CRIT!', 'POW!'];
      this.spawnImpactWord(
        x,
        y - 4,
        words[Math.floor(Math.random() * words.length)],
        faction ? FACTION_PALETTE[faction].secondary : '#ffd43b'
      );
    }

    const rig = (targetEl.querySelector('.unit-standee-rig') ?? targetEl) as HTMLElement;
    rig.classList.remove('vfx-hit-flash', 'vfx-knockback');
    void rig.offsetWidth;
    rig.classList.add('vfx-hit-flash');
    this.schedule(() => rig.classList.remove('vfx-hit-flash'), 300);

    // Directional physical knockback recoil + shrapnel cone!
    if (knockbackVec) {
      const mag = Math.max(1, Math.hypot(knockbackVec.dx, knockbackVec.dy));
      const ux = knockbackVec.dx / mag;
      const uy = knockbackVec.dy / mag;
      const pushDist = isLethal ? 18 : amount >= 4 ? 14 : 9;
      rig.style.setProperty('--kb-x', `${Math.round(ux * pushDist)}px`);
      rig.style.setProperty('--kb-y', `${Math.round(uy * pushDist)}px`);
      rig.classList.add('vfx-knockback');
      this.schedule(() => rig.classList.remove('vfx-knockback'), 260);

      const sprayCount = isLethal ? 14 : amount >= 4 ? 10 : 6;
      const pal = faction ? FACTION_PALETTE[faction] : FACTION_PALETTE.Fire;
      for (let i = 0; i < sprayCount; i += 1) {
        const baseAngle = Math.atan2(uy, ux);
        const spread = (Math.random() - 0.5) * 0.95;
        const spd = 130 + Math.random() * 190;
        this.pushParticle({
          x,
          y,
          vx: Math.cos(baseAngle + spread) * spd,
          vy: Math.sin(baseAngle + spread) * spd - 20,
          size: 3 + Math.random() * 2.5,
          color: i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? pal.secondary : pal.primary,
          alpha: 1,
          life: 0,
          maxLife: 0.24 + Math.random() * 0.16,
          gravity: 300,
          drag: 0.91,
          shape: i % 2 === 0 ? 'spark' : 'debris',
          rot: 0,
          vrot: 0,
          glow: false,
        });
      }
    }

    const pixelSprite = targetEl.querySelector<HTMLElement>('.unit-pixel-sprite');
    if (pixelSprite) {
      pixelSprite.dataset.spriteState = 'hurt';
      pixelSprite.style.animation = 'none';
      void pixelSprite.offsetWidth;
      pixelSprite.style.animation = '';
      this.schedule(() => {
        if (pixelSprite.isConnected && pixelSprite.dataset.spriteState === 'hurt') {
          pixelSprite.dataset.spriteState = 'idle';
        }
      }, 420);
    }

    const popup = document.createElement('div');
    popup.className = `vfx-dmg-popup ${isLethal ? 'lethal' : amount >= 4 ? 'heavy' : ''}`;
    popup.textContent = isLethal ? `K.O.! -${amount}` : `-${amount}`;
    popup.style.left = `${x + (Math.random() - 0.5) * 16}px`;
    popup.style.top = `${y - 16}px`;
    this.stage.appendChild(popup);

    this.rings.push({
      x,
      y,
      radius: 10,
      maxRadius: isLethal ? 96 : 56,
      color: isLethal ? '#ffd24a' : '#ff4757',
      lineWidth: isLethal ? 8 : 5,
      life: 0,
      maxLife: 0.28,
    });

    if (isMage) {
      targetEl.classList.remove('vfx-mage-hurt');
      void (targetEl as HTMLElement).offsetWidth;
      targetEl.classList.add('vfx-mage-hurt');
      this.schedule(() => targetEl.classList.remove('vfx-mage-hurt'), 540);
      this.spawnDamageVignette(isLethal || amount >= 3);
    }

    this.schedule(() => popup.remove(), 920);
    this.screenShake(isLethal || amount >= 4);
  }

  spawnHealPopup(targetEl: Element | null, amount: number): void {
    if (!targetEl) return;
    const { x, y } = this.getCenter(targetEl);

    targetEl.classList.remove('vfx-heal-glow');
    void (targetEl as HTMLElement).offsetWidth;
    targetEl.classList.add('vfx-heal-glow');
    this.schedule(() => targetEl.classList.remove('vfx-heal-glow'), 680);

    const popup = document.createElement('div');
    popup.className = 'vfx-heal-popup';
    popup.textContent = `+${amount} HP`;
    popup.style.left = `${x}px`;
    popup.style.top = `${y - 18}px`;
    this.stage.appendChild(popup);
    this.schedule(() => popup.remove(), 950);

    this.rings.push({
      x,
      y,
      radius: 8,
      maxRadius: 84,
      color: '#57f074',
      lineWidth: 5,
      life: 0,
      maxLife: 0.45,
    });

    // Warm rising emerald-gold vertical pixel healing pillar!
    this.beams.push({
      x0: x,
      y0: y + 48,
      x1: x,
      y1: Math.max(0, y - 140),
      color: '#38e054',
      core: '#fff8b8',
      width: 22,
      life: 0,
      maxLife: 0.4,
    });
    this.starbursts.push({
      x,
      y: y - 8,
      radius: 38,
      outerColor: '#57f074',
      innerColor: '#fff8b8',
      life: 0,
      maxLife: 0.24,
    });

    for (let i = 0; i < 22; i += 1) {
      this.pushParticle({
        x: x + (Math.random() - 0.5) * 68,
        y: y + 18 + (Math.random() - 0.5) * 28,
        vx: (Math.random() - 0.5) * 24,
        vy: -55 - Math.random() * 75,
        size: 3.5 + Math.random() * 3,
        color: i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#57f074' : '#a8ff60',
        alpha: 1,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.35,
        gravity: -25,
        drag: 0.96,
        shape: i % 2 === 0 ? 'plus' : 'leaf',
        rot: 0,
        vrot: i % 2 === 0 ? 0 : (Math.random() - 0.5) * 5,
        glow: true,
      });
    }
  }

  spawnBuffPopup(
    targetEl: Element | null,
    stat: 'atk' | 'hp',
    amount: number,
    cue?: string
  ): void {
    if (!targetEl) return;
    const { x, y } = this.getCenter(targetEl);
    const isAtk = stat === 'atk';
    const palette = isAtk ? FACTION_PALETTE.Tech : FACTION_PALETTE.Nature;

    const rig = targetEl.querySelector('.unit-standee-rig') ?? targetEl;
    rig.classList.remove('vfx-buff-pop');
    void (rig as HTMLElement).offsetWidth;
    rig.classList.add('vfx-buff-pop');
    this.schedule(() => rig.classList.remove('vfx-buff-pop'), 560);

    const popup = document.createElement('div');
    popup.className = `vfx-buff-popup ${isAtk ? 'atk' : 'hp'}`;
    popup.textContent = isAtk ? `+${amount} ATK!` : `+${amount} HP!`;
    popup.style.left = `${x}px`;
    popup.style.top = `${y - 24}px`;
    this.stage.appendChild(popup);
    this.schedule(() => popup.remove(), 980);

    this.runes.push({
      x,
      y,
      radius: 58,
      kind: cue === 'pixel_root_shield' || !isAtk ? 'vines' : 'gear',
      color: palette.primary,
      secondary: palette.secondary,
      life: 0,
      maxLife: 0.8,
      spin: isAtk ? 3.8 : -2.6,
    });

    this.rings.push({
      x,
      y,
      radius: 10,
      maxRadius: 88,
      color: palette.secondary,
      lineWidth: 6,
      life: 0,
      maxLife: 0.42,
    });

    // Twin rising "POWER UP!" arcade pixel beams + starburst pop!
    for (const offsetX of [-16, 16]) {
      this.beams.push({
        x0: x + offsetX,
        y0: y + 44,
        x1: x + offsetX,
        y1: Math.max(0, y - 120),
        color: palette.primary,
        core: '#ffffff',
        width: 10,
        life: 0,
        maxLife: 0.34,
      });
    }
    this.starbursts.push({
      x,
      y,
      radius: 42,
      outerColor: palette.primary,
      innerColor: palette.secondary,
      life: 0,
      maxLife: 0.24,
    });

    for (let i = 0; i < 20; i += 1) {
      const a = (Math.PI * 2 * i) / 20;
      this.pushParticle({
        x: x + Math.cos(a) * 26,
        y: y + Math.sin(a) * 26,
        vx: Math.cos(a) * 40,
        vy: -70 - Math.random() * 85,
        size: 3.2 + Math.random() * 2.8,
        color: i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? palette.primary : palette.secondary,
        alpha: 1,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.3,
        gravity: -20,
        drag: 0.94,
        shape: isAtk ? 'star' : 'leaf',
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 8,
        glow: true,
      });
    }

    if (isAtk) {
      for (let k = 0; k < 3; k += 1) {
        this.spawnMiniLightning(
          x - 36,
          y + (k - 1) * 22,
          x + 36,
          y - (k - 1) * 18,
          '#38f2ff',
          18,
          0.2
        );
      }
    }
  }

  spawnGuardBlock(guardEl: Element | null): void {
    if (!guardEl) return;
    const { x, y } = this.getCenter(guardEl);

    guardEl.classList.remove('vfx-guard-flash');
    void (guardEl as HTMLElement).offsetWidth;
    guardEl.classList.add('vfx-guard-flash');
    this.schedule(() => guardEl.classList.remove('vfx-guard-flash'), 480);

    this.runes.push({
      x,
      y,
      radius: 64,
      kind: 'shield',
      color: '#ffd454',
      secondary: '#ffe999',
      life: 0,
      maxLife: 0.58,
      spin: 0,
    });

    const badge = document.createElement('div');
    badge.className = 'vfx-callout-pill guard';
    badge.textContent = '🛡 GUARD BLOCKS!';
    badge.style.left = `${x}px`;
    badge.style.top = `${y - 36}px`;
    this.stage.appendChild(badge);
    this.schedule(() => badge.remove(), 860);

    this.spawnImpactWord(x + 18, y - 4, 'CLANG!', '#7ce8ff');
    this.spawnImpactBurst(x, y, FACTION_PALETTE.Tech, 14);
  }

  spawnCardFlight(
    fromRect: DOMRect,
    toEl: Element | null,
    artUrl: string,
    cardName: string,
    faction: Faction
  ): void {
    const to = toEl
      ? this.getCenter(toEl)
      : { x: window.innerWidth / 2, y: window.innerHeight * 0.45 };
    const fromX = fromRect.left + fromRect.width / 2;
    const fromY = fromRect.top + fromRect.height / 2;
    const dx = to.x - fromX;
    const dy = to.y - fromY;
    const palette = FACTION_PALETTE[faction];

    const ghost = document.createElement('div');
    ghost.className = `vfx-flying-card faction-${faction}`;
    ghost.style.left = `${fromRect.left}px`;
    ghost.style.top = `${fromRect.top}px`;
    ghost.style.width = `${Math.max(110, fromRect.width)}px`;
    ghost.style.height = `${Math.max(148, fromRect.height)}px`;
    ghost.style.setProperty('--flight-dx', `${dx}px`);
    ghost.style.setProperty('--flight-dy', `${dy}px`);
    const img = document.createElement('img');
    img.src = artUrl;
    img.alt = '';
    const label = document.createElement('span');
    label.textContent = cardName;
    ghost.append(img, label);
    this.stage.appendChild(ghost);
    this.schedule(() => ghost.remove(), 340);

    // Emit spark trail along card flight arc
    this.projectiles.push({
      fromX,
      fromY,
      ctrlX: (fromX + to.x) / 2,
      ctrlY: Math.min(fromY, to.y) - 90,
      toX: to.x,
      toY: to.y,
      elapsed: 0,
      duration: 0.24,
      palette,
      style: 'card_draw',
    });
  }

  spawnDefeatGhost(
    rect: DOMRect,
    artUrl: string,
    faction: Faction
  ): void {
    const ghost = document.createElement('div');
    ghost.className = 'vfx-defeat-ghost';
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;
    const img = document.createElement('img');
    img.src = artUrl;
    img.alt = '';
    ghost.appendChild(img);
    this.stage.appendChild(ghost);
    this.schedule(() => ghost.remove(), 480);

    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const palette = FACTION_PALETTE[faction];
    this.hitStopMs = Math.max(this.hitStopMs, 85);
    // Iconic Metal Slug tall faction-themed magical pillar + smoke + flying shrapnel explosion!
    this.spawnMetalSlugExplosion(cx, cy, 'pillar', palette.primary, faction);
    this.rings.push({
      x: cx,
      y: cy,
      radius: 12,
      maxRadius: 112,
      color: palette.secondary,
      lineWidth: 6,
      life: 0,
      maxLife: 0.34,
    });
    this.screenShake(true);
  }

  spawnManaBurst(orbEl: Element | null, targetEl: Element | null): void {
    if (!orbEl) return;
    const from = this.getCenter(orbEl);
    const to = targetEl
      ? this.getCenter(targetEl)
      : { x: window.innerWidth / 2, y: window.innerHeight * 0.46 };

    orbEl.classList.remove('vfx-mana-spend');
    void (orbEl as HTMLElement).offsetWidth;
    orbEl.classList.add('vfx-mana-spend');
    this.schedule(() => orbEl.classList.remove('vfx-mana-spend'), 380);

    for (let i = 0; i < 3; i += 1) {
      this.projectiles.push({
        fromX: from.x + (Math.random() - 0.5) * 14,
        fromY: from.y + (Math.random() - 0.5) * 14,
        ctrlX: (from.x + to.x) / 2 + (i - 1) * 48,
        ctrlY: Math.min(from.y, to.y) - 45 - i * 18,
        toX: to.x,
        toY: to.y,
        elapsed: -i * 0.03,
        duration: 0.26,
        palette: FACTION_PALETTE.Water,
        style: 'mana_wisp',
      });
    }
  }

  spawnManaRefill(orbEl: Element | null): void {
    if (!orbEl) return;
    const { x, y } = this.getCenter(orbEl);
    orbEl.classList.remove('vfx-mana-refill');
    void (orbEl as HTMLElement).offsetWidth;
    orbEl.classList.add('vfx-mana-refill');
    this.schedule(() => orbEl.classList.remove('vfx-mana-refill'), 620);

    const wrap = orbEl.closest('.energy-orb-wrap');
    if (wrap) {
      wrap.classList.remove('vfx-mana-cascade');
      void (wrap as HTMLElement).offsetWidth;
      wrap.classList.add('vfx-mana-cascade');
      this.schedule(() => wrap.classList.remove('vfx-mana-cascade'), 720);
    }

    this.rings.push({
      x,
      y,
      radius: 12,
      maxRadius: 68,
      color: '#3df2ff',
      lineWidth: 5,
      life: 0,
      maxLife: 0.42,
    });
    for (let i = 0; i < 12; i += 1) {
      const a = (Math.PI * 2 * i) / 12;
      this.pushParticle({
        x: x + Math.cos(a) * 16,
        y: y + Math.sin(a) * 16,
        vx: Math.cos(a) * 85,
        vy: Math.sin(a) * 85,
        size: 2.8,
        color: i % 2 === 0 ? '#99e8ff' : '#2496ff',
        alpha: 1,
        life: 0,
        maxLife: 0.38,
        gravity: 0,
        drag: 0.92,
        shape: 'star',
        rot: 0,
        vrot: 6,
        glow: true,
      });
    }
  }

  spawnCardDrawTrail(
    deckEl: Element | null,
    handCardEl: Element | null,
    overdrawn: boolean
  ): void {
    if (!deckEl) return;
    const from = this.getCenter(deckEl);

    deckEl.classList.remove('vfx-deck-pop');
    void (deckEl as HTMLElement).offsetWidth;
    deckEl.classList.add('vfx-deck-pop');
    this.schedule(() => deckEl.classList.remove('vfx-deck-pop'), 360);

    if (overdrawn) {
      const callout = document.createElement('div');
      callout.className = 'vfx-callout-pill burn';
      callout.textContent = '🔥 HAND FULL — BURNED!';
      callout.style.left = `${from.x}px`;
      callout.style.top = `${from.y - 26}px`;
      this.stage.appendChild(callout);
      this.schedule(() => callout.remove(), 950);
      this.spawnImpactBurst(from.x, from.y, FACTION_PALETTE.Fire, 22);
      return;
    }

    const to = handCardEl
      ? this.getCenter(handCardEl)
      : { x: window.innerWidth * 0.72, y: window.innerHeight * 0.84 };

    this.projectiles.push({
      fromX: from.x,
      fromY: from.y,
      ctrlX: (from.x + to.x) / 2,
      ctrlY: Math.min(from.y, to.y) - 65,
      toX: to.x,
      toY: to.y,
      elapsed: 0,
      duration: 0.28,
      palette: { primary: '#ffd454', secondary: '#3df2ff', core: '#ffffff' },
      style: 'card_draw',
    });
  }

  spawnSummonBurst(
    targetEl: Element | null,
    faction: Faction,
    cue?: string
  ): void {
    if (!targetEl) return;
    const rect = targetEl.getBoundingClientRect();
    const { x, y } = this.getCenter(targetEl);
    const palette = FACTION_PALETTE[faction];

    const beam = document.createElement('div');
    beam.className = 'vfx-summon-beam';
    beam.style.left = `${x}px`;
    beam.style.top = `${y}px`;
    beam.style.background = `linear-gradient(180deg, transparent 0%, ${palette.primary} 45%, ${palette.core} 75%, ${palette.primary} 100%)`;
    this.stage.appendChild(beam);
    this.schedule(() => beam.remove(), 460);

    this.rings.push({
      x,
      y,
      radius: 6,
      maxRadius: 108,
      color: palette.primary,
      lineWidth: 7,
      life: 0,
      maxLife: 0.48,
    });
    this.rings.push({
      x,
      y,
      radius: 4,
      maxRadius: 72,
      color: '#5cf2ff',
      lineWidth: 4,
      life: 0,
      maxLife: 0.36,
    });

    this.spawnImpactBurst(x, y, palette, 22);
    this.spawnLandingDust(x, rect.bottom - 16, rect.width);

    // Card-cue summon accents!
    if (cue === 'pixel_shield_clang' || cue === 'pixel_bubble_wall') {
      this.runes.push({
        x,
        y,
        radius: 62,
        kind: 'shield',
        color: cue === 'pixel_bubble_wall' ? '#7ce8ff' : '#ffd454',
        secondary: palette.primary,
        life: 0,
        maxLife: 0.62,
        spin: 0,
      });
    } else if (cue === 'pixel_radar_ping') {
      this.runes.push({
        x,
        y,
        radius: 78,
        kind: 'radar',
        color: '#38f2ff',
        secondary: '#ffb81c',
        life: 0,
        maxLife: 0.78,
        spin: 6.2,
      });
    } else if (cue === 'pixel_crown_spark') {
      this.runes.push({
        x,
        y,
        radius: 56,
        kind: 'crown',
        color: '#ffb703',
        secondary: '#ff5a1f',
        life: 0,
        maxLife: 0.72,
        spin: 2.2,
      });
    } else if (cue === 'pixel_emerald_glow' || cue === 'pixel_leaf_heal') {
      this.runes.push({
        x,
        y,
        radius: 58,
        kind: 'vines',
        color: '#2fd657',
        secondary: '#a8ff60',
        life: 0,
        maxLife: 0.72,
        spin: 2.8,
      });
    }

    this.crackleZones.push({
      x,
      y,
      w: Math.max(96, rect.width),
      h: Math.max(120, rect.height),
      palette,
      elapsed: 0,
      duration: 0.95,
      tickAccum: 0.05,
    });

    for (let i = 0; i < 4; i += 1) {
      const angle = (Math.PI * 2 * i) / 4 + Math.random() * 0.5;
      this.spawnMiniLightning(
        x,
        y,
        x + Math.cos(angle) * 74,
        y + Math.sin(angle) * 74,
        i % 2 === 0 ? palette.secondary : '#5cf2ff',
        22,
        0.18
      );
    }

    targetEl.classList.remove('vfx-arcane-sizzle');
    void (targetEl as HTMLElement).offsetWidth;
    targetEl.classList.add('vfx-arcane-sizzle');
    this.schedule(() => targetEl.classList.remove('vfx-arcane-sizzle'), 780);

    const rig = targetEl.querySelector('.unit-standee-rig');
    if (rig) {
      rig.classList.remove('vfx-summon-drop');
      void (rig as HTMLElement).offsetWidth;
      rig.classList.add('vfx-summon-drop');
      this.schedule(() => rig.classList.remove('vfx-summon-drop'), 560);
    }
  }

  spawnShatterBurst(targetEl: Element | null, faction: Faction = 'Fire'): void {
    if (!targetEl) return;
    const { x, y } = this.getCenter(targetEl);
    const palette = FACTION_PALETTE[faction];
    this.spawnMetalSlugExplosion(x, y, 'pillar', palette.primary, faction);
    this.rings.push({
      x,
      y,
      radius: 10,
      maxRadius: 112,
      color: palette.secondary,
      lineWidth: 6,
      life: 0,
      maxLife: 0.34,
    });
  }

  spawnPierceBeam(
    defenderEl: Element | null,
    mageEl: Element | null,
    faction: Faction,
    overflow: number
  ): void {
    if (!defenderEl || !mageEl) return;
    const from = this.getCenter(defenderEl);
    const to = this.getCenter(mageEl);
    const palette = FACTION_PALETTE[faction];

    this.beams.push({
      x0: from.x,
      y0: from.y,
      x1: to.x,
      y1: to.y,
      color: palette.primary,
      core: '#ffffff',
      width: 14,
      life: 0,
      maxLife: 0.36,
    });

    this.projectiles.push({
      fromX: from.x,
      fromY: from.y,
      ctrlX: (from.x + to.x) / 2,
      ctrlY: (from.y + to.y) / 2,
      toX: to.x,
      toY: to.y,
      elapsed: 0,
      duration: 0.18,
      palette,
      style: 'pierce_lance',
      onArrive: () => {
        this.spawnMetalSlugExplosion(to.x, to.y, 'small', palette.primary, faction);
        this.rings.push({
          x: to.x,
          y: to.y,
          radius: 8,
          maxRadius: 88,
          color: palette.secondary,
          lineWidth: 6,
          life: 0,
          maxLife: 0.32,
        });
      },
    });

    const callout = document.createElement('div');
    callout.className = 'vfx-callout-pill pierce';
    callout.textContent = `🔱 PIERCE -${overflow}!`;
    callout.style.left = `${(from.x + to.x) / 2}px`;
    callout.style.top = `${(from.y + to.y) / 2}px`;
    this.stage.appendChild(callout);
    this.schedule(() => callout.remove(), 920);
  }

  spawnTriggerPulse(
    sourceEl: Element | null,
    targetEl: Element | null,
    card: CardDefinition
  ): void {
    const palette = FACTION_PALETTE[card.faction];
    const from = sourceEl
      ? this.getCenter(sourceEl)
      : { x: window.innerWidth / 2, y: window.innerHeight * 0.5 };
    const to = targetEl ? this.getCenter(targetEl) : from;

    if (sourceEl) {
      sourceEl.classList.remove('vfx-trigger-pulse');
      void (sourceEl as HTMLElement).offsetWidth;
      sourceEl.classList.add('vfx-trigger-pulse');
      this.schedule(() => sourceEl.classList.remove('vfx-trigger-pulse'), 620);
    }

    switch (card.animation_cue) {
      case 'pixel_crown_spark': {
        this.runes.push({
          x: from.x,
          y: from.y,
          radius: 52,
          kind: 'crown',
          color: '#ffb703',
          secondary: '#ff5a1f',
          life: 0,
          maxLife: 0.65,
          spin: 2.5,
        });
        this.projectiles.push({
          fromX: from.x,
          fromY: from.y,
          ctrlX: (from.x + to.x) / 2 + 40,
          ctrlY: (from.y + to.y) / 2 - 40,
          toX: to.x,
          toY: to.y,
          elapsed: 0,
          duration: 0.3,
          palette,
          style: 'fireball',
        });
        break;
      }

      case 'pixel_emerald_glow':
      case 'pixel_leaf_heal': {
        this.projectiles.push({
          fromX: from.x,
          fromY: from.y,
          ctrlX: (from.x + to.x) / 2,
          ctrlY: Math.min(from.y, to.y) - 55,
          toX: to.x,
          toY: to.y,
          elapsed: 0,
          duration: 0.32,
          palette: FACTION_PALETTE.Nature,
          style: 'heal_orb',
        });
        break;
      }

      case 'pixel_radar_ping': {
        this.runes.push({
          x: from.x,
          y: from.y,
          radius: 82,
          kind: 'radar',
          color: '#38f2ff',
          secondary: '#ffb81c',
          life: 0,
          maxLife: 0.78,
          spin: 6.4,
        });
        break;
      }

      case 'pixel_shadow_burst': {
        this.runes.push({
          x: from.x,
          y: from.y,
          radius: 68,
          kind: 'vortex',
          color: '#9d4edd',
          secondary: '#ff4df2',
          life: 0,
          maxLife: 0.65,
          spin: 5.5,
        });
        this.projectiles.push({
          fromX: from.x,
          fromY: from.y,
          ctrlX: (from.x + to.x) / 2 - 50,
          ctrlY: (from.y + to.y) / 2 - 35,
          toX: to.x,
          toY: to.y,
          elapsed: 0,
          duration: 0.28,
          palette: FACTION_PALETTE.Shadow,
          style: 'shadow_bolt',
        });
        this.beams.push({
          x0: from.x,
          y0: from.y,
          x1: to.x,
          y1: to.y,
          color: '#9d4edd',
          core: '#ff4df2',
          width: 9,
          life: 0,
          maxLife: 0.34,
        });
        break;
      }

      default: {
        this.rings.push({
          x: from.x,
          y: from.y,
          radius: 8,
          maxRadius: 68,
          color: palette.secondary,
          lineWidth: 5,
          life: 0,
          maxLife: 0.38,
        });
        break;
      }
    }
  }

  spawnSpellAnimation(
    card: CardDefinition,
    casterEl: Element | null,
    targetEl: Element | null,
    enemyRowEl: Element | null
  ): void {
    const palette = FACTION_PALETTE[card.faction];
    this.spawnSpellBanner(card.name, card.faction);

    if (casterEl) {
      casterEl.classList.remove('vfx-mage-cast');
      void (casterEl as HTMLElement).offsetWidth;
      casterEl.classList.add('vfx-mage-cast');
      this.schedule(() => casterEl.classList.remove('vfx-mage-cast'), 640);
      const casterPos = this.getCenter(casterEl);
      for (let s = 0; s < 10; s += 1) {
        const a = (Math.PI * 2 * s) / 10;
        this.pushParticle({
          x: casterPos.x,
          y: casterPos.y,
          vx: Math.cos(a) * 140,
          vy: Math.sin(a) * 140,
          size: 4.2,
          color: s % 2 === 0 ? palette.secondary : '#ffffff',
          alpha: 1,
          life: 0,
          maxLife: 0.42,
          gravity: 0,
          drag: 0.92,
          shape: 'star',
          rot: 0,
          vrot: 0,
          glow: false,
        });
      }
    }

    const from = casterEl
      ? this.getCenter(casterEl)
      : { x: window.innerWidth / 2, y: window.innerHeight * 0.78 };

    if (
      card.animation_cue === 'pixel_fireball_burst' &&
      card.effect.target === 'all_enemies'
    ) {
      // Sky-strike meteor barrage raining across the entire enemy row!
      this.spawnSkyMeteorBarrage(enemyRowEl, card.faction);
    } else if (card.animation_cue === 'pixel_fireball_burst' && targetEl) {
      const to = this.getCenter(targetEl);
      this.projectiles.push({
        fromX: from.x,
        fromY: from.y,
        ctrlX: (from.x + to.x) / 2 + (Math.random() < 0.5 ? 55 : -55),
        ctrlY: Math.min(from.y, to.y) - 90,
        toX: to.x,
        toY: to.y,
        elapsed: 0,
        duration: 0.3,
        palette,
        style: 'fireball',
        onArrive: () => {
          this.spawnMetalSlugExplosion(
            to.x,
            to.y,
            'medium',
            palette.primary,
            card.faction
          );
          this.rings.push({
            x: to.x,
            y: to.y,
            radius: 10,
            maxRadius: 118,
            color: palette.secondary,
            lineWidth: 8,
            life: 0,
            maxLife: 0.36,
          });
          this.screenShake(true);
        },
      });
    } else if (card.animation_cue === 'pixel_portal_blast' && targetEl) {
      const to = this.getCenter(targetEl);
      const portalPalette: Palette = {
        primary: '#29e048',
        secondary: '#b8ff42',
        core: '#eaffd1',
      };
      this.runes.push({
        x: to.x,
        y: to.y,
        radius: 74,
        kind: 'vortex',
        color: '#29e048',
        secondary: '#b8ff42',
        life: 0,
        maxLife: 0.72,
        spin: 7.2,
      });
      this.beams.push({
        x0: from.x,
        y0: from.y,
        x1: to.x,
        y1: to.y,
        color: '#29e048',
        core: '#eaffd1',
        width: 14,
        life: 0,
        maxLife: 0.34,
      });
      this.spawnMetalSlugExplosion(to.x, to.y, 'medium', '#29e048', 'Nature');
      this.spawnImpactBurst(to.x, to.y, portalPalette, 26, 'Nature');
      this.screenShake(true);
    } else if (card.animation_cue === 'pixel_ice_lance' && targetEl) {
      const to = this.getCenter(targetEl);
      this.projectiles.push({
        fromX: from.x,
        fromY: from.y,
        ctrlX: (from.x + to.x) / 2,
        ctrlY: Math.min(from.y, to.y) - 60,
        toX: to.x,
        toY: to.y,
        elapsed: 0,
        duration: 0.22,
        palette,
        style: 'ice_lance',
        onArrive: () => {
          this.spawnMetalSlugExplosion(
            to.x,
            to.y,
            'medium',
            palette.primary,
            card.faction
          );
          this.rings.push({
            x: to.x,
            y: to.y,
            radius: 10,
            maxRadius: 108,
            color: '#e6fcff',
            lineWidth: 7,
            life: 0,
            maxLife: 0.36,
          });
          this.screenShake(false);
        },
      });
    } else if (card.animation_cue === 'pixel_pokeball_toss' && targetEl) {
      const to = this.getCenter(targetEl);
      this.projectiles.push({
        fromX: from.x,
        fromY: from.y,
        ctrlX: (from.x + to.x) / 2,
        ctrlY: Math.min(from.y, to.y) - 110,
        toX: to.x,
        toY: to.y,
        elapsed: 0,
        duration: 0.34,
        palette: { primary: '#ff3344', secondary: '#ffd454', core: '#ffffff' },
        style: 'pokeball',
        onArrive: () => {
          this.spawnMetalSlugExplosion(
            to.x,
            to.y,
            'medium',
            '#ff3344',
            card.faction
          );
          this.spawnImpactBurst(
            to.x,
            to.y,
            { primary: '#ff3344', secondary: '#ffd454', core: '#ffffff' },
            24,
            card.faction
          );
          for (let s = 0; s < 10; s += 1) {
            const a = (Math.PI * 2 * s) / 10;
            this.pushParticle({
              x: to.x,
              y: to.y,
              vx: Math.cos(a) * 145,
              vy: Math.sin(a) * 145 - 50,
              size: 5,
              color: '#ffd454',
              alpha: 1,
              life: 0,
              maxLife: 0.58,
              gravity: 160,
              drag: 0.94,
              shape: 'star',
              rot: 0,
              vrot: 8,
              glow: true,
            });
          }
          this.screenShake(true);
        },
      });
    } else if (card.animation_cue === 'pixel_hyper_beam' && enemyRowEl) {
      const rect = enemyRowEl.getBoundingClientRect();
      const y = rect.top + rect.height / 2;
      this.beams.push({
        x0: rect.left - 40,
        y0: y,
        x1: rect.right + 40,
        y1: y,
        color: '#ffb703',
        core: '#ffffff',
        width: 34,
        life: 0,
        maxLife: 0.52,
      });
      this.waves.push({
        x: rect.left - 30,
        y,
        width: rect.width + 60,
        height: Math.max(130, rect.height * 0.9),
        life: 0,
        maxLife: 0.54,
        tint: 'spinjitzu',
      });
      for (let i = 0; i < 3; i += 1) {
        const bx = rect.left + rect.width * (0.2 + i * 0.3);
        this.schedule(() => {
          this.spawnMetalSlugExplosion(
            bx,
            y,
            'pillar',
            palette.primary,
            card.faction
          );
        }, i * 105);
      }
      this.screenShake(true);
    } else if (card.animation_cue === 'pixel_level_up' && targetEl) {
      const to = this.getCenter(targetEl);
      this.rings.push({
        x: to.x,
        y: to.y,
        radius: 10,
        maxRadius: 110,
        color: '#ffd454',
        lineWidth: 7,
        life: 0,
        maxLife: 0.5,
      });
      const badge = document.createElement('div');
      badge.className = 'vfx-callout-pill guard';
      badge.textContent = '★ LEVEL UP! ★';
      badge.style.left = `${to.x}px`;
      badge.style.top = `${to.y - 44}px`;
      this.stage.appendChild(badge);
      this.schedule(() => badge.remove(), 920);
    } else if (card.animation_cue === 'pixel_spinjitzu_spin') {
      if (card.effect.target === 'all_enemies' && enemyRowEl) {
        const rect = enemyRowEl.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        this.waves.push({
          x: rect.left - 30,
          y: midY,
          width: rect.width + 60,
          height: Math.max(135, rect.height * 0.94),
          life: 0,
          maxLife: 0.64,
          tint: 'spinjitzu',
        });
        this.runes.push({
          x: rect.left + rect.width / 2,
          y: midY,
          radius: 86,
          kind: 'vortex',
          color: '#ffd454',
          secondary: '#ff5a1f',
          life: 0,
          maxLife: 0.72,
          spin: 9.5,
        });
        for (let i = 0; i < 3; i += 1) {
          const bx = rect.left + rect.width * (0.2 + i * 0.3);
          this.schedule(() => {
            this.spawnMetalSlugExplosion(
              bx,
              midY,
              'medium',
              palette.primary,
              card.faction
            );
          }, i * 110);
        }
        this.screenShake(true);
      } else if (targetEl) {
        const to = this.getCenter(targetEl);
        this.runes.push({
          x: to.x,
          y: to.y,
          radius: 64,
          kind: 'vortex',
          color: '#ffd454',
          secondary: '#ff5a1f',
          life: 0,
          maxLife: 0.62,
          spin: 10.5,
        });
        this.projectiles.push({
          fromX: from.x,
          fromY: from.y,
          ctrlX: (from.x + to.x) / 2,
          ctrlY: Math.min(from.y, to.y) - 65,
          toX: to.x,
          toY: to.y,
          elapsed: 0,
          duration: 0.22,
          palette,
          style: 'fire_arrow',
          onArrive: () => {
            this.spawnMetalSlugExplosion(
              to.x,
              to.y,
              'medium',
              palette.primary,
              card.faction
            );
          },
        });
      }
    } else if (
      (card.animation_cue === 'pixel_wave_sweep' ||
        card.animation_cue === 'pixel_acid_wave') &&
      enemyRowEl
    ) {
      const rect = enemyRowEl.getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      const waveFaction: Faction =
        card.animation_cue === 'pixel_acid_wave' ? 'Nature' : card.faction;
      this.waves.push({
        x: rect.left - 30,
        y: midY,
        width: rect.width + 60,
        height: Math.max(130, rect.height * 0.92),
        life: 0,
        maxLife: 0.62,
        tint: card.animation_cue === 'pixel_acid_wave' ? 'acid' : 'water',
      });
      for (let i = 0; i < 3; i += 1) {
        const bx = rect.left + rect.width * (0.2 + i * 0.3);
        this.schedule(() => {
          this.spawnMetalSlugExplosion(
            bx,
            midY,
            'medium',
            palette.primary,
            waveFaction
          );
        }, 60 + i * 120);
      }
      this.screenShake(false);
    } else if (card.animation_cue === 'pixel_shadow_bolt') {
      if (targetEl) {
        const to = this.getCenter(targetEl);
        this.projectiles.push({
          fromX: from.x,
          fromY: from.y,
          ctrlX: (from.x + to.x) / 2 - 48,
          ctrlY: Math.min(from.y, to.y) - 70,
          toX: to.x,
          toY: to.y,
          elapsed: 0,
          duration: 0.28,
          palette,
          style: 'shadow_bolt',
          onArrive: () => {
            this.spawnMetalSlugExplosion(
              to.x,
              to.y,
              'medium',
              palette.primary,
              card.faction
            );
            this.rings.push({
              x: to.x,
              y: to.y,
              radius: 10,
              maxRadius: 104,
              color: '#ff4df2',
              lineWidth: 7,
              life: 0,
              maxLife: 0.4,
            });
            this.screenShake(false);
          },
        });
      } else if (enemyRowEl) {
        const rect = enemyRowEl.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        this.beams.push({
          x0: rect.left - 40,
          y0: midY,
          x1: rect.right + 40,
          y1: midY,
          color: '#38f26a',
          core: '#eafff0',
          width: 22,
          life: 0,
          maxLife: 0.46,
        });
        this.beams.push({
          x0: from.x,
          y0: from.y,
          x1: rect.left + rect.width / 2,
          y1: midY,
          color: palette.primary,
          core: palette.secondary,
          width: 14,
          life: 0,
          maxLife: 0.42,
        });
        for (let i = 0; i < 3; i += 1) {
          const bx = rect.left + rect.width * (0.2 + i * 0.3);
          this.schedule(() => {
            this.spawnMetalSlugExplosion(
              bx,
              midY,
              'pillar',
              palette.primary,
              card.faction
            );
          }, i * 105);
        }
        this.screenShake(true);
      }
    } else if (card.animation_cue === 'pixel_gear_surge' && targetEl) {
      const to = this.getCenter(targetEl);
      this.beams.push({
        x0: from.x,
        y0: from.y,
        x1: to.x,
        y1: to.y,
        color: palette.primary,
        core: palette.core,
        width: 11,
        life: 0,
        maxLife: 0.3,
      });
    }
  }

  private spawnElementalAttackPath(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    faction: Faction,
    isRanged: boolean
  ): void {
    const palette = FACTION_PALETTE[faction];
    const steps = isRanged ? 8 : 7;
    const dx = toX - fromX;
    const dy = toY - fromY;
    const dist = Math.max(1, Math.hypot(dx, dy));
    // Perpendicular unit vector for lively lateral magic scatter
    const nx = -dy / dist;
    const ny = dx / dist;

    // Elemental beam/core streak along the attack vector
    if (faction === 'Fire') {
      this.beams.push({
        x0: fromX,
        y0: fromY,
        x1: toX,
        y1: toY,
        color: '#ff5a1f',
        core: '#fff36b',
        width: isRanged ? 10 : 12,
        life: 0,
        maxLife: 0.24,
      });
      for (let i = 1; i <= steps; i += 1) {
        const frac = i / steps;
        const side = (Math.random() - 0.5) * 26;
        const px = fromX + dx * frac + nx * side;
        const py = fromY + dy * frac + ny * side;
        this.pushPuff({
          x: px,
          y: py,
          vx: (Math.random() - 0.5) * 34,
          vy: -30 - Math.random() * 44,
          radius: 7,
          maxRadius: 13 + Math.random() * 7,
          life: 0,
          maxLife: 0.34 + Math.random() * 0.14,
          delay: frac * 0.14,
          kind: 'fire',
        });
        for (let e = 0; e < 2; e += 1) {
          this.pushParticle({
            x: px,
            y: py,
            vx: (dx / dist) * 65 + (Math.random() - 0.5) * 75,
            vy: -45 - Math.random() * 85,
            size: 3.2 + Math.random() * 2.2,
            color: e === 0 ? '#fff36b' : '#ff7b1c',
            alpha: 1,
            life: 0,
            maxLife: 0.34 + Math.random() * 0.2,
            gravity: 110,
            drag: 0.94,
            shape: e === 0 ? 'spark' : 'diamond',
            rot: 0,
            vrot: 0,
            glow: false,
          });
        }
      }
    } else if (faction === 'Water') {
      // Crystalline ice-magic path: jagged frost beam + icy mist puffs + diamond frost shards!
      this.beams.push({
        x0: fromX,
        y0: fromY,
        x1: toX,
        y1: toY,
        color: '#22a7ff',
        core: '#e6fcff',
        width: isRanged ? 11 : 12,
        life: 0,
        maxLife: 0.28,
      });
      for (let i = 1; i <= steps; i += 1) {
        const frac = i / steps;
        const side = (Math.random() - 0.5) * 28;
        const px = fromX + dx * frac + nx * side;
        const py = fromY + dy * frac + ny * side;
        this.pushPuff({
          x: px,
          y: py,
          vx: (Math.random() - 0.5) * 30,
          vy: -12 - Math.random() * 22,
          radius: 6,
          maxRadius: 12 + Math.random() * 6,
          life: 0,
          maxLife: 0.36 + Math.random() * 0.14,
          delay: frac * 0.14,
          kind: 'frost',
        });
        for (let e = 0; e < 2; e += 1) {
          this.pushParticle({
            x: px,
            y: py,
            vx: (dx / dist) * 75 + (Math.random() - 0.5) * 90,
            vy: (Math.random() - 0.5) * 95 - 20,
            size: 3.4 + Math.random() * 2.4,
            color: e === 0 ? '#ffffff' : '#7ce8ff',
            alpha: 1,
            life: 0,
            maxLife: 0.38 + Math.random() * 0.2,
            gravity: 160,
            drag: 0.94,
            shape: e === 0 ? 'diamond' : 'star',
            rot: 0,
            vrot: 0,
            glow: false,
          });
        }
      }
      this.rings.push({
        x: toX,
        y: toY,
        radius: 8,
        maxRadius: 72,
        color: '#7ce8ff',
        lineWidth: 6,
        life: 0,
        maxLife: 0.3,
      });
    } else if (faction === 'Nature') {
      // Swirling emerald vine-lash + razor leaves + healing pollen sparks
      this.beams.push({
        x0: fromX,
        y0: fromY,
        x1: toX,
        y1: toY,
        color: '#2fd657',
        core: '#d8ff7a',
        width: 10,
        life: 0,
        maxLife: 0.26,
      });
      for (let i = 1; i <= steps; i += 1) {
        const frac = i / steps;
        const wave = Math.sin(frac * Math.PI * 3) * 18;
        const px = fromX + dx * frac + nx * wave;
        const py = fromY + dy * frac + ny * wave;
        for (let e = 0; e < 2; e += 1) {
          this.pushParticle({
            x: px,
            y: py,
            vx: nx * wave * 3 + (Math.random() - 0.5) * 60,
            vy: -30 - Math.random() * 65,
            size: 3.6 + Math.random() * 2.2,
            color: e === 0 ? '#4dff5e' : '#d8ff7a',
            alpha: 1,
            life: 0,
            maxLife: 0.42 + Math.random() * 0.2,
            gravity: 140,
            drag: 0.94,
            shape: e === 0 ? 'leaf' : 'plus',
            rot: 0,
            vrot: 0,
            glow: false,
          });
        }
      }
    } else if (faction === 'Tech') {
      // Twin high-voltage crackling lightning arcs along the full attack vector!
      this.spawnMiniLightning(fromX, fromY, toX, toY, '#38f2ff', 26, 0.26);
      this.spawnMiniLightning(
        fromX + nx * 8,
        fromY + ny * 8,
        toX - nx * 8,
        toY - ny * 8,
        '#ffb81c',
        22,
        0.22
      );
      for (let i = 1; i <= steps; i += 1) {
        const frac = i / steps;
        const px = fromX + dx * frac + (Math.random() - 0.5) * 18;
        const py = fromY + dy * frac + (Math.random() - 0.5) * 18;
        this.pushParticle({
          x: px,
          y: py,
          vx: (Math.random() - 0.5) * 120,
          vy: (Math.random() - 0.5) * 120,
          size: 3.5,
          color: i % 2 === 0 ? '#38f2ff' : '#ffb81c',
          alpha: 1,
          life: 0,
          maxLife: 0.28 + Math.random() * 0.16,
          gravity: 120,
          drag: 0.92,
          shape: i % 2 === 0 ? 'spark' : 'diamond',
          rot: 0,
          vrot: 0,
          glow: false,
        });
      }
    } else if (faction === 'Shadow') {
      // Dark-violet & neon-magenta void-flame puffs + phantom lightning!
      this.beams.push({
        x0: fromX,
        y0: fromY,
        x1: toX,
        y1: toY,
        color: '#9d4edd',
        core: '#ff66f5',
        width: 11,
        life: 0,
        maxLife: 0.26,
      });
      for (let i = 1; i <= steps; i += 1) {
        const frac = i / steps;
        const side = (Math.random() - 0.5) * 26;
        const px = fromX + dx * frac + nx * side;
        const py = fromY + dy * frac + ny * side;
        this.pushPuff({
          x: px,
          y: py,
          vx: (Math.random() - 0.5) * 32,
          vy: -20 - Math.random() * 34,
          radius: 6,
          maxRadius: 12 + Math.random() * 6,
          life: 0,
          maxLife: 0.36 + Math.random() * 0.14,
          delay: frac * 0.14,
          kind: 'void',
        });
        this.pushParticle({
          x: px,
          y: py,
          vx: (Math.random() - 0.5) * 80,
          vy: -35 - Math.random() * 55,
          size: 3.4,
          color: i % 2 === 0 ? '#ff66f5' : '#c77dff',
          alpha: 1,
          life: 0,
          maxLife: 0.36,
          gravity: 40,
          drag: 0.94,
          shape: 'star',
          rot: 0,
          vrot: 0,
          glow: false,
        });
      }
    } else if (faction === 'Ninja') {
      // Crimson-and-gold kunai streak + spinning shuriken stars + ninja smoke puffs!
      this.beams.push({
        x0: fromX,
        y0: fromY,
        x1: toX,
        y1: toY,
        color: '#e63946',
        core: '#ffd454',
        width: 10,
        life: 0,
        maxLife: 0.22,
      });
      for (let i = 1; i <= steps; i += 1) {
        const frac = i / steps;
        const px = fromX + dx * frac + (Math.random() - 0.5) * 20;
        const py = fromY + dy * frac + (Math.random() - 0.5) * 20;
        if (i % 2 === 0) {
          this.pushPuff({
            x: px,
            y: py,
            vx: (Math.random() - 0.5) * 35,
            vy: -18 - Math.random() * 26,
            radius: 5,
            maxRadius: 11,
            life: 0,
            maxLife: 0.3,
            delay: frac * 0.12,
            kind: 'smoke',
          });
        }
        this.pushParticle({
          x: px,
          y: py,
          vx: (dx / dist) * 90 + (Math.random() - 0.5) * 60,
          vy: (Math.random() - 0.5) * 70,
          size: 4,
          color: i % 2 === 0 ? '#ffd454' : '#ff4757',
          alpha: 1,
          life: 0,
          maxLife: 0.32,
          gravity: 90,
          drag: 0.94,
          shape: i % 2 === 0 ? 'star' : 'spark',
          rot: 0,
          vrot: 0,
          glow: false,
        });
      }
    } else {
      // Light: Radiant golden-white sunbeam lance + holy pixel stars!
      this.beams.push({
        x0: fromX,
        y0: fromY,
        x1: toX,
        y1: toY,
        color: '#ffd454',
        core: '#ffffff',
        width: 13,
        life: 0,
        maxLife: 0.28,
      });
      for (let i = 1; i <= steps; i += 1) {
        const frac = i / steps;
        const px = fromX + dx * frac + (Math.random() - 0.5) * 24;
        const py = fromY + dy * frac + (Math.random() - 0.5) * 24;
        this.pushParticle({
          x: px,
          y: py,
          vx: (Math.random() - 0.5) * 85,
          vy: -35 - Math.random() * 65,
          size: 4.2,
          color: i % 2 === 0 ? '#ffffff' : palette.primary,
          alpha: 1,
          life: 0,
          maxLife: 0.38,
          gravity: 40,
          drag: 0.94,
          shape: i % 2 === 0 ? 'star' : 'plus',
          rot: 0,
          vrot: 0,
          glow: false,
        });
      }
    }
  }

  spawnAttackEffect(
    attackerEl: Element | null,
    targetEl: Element | null,
    isRanged: boolean,
    faction: Faction,
    cue?: string
  ): void {
    if (!attackerEl || !targetEl) return;
    const from = this.getCenter(attackerEl);
    const to = this.getCenter(targetEl);
    const palette = FACTION_PALETTE[faction];

    this.spawnElementalAttackPath(from.x, from.y, to.x, to.y, faction, isRanged);

    const pixelSprite = attackerEl.querySelector<HTMLElement>('.unit-pixel-sprite');
    if (pixelSprite) {
      pixelSprite.dataset.spriteState = 'attack';
      pixelSprite.style.animation = 'none';
      void pixelSprite.offsetWidth;
      pixelSprite.style.animation = '';
      this.schedule(() => {
        if (pixelSprite.isConnected && pixelSprite.dataset.spriteState === 'attack') {
          pixelSprite.dataset.spriteState = 'idle';
        }
      }, 440);
    }

    if (isRanged) {
      const midX = (from.x + to.x) / 2;
      const midY = Math.min(from.y, to.y) - 65;
      const projStyle: ProjectileStyle =
        cue === 'pixel_fire_arrow'
          ? 'fire_arrow'
          : cue === 'pixel_ice_lance'
            ? 'ice_lance'
            : cue === 'pixel_shadow_bolt'
              ? 'shadow_bolt'
              : 'orb';

      this.projectiles.push({
        fromX: from.x,
        fromY: from.y,
        ctrlX: midX,
        ctrlY: midY,
        toX: to.x,
        toY: to.y,
        elapsed: 0,
        duration: projStyle === 'ice_lance' ? 0.2 : 0.24,
        palette,
        style: projStyle,
        onArrive: () => {
          this.spawnImpactBurst(
            to.x,
            to.y,
            palette,
            projStyle === 'ice_lance' ? 28 : 22,
            faction
          );
          if (projStyle === 'ice_lance') {
            this.rings.push({
              x: to.x,
              y: to.y,
              radius: 6,
              maxRadius: 84,
              color: '#e6fcff',
              lineWidth: 5,
              life: 0,
              maxLife: 0.34,
            });
          }
        },
      });

      const rig = (attackerEl.querySelector('.unit-standee-rig') ??
        attackerEl) as HTMLElement;
      rig.classList.add('vfx-recoil');
      this.schedule(() => rig.classList.remove('vfx-recoil'), 240);
    } else {
      const dx = (to.x - from.x) * 0.64;
      const dy = (to.y - from.y) * 0.64;
      const angle = Math.atan2(to.y - from.y, to.x - from.x);

      const rig = (attackerEl.querySelector('.unit-standee-rig') ??
        attackerEl) as HTMLElement;
      rig.style.setProperty('--lunge-x', `${dx}px`);
      rig.style.setProperty('--lunge-y', `${dy}px`);
      rig.classList.add('vfx-lunge');
      this.schedule(() => rig.classList.remove('vfx-lunge'), 320);

      // Classic SNK / Capcom arcade tinted afterimage dash trail!
      this.spawnDashAfterimages(attackerEl, dx, dy, faction);

      // High-speed Haste dash streak, Shadow slash, or Lightning zip!
      if (
        cue === 'pixel_flame_dash' ||
        cue === 'pixel_bolt_zip' ||
        cue === 'pixel_pickle_dash' ||
        cue === 'pixel_shadow_slash'
      ) {
        this.beams.push({
          x0: from.x,
          y0: from.y,
          x1: to.x,
          y1: to.y,
          color:
            cue === 'pixel_pickle_dash'
              ? '#46ff6b'
              : cue === 'pixel_shadow_slash'
                ? '#ff4df2'
                : palette.primary,
          core: palette.core,
          width: cue === 'pixel_shadow_slash' ? 12 : 10,
          life: 0,
          maxLife: 0.24,
        });
        if (cue === 'pixel_bolt_zip' || cue === 'pixel_pickle_dash') {
          this.spawnMiniLightning(
            from.x,
            from.y,
            to.x,
            to.y,
            cue === 'pixel_pickle_dash' ? '#a8ff60' : '#7ce8ff',
            24,
            0.22
          );
        }
      }

      // Heavy ground-slam shockwave for Lava Charge / Timber Crush / Vine Slam!
      if (
        cue === 'pixel_lava_charge' ||
        cue === 'pixel_timber_crush' ||
        cue === 'pixel_vine_slam'
      ) {
        this.rings.push({
          x: to.x,
          y: to.y,
          radius: 12,
          maxRadius: 112,
          color: palette.primary,
          lineWidth: 9,
          life: 0,
          maxLife: 0.42,
        });
        this.screenShake(true);
      }

      // Sweeping double-arc weapon slash on target
      this.slashes.push({
        x: to.x,
        y: to.y,
        angle: angle - 0.4,
        radius: 58,
        color: palette.primary,
        core: palette.core,
        life: 0,
        maxLife: 0.28,
      });
      this.slashes.push({
        x: to.x,
        y: to.y,
        angle: angle + 0.8,
        radius: 46,
        color: palette.secondary,
        core: '#ffffff',
        life: 0,
        maxLife: 0.24,
      });
      this.spawnImpactBurst(to.x, to.y, palette, 24);
    }
  }

  private spawnDashAfterimages(
    attackerEl: Element,
    dx: number,
    dy: number,
    faction: Faction
  ): void {
    const visual = attackerEl.querySelector<HTMLElement>(
      '.unit-pixel-sprite, .unit-standee-crest, .unit-standee-cutout'
    );
    if (!visual) return;
    const rect = visual.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const palette = FACTION_PALETTE[faction];
    const facingFlip = attackerEl.classList.contains('facing-opponent');
    const steps = [
      { frac: 0.28, delay: 45, opacity: 0.68 },
      { frac: 0.56, delay: 95, opacity: 0.52 },
    ];

    for (const step of steps) {
      this.schedule(() => {
        const clone = visual.cloneNode(true) as HTMLElement;
        clone.classList.add('vfx-dash-afterimage');
        clone.style.position = 'fixed';
        clone.style.left = `${rect.left + dx * step.frac}px`;
        clone.style.top = `${rect.top + dy * step.frac}px`;
        clone.style.width = `${rect.width}px`;
        clone.style.height = `${rect.height}px`;
        clone.style.margin = '0';
        clone.style.opacity = `${step.opacity}`;
        clone.style.setProperty('--afterimage-tint', palette.primary);
        if (facingFlip && clone.classList.contains('unit-pixel-sprite')) {
          clone.style.transform = 'scaleX(-1)';
        }
        this.stage.appendChild(clone);
        this.schedule(() => clone.remove(), 220);
      }, step.delay);
    }
  }

  spawnSpellBanner(spellName: string, faction: Faction): void {
    const palette = FACTION_PALETTE[faction];
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight * 0.46;

    // Arcade Super-Flash dark freeze + speed lines!
    this.superFlashTimer = 0.24;
    this.speedLineTimer = 0.44;
    this.speedLineColor = palette.secondary;

    const banner = document.createElement('div');
    banner.className = 'vfx-center-banner spell vfx-arcane-sizzle';
    banner.style.borderColor = palette.primary;
    banner.innerHTML = `<span class="vfx-banner-tag">★ SPECIAL ATTACK! ★</span><strong>${spellName.toUpperCase()}!</strong>`;
    this.stage.appendChild(banner);
    this.schedule(() => banner.remove(), 1020);

    this.spawnImpactBurst(cx, cy, palette, 42, faction);

    this.crackleZones.push({
      x: cx,
      y: cy,
      w: 280,
      h: 96,
      palette,
      elapsed: 0,
      duration: 0.9,
      tickAccum: 0.05,
    });

    for (let i = 0; i < 6; i += 1) {
      const angle = (Math.PI * 2 * i) / 6 + (Math.random() - 0.5) * 0.4;
      this.spawnMiniLightning(
        cx,
        cy,
        cx + Math.cos(angle) * (120 + Math.random() * 50),
        cy + Math.sin(angle) * (70 + Math.random() * 40),
        i % 2 === 0 ? palette.secondary : '#5cf2ff',
        26,
        0.22
      );
    }
  }

  triggerVersusClashBurst(isFightCall = false): void {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight * 0.48;
    this.speedLineTimer = isFightCall ? 0.56 : 0.48;
    this.speedLineColor = isFightCall ? '#ffd43b' : '#ff5a1f';
    this.starbursts.push({
      x: cx,
      y: cy,
      radius: isFightCall ? 88 : 74,
      outerColor: isFightCall ? '#ffd43b' : '#ff5a1f',
      innerColor: '#fff36b',
      life: 0,
      maxLife: 0.32,
    });
    this.slashes.push({
      x: cx,
      y: cy,
      angle: -Math.PI * 0.25,
      radius: 112,
      color: isFightCall ? '#ffd43b' : '#ff4757',
      core: '#ffffff',
      life: 0,
      maxLife: 0.34,
    });
    this.slashes.push({
      x: cx,
      y: cy,
      angle: Math.PI * 0.75,
      radius: 112,
      color: isFightCall ? '#3df2ff' : '#ff981a',
      core: '#ffffff',
      life: 0,
      maxLife: 0.34,
    });
    this.rings.push({
      x: cx,
      y: cy,
      radius: 14,
      maxRadius: 185,
      color: isFightCall ? '#fff36b' : '#ff5a1f',
      lineWidth: 8,
      life: 0,
      maxLife: 0.42,
    });
    this.screenShake(true);
  }

  spawnCombatPhaseBanner(): void {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight * 0.46;

    // Screen-wide Metal Slug crimson-gold combat speed-line sweep!
    this.superFlashTimer = 0.18;
    this.speedLineTimer = 0.52;
    this.speedLineColor = '#ffd43b';

    const banner = document.createElement('div');
    banner.className = 'vfx-center-banner combat-banner';
    banner.innerHTML = `<span class="vfx-banner-tag">★ LOCK &amp; LOAD ★</span><strong>COMBAT START!</strong>`;
    this.stage.appendChild(banner);
    this.schedule(() => banner.remove(), 920);

    // Crossed twin crimson slash arcs!
    this.slashes.push({
      x: cx,
      y: cy,
      angle: -Math.PI * 0.25,
      radius: 95,
      color: '#f23f52',
      core: '#ffd454',
      life: 0,
      maxLife: 0.34,
    });
    this.slashes.push({
      x: cx,
      y: cy,
      angle: Math.PI * 0.75,
      radius: 95,
      color: '#ff8c24',
      core: '#ffffff',
      life: 0,
      maxLife: 0.34,
    });
    this.rings.push({
      x: cx,
      y: cy,
      radius: 14,
      maxRadius: 150,
      color: '#f23f52',
      lineWidth: 6,
      life: 0,
      maxLife: 0.4,
    });
  }

  spawnTurnBanner(mageName: string, turnNumber: number): void {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight * 0.46;

    const banner = document.createElement('div');
    banner.className = 'vfx-center-banner turn';
    banner.innerHTML = `<span class="vfx-banner-tag">MISSION · TURN ${turnNumber}</span><strong>${mageName.toUpperCase()}!</strong>`;
    this.stage.appendChild(banner);
    this.schedule(() => banner.remove(), 1050);

    this.rings.push({
      x: cx,
      y: cy,
      radius: 18,
      maxRadius: 135,
      color: '#ffd454',
      lineWidth: 4,
      life: 0,
      maxLife: 0.44,
    });
  }
}
