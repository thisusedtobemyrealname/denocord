import { resolve } from 'jsr:@std/path@^1.0.8';

import { DenoCord } from './framework/index.ts';

await loadLocalEnvFile();

async function loadLocalEnvFile(): Promise<void> {
  const envFilePath = resolve('./.env');

  let content = '';
  try {
    content = await Deno.readTextFile(envFilePath);
  } catch {
    return;
  }

  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const separatorIndex = trimmed.indexOf('=');
    if (separatorIndex <= 0) {
      continue;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    const rawValue = trimmed.slice(separatorIndex + 1).trim();
    const value = rawValue.replace(/^['\"]|['\"]$/g, '');

    if (!key || Deno.env.get(key) !== undefined) {
      continue;
    }

    Deno.env.set(key, value);
  }
}

function requiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function extractApplicationIdFromBotToken(token: string): string | null {
  const encoded = token.split('.')[0];
  if (!encoded) {
    return null;
  }

  try {
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const decoded = atob(padded).trim();
    return /^\d+$/.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

function parseGuildIds(rawValue: string | undefined): string[] {
  if (!rawValue) {
    return [];
  }

  return [...new Set(rawValue.split(',').map((value) => value.trim()).filter(Boolean))];
}

const syncMode = Deno.env.get('SYNC_MODE');
if (syncMode && !['auto', 'guild', 'global'].includes(syncMode)) {
  throw new Error("SYNC_MODE must be one of 'auto', 'guild', or 'global'.");
}

const token = requiredEnv('DISCORD_TOKEN');
const clientId = requiredEnv('DISCORD_CLIENT_ID');
const tokenApplicationId = extractApplicationIdFromBotToken(token);
const guildIdsFromList = parseGuildIds(Deno.env.get('DISCORD_GUILD_IDS') ?? undefined);
const singleGuildId = Deno.env.get('DISCORD_GUILD_ID')?.trim() || undefined;

if (singleGuildId && !guildIdsFromList.includes(singleGuildId)) {
  guildIdsFromList.push(singleGuildId);
}

if (tokenApplicationId && tokenApplicationId !== clientId) {
  throw new Error(
    `DISCORD_CLIENT_ID (${clientId}) does not match the application id encoded in DISCORD_TOKEN (${tokenApplicationId}). Use credentials from the same Discord application.`,
  );
}

const framework = new DenoCord({
  token,
  clientId,
  commandsDir: resolve(Deno.env.get('COMMANDS_DIR') ?? './src/commands'),
  componentsDir: resolve(Deno.env.get('COMPONENTS_DIR') ?? './src/components'),
  listenersDir: resolve(Deno.env.get('LISTENERS_DIR') ?? './src/listeners'),
  kvPath: Deno.env.get('DENO_KV_PATH') ?? undefined,
  sync: {
    mode: (syncMode as 'auto' | 'guild' | 'global' | undefined) ?? 'auto',
    guildId: singleGuildId,
    guildIds: guildIdsFromList,
  },
});

try {
  await framework.start();
} catch (error) {
  console.error('[startup] framework failed to start', error);
  Deno.exit(1);
}
