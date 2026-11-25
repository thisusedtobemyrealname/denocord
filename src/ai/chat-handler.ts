import type { Message } from 'npm:discord.js@14.26.2';

import type { FrameworkMessageHandler } from '../framework/types.ts';
import type { AiConfig } from './config.ts';
import { buildChatMessages, stripSelfLabel } from './context.ts';
import { refundReply, reserveReply, shouldNotifyLimit } from './limits.ts';
import { chatCompletion, ChatError } from './openrouter.ts';

const DISCORD_LIMIT = 1_900; // a little under 2000 for safety
const MAX_PARTS = 2;
/** Never ping anyone from model output, including the person being replied to. */
const NO_PINGS = { parse: [] as never[], repliedUser: false };

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildTriggerRegex(words: string[]): RegExp | null {
  if (!words.length) return null;
  const alternatives = words.map(escapeRegex).join('|');
  return new RegExp(`(^|[^\\p{L}\\p{N}_])(${alternatives})(?=$|[^\\p{L}\\p{N}_])`, 'iu');
}

/** Splits long replies on paragraph, line, then word boundaries. */
export function splitReply(text: string, limit = DISCORD_LIMIT, maxParts = MAX_PARTS): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > limit && parts.length < maxParts - 1) {
    const window = rest.slice(0, limit);
    // Prefer the strongest boundary that still keeps the first part reasonably full,
    // so poems split between stanzas/lines instead of mid-line.
    const minCut = limit * 0.5;
    const at = ['\n\n', '\n', ' ']
      .map((separator) => window.lastIndexOf(separator))
      .find((index) => index > minCut) ?? limit;
    parts.push(rest.slice(0, at).trimEnd());
    rest = rest.slice(at).trimStart();
  }
  parts.push(rest.length > limit ? `${rest.slice(0, limit - 1)}…` : rest);
  return parts.filter(Boolean);
}

function startTyping(message: Message<true>): () => void {
  const channel = message.channel;
  if (!('sendTyping' in channel)) return () => {};
  const send = () => void channel.sendTyping().catch(() => {});
  send();
  const timer = setInterval(send, 8_000); // the indicator lasts ~10s
  return () => clearInterval(timer);
}

function inAllowedChannel(config: AiConfig, message: Message<true>): boolean {
  if (!config.channelIds.length) return true;
  const parentId = message.channel.isThread() ? message.channel.parentId : null;
  return config.channelIds.includes(message.channelId) ||
    (parentId !== null && config.channelIds.includes(parentId));
}

export function createChatHandler(config: AiConfig): FrameworkMessageHandler {
  const triggerRegex = buildTriggerRegex(config.triggerWords);

  const isTriggered = (message: Message<true>): boolean => {
    const botId = message.client.user.id;
    if (message.mentions.users.has(botId)) return true; // direct @mention (not @everyone/roles)
    if (message.mentions.repliedUser?.id === botId) return true; // reply to one of our messages
    return triggerRegex !== null && triggerRegex.test(message.content);
  };

  return {
    name: 'ai-chat',
    async execute(rawMessage, ctx) {
      if (!rawMessage.inGuild()) return;
      const message = rawMessage;
      if (!isTriggered(message) || !inAllowedChannel(config, message)) return;

      const guildId = message.guildId;
      const userId = message.author.id;

      const reservation = await reserveReply(ctx.kv, config, guildId, userId);
      if (!reservation.ok) {
        if (reservation.reason === 'cooldown') {
          await message.react('⏳').catch(() => {});
        } else if (await shouldNotifyLimit(ctx.kv, guildId, userId)) {
          await message.reply({ content: config.limitMessage, allowedMentions: NO_PINGS })
            .catch(() => {});
        }
        return;
      }

      const stopTyping = startTyping(message);
      const started = Date.now();
      try {
        const chatMessages = await buildChatMessages(config, message);
        const result = await chatCompletion(config, chatMessages);
        const reply = stripSelfLabel(config, result.content);
        if (!reply) throw new ChatError('reply was empty after cleanup');

        const [first, ...rest] = splitReply(reply);
        await message.reply({ content: first, allowedMentions: NO_PINGS });
        for (const part of rest) {
          await message.channel.send({ content: part, allowedMentions: NO_PINGS });
        }

        console.log(
          `[ai] #${'name' in message.channel ? message.channel.name : message.channelId} ` +
            `user=${message.author.username} model=${result.model} attempts=${result.attempts} ` +
            `ms=${Date.now() - started} chars=${reply.length}`,
        );
      } catch (error) {
        await refundReply(ctx.kv, reservation.day, guildId, userId);
        console.error(
          `[ai] reply failed for ${message.author.username}:`,
          (error as Error).message,
        );
        await message.reply({ content: config.busyMessage, allowedMentions: NO_PINGS }).catch(
          () => {},
        );
      } finally {
        stopTyping();
      }
    },
  };
}
