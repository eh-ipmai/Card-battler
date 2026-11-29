export type Keyword = 'Haste' | 'Guard' | 'Ranged' | 'Pierce'
export type TurnPhase = 'Start' | 'Draw' | 'Main' | 'Combat' | 'End'

export interface Mage {
  id: string
  name: string
  health: number
  mana: number
  maxMana: number
  sprite?: string
}

interface BaseCard {
  id: string
  name: string
  cost: number
  description: string
  keywords: Keyword[]
  sprite?: string
}

export interface Creature extends BaseCard {
  type: 'Creature'
  attack: number
  health: number
}

export interface Spell extends BaseCard {
  type: 'Spell'
  effect: string
}

export interface Relic extends BaseCard {
  type: 'Relic'
  effect: string
}

export type Card = Creature | Spell | Relic

export type ArenaEvent =
  | { type: 'ON_CARD_PLAYED'; mageId: string; cardId: string }
  | { type: 'ON_ATTACK_DECLARED'; attackerId: string; targetId: string }
  | { type: 'ON_DAMAGE_DEALT'; sourceId: string; targetId: string; amount: number }
  | { type: 'ON_ENTITY_DESTROYED'; entityId: string }
  | { type: 'ON_TURN_CHANGE'; turn: number; activeMageId: string }

export interface GameState {
  mages: [Mage, Mage]
  activeMageIndex: 0 | 1
  turn: number
  phase: TurnPhase
}
