import { pathToFileURL } from 'node:url';

import type { FrameworkComponent } from './types.ts';
import { collectScriptFiles } from './utils/files.ts';

export interface ComponentLoadResult {
  components: FrameworkComponent[];
  filesLoaded: number;
}

export async function loadComponents(componentsDir: string): Promise<ComponentLoadResult> {
  const componentFiles = await collectScriptFiles(componentsDir);
  const components: FrameworkComponent[] = [];

  for (const filePath of componentFiles) {
    const componentModule = await import(pathToFileURL(filePath).href);
    const component = validateComponent(componentModule.default, filePath);
    components.push(component);
  }

  return {
    components,
    filesLoaded: componentFiles.length,
  };
}

function validateComponent(candidate: unknown, filePath: string): FrameworkComponent {
  if (!candidate || typeof candidate !== 'object') {
    throw new Error(`Component file '${filePath}' must export a default object.`);
  }

  const component = candidate as Partial<FrameworkComponent>;

  const hasValidCustomId =
    typeof component.customId === 'string' || component.customId instanceof RegExp;

  if (!hasValidCustomId) {
    throw new Error(
      `Component file '${filePath}' must provide a 'customId' as string or RegExp.`,
    );
  }

  if (typeof component.execute !== 'function') {
    throw new Error(`Component file '${filePath}' must provide an async 'execute' function.`);
  }

  return component as FrameworkComponent;
}
