import { extname, join } from 'jsr:@std/path@^1.0.8';

const SCRIPT_EXTENSIONS = new Set(['.ts', '.js', '.mjs', '.mts']);

export async function collectScriptFiles(rootDir: string): Promise<string[]> {
  const files: string[] = [];

  try {
    const info = await Deno.stat(rootDir);
    if (!info.isDirectory) {
      return files;
    }
  } catch {
    return files;
  }

  await walk(rootDir, files);
  return files.sort((a, b) => a.localeCompare(b));
}

async function walk(dir: string, files: string[]): Promise<void> {
  for await (const entry of Deno.readDir(dir)) {
    const entryPath = join(dir, entry.name);

    if (entry.isDirectory) {
      await walk(entryPath, files);
      continue;
    }

    const extension = extname(entry.name).toLowerCase();
    if (SCRIPT_EXTENSIONS.has(extension) && !entry.name.endsWith('.d.ts')) {
      files.push(entryPath);
    }
  }
}
