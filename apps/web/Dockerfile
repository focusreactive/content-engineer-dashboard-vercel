# content-engineer without Vercel: one container with the server, the Python core and a weekly timer.
# Data lives in the volume /data. See "Run it with Docker" in README.md.
#   docker compose up -d --build

# --- build: the same server as on Vercel, built for a plain Node process
FROM node:24-bookworm-slim AS build
WORKDIR /src
COPY . .
RUN if [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi
RUN NITRO_PRESET=node-server npm run build

# --- run
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends bash ca-certificates curl \
  && rm -rf /var/lib/apt/lists/* && mkdir /data && chown node:node /data
USER node
# uv, pinned as in the package (UV_VERSION in @focusreactive/content-engineer-dashboard-core), where the core looks for it
ARG UV_VERSION=0.13.10
RUN curl -LsSf https://astral.sh/uv/${UV_VERSION}/install.sh | UV_NO_MODIFY_PATH=1 sh -s -- -q
WORKDIR /app
COPY --from=build --chown=node:node /src/.output ./.output
# install the Python core once now, so each run finds Python and its packages in uv's cache (seconds, no download)
RUN mkdir /tmp/core && tar -xzf .output/server/node_modules/@focusreactive/content-engineer-dashboard-core/python/core.tar.gz -C /tmp/core \
  && cd /tmp/core && ~/.local/bin/uv sync --quiet --frozen --no-dev && rm -rf /tmp/core
WORKDIR /app/.output/server
ENV NODE_ENV=production CE_HOST=node CE_DATA_DIR=/data PORT=3000
EXPOSE 3000
VOLUME /data
HEALTHCHECK --interval=1m --timeout=5s CMD curl -fsS http://localhost:3000/api/health > /dev/null || exit 1
CMD ["node", "index.mjs"]
