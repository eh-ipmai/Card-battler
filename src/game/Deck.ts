import { Card } from './Card';

export class Deck {
  private cards: Card[] = [];

  addCard(card: Card): void {
    this.cards.push(card);
  }

  removeCard(cardId: string): void {
    this.cards = this.cards.filter((c) => c.id !== cardId);
  }

  getCards(): Card[] {
    return [...this.cards];
  }

  size(): number {
    return this.cards.length;
  }

  drawCard(): Card | undefined {
    return this.cards.pop();
  }

  shuffle(): void {
    for (let i = this.cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.cards[i], this.cards[j]] = [this.cards[j], this.cards[i]];
    }
  }
}
