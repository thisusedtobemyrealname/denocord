import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@^1.0.10';

import { buildTriggerRegex, splitReply } from './chat-handler.ts';
import type { AiConfig } from './config.ts';
import { stripSelfLabel } from './context.ts';
import { getUsage, refundReply, reserveReply, shouldNotifyLimit } from './limits.ts';
import { chatCompletion, ChatError } from './openrouter.ts';

function testConfig(overrides: Partial<AiConfig> = {}): AiConfig {
  return {
    apiKey: 'test-key',
    baseUrl: 'http://127.0.0.1:1',
    models: ['openrouter/free'],
    botName: 'Lyra',
    triggerWords: ['lyra'],
    channelIds: [],
    personaFile: './nope.md',
    historyLimit: 20,
    maxTokens: 100,
    timeoutMs: 2_000,
    userCooldownMs: 0,
    userDailyLimit: 3,
    serverDailyLimit: 5,
    limitMessage: 'limit',
    busyMessage: 'busy',
    ...overrides,
  };
}

Deno.test('trigger words match whole words only, case-insensitively', () => {
  const re = buildTriggerRegex(['lyra', 'librarian'])!;
  for (const yes of ['lyra hi', 'hey Lyra!', 'LYRA, help', 'ask the librarian', '(lyra)']) {
    assert(re.test(yes), `should match: ${yes}`);
  }
  for (const no of ['lyrical', 'kalyra', 'librarians2', 'nothing here']) {
    assert(!re.test(no), `should not match: ${no}`);
  }
  assertEquals(buildTriggerRegex([]), null);
});

Deno.test('splitReply keeps short replies whole and splits long ones on boundaries', () => {
  assertEquals(splitReply('hello'), ['hello']);
  const poem = Array.from({ length: 80 }, (_, i) => `line ${i} of a fairly long poem here`).join(
    '\n',
  );
  const parts = splitReply(poem);
  assertEquals(parts.length, 2);
  assert(parts.every((p) => p.length <= 1_900), 'parts within limit');
  assert(!parts[0].endsWith(' ') && parts[1].startsWith('line'), 'split on a line boundary');
  const huge = 'x'.repeat(10_000);
  const capped = splitReply(huge);
  assertEquals(capped.length, 2);
  assert(capped[1].endsWith('…'), 'overflow truncated with ellipsis');
});

Deno.test('stripSelfLabel removes a leading bot-name label', () => {
  const config = testConfig();
  assertEquals(stripSelfLabel(config, 'Lyra: Hello there'), 'Hello there');
  assertEquals(stripSelfLabel(config, '**Lyra**: Hello'), 'Hello');
  assertEquals(stripSelfLabel(config, 'Lyrical: no change'), 'Lyrical: no change');
});

Deno.test('limits: daily caps, cooldown, refund and one-time notice', async () => {
  const kv = await Deno.openKv(':memory:');
  try {
    const config = testConfig({ userDailyLimit: 2, serverDailyLimit: 3 });
    const r1 = await reserveReply(kv, config, 'g1', 'alice');
    const r2 = await reserveReply(kv, config, 'g1', 'alice');
    const r3 = await reserveReply(kv, config, 'g1', 'alice');
    assert(r1.ok && r2.ok, 'first two allowed');
    assertEquals(r3, { ok: false, reason: 'user_limit' });

    assert((await reserveReply(kv, config, 'g1', 'bob')).ok, 'bob gets the 3rd server slot');
    assertEquals(await reserveReply(kv, config, 'g1', 'carol'), {
      ok: false,
      reason: 'server_limit',
    });
    assert((await reserveReply(kv, config, 'g2', 'carol')).ok, 'other guilds have their own pool');

    assertEquals(await getUsage(kv, 'g1', 'alice'), { user: 2, server: 3 });
    if (r1.ok) await refundReply(kv, r1.day, 'g1', 'alice');
    assertEquals(await getUsage(kv, 'g1', 'alice'), { user: 1, server: 2 });

    assert(await shouldNotifyLimit(kv, 'g1', 'alice'), 'first notice');
    assert(!(await shouldNotifyLimit(kv, 'g1', 'alice')), 'only once per day');

    const cooled = testConfig({ userCooldownMs: 60_000, userDailyLimit: 0, serverDailyLimit: 0 });
    assert((await reserveReply(kv, cooled, 'g3', 'dave')).ok, 'first allowed');
    assertEquals(await reserveReply(kv, cooled, 'g3', 'dave'), { ok: false, reason: 'cooldown' });

    // Concurrent reservations must not exceed the cap.
    const capped = testConfig({ userDailyLimit: 5, serverDailyLimit: 0 });
    const results = await Promise.all(
      Array.from({ length: 12 }, () => reserveReply(kv, capped, 'g4', 'eve')),
    );
    assertEquals(results.filter((r) => r.ok).length, 5);
  } finally {
    kv.close();
  }
});

// ---- OpenRouter client against a local mock server ----

type Step = (body: Record<string, unknown>) => Response | Promise<Response>;

async function withMock(
  steps: Step[],
  run: (baseUrl: string, seen: Record<string, unknown>[]) => Promise<void>,
) {
  const seen: Record<string, unknown>[] = [];
  let call = 0;
  const server = Deno.serve({ port: 0, hostname: '127.0.0.1', onListen: () => {} }, async (req) => {
    const body = await req.json();
    seen.push({ ...body, _auth: req.headers.get('authorization') });
    const step = steps[Math.min(call++, steps.length - 1)];
    return step(body);
  });
  try {
    await run(`http://127.0.0.1:${server.addr.port}`, seen);
  } finally {
    await server.shutdown();
  }
}

const ok = (content: string, model = 'some/model:free') => () =>
  Response.json({ model, choices: [{ message: { content } }] });
const status = (code: number, message = 'nope') => () =>
  Response.json({ error: { code, message } }, { status: code });

Deno.test('openrouter: success, auth header, model vs models field', async () => {
  await withMock([ok('Hello!')], async (baseUrl, seen) => {
    const result = await chatCompletion(testConfig({ baseUrl }), [{ role: 'user', content: 'hi' }]);
    assertEquals(result, { content: 'Hello!', model: 'some/model:free', attempts: 1 });
    assertEquals(seen[0]._auth, 'Bearer test-key');
    assertEquals(seen[0].model, 'openrouter/free');
  });
  await withMock([ok('Hi')], async (baseUrl, seen) => {
    await chatCompletion(testConfig({ baseUrl, models: ['a/b:free', 'openrouter/free'] }), [
      { role: 'user', content: 'hi' },
    ]);
    assertEquals(seen[0].models, ['a/b:free', 'openrouter/free']);
    assertEquals(seen[0].model, undefined);
  });
});

Deno.test('openrouter: retries once on 429 and on empty replies', async () => {
  await withMock([status(429), ok('second try')], async (baseUrl, seen) => {
    const result = await chatCompletion(testConfig({ baseUrl }), [{ role: 'user', content: 'hi' }]);
    assertEquals(result.content, 'second try');
    assertEquals(result.attempts, 2);
    assertEquals(seen.length, 2);
  });
  await withMock([ok('   '), ok('<think>hmm</think> Real answer')], async (baseUrl) => {
    const result = await chatCompletion(testConfig({ baseUrl }), [{ role: 'user', content: 'hi' }]);
    assertEquals(result.content, 'Real answer');
  });
});

Deno.test('openrouter: error inside a 200 response, and non-retryable errors', async () => {
  await withMock(
    [() => Response.json({ error: { code: 502, message: 'provider down' } }), ok('recovered')],
    async (baseUrl) => {
      const result = await chatCompletion(testConfig({ baseUrl }), [{
        role: 'user',
        content: 'x',
      }]);
      assertEquals(result.content, 'recovered');
    },
  );
  await withMock([status(402, 'no credits')], async (baseUrl, seen) => {
    const error = await assertRejects(
      () => chatCompletion(testConfig({ baseUrl }), [{ role: 'user', content: 'x' }]),
      ChatError,
    );
    assertEquals(error.status, 402);
    assertEquals(seen.length, 1, 'no retry on 402');
  });
});

Deno.test('openrouter: times out and retries', async () => {
  await withMock(
    [() => new Promise<Response>((r) => setTimeout(() => r(ok('late')()), 600)), ok('fast')],
    async (baseUrl) => {
      const result = await chatCompletion(testConfig({ baseUrl, timeoutMs: 200 }), [
        { role: 'user', content: 'x' },
      ]);
      assertEquals(result.content, 'fast');
      assertEquals(result.attempts, 2);
    },
  );
});
