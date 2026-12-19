/** One in-flight SSH discovery per account. Heartbeats must never await a slow SSH handshake. */
export class AccountDiscoveryTasks {
  private readonly active = new Map<string, symbol>();

  retain(keys: ReadonlySet<string>): void {
    for (const key of this.active.keys()) if (!keys.has(key)) this.active.delete(key);
  }

  start(key: string, discover: (current: () => boolean) => Promise<void>, failed: (error: unknown) => void): void {
    if (this.active.has(key)) return;
    const generation = Symbol();
    this.active.set(key, generation);
    const current = () => this.active.get(key) === generation;
    void discover(current).catch(error => {
      if (current()) failed(error);
    }).finally(() => {
      if (current()) this.active.delete(key);
    });
  }
}
