import {
  type ChatInputCommandInteraction,
  Client,
  Collection,
  Events,
  GatewayIntentBits,
  type Message,
  REST,
} from 'npm:discord.js@14.26.2';

import { loadCommands } from './command-loader.ts';
import { loadComponents } from './component-loader.ts';
import { loadListeners } from './listener-loader.ts';
import { syncApplicationCommands } from './command-sync.ts';
import { CooldownManager } from './cooldown.ts';
import { createInteractionContext } from './db-context.ts';
import type {
  FrameworkCommand,
  FrameworkComponent,
  FrameworkConfig,
  FrameworkMessageHandler,
  SupportedComponentInteraction,
} from './types.ts';
import { formatDuration, parseDuration } from './utils/time.ts';

type ReplyableInteraction = ChatInputCommandInteraction | SupportedComponentInteraction;
type SyncTarget = { mode: 'global' } | { mode: 'guild'; guildIds: string[] };

interface SyncSummary {
  changed: boolean;
  mode: 'guild' | 'global';
  commandCount: number;
  targetCount: number;
  changedTargetCount: number;
}

export class DenoCord {
  private readonly config: FrameworkConfig;
  private readonly cooldowns = new CooldownManager();

  // Created in start(): the gateway intents depend on which listeners are loaded.
  private client!: Client;
  private kv!: Deno.Kv;
  private commands = new Collection<string, FrameworkCommand>();
  private components: FrameworkComponent[] = [];
  private listeners: FrameworkMessageHandler[] = [];
  private commandPayloads: Array<Record<string, unknown>> = [];

  constructor(config: FrameworkConfig) {
    this.config = config;
  }

  private createClient(): Client {
    const intents = new Set<GatewayIntentBits>([
      GatewayIntentBits.Guilds,
      ...(this.config.intents ?? []),
    ]);
    if (this.listeners.length) {
      // MessageContent is a privileged intent: enable it in the Developer Portal (Bot tab).
      intents.add(GatewayIntentBits.GuildMessages);
      intents.add(GatewayIntentBits.MessageContent);
    }

    return new Client({ intents: [...intents] });
  }

  async start(): Promise<void> {
    const kvOpener = (Deno as unknown as {
      openKv?: (path?: string) => Promise<Deno.Kv>;
    }).openKv;

    if (typeof kvOpener !== 'function') {
      throw new Error(
        'Deno KV API is unavailable in this runtime. Start with --unstable-kv or use a Deno build with KV support.',
      );
    }

    this.kv = await kvOpener(this.config.kvPath);

    const commandLoadResult = await loadCommands(this.config.commandsDir);
    this.commands = commandLoadResult.commands;
    this.commandPayloads = commandLoadResult.payloads;

    if (this.config.componentsDir) {
      const componentLoadResult = await loadComponents(this.config.componentsDir);
      this.components = componentLoadResult.components;
      console.log(
        `[components] loaded ${componentLoadResult.components.length} handlers from ${componentLoadResult.filesLoaded} files.`,
      );
    }

    this.listeners = [...(this.config.messageHandlers ?? [])];
    if (this.config.listenersDir) {
      const listenerLoadResult = await loadListeners(this.config.listenersDir);
      this.listeners.push(...listenerLoadResult.listeners);
      console.log(
        `[listeners] loaded ${listenerLoadResult.listeners.length} handlers from ${listenerLoadResult.filesLoaded} files (${listenerLoadResult.disabled} disabled).`,
      );
    }

    console.log(
      `[commands] loaded ${this.commands.size} commands from ${commandLoadResult.filesLoaded} files.`,
    );

    this.client = this.createClient();

    const syncTarget = this.resolveSyncTarget();
    const rest = new REST({ version: '10' }).setToken(this.config.token);
    const syncResult = await this.syncCommandsWithFriendlyErrors(rest, syncTarget);

    if (syncResult.mode === 'guild') {
      console.log(
        `[sync] ${
          syncResult.changed ? 'updated' : 'no changes'
        } for ${syncResult.targetCount} guild(s), ${syncResult.changedTargetCount} changed (${syncResult.commandCount} command schemas).`,
      );
    } else {
      console.log(
        `[sync] ${
          syncResult.changed ? 'updated' : 'no changes'
        } for global commands (${syncResult.commandCount} total).`,
      );
    }

    this.client.once(Events.ClientReady, (readyClient) => {
      console.log(`[ready] logged in as ${readyClient.user.tag}`);
    });

    this.client.on(Events.InteractionCreate, (interaction) => {
      void this.onInteraction(interaction);
    });

    if (this.listeners.length) {
      console.log(`[listeners] active: ${this.listeners.map((h) => h.name).join(', ')}`);
      this.client.on(Events.MessageCreate, (message) => {
        void this.onMessage(message);
      });
    }

    await this.client.login(this.config.token);
  }

  private async syncCommandsWithFriendlyErrors(
    rest: REST,
    syncTarget: SyncTarget,
  ): Promise<SyncSummary> {
    try {
      if (syncTarget.mode === 'global') {
        const result = await syncApplicationCommands({
          rest,
          clientId: this.config.clientId,
          localPayloads: this.commandPayloads,
          mode: 'global',
        });

        return {
          changed: result.changed,
          mode: 'global',
          commandCount: result.commandCount,
          targetCount: 1,
          changedTargetCount: result.changed ? 1 : 0,
        };
      }

      let anyChanged = false;
      let changedTargets = 0;
      let commandCount = this.commandPayloads.length;

      for (const guildId of syncTarget.guildIds) {
        const result = await syncApplicationCommands({
          rest,
          clientId: this.config.clientId,
          localPayloads: this.commandPayloads,
          mode: 'guild',
          guildId,
        });

        if (result.changed) {
          anyChanged = true;
          changedTargets += 1;
        }

        commandCount = result.commandCount;
      }

      return {
        changed: anyChanged,
        mode: 'guild',
        commandCount,
        targetCount: syncTarget.guildIds.length,
        changedTargetCount: changedTargets,
      };
    } catch (error) {
      const typed = error as { code?: unknown; status?: unknown };
      const code = Number(typed?.code ?? 0);
      const status = Number(typed?.status ?? 0);

      if (code === 20012 || status === 403) {
        throw new Error(
          `Discord command sync failed (code ${code || 'unknown'}, status ${
            status || 'unknown'
          }). This usually means DISCORD_TOKEN and DISCORD_CLIENT_ID are from different applications, or the token is invalid for this app. Also verify DISCORD_GUILD_ID / DISCORD_GUILD_IDS only include guilds where this bot exists.`,
          { cause: error as Error },
        );
      }

      throw error;
    }
  }

  stop(): void {
    this.client?.destroy();
    this.kv.close();
  }

  private resolveSyncTarget(): SyncTarget {
    const configuredMode = this.config.sync?.mode ?? 'auto';
    const configuredGuildIds = this.resolveConfiguredGuildIds();

    if (configuredMode === 'guild') {
      if (configuredGuildIds.length === 0) {
        throw new Error(
          "Sync mode is 'guild' but no DISCORD_GUILD_ID or DISCORD_GUILD_IDS value was provided.",
        );
      }

      return { mode: 'guild', guildIds: configuredGuildIds };
    }

    if (configuredMode === 'global') {
      return { mode: 'global' };
    }

    const nodeEnv = Deno.env.get('NODE_ENV') ?? 'development';
    if (nodeEnv !== 'production' && configuredGuildIds.length > 0) {
      return { mode: 'guild', guildIds: configuredGuildIds };
    }

    return { mode: 'global' };
  }

  private resolveConfiguredGuildIds(): string[] {
    const guildIds = this.config.sync?.guildIds ?? [];
    const legacyGuildId = this.config.sync?.guildId;
    const resolved = new Set<string>();

    for (const guildId of guildIds) {
      const trimmed = guildId.trim();
      if (trimmed) {
        resolved.add(trimmed);
      }
    }

    if (legacyGuildId?.trim()) {
      resolved.add(legacyGuildId.trim());
    }

    return [...resolved];
  }

  private async onInteraction(interaction: unknown): Promise<void> {
    if (!interaction || typeof interaction !== 'object') {
      return;
    }

    const castInteraction = interaction as {
      isChatInputCommand?: () => boolean;
      isButton?: () => boolean;
      isAnySelectMenu?: () => boolean;
      isModalSubmit?: () => boolean;
    };

    if (castInteraction.isChatInputCommand?.()) {
      await this.handleChatCommand(interaction as ChatInputCommandInteraction);
      return;
    }

    if (
      castInteraction.isButton?.() ||
      castInteraction.isAnySelectMenu?.() ||
      castInteraction.isModalSubmit?.()
    ) {
      await this.handleComponent(interaction as SupportedComponentInteraction);
    }
  }

  private async onMessage(message: Message): Promise<void> {
    // Never react to bots (including ourselves) or to DMs.
    if (message.author.bot || !message.inGuild()) {
      return;
    }

    const ctx = createInteractionContext({
      kv: this.kv,
      client: this.client,
      interaction: { user: message.author, guildId: message.guildId },
    });

    for (const handler of this.listeners) {
      try {
        await handler.execute(message, ctx);
      } catch (error) {
        console.error(`[message:${handler.name}] handler failed`, error);
      }
    }
  }

  private async handleChatCommand(interaction: ChatInputCommandInteraction): Promise<void> {
    const command = this.commands.get(interaction.commandName);
    if (!command) {
      await this.replySafely(interaction, 'This command is not registered in the framework.');
      return;
    }

    const ctx = createInteractionContext({
      kv: this.kv,
      client: this.client,
      interaction,
    });

    if (command.cooldown) {
      const cooldownMs = parseDuration(command.cooldown);
      if (cooldownMs) {
        const remainingMs = this.cooldowns.consume(command.name, interaction.user.id, cooldownMs);
        if (remainingMs > 0) {
          await this.replySafely(
            interaction,
            `Please wait ${formatDuration(remainingMs)} before using /${command.name} again.`,
          );
          return;
        }
      }
    }

    try {
      await command.execute(interaction, ctx);
    } catch (error) {
      console.error(`[command:${command.name}] execution failed`, error);
      await this.replySafely(
        interaction,
        'An unexpected error occurred while running this command.',
      );
    }
  }

  private async handleComponent(interaction: SupportedComponentInteraction): Promise<void> {
    const handler = this.components.find((entry) =>
      matchesCustomId(entry.customId, interaction.customId)
    );

    if (!handler) {
      return;
    }

    const ctx = createInteractionContext({
      kv: this.kv,
      client: this.client,
      interaction,
    });

    try {
      await handler.execute(interaction, ctx);
    } catch (error) {
      console.error(`[component:${String(handler.customId)}] execution failed`, error);
      await this.replySafely(
        interaction,
        'An unexpected error occurred while handling this interaction.',
      );
    }
  }

  private async replySafely(interaction: ReplyableInteraction, content: string): Promise<void> {
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp({ content, ephemeral: true });
      return;
    }

    await interaction.reply({ content, ephemeral: true });
  }
}

function matchesCustomId(customId: string | RegExp, target: string): boolean {
  if (typeof customId === 'string') {
    return customId === target;
  }

  customId.lastIndex = 0;
  return customId.test(target);
}
