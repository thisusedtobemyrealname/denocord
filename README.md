# denocord

A zero-boilerplate Discord bot framework powered by Deno + discord.js v14.

## What is implemented

- File-based command routing from `src/commands`
- Automatic Discord command syncing with local-vs-remote diff detection
- Environment-aware sync target:
- Development + guild id -> guild sync
- Production or no guild id -> global sync
- Built-in Deno KV context injection for command and component handlers
- `ctx.db.user`, `ctx.db.guild`, and `ctx.db.global` scoped helpers
- No-boilerplate UI builders:
- `FastModal` for automatic ActionRow wrapping (1 input per row)
- `FastActionRow` for button/select menu row chunking
- `TextInput` wrapper for concise modal field creation
- Smart cooldown middleware using human-readable durations like `10s` and `1h`

## Project layout

```txt
src/
	commands/
		ping.ts
		sheet.ts
	components/
		create_sheet.ts
	framework/
		bot.ts
		command-loader.ts
		command-sync.ts
		component-loader.ts
		cooldown.ts
		db-context.ts
		index.ts
		types.ts
		ui/
			fast-action-row.ts
			fast-modal.ts
			text-input.ts
		utils/
			files.ts
			time.ts
	main.ts
```

## Requirements

- Deno 2+
- A Discord bot application token and client id

## Setup

1. Copy environment file and fill values:

```bash
cp .env.example .env
```

2. Start the bot:

```bash
deno task start
```

For hot reload during development:

```bash
deno task dev
```

## Docker

### Docker Compose (recommended)

1. Create and fill your environment file:

```bash
cp .env.example .env
```

2. Build and start:

```bash
docker compose up --build -d
```

3. View logs:

```bash
docker compose logs -f denocord
```

4. Stop:

```bash
docker compose down
```

The compose setup persists Deno KV data in a named volume mounted at `/app/data`.

### Docker Compose (development profile with hot reload)

Start development service:

```bash
docker compose --profile dev up --build -d denocord-dev
```

Follow logs:

```bash
docker compose --profile dev logs -f denocord-dev
```

Stop development service:

```bash
docker compose --profile dev down
```

The development profile bind-mounts `./src` and runs Deno watch mode for live reloads.

### One-call run script (Windows PowerShell)

Production mode (build + start + logs):

```powershell
./run.ps1
```

Development mode (build + start + logs with hot reload):

```powershell
./run.ps1 -Dev
```

### Docker CLI

Build image:

```bash
docker build -t denocord:latest .
```

Run container:

```bash
docker run -d \
	--name denocord \
	--env-file .env \
	-e NODE_ENV=production \
	-e DENO_KV_PATH=/app/data/denocord.kv \
	-e COMMANDS_DIR=/app/src/commands \
	-e COMPONENTS_DIR=/app/src/components \
	-v denocord_data:/app/data \
	denocord:latest
```

## Environment variables

- `DISCORD_TOKEN` (required)
- `DISCORD_CLIENT_ID` (required)
- `DISCORD_GUILD_ID` (optional, single guild id for guild sync)
- `DISCORD_GUILD_IDS` (optional, comma-separated guild ids for multi-guild sync)
- `SYNC_MODE` (`auto` | `guild` | `global`, default `auto`)
- `COMMANDS_DIR` (default `./src/commands`)
- `COMPONENTS_DIR` (default `./src/components`)
- `DENO_KV_PATH` (optional KV path)
- `NODE_ENV` (`development` or `production`)

Recommended pattern:

- Development: set `SYNC_MODE=auto` and provide one or more guild ids via `DISCORD_GUILD_IDS`.
- Production: set `SYNC_MODE=global` and remove guild ids.

## Command authoring

Each command file in `src/commands` must export a default object with:

- `name: string`
- `description: string`
- `options?: ApplicationCommandOptionData[]`
- `cooldown?: string` (example: `10s`, `1h`)
- `execute(interaction, ctx)`

Example:

```ts
import type { FrameworkCommand } from '../framework/types.ts';

const command: FrameworkCommand = {
	name: 'ping',
	description: 'Verify that the bot is alive.',
	cooldown: '5s',
	async execute(interaction, ctx) {
		await ctx.db.user.set('last_ping_at', new Date().toISOString());
		await interaction.reply('Pong!');
	},
};

export default command;
```

## Component authoring

Each component file in `src/components` must export:

- `customId: string | RegExp`
- `execute(interaction, ctx)`

This allows modal/button/select-menu handlers to receive the same `ctx` KV helpers.

## KV context helpers

- `ctx.db.user.set('level', 5)` -> key path `['users', interaction.user.id, 'level']`
- `ctx.db.guild.get('settings.prefix')` -> key path `['guilds', interaction.guildId, 'settings', 'prefix']`
- `ctx.db.global.get('maintenance')` -> key path `['global', 'maintenance']`

## Development checks

```bash
deno task check
deno task lint
deno task fmt
```

## Troubleshooting

### DiscordAPIError 20012: not authorized on this application

If startup fails during command sync with code 20012, check the following:

- `DISCORD_TOKEN` and `DISCORD_CLIENT_ID` must come from the same Discord application.
- `DISCORD_GUILD_ID` / `DISCORD_GUILD_IDS` must only include guilds where the bot has already been invited.
- If you changed `.env`, rebuild/restart container so it picks up updated values.

Quick reset for Docker dev profile:

```bash
docker compose --profile dev down
docker compose --profile dev up --build -d denocord-dev
docker compose --profile dev logs -f denocord-dev
```
