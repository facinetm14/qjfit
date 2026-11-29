# ADR 0010 — Yarn Classic pour tous les workspaces

**Statut** — Acceptée.  
**Date** — 2026-07-11

## Contexte

Le téléchargement du moteur Prisma échouait parfois après environ 500 secondes (`ECONNRESET`). Lors du changement de gestionnaire, Yarn a également installé Vite 8.1.4 pour satisfaire Vitest 4, alors que Vite 6.4.3 convenait déjà. Cette seconde version exigeait un Node plus récent que `node:20.15.0-alpine`.

## Décision

Épingler `yarn@1.22.22` via `packageManager` et Corepack en local, dans Docker et en CI. Conserver un seul verrou, `yarn.lock`. Remplacer `overrides` par `resolutions` et imposer `vite: ^6.0.0`. Dans les images, lancer `corepack enable`, puis `yarn install --frozen-lockfile --ignore-scripts` et isoler `yarn workspace @qjfit/back prisma:generate` dans une étape réessayable. Exclure `node_modules`, `dist`, `.git`, `.env` et `*.tsbuildinfo` via `.dockerignore`. En CI, activer le cache Yarn et installer les dépendances avant le lint.

## Conséquences

Les contrôles de types, les tests, la compilation et la construction des deux images ont été vérifiés lors de la migration. Les pannes réseau restent possibles, mais l’étape Prisma peut être diagnostiquée séparément.
