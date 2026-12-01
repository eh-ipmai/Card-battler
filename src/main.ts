import './ui/hud.css';
import { buildDeckCards, getCardsDataset } from './engine/cardLoader';
import { GameEngine } from './engine/GameEngine';
import { ArenaUI } from './ui/ArenaUI';
import { MatchSetupConfig, SetupScreen } from './ui/SetupScreen';

const appRoot = document.getElementById('app');
let activeUI: ArenaUI | null = null;
let activeSetup: SetupScreen | null = null;
let lastConfig: MatchSetupConfig | null = null;

function teardownCurrentView(): void {
  if (activeUI) {
    activeUI.destroy();
    activeUI = null;
  }
  if (activeSetup) {
    activeSetup.destroy();
    activeSetup = null;
  }
}

function openSetupLobby(): void {
  if (!appRoot) {
    return;
  }
  teardownCurrentView();
  activeSetup = new SetupScreen(appRoot, lastConfig, (config) => {
    startMatch(config);
  });
}

function startMatch(config: MatchSetupConfig): void {
  if (!appRoot) {
    return;
  }
  teardownCurrentView();
  lastConfig = { ...config };

  const dataset = getCardsDataset();
  const decks = dataset.starter_decks;
  const deck1 = decks.find((d) => d.id === config.p1DeckId) ?? decks[0];

  let deck2 = decks.find((d) => d.id === config.p2DeckId);
  if (!deck2 || config.p2DeckId === 'random') {
    const others = decks.filter((d) => d.id !== deck1.id);
    const pool = others.length > 0 ? others : decks;
    deck2 = pool[Math.floor(Math.random() * pool.length)];
  }

  const p2DisplayName =
    config.p2DeckId === 'random' &&
    config.p2Name.includes('Mystery Rival')
      ? config.mode === 'vs_ai'
        ? `AI · ${deck2.mage_name}`
        : deck2.mage_name
      : config.p2Name;

  const engine = new GameEngine({
    p1: {
      mage_name: config.p1Name,
      avatar_asset: deck1.avatar_asset,
      deck: buildDeckCards(deck1),
    },
    p2: {
      mage_name: p2DisplayName,
      avatar_asset: deck2.avatar_asset,
      deck: buildDeckCards(deck2),
    },
  });

  activeUI = new ArenaUI(appRoot, engine, {
    mode: config.mode,
    aiDifficulty: config.aiDifficulty,
    p1Faction: deck1.faction,
    p2Faction: deck2.faction,
    onRematch: () => startMatch(config),
    onOpenSetup: openSetupLobby,
  });
}

openSetupLobby();
