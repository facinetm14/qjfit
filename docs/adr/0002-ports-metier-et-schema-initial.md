# ADR 0002 — Ports métier et schéma initial

**Statut** — Remplacée par l’[ADR 0016](0016-migration-du-schema-des-routes-et-des-tickets-redis.md) pour le schéma.  
**Date** — 2026-05-23

## Contexte

Le premier MVP prévoit la gestion d’un profil, la collecte des offres, leur évaluation et le suivi des collectes. Ces opérations doivent rester testables indépendamment du stockage.

## Décision

Introduire les entités et les ports de sortie du profil, des offres, de l’évaluation et des collectes. Les cas d’usage délèguent le stockage aux ports. L’adaptateur Prisma utilise PostgreSQL. La première migration crée `profile`, `jobs`, `scores`, `fetch_runs` et `fetch_logs`, avec des index pour le dédoublonnage, l’évaluation et la consultation.

## Conséquences

Les tests peuvent utiliser des dépôts en mémoire. Le stockage peut évoluer sans modifier les cas d’usage. L’[ADR 0016](0016-migration-du-schema-des-routes-et-des-tickets-redis.md) supprime ensuite les tables de profils et de scores.
