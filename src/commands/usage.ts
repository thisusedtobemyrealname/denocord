import { loadAiConfig } from '../ai/config.ts';
import { getUsage, msUntilReset } from '../ai/limits.ts';
import type { FrameworkCommand } from '../framework/types.ts';
import { formatDuration } from '../framework/utils/time.ts';

const usageCommand: FrameworkCommand = {
  name: 'usage',
  description: 'See how many AI chat replies you have left today.',
  cooldown: '5s',
  dmPermission: false,
  async execute(interaction, ctx) {
    const config = loadAiConfig();
    if (!config || !interaction.guildId) {
      await interaction.reply({ content: 'AI chat is not enabled here.', ephemeral: true });
      return;
    }

    const usage = await getUsage(ctx.kv, interaction.guildId, interaction.user.id);
    const fmt = (
      used: number,
      limit: number,
    ) => (limit ? `${used}/${limit}` : `${used} (no limit)`);

    await interaction.reply({
      ephemeral: true,
      content: [
        `**Your replies today:** ${fmt(usage.user, config.userDailyLimit)}`,
        `**Server today:** ${fmt(usage.server, config.serverDailyLimit)}`,
        `Resets in ${formatDuration(msUntilReset())} (00:00 UTC).`,
      ].join('\n'),
    });
  },
};

export default usageCommand;
