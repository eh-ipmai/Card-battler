import type { ArenaEvent, GameState, Mage, TurnPhase } from '../types/game'

const phases: readonly TurnPhase[] = ['Start', 'Draw', 'Main', 'Combat', 'End']
type EventListener = (event: ArenaEvent) => void

// Only phase progression is implemented; card rules can build on these event hooks.
export class GameEngine {
  private state: GameState
  private listeners = new Map<ArenaEvent['type'], Set<EventListener>>()

  constructor(mages: [Mage, Mage]) {
    this.state = {
      mages: [{ ...mages[0] }, { ...mages[1] }],
      activeMageIndex: 0,
      turn: 1,
      phase: 'Start',
    }
  }

  getState(): GameState {
    return {
      ...this.state,
      mages: [{ ...this.state.mages[0] }, { ...this.state.mages[1] }],
    }
  }

  on(type: ArenaEvent['type'], listener: EventListener): () => void {
    const listeners = this.listeners.get(type) ?? new Set<EventListener>()
    listeners.add(listener)
    this.listeners.set(type, listeners)
    return () => { listeners.delete(listener) }
  }

  advancePhase(): void {
    if (this.state.phase === 'End') {
      this.state = {
        ...this.state,
        phase: 'Start',
        turn: this.state.turn + 1,
        activeMageIndex: this.state.activeMageIndex === 0 ? 1 : 0,
      }
      this.emit({
        type: 'ON_TURN_CHANGE',
        turn: this.state.turn,
        activeMageId: this.state.mages[this.state.activeMageIndex].id,
      })
      return
    }

    const phase = phases[phases.indexOf(this.state.phase) + 1]!
    this.state = { ...this.state, phase }
  }

  private emit(event: ArenaEvent): void {
    for (const listener of [...(this.listeners.get(event.type) ?? [])]) {
      listener({ ...event })
    }
  }
}
