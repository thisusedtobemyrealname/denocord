import type {
  AnySelectMenuInteraction,
  ApplicationCommandOptionData,
  ButtonInteraction,
  ChatInputCommandInteraction,
  Client,
  ModalSubmitInteraction,
} from 'npm:discord.js@14.26.2';

export type KeyInput = string | readonly string[];

export interface DbScopedStore {
  get<T>(key: KeyInput): Promise<T | null>;
  set<T>(key: KeyInput, value: T, options?: { expireIn?: number }): Promise<void>;
  delete(key: KeyInput): Promise<void>;
  list<T>(prefix?: KeyInput): Promise<Array<{ key: Deno.KvKey; value: T }>>;
}

export interface DbContext {
  user: DbScopedStore;
  guild: DbScopedStore;
  global: DbScopedStore;
}

export interface InteractionContext {
  kv: Deno.Kv;
  db: DbContext;
  client: Client;
}

export interface FrameworkCommand {
  name: string;
  description: string;
  options?: ApplicationCommandOptionData[];
  cooldown?: string;
  dmPermission?: boolean;
  defaultMemberPermissions?: string | null;
  execute: (
    interaction: ChatInputCommandInteraction,
    ctx: InteractionContext,
  ) => Promise<unknown>;
}

export type SupportedComponentInteraction =
  | ButtonInteraction
  | AnySelectMenuInteraction
  | ModalSubmitInteraction;

export interface FrameworkComponent {
  customId: string | RegExp;
  execute: (
    interaction: SupportedComponentInteraction,
    ctx: InteractionContext,
  ) => Promise<unknown>;
}

export interface SyncConfig {
  mode?: 'auto' | 'guild' | 'global';
  guildId?: string;
  guildIds?: string[];
}

export interface FrameworkConfig {
  token: string;
  clientId: string;
  commandsDir: string;
  componentsDir?: string;
  kvPath?: string;
  sync?: SyncConfig;
}
