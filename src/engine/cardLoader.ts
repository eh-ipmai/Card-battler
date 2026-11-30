import rawCardsData from '../data/cards.json';
import {
  CardDefinition,
  CardsDataset,
  Faction,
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

/**
 * Enforces the single-color (mono-faction) deck construction rule:
 * since Mana is universal (+1 per turn), every deck may contain cards
 * from only one Faction/Color.
 */
export function assertMonoColorDeck(
  cards: CardDefinition[],
  expectedFaction?: Faction,
  deckLabel = 'deck'
): Faction | null {
  if (cards.length === 0) {
    return expectedFaction ?? null;
  }

  const requiredFaction = expectedFaction ?? cards[0].faction;
  for (const card of cards) {
    if (card.faction !== requiredFaction) {
      throw new Error(
        `Deck "${deckLabel}" must be single-color (${requiredFaction} only), but contains "${card.name}" (${card.faction}).`
      );
    }
  }
  return requiredFaction;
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

  assertMonoColorDeck(cards, deckDef.faction, deckDef.id);
  return cards;
}
