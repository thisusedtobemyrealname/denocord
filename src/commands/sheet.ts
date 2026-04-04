import { FastModal, TextInput } from '../framework/index.ts';
import type { FrameworkCommand } from '../framework/types.ts';

interface CharacterSheet {
  name: string;
  className: string;
}

const sheetCommand: FrameworkCommand = {
  name: 'sheet',
  description: 'Manage your D&D character sheet.',
  cooldown: '10s',
  async execute(interaction, ctx) {
    const existingCharacter = await ctx.db.user.get<CharacterSheet>('character');

    if (!existingCharacter) {
      const modal = new FastModal('create_sheet', 'New Character').addInputs(
        new TextInput('name', 'Character Name', 'Short').setRequired(true).setMaxLength(50),
        new TextInput('class', 'Character Class', 'Short').setRequired(true).setMaxLength(50),
      );

      await interaction.showModal(modal.build());
      return;
    }

    await interaction.reply(
      `Your character is ${existingCharacter.name} the ${existingCharacter.className}.`,
    );
  },
};

export default sheetCommand;
