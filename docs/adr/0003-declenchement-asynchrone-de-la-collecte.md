# ADR 0003 — Déclenchement asynchrone de la collecte

**Statut** — Remplacée par l’[ADR 0016](0016-migration-du-schema-des-routes-et-des-tickets-redis.md).  
**Date** — 2026-05-24

## Contexte

Le premier contrat doit accuser réception d’une demande de collecte immédiatement et permettre de retrouver la trace de chaque exécution.

## Décision

Exposer `POST /api/fetch` sous `/api` via `createFetchRouter`. Injecter `CreateFetchRunService` au point de composition. La réponse `202 Accepted` contient l’exécution créée, en attente.

## Conséquences

La création passe par un seul service et son port de stockage. Le traitement en arrière-plan et l’isolation des erreurs par source peuvent ensuite évoluer indépendamment du contrat HTTP.
