import type {
  AnySelectMenuInteraction,
  ApplicationCommandOptionData,
  ButtonInteraction,
  ChatInputCommandInteraction,
  Client,
  GatewayIntentBits,
  Message,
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

/**
 * Handler for guild messages (MessageCreate). Each file in `src/listeners` must default-export one.
 * Having at least one enabled listener makes the framework request the GuildMessages +
 * MessageContent intents. MessageContent is privileged: enable it in the Developer Portal (Bot tab).
 */
export interface FrameworkMessageHandler {
  name: string;
  /** Set to false to skip registration (e.g. when a required env var is missing). */
  enabled?: boolean;
  execute: (message: Message, ctx: InteractionContext) => Promise<unknown>;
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
  listenersDir?: string;
  kvPath?: string;
  sync?: SyncConfig;
  /** Extra gateway intents on top of Guilds. */
  intents?: GatewayIntentBits[];
  /** Extra MessageCreate handlers registered in code, on top of those loaded from listenersDir. */
  messageHandlers?: FrameworkMessageHandler[];
}
