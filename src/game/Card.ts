export interface Card {
  id: string;
  name: string;
  cost: number;
  attack: number;
  health: number;
  description: string;
  type: 'minion' | 'spell' | 'artifact';
}

export function createCard(id: string, name: string, cost: number, attack: number, health: number, description: string, type: Card['type']): Card {
  return {
    id,
    name,
    cost,
    attack,
    health,
    description,
    type,
  };
}
