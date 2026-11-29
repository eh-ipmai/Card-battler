import { Faction } from '../engine/types';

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
};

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
  shape: 'circle' | 'shard' | 'diamond';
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
  private trackedUnits: TrackedUnitAura[] = [];

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private auraAccumulator = 0;
  private ambientAccumulator = 0;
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
    this.trackedUnits = [];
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
    if (this.particles.length >= 260) {
      this.particles.shift();
    }
    this.particles.push(p);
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
      const cx = rect.left + rect.width * (0.2 + Math.random() * 0.6);
      const cy = rect.top + rect.height * (0.35 + Math.random() * 0.45);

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

      this.pushParticle({
        x: cx,
        y: cy,
        vx: (Math.random() - 0.5) * (isShadow ? 28 : 18),
        vy: isWater ? -18 - Math.random() * 20 : -28 - Math.random() * 34,
        size: isShadow ? 4 + Math.random() * 4 : 2.5 + Math.random() * 3,
        color: Math.random() < 0.55 ? palette.primary : palette.secondary,
        alpha: 0.9,
        life: 0,
        maxLife: 0.55 + Math.random() * 0.45,
        gravity: isWater ? 10 : -14,
        drag: 0.96,
        shape: unit.faction === 'Water' || unit.faction === 'Nature' ? 'diamond' : 'circle',
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 4,
        glow: true,
      });

      if (unit.hasGuard && Math.random() < 0.35) {
        this.pushParticle({
          x: rect.left + rect.width * (0.15 + Math.random() * 0.7),
          y: rect.bottom - 14,
          vx: (Math.random() - 0.5) * 10,
          vy: -22 - Math.random() * 14,
          size: 3,
          color: '#ffd24a',
          alpha: 0.95,
          life: 0,
          maxLife: 0.5,
          gravity: 0,
          drag: 0.95,
          shape: 'diamond',
          rot: 0,
          vrot: 3,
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

    // Forked arcane sub-branch for authentic electric crackle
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

      // Perimeter crackle arcs jumping along the played card/slot edges!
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

      // Sizzling micro-sparks popping off the arcane surface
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
          shape: s % 2 === 0 ? 'diamond' : 'shard',
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 16,
          glow: true,
        });
      }
    }
  }

  private emitColosseumAtmosphere(dt: number): void {
    this.ambientAccumulator += dt;
    if (this.ambientAccumulator < 0.16) {
      return;
    }
    this.ambientAccumulator = 0;

    const arena = document.querySelector('.arena-center');
    if (!arena) return;
    const rect = arena.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    // Warm torchlight embers rising near colosseum corners + subtle arcane motes
    const isCornerEmber = Math.random() < 0.55;
    const x = isCornerEmber
      ? Math.random() < 0.5
        ? rect.left + 18 + Math.random() * 60
        : rect.right - 18 - Math.random() * 60
      : rect.left + rect.width * (0.12 + Math.random() * 0.76);
    const y = isCornerEmber
      ? rect.bottom - 16 - Math.random() * 55
      : rect.top + rect.height * (0.15 + Math.random() * 0.75);

    this.pushParticle({
      x,
      y,
      vx: (Math.random() - 0.5) * 16,
      vy: -16 - Math.random() * 22,
      size: isCornerEmber ? 1.8 + Math.random() * 1.8 : 1.4 + Math.random() * 1.6,
      color: isCornerEmber ? '#ffaa3b' : '#63d8ff',
      alpha: isCornerEmber ? 0.65 : 0.4,
      life: 0,
      maxLife: 1.4 + Math.random() * 1.1,
      gravity: -6,
      drag: 0.985,
      shape: isCornerEmber ? 'circle' : 'diamond',
      rot: Math.random() * Math.PI,
      vrot: (Math.random() - 0.5) * 2,
      glow: true,
    });
  }

  private update(dt: number): void {
    this.emitColosseumAtmosphere(dt);
    this.emitAmbientAuras(dt);
    this.updateCrackleZones(dt);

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

    // Update arcing ranged projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const proj = this.projectiles[i];
      proj.elapsed += dt;
      const t = Math.min(1, proj.elapsed / proj.duration);
      const inv = 1 - t;
      const x =
        inv * inv * proj.fromX +
        2 * inv * t * proj.ctrlX +
        t * t * proj.toX;
      const y =
        inv * inv * proj.fromY +
        2 * inv * t * proj.ctrlY +
        t * t * proj.toY;

      // Dense glowing particle trail
      for (let k = 0; k < 3; k += 1) {
        this.pushParticle({
          x: x + (Math.random() - 0.5) * 6,
          y: y + (Math.random() - 0.5) * 6,
          vx: (Math.random() - 0.5) * 45,
          vy: (Math.random() - 0.5) * 45,
          size: 3 + Math.random() * 4,
          color: k === 0 ? proj.palette.core : proj.palette.primary,
          alpha: 1,
          life: 0,
          maxLife: 0.24 + Math.random() * 0.14,
          gravity: 20,
          drag: 0.92,
          shape: 'diamond',
          rot: Math.random() * Math.PI,
          vrot: 6,
          glow: true,
        });
      }

      if (t >= 1) {
        this.spawnImpactBurst(proj.toX, proj.toY, proj.palette, 22);
        this.projectiles.splice(i, 1);
      }
    }
  }

  private renderCanvas(): void {
    const ctx = this.ctx;
    if (!ctx) return;

    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    // Additive glow effects
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const r of this.rings) {
      const alpha = Math.max(0, 1 - r.life / r.maxLife);
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = alpha * 0.85;
      ctx.lineWidth = r.lineWidth * alpha;
      ctx.stroke();
    }

    for (const s of this.slashes) {
      const t = s.life / s.maxLife;
      const alpha = Math.max(0, 1 - t);
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      const sweep = Math.PI * 0.85;
      const start = -sweep / 2 + t * 0.35;
      const end = start + sweep * (1 - t * 0.3);

      // Outer elemental glow arc
      ctx.beginPath();
      ctx.arc(0, 0, s.radius, start, end);
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = alpha * 0.9;
      ctx.lineWidth = 14 * alpha;
      ctx.lineCap = 'round';
      ctx.stroke();

      // White-hot blade core
      ctx.beginPath();
      ctx.arc(0, 0, s.radius, start + 0.08, end - 0.08);
      ctx.strokeStyle = s.core;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 5 * alpha;
      ctx.stroke();
      ctx.restore();
    }

    for (const b of this.bolts) {
      const alpha = Math.max(0, 1 - b.life / b.maxLife);
      ctx.beginPath();
      b.points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.strokeStyle = b.color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Active projectiles
    for (const proj of this.projectiles) {
      const t = Math.min(1, proj.elapsed / proj.duration);
      const inv = 1 - t;
      const x =
        inv * inv * proj.fromX +
        2 * inv * t * proj.ctrlX +
        t * t * proj.toX;
      const y =
        inv * inv * proj.fromY +
        2 * inv * t * proj.ctrlY +
        t * t * proj.toY;

      ctx.beginPath();
      ctx.arc(x, y, 11, 0, Math.PI * 2);
      ctx.fillStyle = proj.palette.primary;
      ctx.globalAlpha = 0.85;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(x, y, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = proj.palette.core;
      ctx.globalAlpha = 1;
      ctx.fill();
    }

    // Particles
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.fillStyle = p.color;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'diamond') {
        ctx.beginPath();
        ctx.moveTo(0, -p.size * 1.3);
        ctx.lineTo(p.size * 0.9, 0);
        ctx.lineTo(0, p.size * 1.3);
        ctx.lineTo(-p.size * 0.9, 0);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillRect(-p.size, -p.size * 0.6, p.size * 2, p.size * 1.2);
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
      maxRadius: 72,
      color: palette.secondary,
      lineWidth: 6,
      life: 0,
      maxLife: 0.34,
    });
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const speed = 110 + Math.random() * 220;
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
        shape: i % 2 === 0 ? 'shard' : 'diamond',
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

  spawnDamagePopup(
    targetEl: Element | null,
    amount: number,
    isLethal: boolean
  ): void {
    if (!targetEl) return;
    const { x, y } = this.getCenter(targetEl);

    // Hit-stop punch on big or lethal blows!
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
      maxRadius: isLethal ? 90 : 54,
      color: isLethal ? '#ffd24a' : '#ff4757',
      lineWidth: isLethal ? 8 : 5,
      life: 0,
      maxLife: 0.3,
    });

    this.schedule(() => popup.remove(), 900);
    this.screenShake(isLethal || amount >= 4);
  }

  spawnSummonBurst(targetEl: Element | null, faction: Faction): void {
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

    // Sustained arcane crackle & sizzle wrapping the played card!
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

    // Immediate opening lightning flare across the slot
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

  spawnAttackEffect(
    attackerEl: Element | null,
    targetEl: Element | null,
    isRanged: boolean,
    faction: Faction
  ): void {
    if (!attackerEl || !targetEl) return;
    const from = this.getCenter(attackerEl);
    const to = this.getCenter(targetEl);
    const palette = FACTION_PALETTE[faction];

    if (isRanged) {
      const midX = (from.x + to.x) / 2;
      const midY = Math.min(from.y, to.y) - 65;
      this.projectiles.push({
        fromX: from.x,
        fromY: from.y,
        ctrlX: midX,
        ctrlY: midY,
        toX: to.x,
        toY: to.y,
        elapsed: 0,
        duration: 0.24,
        palette,
      });

      const rig = (attackerEl.querySelector('.unit-standee-rig') ??
        attackerEl) as HTMLElement;
      rig.classList.add('vfx-recoil');
      this.schedule(() => rig.classList.remove('vfx-recoil'), 240);
    } else {
      const dx = (to.x - from.x) * 0.62;
      const dy = (to.y - from.y) * 0.62;
      const angle = Math.atan2(to.y - from.y, to.x - from.x);

      const rig = (attackerEl.querySelector('.unit-standee-rig') ??
        attackerEl) as HTMLElement;
      rig.style.setProperty('--lunge-x', `${dx}px`);
      rig.style.setProperty('--lunge-y', `${dy}px`);
      rig.classList.add('vfx-lunge');
      this.schedule(() => rig.classList.remove('vfx-lunge'), 320);

      // Sweeping double-arc weapon slash on target!
      this.slashes.push({
        x: to.x,
        y: to.y,
        angle: angle - 0.4,
        radius: 56,
        color: palette.primary,
        core: palette.core,
        life: 0,
        maxLife: 0.28,
      });
      this.slashes.push({
        x: to.x,
        y: to.y,
        angle: angle + 0.8,
        radius: 44,
        color: palette.secondary,
        core: '#ffffff',
        life: 0,
        maxLife: 0.24,
      });
      this.spawnImpactBurst(to.x, to.y, palette, 20);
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

    // Intense crackling arcane lightning halo & sizzling sparks around the cast spell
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

  spawnTurnBanner(mageName: string, turnNumber: number): void {
    const banner = document.createElement('div');
    banner.className = 'vfx-center-banner turn';
    banner.innerHTML = `<span class="vfx-banner-tag">TURN ${turnNumber}</span><strong>${mageName.toUpperCase()}'S TURN</strong>`;
    this.stage.appendChild(banner);
    this.schedule(() => banner.remove(), 1050);
  }
}
