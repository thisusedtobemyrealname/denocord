import { TextInputBuilder, TextInputStyle } from 'npm:discord.js@14.26.2';

export type TextInputStyleName = 'Short' | 'Paragraph';

export class TextInput {
  private readonly builder: TextInputBuilder;

  constructor(
    customId: string,
    label: string,
    style: TextInputStyle | TextInputStyleName = 'Short',
  ) {
    this.builder = new TextInputBuilder()
      .setCustomId(customId)
      .setLabel(label)
      .setStyle(resolveStyle(style));
  }

  setPlaceholder(value: string): this {
    this.builder.setPlaceholder(value);
    return this;
  }

  setRequired(value: boolean): this {
    this.builder.setRequired(value);
    return this;
  }

  setMinLength(value: number): this {
    this.builder.setMinLength(value);
    return this;
  }

  setMaxLength(value: number): this {
    this.builder.setMaxLength(value);
    return this;
  }

  setValue(value: string): this {
    this.builder.setValue(value);
    return this;
  }

  toBuilder(): TextInputBuilder {
    return this.builder;
  }
}

function resolveStyle(style: TextInputStyle | TextInputStyleName): TextInputStyle {
  if (typeof style === 'number') {
    return style;
  }

  if (style === 'Paragraph') {
    return TextInputStyle.Paragraph;
  }

  return TextInputStyle.Short;
}
