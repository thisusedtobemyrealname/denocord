import type { Message } from 'npm:discord.js@14.26.2';

import type { AiConfig } from './config.ts';
import type { ChatMessage } from './openrouter.ts';

const MAX_MESSAGE_CHARS = 1_200;
const MAX_HISTORY_CHARS = 12_000;

const FALLBACK_PERSONA =
  'You are {bot}, a friendly, helpful companion in the {server} Discord server. Be warm, concise and honest.';

export function displayName(message: Message): string {
  return message.member?.displayName ?? message.author.displayName ?? message.author.username;
}

function describe(message: Message): string {
  let text = message.cleanContent.trim();
  const attachments = [...message.attachments.values()];
  if (attachments.length) {
    const kinds = attachments.map((a) => a.contentType?.split('/')[0] ?? 'file');
    text += `${text ? ' ' : ''}[attached: ${kinds.join(', ')}]`;
  }
  if (!text && message.stickers.size) {
    text = `[sticker: ${[...message.stickers.values()].map((s) => s.name).join(', ')}]`;
  }
  if (text.length > MAX_MESSAGE_CHARS) {
    text = `${text.slice(0, MAX_MESSAGE_CHARS)}…`;
  }
  return text;
}

async function loadPersona(config: AiConfig, serverName: string): Promise<string> {
  let persona = FALLBACK_PERSONA;
  try {
    // Read on every call so persona edits apply without a restart.
    persona = (await Deno.readTextFile(config.personaFile)).trim() || FALLBACK_PERSONA;
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
    console.warn(`[ai] persona file not found at ${config.personaFile}; using fallback persona`);
  }
  return persona.replaceAll('{bot}', config.botName).replaceAll('{server}', serverName);
}

function systemRules(config: AiConfig, message: Message<true>): string {
  const channelName = 'name' in message.channel ? message.channel.name : 'this channel';
  return [
    `You are chatting in the Discord server "${message.guild.name}", in #${channelName}.`,
    `Current time: ${new Date().toUTCString()}.`,
    `Chat messages are shown as "Name: text". Reply with your message only: no "${config.botName}:" prefix and no name labels.`,
    'You can only see the recent messages in this channel. You cannot see who is online, other channels, or anything outside this conversation; say so honestly if asked.',
    'Write for Discord: plain conversational text, light *italics* or **bold** only when useful, no headers. Never mention @everyone or @here.',
    `You are replying to ${displayName(message)}.`,
  ].join('\n');
}

/** Builds the prompt: persona + rules, then recent channel history, ending with the triggering message. */
export async function buildChatMessages(
  config: AiConfig,
  message: Message<true>,
): Promise<ChatMessage[]> {
  const botId = message.client.user.id;
  const persona = await loadPersona(config, message.guild.name);

  const fetched = config.historyLimit
    ? await message.channel.messages.fetch({ limit: config.historyLimit, before: message.id })
    : new Map<string, Message>();

  // Discord returns newest first; walk oldest -> newest, keeping within a char budget from the newest end.
  const history: ChatMessage[] = [];
  let budget = MAX_HISTORY_CHARS;
  for (const past of [...fetched.values()]) {
    if (past.system) continue;
    const text = describe(past);
    if (!text) continue;
    const entry: ChatMessage = past.author.id === botId ? { role: 'assistant', content: text } : {
      role: 'user',
      content: `${displayName(past)}${past.author.bot ? ' (bot)' : ''}: ${text}`,
    };
    budget -= entry.content.length;
    if (budget < 0) break;
    history.unshift(entry);
  }

  return [
    { role: 'system', content: `${persona}\n\n${systemRules(config, message)}` },
    ...history,
    { role: 'user', content: `${displayName(message)}: ${describe(message) || '(no text)'}` },
  ];
}

/** Strips a leading "BotName:" label some models add despite instructions. */
export function stripSelfLabel(config: AiConfig, text: string): string {
  const escaped = config.botName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`^\\s*\\**${escaped}\\**\\s*:\\s*`, 'i'), '').trim();
}
