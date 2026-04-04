import { pathToFileURL } from 'node:url';

import { Collection } from 'npm:discord.js@14.26.2';

import type { FrameworkCommand } from './types.ts';
import { collectScriptFiles } from './utils/files.ts';
import { parseDuration } from './utils/time.ts';

export interface CommandLoadResult {
  commands: Collection<string, FrameworkCommand>;
  payloads: Array<Record<string, unknown>>;
  filesLoaded: number;
}

export async function loadCommands(commandsDir: string): Promise<CommandLoadResult> {
  const commandFiles = await collectScriptFiles(commandsDir);
  const commands = new Collection<string, FrameworkCommand>();
  const payloads: Array<Record<string, unknown>> = [];

  for (const filePath of commandFiles) {
    const commandModule = await import(pathToFileURL(filePath).href);
    const command = validateCommand(commandModule.default, filePath);

    if (commands.has(command.name)) {
      throw new Error(`Duplicate command name '${command.name}' in '${filePath}'.`);
    }

    commands.set(command.name, command);
    payloads.push(toApiPayload(command));
  }

  return {
    commands,
    payloads,
    filesLoaded: commandFiles.length,
  };
}

function validateCommand(candidate: unknown, filePath: string): FrameworkCommand {
  if (!candidate || typeof candidate !== 'object') {
    throw new Error(`Command file '${filePath}' must export a default object.`);
  }

  const command = candidate as Partial<FrameworkCommand>;

  if (!command.name || typeof command.name !== 'string') {
    throw new Error(`Command file '${filePath}' is missing a valid 'name' string.`);
  }

  if (!command.description || typeof command.description !== 'string') {
    throw new Error(`Command file '${filePath}' is missing a valid 'description' string.`);
  }

  if (typeof command.execute !== 'function') {
    throw new Error(`Command file '${filePath}' must export an async 'execute' function.`);
  }

  if (command.options && !Array.isArray(command.options)) {
    throw new Error(`Command file '${filePath}' has an invalid 'options' value.`);
  }

  if (command.cooldown !== undefined) {
    if (typeof command.cooldown !== 'string' || parseDuration(command.cooldown) === null) {
      throw new Error(
        `Command file '${filePath}' has an invalid cooldown. Use formats like '10s' or '1h'.`,
      );
    }
  }

  return command as FrameworkCommand;
}

function toApiPayload(command: FrameworkCommand): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: command.name,
    description: command.description,
    type: 1,
  };

  if (command.options?.length) {
    payload.options = command.options;
  }

  if (command.dmPermission !== undefined) {
    payload.dm_permission = command.dmPermission;
  }

  if (command.defaultMemberPermissions !== undefined) {
    payload.default_member_permissions = command.defaultMemberPermissions;
  }

  return payload;
}
