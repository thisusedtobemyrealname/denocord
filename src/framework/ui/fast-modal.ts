import { ActionRowBuilder, ModalBuilder, TextInputBuilder } from 'npm:discord.js@14.26.2';

import { TextInput } from './text-input.ts';

type ModalInput = TextInput | TextInputBuilder;

export class FastModal {
  private readonly customId: string;
  private readonly title: string;
  private readonly inputs: TextInputBuilder[] = [];

  constructor(customId: string, title: string) {
    this.customId = customId;
    this.title = title;
  }

  addInputs(...inputs: ModalInput[]): this {
    this.inputs.push(...inputs.map(resolveInput));
    return this;
  }

  build(): ModalBuilder {
    if (this.inputs.length === 0) {
      throw new Error('FastModal requires at least one input.');
    }

    if (this.inputs.length > 5) {
      throw new Error('Discord modals support a maximum of 5 text inputs.');
    }

    const modal = new ModalBuilder().setCustomId(this.customId).setTitle(this.title);

    const rows = this.inputs.map((input) =>
      new ActionRowBuilder<TextInputBuilder>().addComponents(input)
    );

    modal.addComponents(...rows);
    return modal;
  }
}

function resolveInput(input: ModalInput): TextInputBuilder {
  if (input instanceof TextInputBuilder) {
    return input;
  }

  return input.toBuilder();
}
