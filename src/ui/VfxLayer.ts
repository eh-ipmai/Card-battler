import { Faction } from '../engine/types';

const FACTION_COLORS: Record<Faction, string> = {
  Fire: '#ff5d2e',
  Water: '#38a8ff',
  Nature: '#42e368',
  Tech: '#ffbf2e',
  Shadow: '#b066ff',
};

/**
 * Purely visual VFX & pixel particle layer driven exclusively by EventBus hooks.
 * Never calculates damage or modifies game state.
 */
export class VfxLayer {
  private stage: HTMLElement;
  private activeTimers = new Set<number>();

  constructor(container: HTMLElement) {
    this.stage = document.createElement('div');
    this.stage.className = 'vfx-stage';
    this.stage.setAttribute('aria-hidden', 'true');
    container.appendChild(this.stage);
  }

  attachTo(container: HTMLElement): void {
    if (this.stage.parentElement !== container) {
      container.appendChild(this.stage);
    }
  }

  destroy(): void {
    for (const id of this.activeTimers) {
      window.clearTimeout(id);
    }
    this.activeTimers.clear();
    this.stage.remove();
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

    targetEl.classList.remove('vfx-hit-flash');
    void (targetEl as HTMLElement).offsetWidth;
    targetEl.classList.add('vfx-hit-flash');
    this.schedule(() => targetEl.classList.remove('vfx-hit-flash'), 280);

    const popup = document.createElement('div');
    popup.className = `vfx-dmg-popup ${isLethal ? 'lethal' : ''}`;
    popup.textContent = isLethal ? `KO! -${amount}` : `-${amount}`;
    popup.style.left = `${x}px`;
    popup.style.top = `${y - 10}px`;
    this.stage.appendChild(popup);

    this.schedule(() => popup.remove(), 820);
    this.screenShake(isLethal || amount >= 4);
  }

  spawnSummonBurst(targetEl: Element | null, faction: Faction): void {
    if (!targetEl) return;
    const { x, y } = this.getCenter(targetEl);
    const color = FACTION_COLORS[faction];

    // Vertical elemental summon beam
    const beam = document.createElement('div');
    beam.className = 'vfx-summon-beam';
    beam.style.left = `${x}px`;
    beam.style.top = `${y}px`;
    beam.style.background = `linear-gradient(180deg, transparent 0%, ${color} 45%, #ffffff 75%, ${color} 100%)`;
    this.stage.appendChild(beam);
    this.schedule(() => beam.remove(), 420);

    // Expanding summon rune ring
    const ring = document.createElement('div');
    ring.className = 'vfx-summon-ring';
    ring.style.left = `${x}px`;
    ring.style.top = `${y}px`;
    ring.style.borderColor = color;
    this.stage.appendChild(ring);
    this.schedule(() => ring.remove(), 460);

    // Bouncy materialize animation on the live sprite standing on the card
    const spriteRig = targetEl.querySelector('.unit-sprite-rig');
    if (spriteRig) {
      spriteRig.classList.remove('vfx-summon-drop');
      void (spriteRig as HTMLElement).offsetWidth;
      spriteRig.classList.add('vfx-summon-drop');
      this.schedule(() => spriteRig.classList.remove('vfx-summon-drop'), 520);
    }

    this.spawnPixelSparks(x, y, color, 14);
  }

  spawnShatterBurst(targetEl: Element | null, faction: Faction = 'Fire'): void {
    if (!targetEl) return;
    const { x, y } = this.getCenter(targetEl);
    const color = FACTION_COLORS[faction];
    this.spawnPixelSparks(x, y, color, 18);
    this.spawnPixelSparks(x, y, '#ffffff', 6);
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
    const color = FACTION_COLORS[faction];

    if (isRanged) {
      const bolt = document.createElement('div');
      bolt.className = 'vfx-projectile';
      bolt.style.left = `${from.x}px`;
      bolt.style.top = `${from.y}px`;
      bolt.style.background = color;
      bolt.style.boxShadow = `0 0 0 2px #fff, 0 0 12px ${color}`;
      bolt.style.setProperty('--dx', `${to.x - from.x}px`);
      bolt.style.setProperty('--dy', `${to.y - from.y}px`);
      this.stage.appendChild(bolt);
      this.schedule(() => bolt.remove(), 260);
    } else {
      const dx = (to.x - from.x) * 0.55;
      const dy = (to.y - from.y) * 0.55;
      const slash = document.createElement('div');
      slash.className = 'vfx-melee-slash';
      slash.style.left = `${to.x}px`;
      slash.style.top = `${to.y}px`;
      slash.style.borderColor = color;
      this.stage.appendChild(slash);

      // Lunge the standing animated sprite right off its card pedestal!
      const spriteRig = (attackerEl.querySelector('.unit-sprite-rig') ??
        attackerEl) as HTMLElement;
      spriteRig.style.setProperty('--lunge-x', `${dx}px`);
      spriteRig.style.setProperty('--lunge-y', `${dy}px`);
      spriteRig.classList.add('vfx-lunge');
      this.schedule(() => {
        spriteRig.classList.remove('vfx-lunge');
        slash.remove();
      }, 280);
    }
  }

  spawnSpellBanner(spellName: string, faction: Faction): void {
    const banner = document.createElement('div');
    banner.className = 'vfx-center-banner spell';
    banner.style.borderColor = FACTION_COLORS[faction];
    banner.innerHTML = `<span class="vfx-banner-tag">[ SPELL CAST ]</span><strong>${spellName.toUpperCase()}!</strong>`;
    this.stage.appendChild(banner);
    this.schedule(() => banner.remove(), 950);
  }

  spawnTurnBanner(mageName: string, turnNumber: number): void {
    const banner = document.createElement('div');
    banner.className = 'vfx-center-banner turn';
    banner.innerHTML = `<span class="vfx-banner-tag">[ SYSTEM // TURN ${turnNumber} ]</span><strong>${mageName.toUpperCase()}'S TURN</strong>`;
    this.stage.appendChild(banner);
    this.schedule(() => banner.remove(), 1050);
  }

  private spawnPixelSparks(
    x: number,
    y: number,
    color: string,
    count: number
  ): void {
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const dist = 28 + Math.random() * 54;
      const dx = Math.cos(angle) * dist;
      const dy = Math.sin(angle) * dist;

      const p = document.createElement('div');
      p.className = 'vfx-pixel-spark';
      p.style.left = `${x}px`;
      p.style.top = `${y}px`;
      p.style.background = color;
      p.style.setProperty('--dx', `${dx}px`);
      p.style.setProperty('--dy', `${dy}px`);
      this.stage.appendChild(p);
      this.schedule(() => p.remove(), 520);
    }
  }
}
