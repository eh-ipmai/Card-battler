import { useState } from 'react'
import { ArenaHUD } from './components/ArenaHUD'
import { GameEngine } from './engine/gameEngine'

export default function App() {
  const [engine] = useState(() => new GameEngine([
    { id: 'mage-1', name: 'Ember Mage', health: 20, mana: 1, maxMana: 1 },
    { id: 'mage-2', name: 'Tide Mage', health: 20, mana: 1, maxMana: 1 },
  ]))
  const [state, setState] = useState(() => engine.getState())

  return (
    <ArenaHUD
      state={state}
      onAdvancePhase={() => {
        engine.advancePhase()
        setState(engine.getState())
      }}
    />
  )
}
