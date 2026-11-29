import rawCardsData from '../data/cards.json';
import {
  CardDefinition,
  CardsDataset,
  StarterDeckDefinition,
} from './types';

const dataset = rawCardsData as CardsDataset;

export function getCardsDataset(): CardsDataset {
  return dataset;
}

export function getCardCatalog(): Map<string, CardDefinition> {
  const catalog = new Map<string, CardDefinition>();
  for (const card of dataset.cards) {
    catalog.set(card.id, card);
  }
  return catalog;
}

export function buildDeckCards(
  deckDef: StarterDeckDefinition,
  catalog: Map<string, CardDefinition> = getCardCatalog()
): CardDefinition[] {
  const counts = new Map<string, number>();
  const cards: CardDefinition[] = [];

  for (const cardId of deckDef.card_ids) {
    const card = catalog.get(cardId);
    if (!card) {
      throw new Error(`Unknown card ID "${cardId}" in deck "${deckDef.id}"`);
    }
    const nextCount = (counts.get(cardId) ?? 0) + 1;
    if (nextCount > 2) {
      throw new Error(
        `Deck "${deckDef.id}" exceeds max 2 copies of card "${cardId}"`
      );
    }
    counts.set(cardId, nextCount);
    cards.push(card);
  }

  return cards;
}
