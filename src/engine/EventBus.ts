import { GameEventMap, GameEventName } from './types';

type EventHandler<K extends GameEventName> = (payload: GameEventMap[K]) => void;
type GenericHandler = (payload: GameEventMap[GameEventName]) => void;

/**
 * Lightweight, typed Event Bus decoupling Rules Engine state mutations
 * from visual rendering and animation hooks.
 */
export class EventBus {
  private listeners = new Map<GameEventName, Set<GenericHandler>>();

  on<K extends GameEventName>(
    event: K,
    handler: EventHandler<K>
  ): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set<GenericHandler>();
      this.listeners.set(event, set);
    }
    set.add(handler as GenericHandler);

    return () => {
      this.off(event, handler);
    };
  }

  off<K extends GameEventName>(event: K, handler: EventHandler<K>): void {
    const set = this.listeners.get(event);
    if (!set) {
      return;
    }
    set.delete(handler as GenericHandler);
  }

  emit<K extends GameEventName>(event: K, payload: GameEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set) {
      return;
    }
    for (const handler of [...set]) {
      (handler as EventHandler<K>)(payload);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}
