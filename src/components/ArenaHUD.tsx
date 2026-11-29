import type { GameState } from '../types/game'
import '../styles/hud.css'

interface ArenaHUDProps {
  state: GameState
  onAdvancePhase: () => void
}

export function ArenaHUD({ state, onAdvancePhase }: ArenaHUDProps) {
  return (
    <main className="arena-hud">
      <header className="arena-hud__header">
        <h1>Card Battler</h1>
        <p>1v1 tactical arena · starter shell</p>
      </header>
      <section className="arena-hud__mages" aria-label="Mages">
        {state.mages.map((mage, index) => (
          <article
            key={mage.id}
            className="arena-hud__mage"
            data-active={index === state.activeMageIndex}
          >
            <h2>{mage.name}</h2>
            <p>Health: {mage.health} · Mana: {mage.mana}/{mage.maxMana}</p>
            <span>{index === state.activeMageIndex ? 'Active mage' : 'Waiting'}</span>
          </article>
        ))}
      </section>
      <section className="arena-hud__board" aria-label="Arena">
        <p>Your drawn creatures and mage sprites will live here.</p>
      </section>
      <footer className="arena-hud__controls">
        <p role="status">Turn {state.turn} · {state.phase}</p>
        <button type="button" onClick={onAdvancePhase}>Next phase</button>
      </footer>
    </main>
  )
}
