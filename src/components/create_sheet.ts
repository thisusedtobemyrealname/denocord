import type { FrameworkComponent } from '../framework/types.ts';

const createSheetComponent: FrameworkComponent = {
  customId: 'create_sheet',
  async execute(interaction, ctx) {
    if (!interaction.isModalSubmit()) {
      return;
    }

    const name = interaction.fields.getTextInputValue('name').trim();
    const className = interaction.fields.getTextInputValue('class').trim();

    await ctx.db.user.set('character', {
      name,
      className,
      updatedAt: new Date().toISOString(),
    });

    await interaction.reply({
      content: `Character saved. Welcome, ${name} the ${className}.`,
      ephemeral: true,
    });
  },
};

export default createSheetComponent;
