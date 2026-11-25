import { pathToFileURL } from 'node:url';

import type { FrameworkMessageHandler } from './types.ts';
import { collectScriptFiles } from './utils/files.ts';

export interface ListenerLoadResult {
  listeners: FrameworkMessageHandler[];
  filesLoaded: number;
  disabled: number;
}

export async function loadListeners(listenersDir: string): Promise<ListenerLoadResult> {
  const listenerFiles = await collectScriptFiles(listenersDir);
  const listeners: FrameworkMessageHandler[] = [];
  let disabled = 0;

  for (const filePath of listenerFiles) {
    const listenerModule = await import(pathToFileURL(filePath).href);
    const listener = validateListener(listenerModule.default, filePath);

    if (listener.enabled === false) {
      disabled += 1;
      continue;
    }

    if (listeners.some((existing) => existing.name === listener.name)) {
      throw new Error(`Duplicate listener name '${listener.name}' in '${filePath}'.`);
    }

    listeners.push(listener);
  }

  return {
    listeners,
    filesLoaded: listenerFiles.length,
    disabled,
  };
}

function validateListener(candidate: unknown, filePath: string): FrameworkMessageHandler {
  if (!candidate || typeof candidate !== 'object') {
    throw new Error(`Listener file '${filePath}' must export a default object.`);
  }

  const listener = candidate as Partial<FrameworkMessageHandler>;

  if (!listener.name || typeof listener.name !== 'string') {
    throw new Error(`Listener file '${filePath}' is missing a valid 'name' string.`);
  }

  if (typeof listener.execute !== 'function') {
    throw new Error(`Listener file '${filePath}' must export an async 'execute' function.`);
  }

  if (listener.enabled !== undefined && typeof listener.enabled !== 'boolean') {
    throw new Error(`Listener file '${filePath}' has an invalid 'enabled' value (use a boolean).`);
  }

  return listener as FrameworkMessageHandler;
}
