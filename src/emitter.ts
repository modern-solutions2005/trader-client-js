/**
 * Typed event source.
 * {@link emit} runs every current handler, then rethrows the first error.
 */
export class Emitter<Events extends Record<string, unknown>> {
  private readonly listeners = new Map<
    keyof Events,
    Set<(payload: Events[keyof Events]) => void>
  >();

  /** Subscribe. The returned function removes this handler. */
  on<K extends keyof Events>(
    event: K,
    handler: (payload: Events[K]) => void,
  ): () => void {
    const set = this.listeners.get(event) ?? new Set();
    set.add(handler as (payload: Events[keyof Events]) => void);
    this.listeners.set(event, set);
    return () => {
      set.delete(handler as (payload: Events[keyof Events]) => void);
    };
  }

  /** Call a snapshot of the handlers, so one of them may unsubscribe itself. */
  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    const set = this.listeners.get(event);
    if (!set) {
      return;
    }
    let failure: unknown;
    for (const handler of [...set]) {
      try {
        handler(payload);
      } catch (error) {
        failure ??= error;
      }
    }
    if (failure) {
      throw failure;
    }
  }
}
