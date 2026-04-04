import {
  ActionRowBuilder,
  ButtonBuilder,
  ChannelSelectMenuBuilder,
  MentionableSelectMenuBuilder,
  RoleSelectMenuBuilder,
  StringSelectMenuBuilder,
  UserSelectMenuBuilder,
  type MessageActionRowComponentBuilder,
} from 'npm:discord.js@14.26.2';

type SelectMenuBuilder =
  | StringSelectMenuBuilder
  | RoleSelectMenuBuilder
  | UserSelectMenuBuilder
  | ChannelSelectMenuBuilder
  | MentionableSelectMenuBuilder;

export class FastActionRow {
  private readonly buttons: ButtonBuilder[] = [];
  private readonly selectMenus: SelectMenuBuilder[] = [];

  addButtons(...buttons: ButtonBuilder[]): this {
    this.buttons.push(...buttons);
    return this;
  }

  addSelectMenus(...selectMenus: SelectMenuBuilder[]): this {
    this.selectMenus.push(...selectMenus);
    return this;
  }

  build(): Array<ActionRowBuilder<MessageActionRowComponentBuilder>> {
    const rows: Array<ActionRowBuilder<MessageActionRowComponentBuilder>> = [];

    for (const menu of this.selectMenus) {
      rows.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(menu));
    }

    for (let index = 0; index < this.buttons.length; index += 5) {
      const chunk = this.buttons.slice(index, index + 5);
      rows.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...chunk));
    }

    if (rows.length > 5) {
      throw new Error('Discord messages can contain a maximum of 5 action rows.');
    }

    return rows;
  }
}
