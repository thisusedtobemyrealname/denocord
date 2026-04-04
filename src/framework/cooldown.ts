export class CooldownManager {
  private readonly entries = new Map<string, number>();

  getRemainingMs(commandName: string, userId: string, now = Date.now()): number {
    const key = this.keyFor(commandName, userId);
    const expiresAt = this.entries.get(key);

    if (!expiresAt) {
      return 0;
    }

    if (expiresAt <= now) {
      this.entries.delete(key);
      return 0;
    }

    return expiresAt - now;
  }

  consume(commandName: string, userId: string, cooldownMs: number, now = Date.now()): number {
    const remainingMs = this.getRemainingMs(commandName, userId, now);
    if (remainingMs > 0) {
      return remainingMs;
    }

    this.entries.set(this.keyFor(commandName, userId), now + cooldownMs);
    return 0;
  }

  private keyFor(commandName: string, userId: string): string {
    return `${commandName}:${userId}`;
  }
}
