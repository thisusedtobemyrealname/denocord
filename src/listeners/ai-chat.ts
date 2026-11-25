import { createChatHandler } from '../ai/chat-handler.ts';
import { loadAiConfig } from '../ai/config.ts';
import type { FrameworkMessageHandler } from '../framework/types.ts';

// Listener files load during start(), after main.ts has read .env.
const config = loadAiConfig();

if (config) {
  console.log(
    `[ai] chat enabled as "${config.botName}" with ${config.models.join(' -> ')} ` +
      `(triggers: mention, reply, ${config.triggerWords.join('/') || 'none'})`,
  );
} else {
  console.log('[ai] OPENROUTER_API_KEY not set; AI chat disabled.');
}

const aiChatListener: FrameworkMessageHandler = config
  ? createChatHandler(config)
  : { name: 'ai-chat', enabled: false, execute: () => Promise.resolve() };

export default aiChatListener;
