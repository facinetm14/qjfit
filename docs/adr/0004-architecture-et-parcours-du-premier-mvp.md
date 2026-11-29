# ADR 0004 — Architecture et parcours du premier MVP

**Statut** — Remplacée par l’[ADR 0016](0016-migration-du-schema-des-routes-et-des-tickets-redis.md) pour les routes et la notation.  
**Date** — 2026-05-25

## Contexte

Le premier cahier des charges suppose un profil persistant et un score partagé par offre. Il faut fixer les routes et préciser comment gérer les pannes pendant la collecte et l’évaluation.

## Décision

Organiser le serveur en domaine, services applicatifs, ports et adaptateurs. Retenir PostgreSQL pour la v1. Le contrat initial comprend `GET /api/profile`, `PUT /api/profile`, `POST /api/fetch` (202 immédiat), `GET /api/jobs`, `GET /api/runs` et `POST /api/jobs/:id/rescore`. Collecter en arrière-plan et consigner les erreurs de chaque source dans `fetch_logs`. Évaluer par défaut les seules offres sans score, avec cinq appels simultanés au plus. Une nouvelle évaluation exige une demande explicite. Valider le JSON du modèle, marquer `score_failed` en cas de réponse invalide, journaliser puis continuer.

## Conséquences

Ces contrats permettent de découper le travail. Les [ADR 0015](0015-mise-en-correspondance-anonyme-et-sans-etat.md) et 0016 remplacent les règles liées aux comptes et aux scores persistants. L’architecture hexagonale et PostgreSQL restent en vigueur.
