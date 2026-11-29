# ADR 0007 — Noms des applications du monorepo

**Statut** — Acceptée.  
**Date** — 2026-07-11

## Contexte

Les noms des applications doivent rester utilisables si les transports changent, par exemple avec GraphQL ou un rendu côté serveur.

## Décision

Renommer `apps/api` en `apps/back` et `apps/web` en `apps/front`, avec les paquets `@qjfit/back` et `@qjfit/front`. Adapter les workspaces et scripts de `package.json`, les deux Dockerfiles, les contextes Compose et `AGENTS.md`. Conserver les identifiants de services Compose `api` et `web` ainsi que les routes Caddy.

## Conséquences

Mettre à jour les chemins dans les scripts locaux, fichiers d’environnement et caches de CI qui utilisent les anciens répertoires.
