import { REST, Routes } from 'npm:discord.js@14.26.2';

export type CommandSyncMode = 'guild' | 'global';

export interface CommandSyncResult {
  changed: boolean;
  mode: CommandSyncMode;
  commandCount: number;
}

export async function syncApplicationCommands(params: {
  rest: REST;
  clientId: string;
  localPayloads: Array<Record<string, unknown>>;
  mode: CommandSyncMode;
  guildId?: string;
}): Promise<CommandSyncResult> {
  const mode = params.mode === 'guild' && params.guildId ? 'guild' : 'global';

  const route =
    mode === 'guild'
      ? Routes.applicationGuildCommands(params.clientId, params.guildId as string)
      : Routes.applicationCommands(params.clientId);

  const remoteResponse = await params.rest.get(route);
  const remotePayloads = Array.isArray(remoteResponse) ? remoteResponse : [];

  const normalizedLocal = params.localPayloads.map(normalizeCommand).sort(compareByName);
  const normalizedRemote = remotePayloads
    .map((entry) => normalizeCommand(entry as Record<string, unknown>))
    .sort(compareByName);

  const hasChanges = JSON.stringify(normalizedLocal) !== JSON.stringify(normalizedRemote);

  if (hasChanges) {
    await params.rest.put(route, { body: params.localPayloads });
  }

  return {
    changed: hasChanges,
    mode,
    commandCount: params.localPayloads.length,
  };
}

function compareByName(a: Record<string, unknown>, b: Record<string, unknown>): number {
  const left = typeof a.name === 'string' ? a.name : '';
  const right = typeof b.name === 'string' ? b.name : '';
  return left.localeCompare(right);
}

function normalizeCommand(command: Record<string, unknown>): Record<string, unknown> {
  const normalized: Record<string, unknown> = {
    name: command.name,
    description: command.description,
    type: command.type ?? 1,
    options: normalizeValue(command.options ?? []),
  };

  if ('dm_permission' in command) {
    normalized.dm_permission = normalizeValue(command.dm_permission);
  }

  if ('default_member_permissions' in command) {
    normalized.default_member_permissions = normalizeValue(command.default_member_permissions);
  }

  return normalized;
}

function normalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    const normalized = value.map((entry) => normalizeValue(entry));

    if (
      normalized.every(
        (entry) =>
          typeof entry === 'object' &&
          entry !== null &&
          'name' in entry &&
          typeof (entry as Record<string, unknown>).name === 'string',
      )
    ) {
      return normalized.sort((a, b) =>
        String((a as Record<string, unknown>).name).localeCompare(
          String((b as Record<string, unknown>).name),
        )
      );
    }

    return normalized;
  }

  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, entry]) => [key, normalizeValue(entry)]);

    return Object.fromEntries(entries);
  }

  return value;
}
