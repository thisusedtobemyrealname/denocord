import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@^1.0.10';
import type { Message } from 'npm:discord.js@14.26.2';

import type { InteractionContext } from '../framework/types.ts';
import { createChatHandler } from './chat-handler.ts';
import type { AiConfig } from './config.ts';
import { getUsage } from './limits.ts';

// Minimal fakes: just enough of discord.js's Message/Channel surface for the handler.

interface Sent {
  kind: 'reply' | 'send' | 'react';
  content: string;
  allowedMentions?: unknown;
}

const BOT_ID = 'bot-1';

function fakeMessage(
  content: string,
  opts: { mention?: boolean; replyToBot?: boolean; userId?: string } = {},
) {
  const sent: Sent[] = [];
  let typing = 0;
  const author = {
    id: opts.userId ?? 'u1',
    username: 'gab',
    displayName: 'Gab',
    bot: false,
  };
  const history = [
    {
      id: 'm0',
      system: false,
      author: { id: BOT_ID, username: 'lyra', displayName: 'Lyra', bot: true },
      member: null,
      cleanContent: 'Earlier reply from the bot.',
      attachments: new Map(),
      stickers: new Map(),
    },
  ];
  const channel = {
    name: 'general-chat',
    isThread: () => false,
    messages: { fetch: () => Promise.resolve(new Map(history.map((m) => [m.id, m]))) },
    sendTyping: () => {
      typing++;
      return Promise.resolve();
    },
    send: (payload: { content: string; allowedMentions?: unknown }) => {
      sent.push({ kind: 'send', ...payload });
      return Promise.resolve();
    },
  };
  const message = {
    id: 'm1',
    content,
    cleanContent: content.replace(`<@${BOT_ID}>`, '@Lyra'),
    guildId: 'g1',
    channelId: 'c1',
    guild: { name: 'The Sanctuary' },
    author,
    member: { displayName: 'Gab' },
    system: false,
    attachments: new Map(),
    stickers: new Map(),
    channel,
    client: { user: { id: BOT_ID } },
    inGuild: () => true,
    mentions: {
      users: new Map(opts.mention ? [[BOT_ID, {}]] : []),
      repliedUser: opts.replyToBot ? { id: BOT_ID } : null,
    },
    react: (emoji: string) => {
      sent.push({ kind: 'react', content: emoji });
      return Promise.resolve();
    },
    reply: (payload: { content: string; allowedMentions?: unknown }) => {
      sent.push({ kind: 'reply', ...payload });
      return Promise.resolve();
    },
  };
  return { message: message as unknown as Message, sent, typing: () => typing };
}

async function withMockApi(
  reply: (body: { messages: Array<{ role: string; content: string }> }) => Response,
  run: (
    baseUrl: string,
    bodies: Array<{ messages: Array<{ role: string; content: string }> }>,
  ) => Promise<void>,
) {
  const bodies: Array<{ messages: Array<{ role: string; content: string }> }> = [];
  const server = Deno.serve({ port: 0, hostname: '127.0.0.1', onListen: () => {} }, async (req) => {
    const body = await req.json();
    bodies.push(body);
    return reply(body);
  });
  try {
    await run(`http://127.0.0.1:${server.addr.port}`, bodies);
  } finally {
    await server.shutdown();
  }
}

function config(baseUrl: string, overrides: Partial<AiConfig> = {}): AiConfig {
  return {
    apiKey: 'k',
    baseUrl,
    models: ['openrouter/free'],
    botName: 'Lyra',
    triggerWords: ['lyra'],
    channelIds: [],
    personaFile: './does-not-exist.md',
    historyLimit: 20,
    maxTokens: 100,
    timeoutMs: 2_000,
    userCooldownMs: 0,
    userDailyLimit: 2,
    serverDailyLimit: 0,
    limitMessage: 'LIMIT',
    busyMessage: 'BUSY',
    ...overrides,
  };
}

const okReply = (content: string) => () =>
  Response.json({ model: 'x/y:free', choices: [{ message: { content } }] });

Deno.test('handler: ignores untriggered messages, replies to mention/reply/name without pings', async () => {
  const kv = await Deno.openKv(':memory:');
  const ctx = { kv } as unknown as InteractionContext;
  try {
    await withMockApi(okReply('Lyra: Hello, Gab.'), async (baseUrl, bodies) => {
      const handler = createChatHandler(config(baseUrl, { userDailyLimit: 0 }));

      const quiet = fakeMessage('just chatting about lyrical poetry');
      await handler.execute(quiet.message, ctx);
      assertEquals(quiet.sent.length, 0, 'no trigger -> silent');
      assertEquals(bodies.length, 0, 'no API call');

      for (
        const msg of [
          fakeMessage(`<@${BOT_ID}> hi`, { mention: true }),
          fakeMessage('thanks!', { replyToBot: true }),
          fakeMessage('hey Lyra, recommend a poet'),
        ]
      ) {
        await handler.execute(msg.message, ctx);
        assertEquals(msg.sent.length, 1);
        assertEquals(msg.sent[0].kind, 'reply');
        assertEquals(msg.sent[0].content, 'Hello, Gab.', 'self label stripped');
        assertEquals(msg.sent[0].allowedMentions, { parse: [], repliedUser: false }, 'no pings');
        assert(msg.typing() >= 1, 'typing indicator sent');
      }

      const prompt = bodies[2].messages;
      assertEquals(prompt[0].role, 'system');
      assertStringIncludes(prompt[0].content, 'The Sanctuary', 'server name in system prompt');
      assertEquals(
        prompt[1],
        { role: 'assistant', content: 'Earlier reply from the bot.' },
        'history mapped',
      );
      assertEquals(prompt.at(-1), { role: 'user', content: 'Gab: hey Lyra, recommend a poet' });
    });
  } finally {
    kv.close();
  }
});

Deno.test('handler: cooldown reacts, daily limit notifies once, failures refund and say busy', async () => {
  const kv = await Deno.openKv(':memory:');
  const ctx = { kv } as unknown as InteractionContext;
  try {
    await withMockApi(okReply('ok'), async (baseUrl) => {
      const handler = createChatHandler(
        config(baseUrl, { userCooldownMs: 60_000, userDailyLimit: 0 }),
      );
      await handler.execute(fakeMessage('lyra one').message, ctx);
      const second = fakeMessage('lyra two');
      await handler.execute(second.message, ctx);
      assertEquals(second.sent, [{ kind: 'react', content: '⏳' }], 'cooldown -> hourglass only');
    });

    await withMockApi(okReply('ok'), async (baseUrl) => {
      const handler = createChatHandler(config(baseUrl, { userDailyLimit: 1 }));
      await handler.execute(fakeMessage('lyra a', { userId: 'u2' }).message, ctx);
      const over1 = fakeMessage('lyra b', { userId: 'u2' });
      const over2 = fakeMessage('lyra c', { userId: 'u2' });
      await handler.execute(over1.message, ctx);
      await handler.execute(over2.message, ctx);
      assertEquals(
        over1.sent.map((s) => s.content),
        ['LIMIT'],
        'first over-limit message notifies',
      );
      assertEquals(over2.sent.length, 0, 'later ones stay silent');
    });

    await withMockApi(
      () => Response.json({ error: { code: 402, message: 'no credits' } }, { status: 402 }),
      async (baseUrl) => {
        const handler = createChatHandler(config(baseUrl, { userDailyLimit: 5 }));
        const msg = fakeMessage('lyra hello?', { userId: 'u3' });
        await handler.execute(msg.message, ctx);
        assertEquals(msg.sent.map((s) => s.content), ['BUSY']);
        assertEquals((await getUsage(kv, 'g1', 'u3')).user, 0, 'failed reply refunded');
      },
    );
  } finally {
    kv.close();
  }
});
