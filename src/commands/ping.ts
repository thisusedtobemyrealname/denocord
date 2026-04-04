import type { FrameworkCommand } from '../framework/types.ts';

const pingCommand: FrameworkCommand = {
  name: 'ping',
  description: 'Verify that the bot is alive.',
  cooldown: '5s',
  async execute(interaction, ctx) {
    await ctx.db.user.set('last_ping_at', new Date().toISOString());
    await interaction.reply('Pong!');
  },
};

export default pingCommand;
