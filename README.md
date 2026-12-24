# QJFit

QJFit collects job postings and ranks them against a candidate’s CV. The backend narrows the candidate set before asking a scoring provider to explain individual matches.

## Follow one offer

The [scoring tests](apps/back/src/scoring/application/usecases/score-match-candidates.usecase.spec.ts) use a fictional Backend Engineer opening at Acme in Paris. Its description mentions TypeScript, which also appears in the candidate’s skills. The fixture gives the offer a score of 80 and records TypeScript as a match reason. That value comes from a test double. A live provider can return a different assessment.

Start with the [scoring use case](apps/back/src/scoring/application/usecases/score-match-candidates.usecase.ts) to see how job and CV inputs reach the provider, then inspect the tests to see which behavior the application controls.

## Tech Stack

- Backend: Node.js 20, TypeScript, Express, Prisma, Pino
- Frontend: Vue 3 + Vite + TypeScript
- Data: PostgreSQL 16
- Reverse proxy: Caddy (local), Traefik (production)
- Infra: Docker Compose

## Repository Structure

```txt
apps/
  back/      # Backend API
  front/     # Frontend app
ops/
  Caddyfile  # Reverse proxy config
```

## Prerequisites

- Node.js >= 20
- Yarn (run `corepack enable` once; Corepack then provisions the pinned Yarn version from `package.json`)
- Docker + Docker Compose

## Environment Setup

1. Create your local env file from the example:

```bash
cp .env.example .env
```

2. Set `OPENROUTER_API_KEY` in `.env` before starting the API. Set
   `WTTJ_RSS_ENABLED=true` and `WTTJ_RSS_FEED_URL` only after verifying an HTTPS feed you are authorised to reuse. Without a feed,
   live collection is unavailable; the fictional example remains available.
   The example file points Compose to its PostgreSQL and Redis services.

## Local Domain (`https://qjfit:8443`)

Map the domain to localhost once:

```bash
echo "127.0.0.1 qjfit" | sudo tee -a /etc/hosts
```

Caddy listens on host ports 8080/8443 (not 80/443) so it doesn't collide
with anything else already bound to the standard ports on your machine.

## Run with Docker

```bash
docker compose up --build -d --wait
docker compose run --rm --no-deps api yarn workspace @qjfit/back prisma:migrate:deploy
```

`--wait` uses the API's `/health` endpoint to check startup. Use
`docker compose logs api` to inspect failures. After changing `.env`, use
`docker compose up -d --wait` to apply the new configuration.

An empty `VITE_API_URL` uses `http://api:3000` in Compose and
`http://localhost:3000` when Vite runs on the host.

CI builds both development images together. The builds lock their shared Yarn
cache while installing dependencies. If a build reports `ENOSPC`, inspect cache
usage with `docker buildx du --verbose --filter type=exec.cachemount`.

Services:

- App via Caddy: `https://qjfit:8443` (self-signed cert, `tls internal`)
- API (direct): `http://localhost:3000`
- Web (direct): `http://localhost:5173`
- Postgres: `localhost:5432`

## Run in Workspace Mode

Point `DATABASE_URL` and `REDIS_URL` in `.env` to the published PostgreSQL and
Redis ports on localhost when the backend runs on the host.

Install dependencies:

```bash
corepack enable
yarn install
```

Run backend and frontend in separate terminals:

```bash
yarn dev:back
yarn dev:front
```
