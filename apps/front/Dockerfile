# syntax=docker/dockerfile:1
FROM node:20.18.1-alpine AS base
WORKDIR /app
RUN corepack enable && chown node:node /app
USER node
ENV YARN_CACHE_FOLDER=/home/node/.yarn-cache

# ---------------------------------------------------------------------------
# deps: full install (incl. devDependencies). The cache mount persists Yarn's
# package cache across builds and serializes writes with the API build.
# ---------------------------------------------------------------------------
FROM base AS deps
COPY --chown=node:node package.json yarn.lock ./
COPY --chown=node:node apps/front/package.json apps/front/package.json
RUN --mount=type=cache,id=qjfit-yarn-v1,target=/home/node/.yarn-cache,sharing=locked,uid=1000,gid=1000 \
    yarn install --frozen-lockfile --ignore-scripts

# ---------------------------------------------------------------------------
# dev: Vite dev server with HMR. Used by docker-compose.yml (target: dev).
# ---------------------------------------------------------------------------
FROM deps AS dev
COPY --chown=node:node tsconfig.base.json ./
COPY --chown=node:node apps/front apps/front
# Keep Vite's dependency optimizer and config loader off the source bind.
ENV QJFIT_VITE_CACHE_DIR=/app/node_modules/.vite
EXPOSE 5173
CMD ["yarn", "workspace", "@qjfit/front", "dev", "--host", "0.0.0.0", "--port", "5173", "--configLoader", "runner"]

# ---------------------------------------------------------------------------
# build: production static bundle.
# ---------------------------------------------------------------------------
FROM deps AS build
COPY --chown=node:node tsconfig.base.json ./
COPY --chown=node:node apps ./apps
RUN yarn workspace @qjfit/front build

# ---------------------------------------------------------------------------
# prod: static assets served by nginx. `vite preview` is explicitly
# documented by Vite as not designed for production use, so the runtime
# stage has no Node.js at all — just the built assets behind nginx. Uses
# the unprivileged image variant (listens on 8080) to satisfy the
# non-root-container requirement without extra config.
# ---------------------------------------------------------------------------
FROM nginxinc/nginx-unprivileged:1.27-alpine AS prod
COPY --from=build /app/apps/front/dist /usr/share/nginx/html
EXPOSE 8080
