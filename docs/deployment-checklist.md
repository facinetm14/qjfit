# Validate a QJFit deployment

Use an isolated staging host or Docker context and disposable volumes. Do not push a release tag to run this checklist: each `v*.*.*` tag runs the CD workflow against the configured VPS.

## Requirements

- Use frontend, backend, and migration images built from the same commit, with `GITHUB_SHA` set to that commit SHA.
- In staging, configure the external `proxy-network` and use an isolated Traefik/DNS setup if checking routing. Never use the production database or volumes for this check.
- Supply a private `.env` (mode `0600`) with an isolated `DATABASE_URL` using the `db` service, matching `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, and the correct `NODE_ENV`, `PORT` (3000 for the existing proxy labels) and `CORS_ORIGIN`. The real CD path also requires the GitHub Actions secrets `OPENROUTER_API_KEY`, `FRANCE_TRAVAIL_CLIENT_ID` and `FRANCE_TRAVAIL_CLIENT_SECRET`. Set these in GitHub or securely on staging; never print them in logs. The compose file sets the backend's `REDIS_URL` to `redis://redis:6379`.
- Redis has no Traefik route and its published host port binds only to loopback. Keep both that binding and the API's existing `proxy-network` attachment.

## Staging checklist

From the repository root with a staging `.env` and `GITHUB_SHA` set:

```bash
docker compose -f docker-compose.yml config --quiet
docker compose -f docker-compose.prod.yml config --quiet
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml ps --all
docker compose -f docker-compose.prod.yml logs --tail 100 migrate back
```

1. Check that `migrate`, which runs `prisma migrate deploy`, exited successfully before the backend started. Confirm the backend logs `API listening`.
2. From the backend container, ping Redis through the exact configured URL, without printing that URL:

   ```bash
   docker compose -f docker-compose.prod.yml exec -T back node --input-type=module -e '
     import Redis from "ioredis";
     const redis = new Redis(process.env.REDIS_URL, { lazyConnect: true, retryStrategy: () => null, connectTimeout: 3000 });
     try {
       await redis.connect();
       if ((await redis.ping()) !== "PONG") throw new Error("Redis ping failed");
       console.log("Redis PONG");
     } finally {
       redis.disconnect();
     }
   '
   ```

3. Use a fictional CV: verify upload preview, revise the visible text, submit, and poll the ticket until the expected result. If intentionally testing offline on fixtures, say that the real France Travail/OpenRouter connections were not verified.
4. Verify the staging frontend and its /api route through Traefik. Record the SHA, migration status, Redis result and observed match outcome; do not attach CVs or secrets to logs.

The old cron startup check in #7 no longer applies. [ADR 0021](adr/0021-cv-scoped-on-demand-job-fetching.md) replaced fixed-interval fetching with refresh triggered by a match request.
