FROM denoland/deno:2.2.7

WORKDIR /app

COPY deno.json ./
COPY src ./src

RUN deno cache src/main.ts

RUN mkdir -p /app/data

ENV NODE_ENV=production
ENV DENO_KV_PATH=/app/data/denocord.kv
ENV COMMANDS_DIR=/app/src/commands
ENV COMPONENTS_DIR=/app/src/components
ENV LISTENERS_DIR=/app/src/listeners

VOLUME ["/app/data"]

CMD ["run", "--unstable-kv", "--allow-env", "--allow-net", "--allow-read", "--allow-write", "src/main.ts"]
