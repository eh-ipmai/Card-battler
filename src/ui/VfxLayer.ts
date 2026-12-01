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

type ParticleShape =
  | 'circle'
  | 'shard'
  | 'diamond'
  | 'ring'
  | 'leaf'
  | 'plus'
  | 'spark'
  | 'star';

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

/**
 * 60fps HTML5 Canvas + DOM overlay VFX engine inspired by Slay the Spire.
 * Driven strictly by Rules Engine EventBus hooks; never mutates game state.
 */
export class VfxLayer {
  private stage: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private activeTimers = new Set<number>();

  private particles: Particle[] = [];
  private rings: ShockwaveRing[] = [];
  private slashes: SlashArc[] = [];
  private bolts: LightningBolt[] = [];
  private crackleZones: CrackleZone[] = [];
  private projectiles: Projectile[] = [];
  private beams: EnergyBeam[] = [];
  private runes: SpinningRune[] = [];
  private waves: WaveSweep[] = [];
  private trackedUnits: TrackedUnitAura[] = [];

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
  private elapsedClock = 0;
  private auraAccumulator = 0;
  private ambientAccumulator = 0;
  private fireworkAccumulator = 0;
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
      this.hitStopMs = 85;
      this.spawnImpactBurst(x, y, FACTION_PALETTE.Fire, 48);
      this.rings.push({
        x,
        y,
        radius: 12,
        maxRadius: 170,
        color: '#ffd454',
        lineWidth: 9,
        life: 0,
        maxLife: 0.65,
      });
      this.screenShake(true);
    }
    // Immediate celebratory twin fireworks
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
    this.rings = [];
    this.slashes = [];
    this.bolts = [];
    this.crackleZones = [];
    this.projectiles = [];
    this.beams = [];
    this.runes = [];
    this.waves = [];
    this.trackedUnits = [];
    this.victoryFireworksActive = false;
    this.targeting.active = false;
    this.stage.remove();
  }

  private resizeCanvas(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.max(1, Math.floor(w * dpr));
    this.canvas.height = Math.max(1, Math.floor(h * dpr));
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    if (this.ctx) {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  private startLoop(): void {
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTimestamp) / 1000));
      this.lastTimestamp = now;

      if (this.hitStopMs > 0) {
        this.hitStopMs = Math.max(0, this.hitStopMs - rawDt * 1000);
        this.renderCanvas();
      } else {
        this.elapsedClock += rawDt;
        this.update(rawDt);
        this.renderCanvas();
      }

      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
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
    const colors = ['#ffd454', '#3df2ff', '#57f074', '#ff6b7a', '#c77dff'];
    const c1 = colors[Math.floor(Math.random() * colors.length)];
    const c2 = colors[Math.floor(Math.random() * colors.length)];

    this.rings.push({
      x,
      y,
      radius: 6,
      maxRadius: 96,
      color: c1,
      lineWidth: 5,
      life: 0,
      maxLife: 0.55,
    });

    const count = 28;
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.18;
      const speed = 90 + Math.random() * 190;
      this.pushParticle({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 35,
        size: 3 + Math.random() * 3.2,
        color: i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? c1 : c2,
        alpha: 1,
        life: 0,
        maxLife: 0.7 + Math.random() * 0.5,
        gravity: 165,
        drag: 0.96,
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

  private update(dt: number): void {
    this.emitColosseumAtmosphere(dt);
    this.emitAmbientAuras(dt);
    this.updateCrackleZones(dt);

    if (this.victoryFireworksActive) {
      this.fireworkAccumulator -= dt;
      if (this.fireworkAccumulator <= 0) {
        this.fireworkAccumulator = 0.55 + Math.random() * 0.45;
        this.launchFirework(
          window.innerWidth * (0.15 + Math.random() * 0.7),
          window.innerHeight * (0.16 + Math.random() * 0.45)
        );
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

  private renderErrantMagicPlumes(ctx: CanvasRenderingContext2D): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w === 0 || h === 0) return;

    const pPal = FACTION_PALETTE[this.playerMagicFaction];
    const rPal = FACTION_PALETTE[this.rivalMagicFaction];
    const t = this.elapsedClock * (this.combatMagicIntensity ? 1.15 : 0.72);
    const strength = this.combatMagicIntensity ? 0.2 : 0.14;

    const plumes: {
      x: number;
      y: number;
      r: number;
      color: string;
      alpha: number;
    }[] = [
      // Left edge drifting up/down
      {
        x: -10,
        y: h * (0.58 + Math.sin(t * 0.9) * 0.26),
        r: Math.max(150, Math.min(280, w * 0.24)),
        color: pPal.primary,
        alpha: strength,
      },
      // Right edge drifting counter-phase
      {
        x: w + 10,
        y: h * (0.56 + Math.cos(t * 0.82) * 0.26),
        r: Math.max(150, Math.min(280, w * 0.24)),
        color: pPal.secondary,
        alpha: strength * 0.92,
      },
      // Bottom edge flowing beneath your hand
      {
        x: w * (0.5 + Math.sin(t * 0.65) * 0.32),
        y: h + 16,
        r: Math.max(180, Math.min(340, w * 0.3)),
        color: pPal.primary,
        alpha: strength * 1.1,
      },
      // Subtle rival magic plume whispering along the top edge
      {
        x: w * (0.5 + Math.cos(t * 0.58) * 0.28),
        y: -18,
        r: Math.max(130, Math.min(240, w * 0.2)),
        color: rPal.primary,
        alpha: strength * 0.62,
      },
    ];

    for (const plume of plumes) {
      ctx.save();
      ctx.globalAlpha = plume.alpha;
      const grad = ctx.createRadialGradient(
        plume.x,
        plume.y,
        0,
        plume.x,
        plume.y,
        plume.r
      );
      grad.addColorStop(0, plume.color);
      grad.addColorStop(0.5, plume.color);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(plume.x, plume.y, plume.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private renderCanvas(): void {
    const ctx = this.ctx;
    if (!ctx) return;

    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Flowing faction-colored errant magic plumes around the viewport margins
    this.renderErrantMagicPlumes(ctx);

    // Tidal wave sweeps
    for (const w of this.waves) {
      const t = w.life / w.maxLife;
      const alpha = Math.sin(t * Math.PI);
      const frontX = w.x + w.width * t;
      const waveW = 140;

      const isAcid = w.tint === 'acid';
      const isSpin = w.tint === 'spinjitzu';
      const grad = ctx.createLinearGradient(frontX - waveW, w.y, frontX + 35, w.y);
      grad.addColorStop(
        0,
        isSpin
          ? 'rgba(255, 90, 31, 0)'
          : isAcid
            ? 'rgba(54, 214, 72, 0)'
            : 'rgba(34, 167, 255, 0)'
      );
      grad.addColorStop(
        0.55,
        isSpin
          ? `rgba(255, 90, 31, ${0.5 * alpha})`
          : isAcid
            ? `rgba(48, 224, 74, ${0.46 * alpha})`
            : `rgba(34, 167, 255, ${0.42 * alpha})`
      );
      grad.addColorStop(
        0.85,
        isSpin
          ? `rgba(255, 212, 84, ${0.85 * alpha})`
          : isAcid
            ? `rgba(168, 255, 74, ${0.82 * alpha})`
            : `rgba(124, 232, 255, ${0.78 * alpha})`
      );
      grad.addColorStop(
        1,
        isSpin
          ? `rgba(255, 248, 200, ${0.95 * alpha})`
          : isAcid
            ? `rgba(235, 255, 196, ${0.92 * alpha})`
            : `rgba(230, 252, 255, ${0.9 * alpha})`
      );

      ctx.save();
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(frontX - waveW, w.y - w.height * 0.55);
      ctx.quadraticCurveTo(
        frontX + 42,
        w.y - w.height * 0.35,
        frontX + 24,
        w.y
      );
      ctx.quadraticCurveTo(
        frontX + 42,
        w.y + w.height * 0.35,
        frontX - waveW,
        w.y + w.height * 0.55
      );
      ctx.closePath();
      ctx.fill();

      // White foaming crest line
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.85 * alpha;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(frontX - 18, w.y - w.height * 0.48);
      ctx.quadraticCurveTo(frontX + 34, w.y, frontX - 18, w.y + w.height * 0.48);
      ctx.stroke();
      ctx.restore();
    }

    // Spinning runes (gears, vines, radar, shield domes, shadow vortex, solar crown)
    for (const rune of this.runes) {
      const t = rune.life / rune.maxLife;
      const alpha = t < 0.2 ? t / 0.2 : Math.max(0, 1 - (t - 0.2) / 0.8);
      const rot = this.elapsedClock * rune.spin;

      ctx.save();
      ctx.translate(rune.x, rune.y);
      ctx.globalAlpha = alpha * 0.9;

      if (rune.kind === 'gear') {
        ctx.rotate(rot);
        ctx.strokeStyle = rune.color;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(0, 0, rune.radius * 0.72, 0, Math.PI * 2);
        ctx.stroke();
        const teeth = 8;
        for (let i = 0; i < teeth; i += 1) {
          const a = (Math.PI * 2 * i) / teeth;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * rune.radius * 0.68, Math.sin(a) * rune.radius * 0.68);
          ctx.lineTo(Math.cos(a) * rune.radius, Math.sin(a) * rune.radius);
          ctx.stroke();
        }
        ctx.rotate(-rot * 2.1);
        ctx.strokeStyle = rune.secondary;
        ctx.lineWidth = 2;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.arc(0, 0, rune.radius * 0.45, 0, Math.PI * 2);
        ctx.stroke();
      } else if (rune.kind === 'vines') {
        ctx.rotate(rot);
        ctx.strokeStyle = rune.color;
        ctx.lineWidth = 3.5;
        for (let arm = 0; arm < 3; arm += 1) {
          const base = (Math.PI * 2 * arm) / 3;
          ctx.beginPath();
          for (let step = 0; step <= 14; step += 1) {
            const p = step / 14;
            const r = rune.radius * (0.28 + 0.72 * p);
            const a = base + p * 2.4;
            const px = Math.cos(a) * r;
            const py = Math.sin(a) * r;
            if (step === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }
      } else if (rune.kind === 'radar') {
        const expandR = rune.radius * (0.3 + 0.95 * t);
        ctx.strokeStyle = rune.color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, expandR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, expandR * 0.58, 0, Math.PI * 2);
        ctx.stroke();
        // Rotating sonar sweep wedge
        ctx.fillStyle = rune.secondary;
        ctx.globalAlpha = alpha * 0.32;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, expandR, rot, rot + 0.8);
        ctx.closePath();
        ctx.fill();
      } else if (rune.kind === 'shield') {
        const scale = 0.7 + 0.42 * (1 - Math.pow(1 - t, 3));
        const r = rune.radius * scale;
        ctx.strokeStyle = rune.color;
        ctx.fillStyle = rune.secondary;
        ctx.lineWidth = 4;
        ctx.beginPath();
        for (let s = 0; s < 6; s += 1) {
          const a = (Math.PI * 2 * s) / 6 - Math.PI / 2;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.globalAlpha = alpha * 0.22;
        ctx.fill();
        ctx.globalAlpha = alpha * 0.95;
        ctx.stroke();
      } else if (rune.kind === 'vortex') {
        ctx.rotate(-rot * 1.4);
        ctx.strokeStyle = rune.color;
        ctx.lineWidth = 3.5;
        for (let s = 0; s < 4; s += 1) {
          const start = (Math.PI * 2 * s) / 4;
          ctx.beginPath();
          ctx.arc(0, 0, rune.radius * (1 - t * 0.45), start, start + 1.1);
          ctx.stroke();
        }
      } else if (rune.kind === 'crown') {
        ctx.rotate(rot * 0.6);
        ctx.strokeStyle = rune.color;
        ctx.lineWidth = 3;
        const rays = 10;
        for (let i = 0; i < rays; i += 1) {
          const a = (Math.PI * 2 * i) / rays;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * rune.radius * 0.35, Math.sin(a) * rune.radius * 0.35);
          ctx.lineTo(Math.cos(a) * rune.radius, Math.sin(a) * rune.radius);
          ctx.stroke();
        }
      }

      ctx.restore();
    }

    // Energy beams (Relic scorch, Pierce lance, Shadow curse, Haste dash)
    for (const beam of this.beams) {
      const t = beam.life / beam.maxLife;
      const alpha = Math.max(0, 1 - t);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(beam.x0, beam.y0);
      ctx.lineTo(beam.x1, beam.y1);
      ctx.strokeStyle = beam.color;
      ctx.globalAlpha = alpha * 0.78;
      ctx.lineWidth = beam.width * (1 - t * 0.4);
      ctx.stroke();

      ctx.strokeStyle = beam.core;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = Math.max(2, beam.width * 0.35 * (1 - t * 0.3));
      ctx.stroke();
      ctx.restore();
    }

    // Shockwave rings
    for (const r of this.rings) {
      const alpha = Math.max(0, 1 - r.life / r.maxLife);
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = alpha * 0.85;
      ctx.lineWidth = r.lineWidth * alpha;
      ctx.stroke();
    }

    // Melee slash arcs
    for (const s of this.slashes) {
      const t = s.life / s.maxLife;
      const alpha = Math.max(0, 1 - t);
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      const sweep = Math.PI * 0.85;
      const start = -sweep / 2 + t * 0.35;
      const end = start + sweep * (1 - t * 0.3);

      ctx.beginPath();
      ctx.arc(0, 0, s.radius, start, end);
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = alpha * 0.9;
      ctx.lineWidth = 14 * alpha;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, s.radius, start + 0.08, end - 0.08);
      ctx.strokeStyle = s.core;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 5 * alpha;
      ctx.stroke();
      ctx.restore();
    }

    // Lightning bolts
    for (const b of this.bolts) {
      const alpha = Math.max(0, 1 - b.life / b.maxLife);
      ctx.beginPath();
      b.points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = b.coreWidth ? b.coreWidth * 2.2 : 3;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = b.coreWidth ?? 1.2;
      ctx.stroke();
    }

    // Active projectiles (typed visuals!)
    for (const proj of this.projectiles) {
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
      const dx = 2 * inv * (proj.ctrlX - proj.fromX) + 2 * t * (proj.toX - proj.ctrlX);
      const dy = 2 * inv * (proj.ctrlY - proj.fromY) + 2 * t * (proj.toY - proj.ctrlY);
      const angle = Math.atan2(dy, dx);

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);

      if (proj.style === 'fire_arrow' || proj.style === 'ice_lance' || proj.style === 'pierce_lance') {
        const len = proj.style === 'pierce_lance' ? 32 : 24;
        const thick = proj.style === 'pierce_lance' ? 6 : 4.5;
        ctx.fillStyle = proj.palette.primary;
        ctx.globalAlpha = 0.92;
        ctx.beginPath();
        ctx.moveTo(len, 0);
        ctx.lineTo(-len * 0.65, -thick);
        ctx.lineTo(-len * 0.35, 0);
        ctx.lineTo(-len * 0.65, thick);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = proj.palette.core;
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.moveTo(len * 0.85, 0);
        ctx.lineTo(-len * 0.25, -thick * 0.45);
        ctx.lineTo(-len * 0.25, thick * 0.45);
        ctx.closePath();
        ctx.fill();
      } else if (proj.style === 'fireball') {
        ctx.beginPath();
        ctx.arc(0, 0, 18, 0, Math.PI * 2);
        ctx.fillStyle = proj.palette.primary;
        ctx.globalAlpha = 0.78;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(2, 0, 11, 0, Math.PI * 2);
        ctx.fillStyle = proj.palette.secondary;
        ctx.globalAlpha = 0.95;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(4, 0, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = 1;
        ctx.fill();
      } else if (proj.style === 'pokeball') {
        ctx.rotate(this.elapsedClock * 18);
        ctx.globalAlpha = 1;
        // White bottom half
        ctx.beginPath();
        ctx.arc(0, 0, 14, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        // Crimson top half
        ctx.beginPath();
        ctx.arc(0, 0, 14, Math.PI, Math.PI * 2);
        ctx.fillStyle = '#ff3344';
        ctx.fill();
        // Dark center belt & white button
        ctx.strokeStyle = '#090b12';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.lineTo(14, 0);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#fff7c2';
        ctx.fill();
      } else {
        const r = proj.style === 'mana_wisp' || proj.style === 'card_draw' ? 7 : 11;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fillStyle = proj.palette.primary;
        ctx.globalAlpha = 0.85;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(0, 0, r * 0.5, 0, Math.PI * 2);
        ctx.fillStyle = proj.palette.core;
        ctx.globalAlpha = 1;
        ctx.fill();
      }
      ctx.restore();
    }

    // Particles
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);

      if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'ring') {
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.shape === 'diamond') {
        ctx.beginPath();
        ctx.moveTo(0, -p.size * 1.3);
        ctx.lineTo(p.size * 0.9, 0);
        ctx.lineTo(0, p.size * 1.3);
        ctx.lineTo(-p.size * 0.9, 0);
        ctx.closePath();
        ctx.fill();
      } else if (p.shape === 'leaf') {
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size * 1.35, p.size * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'plus') {
        const arm = p.size * 1.25;
        const thick = Math.max(1.8, p.size * 0.42);
        ctx.fillRect(-arm, -thick / 2, arm * 2, thick);
        ctx.fillRect(-thick / 2, -arm, thick, arm * 2);
      } else if (p.shape === 'spark') {
        const speedAngle = Math.atan2(p.vy, p.vx);
        ctx.rotate(speedAngle - p.rot);
        ctx.fillRect(-p.size * 2.1, -p.size * 0.35, p.size * 4.2, p.size * 0.7);
      } else if (p.shape === 'star') {
        ctx.beginPath();
        for (let pt = 0; pt < 8; pt += 1) {
          const rad = pt % 2 === 0 ? p.size * 1.5 : p.size * 0.45;
          const a = (Math.PI * pt) / 4;
          const px = Math.cos(a) * rad;
          const py = Math.sin(a) * rad;
          if (pt === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(-p.size, -p.size * 0.6, p.size * 2, p.size * 1.2);
      }
      ctx.restore();
    }

    // Live interactive targeting energy curve & rotating reticle
    if (this.targeting.active) {
      const { fromX, fromY, toX, toY, color, secondary } = this.targeting;
      const midX = (fromX + toX) / 2;
      const midY = Math.min(fromY, toY) - 70;

      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      ctx.globalAlpha = 0.82;
      ctx.setLineDash([12, 10]);
      ctx.lineDashOffset = -this.elapsedClock * 95;
      ctx.beginPath();
      ctx.moveTo(fromX, fromY);
      ctx.quadraticCurveTo(midX, midY, toX, toY);
      ctx.stroke();

      ctx.strokeStyle = secondary;
      ctx.lineWidth = 1.6;
      ctx.globalAlpha = 0.9;
      ctx.stroke();
      ctx.setLineDash([]);

      // Rotating reticle at pointer tip
      ctx.translate(toX, toY);
      ctx.rotate(this.elapsedClock * 3.2);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.globalAlpha = 0.92;
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, Math.PI * 2);
      ctx.stroke();

      for (let i = 0; i < 4; i += 1) {
        const a = (Math.PI * i) / 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 12, Math.sin(a) * 12);
        ctx.lineTo(Math.cos(a) * 24, Math.sin(a) * 24);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  private spawnImpactBurst(
    x: number,
    y: number,
    palette: Palette,
    count: number
  ): void {
    this.rings.push({
      x,
      y,
      radius: 8,
      maxRadius: 76,
      color: palette.secondary,
      lineWidth: 6,
      life: 0,
      maxLife: 0.34,
    });
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const speed = 110 + Math.random() * 230;
      this.pushParticle({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 2.5 + Math.random() * 4,
        color:
          i % 3 === 0
            ? palette.core
            : i % 2 === 0
              ? palette.primary
              : palette.secondary,
        alpha: 1,
        life: 0,
        maxLife: 0.38 + Math.random() * 0.3,
        gravity: 240,
        drag: 0.93,
        shape: i % 3 === 0 ? 'spark' : i % 2 === 0 ? 'shard' : 'diamond',
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 12,
        glow: true,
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
    isMage = false
  ): void {
    if (!targetEl) return;
    const { x, y } = this.getCenter(targetEl);

    if (isLethal || amount >= 4) {
      this.hitStopMs = isLethal ? 65 : 42;
    }

    const rig = targetEl.querySelector('.unit-standee-rig') ?? targetEl;
    rig.classList.remove('vfx-hit-flash');
    void (rig as HTMLElement).offsetWidth;
    rig.classList.add('vfx-hit-flash');
    this.schedule(() => rig.classList.remove('vfx-hit-flash'), 300);

    const popup = document.createElement('div');
    popup.className = `vfx-dmg-popup ${isLethal ? 'lethal' : amount >= 4 ? 'heavy' : ''}`;
    popup.textContent = isLethal ? `KO! -${amount}` : `-${amount}`;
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
      maxLife: 0.32,
    });

    if (isMage) {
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

    for (let i = 0; i < 18; i += 1) {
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
    this.schedule(() => ghost.remove(), 520);

    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const palette = FACTION_PALETTE[faction];
    this.spawnImpactBurst(cx, cy, palette, 36);
    this.rings.push({
      x: cx,
      y: cy,
      radius: 12,
      maxRadius: 120,
      color: '#ffffff',
      lineWidth: 6,
      life: 0,
      maxLife: 0.4,
    });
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

    this.spawnImpactBurst(x, y, palette, 32);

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
    this.spawnImpactBurst(x, y, palette, 34);
    this.rings.push({
      x,
      y,
      radius: 10,
      maxRadius: 115,
      color: '#ffffff',
      lineWidth: 6,
      life: 0,
      maxLife: 0.38,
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

    const from = casterEl
      ? this.getCenter(casterEl)
      : { x: window.innerWidth / 2, y: window.innerHeight * 0.78 };

    if (card.animation_cue === 'pixel_fireball_burst' && targetEl) {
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
          this.spawnImpactBurst(to.x, to.y, palette, 40);
          this.rings.push({
            x: to.x,
            y: to.y,
            radius: 10,
            maxRadius: 118,
            color: '#ffb703',
            lineWidth: 8,
            life: 0,
            maxLife: 0.42,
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
      this.spawnImpactBurst(to.x, to.y, portalPalette, 36);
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
          this.spawnImpactBurst(
            to.x,
            to.y,
            { primary: '#ff3344', secondary: '#ffd454', core: '#ffffff' },
            34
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
        this.waves.push({
          x: rect.left - 30,
          y: rect.top + rect.height / 2,
          width: rect.width + 60,
          height: Math.max(135, rect.height * 0.94),
          life: 0,
          maxLife: 0.64,
          tint: 'spinjitzu',
        });
        this.runes.push({
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
          radius: 86,
          kind: 'vortex',
          color: '#ffd454',
          secondary: '#ff5a1f',
          life: 0,
          maxLife: 0.72,
          spin: 9.5,
        });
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
        });
      }
    } else if (
      (card.animation_cue === 'pixel_wave_sweep' ||
        card.animation_cue === 'pixel_acid_wave') &&
      enemyRowEl
    ) {
      const rect = enemyRowEl.getBoundingClientRect();
      this.waves.push({
        x: rect.left - 30,
        y: rect.top + rect.height / 2,
        width: rect.width + 60,
        height: Math.max(130, rect.height * 0.92),
        life: 0,
        maxLife: 0.62,
        tint: card.animation_cue === 'pixel_acid_wave' ? 'acid' : 'water',
      });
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
            this.spawnImpactBurst(to.x, to.y, palette, 34);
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
        this.spawnImpactBurst(rect.left + rect.width / 2, midY, palette, 36);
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
          this.spawnImpactBurst(to.x, to.y, palette, projStyle === 'ice_lance' ? 28 : 22);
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

  spawnSpellBanner(spellName: string, faction: Faction): void {
    const palette = FACTION_PALETTE[faction];
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight * 0.46;

    const banner = document.createElement('div');
    banner.className = 'vfx-center-banner spell vfx-arcane-sizzle';
    banner.style.borderColor = palette.primary;
    banner.innerHTML = `<span class="vfx-banner-tag">✦ ARCANE SPELL UNLEASHED ✦</span><strong>${spellName.toUpperCase()}!</strong>`;
    this.stage.appendChild(banner);
    this.schedule(() => banner.remove(), 1020);

    this.spawnImpactBurst(cx, cy, palette, 42);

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

  spawnCombatPhaseBanner(): void {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight * 0.46;

    const banner = document.createElement('div');
    banner.className = 'vfx-center-banner combat-banner';
    banner.innerHTML = `<span class="vfx-banner-tag">⚔ BATTLE STATIONS ⚔</span><strong>COMBAT PHASE!</strong>`;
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
    banner.innerHTML = `<span class="vfx-banner-tag">TURN ${turnNumber}</span><strong>${mageName.toUpperCase()}'S TURN</strong>`;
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
