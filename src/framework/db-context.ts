import type { Client } from 'npm:discord.js@14.26.2';

import type { DbContext, DbScopedStore, InteractionContext, KeyInput } from './types.ts';

interface ContextAwareInteraction {
  user: { id: string };
  guildId: string | null;
}

function normalizeKey(key: KeyInput | undefined): string[] {
  if (!key) {
    return [];
  }

  if (Array.isArray(key)) {
    return key.map((segment) => String(segment).trim()).filter(Boolean);
  }

  if (typeof key !== 'string') {
    return [];
  }

  const trimmed = key.trim();
  if (!trimmed) {
    return [];
  }

  if (trimmed.includes('.')) {
    return trimmed
      .split('.')
      .map((segment: string) => segment.trim())
      .filter(Boolean);
  }

  return [trimmed];
}

function createScopedStore(kv: Deno.Kv, prefix: readonly string[]): DbScopedStore {
  const buildKey = (key: KeyInput | undefined): Deno.KvKey => {
    const segments = normalizeKey(key);
    return [...prefix, ...segments];
  };

  return {
    async get<T>(key: KeyInput): Promise<T | null> {
      const result = await kv.get<T>(buildKey(key));
      return result.value ?? null;
    },

    async set<T>(key: KeyInput, value: T, options?: { expireIn?: number }): Promise<void> {
      const kvKey = buildKey(key);
      if (options?.expireIn !== undefined) {
        await kv.set(kvKey, value, { expireIn: options.expireIn });
        return;
      }

      await kv.set(kvKey, value);
    },

    async delete(key: KeyInput): Promise<void> {
      await kv.delete(buildKey(key));
    },

    async list<T>(prefixKey?: KeyInput): Promise<Array<{ key: Deno.KvKey; value: T }>> {
      const prefixValue = buildKey(prefixKey);
      const entries: Array<{ key: Deno.KvKey; value: T }> = [];

      for await (const entry of kv.list<T>({ prefix: prefixValue })) {
        entries.push({ key: entry.key, value: entry.value });
      }

      return entries;
    },
  };
}

function createDbContext(kv: Deno.Kv, interaction: ContextAwareInteraction): DbContext {
  const userPrefix = ['users', interaction.user.id];
  const guildPrefix = ['guilds', interaction.guildId ?? 'dm'];
  const globalPrefix = ['global'];

  return {
    user: createScopedStore(kv, userPrefix),
    guild: createScopedStore(kv, guildPrefix),
    global: createScopedStore(kv, globalPrefix),
  };
}

export function createInteractionContext(params: {
  kv: Deno.Kv;
  client: Client;
  interaction: ContextAwareInteraction;
}): InteractionContext {
  return {
    kv: params.kv,
    client: params.client,
    db: createDbContext(params.kv, params.interaction),
  };
}
