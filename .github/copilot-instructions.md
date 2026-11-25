# Project Guidelines

## Build And Verify
- Use Deno tasks as the source of truth for local workflows:
  - `deno task dev` for hot reload
  - `deno task start` for single-run startup
  - `deno task check` and `deno task lint` before finishing code changes
  - `deno task fmt` when touching TypeScript files
- Use Docker Compose for containerized runs: `docker compose up --build -d`.
- On Windows, use `./run.ps1` (or `./run.ps1 -Dev`) for a guided Docker flow.
- If you run Deno directly, preserve runtime flags from `deno.json`, especially `--unstable-kv`.

## Architecture
- `src/main.ts` is the only app entrypoint. It loads `.env`, validates Discord credentials, resolves command/component directories, and starts `DenoCord`.
- `src/framework/bot.ts` owns lifecycle, login, command sync, cooldown handling, and interaction dispatch.
- `src/framework/command-loader.ts`, `src/framework/component-loader.ts` and `src/framework/listener-loader.ts` load files from disk and validate export shape.
- `src/framework/db-context.ts` creates scoped KV helpers (`ctx.db.user`, `ctx.db.guild`, `ctx.db.global`) for handlers.
- `src/commands/*.ts` are slash commands; `src/components/*.ts` are component/modal handlers; `src/listeners/*.ts` are message handlers.
- `src/ai/` holds the OpenRouter chat feature (config, client, KV-backed limits, context, persona) used by `src/listeners/ai-chat.ts`.

## Command And Component Contracts
- Every command file must default-export a `FrameworkCommand` object with `name`, `description`, and async `execute(interaction, ctx)`.
- Command `cooldown` values must be parseable duration strings like `10s`, `5m`, or `1h`.
- Every component file must default-export a `FrameworkComponent` with `customId` (`string | RegExp`) and async `execute(interaction, ctx)`.
- Every listener file must default-export a `FrameworkMessageHandler` with `name`, optional `enabled` (boolean), and async `execute(message, ctx)`.
- Reuse `InteractionContext` and framework types from `src/framework/types.ts` rather than redefining handler shapes.

## Project Conventions
- Keep file-based routing intact: add new slash commands in `src/commands`, interaction handlers in `src/components`, and message handlers in `src/listeners`.
- Follow existing import style:
  - `jsr:` specifiers for Deno standard modules
  - `npm:` specifiers for npm packages (for example `discord.js`)
  - explicit `.ts` extensions for local imports
- Preserve Deno-first APIs (`Deno.env`, `Deno.readTextFile`, `Deno.openKv`) over Node-only alternatives.

## Critical Pitfalls
- `DISCORD_TOKEN` and `DISCORD_CLIENT_ID` must come from the same Discord application.
- `SYNC_MODE=guild` requires at least one guild id via `DISCORD_GUILD_ID` or `DISCORD_GUILD_IDS`.
- Docker KV persistence depends on mounted volumes and `DENO_KV_PATH`; avoid removing compose volumes/settings without replacement.
- `run.ps1` fails fast when `.env` is missing or Docker daemon is down.
- An enabled listener requests the privileged `MessageContent` intent; login fails with "Used disallowed intents" until it is enabled in the Developer Portal.

## Read First
- `README.md`
- `src/main.ts`
- `src/framework/bot.ts`
- `src/framework/types.ts`
- `src/commands/ping.ts`
- `src/components/create_sheet.ts`

## Existing Docs
- See `README.md` for setup, environment variables, Docker usage, and troubleshooting.
- See `.env.example` for environment variable names and defaults.
- See `deno.json` for authoritative dev/check/lint/fmt tasks and formatting/lint configuration.