import type { AiConfig } from './config.ts';

const TWO_DAYS_MS = 2 * 86_400_000;

/** Usage resets at 00:00 UTC. */
export function utcDay(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function msUntilReset(now = new Date()): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return next - now.getTime();
}

const keys = {
  cooldown: (guildId: string, userId: string) => ['ai', 'cooldown', guildId, userId],
  user: (
    day: string,
    guildId: string,
    userId: string,
  ) => ['ai', 'usage', day, 'user', guildId, userId],
  server: (day: string, guildId: string) => ['ai', 'usage', day, 'server', guildId],
  notified: (
    day: string,
    guildId: string,
    userId: string,
  ) => ['ai', 'notified', day, guildId, userId],
};

export type ReserveResult =
  | { ok: true; day: string }
  | { ok: false; reason: 'cooldown' | 'user_limit' | 'server_limit' };

export interface Usage {
  user: number;
  server: number;
}

export async function getUsage(kv: Deno.Kv, guildId: string, userId: string): Promise<Usage> {
  const day = utcDay();
  const [user, server] = await kv.getMany<[number, number]>([
    keys.user(day, guildId, userId),
    keys.server(day, guildId),
  ]);
  return { user: user.value ?? 0, server: server.value ?? 0 };
}

/**
 * Atomically checks the cooldown + daily caps and, if allowed, counts one reply
 * against both the user and the server. A limit of 0 means unlimited.
 */
export async function reserveReply(
  kv: Deno.Kv,
  config: AiConfig,
  guildId: string,
  userId: string,
): Promise<ReserveResult> {
  const day = utcDay();
  const userKey = keys.user(day, guildId, userId);
  const serverKey = keys.server(day, guildId);
  const cooldownKey = keys.cooldown(guildId, userId);

  for (let attempt = 0; attempt < 8; attempt++) {
    const [cooldown, user, server] = await kv.getMany<[number, number, number]>([
      cooldownKey,
      userKey,
      serverKey,
    ]);

    if (cooldown.value !== null) return { ok: false, reason: 'cooldown' };

    const userCount = user.value ?? 0;
    const serverCount = server.value ?? 0;
    if (config.userDailyLimit && userCount >= config.userDailyLimit) {
      return { ok: false, reason: 'user_limit' };
    }
    if (config.serverDailyLimit && serverCount >= config.serverDailyLimit) {
      return { ok: false, reason: 'server_limit' };
    }

    const op = kv.atomic()
      .check(cooldown, user, server)
      .set(userKey, userCount + 1, { expireIn: TWO_DAYS_MS })
      .set(serverKey, serverCount + 1, { expireIn: TWO_DAYS_MS });
    if (config.userCooldownMs) {
      op.set(cooldownKey, Date.now(), { expireIn: config.userCooldownMs });
    }

    if ((await op.commit()).ok) return { ok: true, day };
    // Another message raced us; re-read and try again.
  }

  return { ok: false, reason: 'cooldown' };
}

/** Gives a reply back when the model never produced one (best effort). */
export async function refundReply(
  kv: Deno.Kv,
  day: string,
  guildId: string,
  userId: string,
): Promise<void> {
  for (const key of [keys.user(day, guildId, userId), keys.server(day, guildId)]) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const entry = await kv.get<number>(key);
      if (!entry.value) break;
      const res = await kv.atomic().check(entry).set(key, entry.value - 1, {
        expireIn: TWO_DAYS_MS,
      })
        .commit();
      if (res.ok) break;
    }
  }
}

/** True the first time it's called per user per day, so the limit notice is sent once. */
export async function shouldNotifyLimit(
  kv: Deno.Kv,
  guildId: string,
  userId: string,
): Promise<boolean> {
  const key = keys.notified(utcDay(), guildId, userId);
  const res = await kv.atomic()
    .check({ key, versionstamp: null })
    .set(key, true, { expireIn: TWO_DAYS_MS })
    .commit();
  return res.ok;
}
