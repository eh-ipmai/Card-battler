import './ui/hud.css';
import { buildDeckCards, getCardsDataset } from './engine/cardLoader';
import { GameEngine } from './engine/GameEngine';
import { ArenaUI } from './ui/ArenaUI';

const appRoot = document.getElementById('app');
let activeUI: ArenaUI | null = null;

function startMatch(): void {
  if (!appRoot) {
    return;
  }

  if (activeUI) {
    activeUI.destroy();
    activeUI = null;
  }

  const dataset = getCardsDataset();
  const [deck1, deck2] = dataset.starter_decks;

  const engine = new GameEngine({
    p1: {
      mage_name: deck1.mage_name,
      avatar_asset: deck1.avatar_asset,
      deck: buildDeckCards(deck1),
    },
    p2: {
      mage_name: deck2.mage_name,
      avatar_asset: deck2.avatar_asset,
      deck: buildDeckCards(deck2),
    },
  });

  activeUI = new ArenaUI(appRoot, engine, startMatch);
}

startMatch();
