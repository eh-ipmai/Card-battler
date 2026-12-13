export type PlayerId = 'p1' | 'p2';

export type TurnPhase = 'START' | 'DRAW' | 'MAIN' | 'COMBAT' | 'END';

export type Faction = 'Fire' | 'Water' | 'Nature' | 'Tech' | 'Shadow' | 'Ninja' | 'Light';

export type CardType = 'Creature' | 'Spell' | 'Relic';

export type Keyword = 'Haste' | 'Guard' | 'Ranged' | 'Pierce';

export type CardTrigger = 'onSummon' | 'onDestroy' | 'startOfTurn' | null;

export type EffectAction =
  | 'damage'
  | 'heal'
  | 'draw'
  | 'buff_atk'
  | 'buff_hp'
  | null;

export type EffectTarget =
  | 'enemy_mage'
  | 'single_enemy'
  | 'all_enemies'
  | 'friendly_creature'
  | 'self'
  | null;

export interface CardEffect {
  action: EffectAction;
  target: EffectTarget;
  value: number | null;
}

export type MotionProfile = 'breathe' | 'hover' | 'stalk' | 'heavy';

export interface AnimatedSpriteConfig {
  sheet_asset: string;
  frame_width: number;
  frame_height: number;
  cols: number;
  rows: number;
}

export interface CardDefinition {
  id: string;
  name: string;
  type: CardType;
  faction: Faction;
  mana_cost: number;
  attack: number | null;
  health: number | null;
  keywords: Keyword[];
  trigger: CardTrigger;
  effect: CardEffect;
  art_asset: string;
  standee_asset?: string | null;
  sprite_sheet?: string | null;
  animated_sprite?: AnimatedSpriteConfig | null;
  motion_profile?: MotionProfile;
  animation_cue: string;
  flavor_text: string;
}

export interface CardInstance {
  instance_id: string;
  card: CardDefinition;
}

export interface ArenaCreature {
  entity_id: string;
  owner: PlayerId;
  slot_index: number;
  card: CardDefinition;
  current_attack: number;
  current_health: number;
  max_health: number;
  keywords: Keyword[];
  summoning_sickness: boolean;
  has_attacked: boolean;
  temp_attack_buff: number;
  temp_health_buff: number;
}

export interface EquippedRelic {
  entity_id: string;
  owner: PlayerId;
  card: CardDefinition;
}

export interface MageEntity {
  player_id: PlayerId;
  mage_name: string;
  hp: number;
  max_hp: number;
  current_mana: number;
  max_mana: number;
  avatar_asset: string;
  fatigue_counter: number;
  relic: EquippedRelic | null;
  deck: CardInstance[];
  hand: CardInstance[];
  arena: (ArenaCreature | null)[];
  discard: CardInstance[];
}

export interface GameState {
  turn_number: number;
  active_player: PlayerId;
  phase: TurnPhase;
  winner: PlayerId | null;
  players: Record<PlayerId, MageEntity>;
  action_log: string[];
}

export type CombatTarget =
  | { kind: 'mage'; player_id: PlayerId }
  | { kind: 'creature'; player_id: PlayerId; slot_index: number };

export type CardPlayTarget =
  | { kind: 'creature'; player_id: PlayerId; slot_index: number }
  | { kind: 'mage'; player_id: PlayerId };

export interface DeckMatchupEntry {
  deck_id: string;
  win_rate: number;
}

export interface DeckMatchups {
  strong_against: DeckMatchupEntry[];
  weak_against: DeckMatchupEntry[];
  vs: Record<string, number | undefined>;
}

export interface StarterDeckDefinition {
  id: string;
  name: string;
  faction: Faction;
  mage_name: string;
  avatar_asset: string;
  tagline?: string;
  badge?: string;
  card_ids: string[];
  matchups?: DeckMatchups;
}

export interface CardsDataset {
  cards: CardDefinition[];
  starter_decks: StarterDeckDefinition[];
}

export interface GameEventMap {
  ON_CARD_PLAYED: {
    card: CardDefinition;
    player: PlayerId;
    slot_index: number | null;
    target?: CardPlayTarget;
  };
  ON_ATTACK_DECLARED: {
    attacker_id: string;
    target_id: string;
  };
  ON_DAMAGE_DEALT: {
    target_id: string;
    amount: number;
    is_lethal: boolean;
  };
  ON_ENTITY_DESTROYED: {
    entity_id: string;
    slot_index: number | null;
  };
  ON_TURN_CHANGE: {
    active_player: PlayerId;
    turn_number: number;
  };
  ON_PHASE_CHANGE: {
    active_player: PlayerId;
    phase: TurnPhase;
  };
  ON_HEAL: {
    target_id: string;
    amount: number;
    source_name: string;
  };
  ON_BUFF: {
    target_id: string;
    stat: 'atk' | 'hp';
    amount: number;
    source_name: string;
  };
  ON_CARD_DRAWN: {
    player: PlayerId;
    card: CardDefinition;
    overdrawn: boolean;
  };
  ON_TRIGGER_ACTIVATED: {
    source_id: string;
    player: PlayerId;
    card: CardDefinition;
    trigger: CardTrigger;
  };
  ON_PIERCE_OVERFLOW: {
    attacker_id: string;
    defender_id: string;
    mage_id: string;
    amount: number;
  };
}

export type GameEventName = keyof GameEventMap;
