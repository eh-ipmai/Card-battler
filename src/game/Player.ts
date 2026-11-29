import { Deck } from './Deck';

export class Player {
  name: string;
  health: number;
  maxHealth: number;
  mana: number;
  maxMana: number;
  deck: Deck;
  hand: string[] = [];

  constructor(name: string, maxHealth: number = 20, maxMana: number = 10) {
    this.name = name;
    this.health = maxHealth;
    this.maxHealth = maxHealth;
    this.mana = maxMana;
    this.maxMana = maxMana;
    this.deck = new Deck();
  }

  takeDamage(amount: number): void {
    this.health = Math.max(0, this.health - amount);
  }

  heal(amount: number): void {
    this.health = Math.min(this.maxHealth, this.health + amount);
  }

  restoreMana(): void {
    this.mana = this.maxMana;
  }

  spendMana(amount: number): boolean {
    if (this.mana >= amount) {
      this.mana -= amount;
      return true;
    }
    return false;
  }

  isAlive(): boolean {
    return this.health > 0;
  }
}
