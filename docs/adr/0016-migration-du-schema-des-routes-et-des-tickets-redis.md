# ADR 0016 — Migration du schéma, des routes et des tickets Redis

**Statut** — Acceptée. Le §3 est remplacé par l’[ADR 0021](0021-collecte-a-la-demande-selon-le-cv.md).  
**Date** — 2026-07-21

## Contexte

Après l’[ADR 0015](0015-mise-en-correspondance-anonyme-et-sans-etat.md), le code expose encore les routes du profil et de collecte et conserve un cycle d’évaluation par offre. Le produit a besoin d’un quota anonyme et d’un moyen temporaire de consulter les résultats.

## Décision

### 1. Schéma

Supprimer les modèles et tables `Profile` et `Score`, le champ `Job.status` et l’énumération `JobStatus` (`new`, `scored`, `score_failed`). Une erreur de notation est journalisée pour la demande concernée. Les données durables restent `Job`, `FetchRun` et `FetchLog`.

### 2. Contrat HTTP

`POST /api/match` valide le PDF ou le DOCX (5 Mo maximum) et renvoie 202 avec un ticket opaque de courte durée. `GET /api/match/:id` consulte l’état et les résultats sans consommer de quota. Conserver au périmètre les consultations globales des offres et des collectes. Supprimer `GET/PUT /api/profile`, `POST /api/jobs/:id/rescore` et `POST /api/fetch`, ainsi que leurs cas d’usage et dépôts obsolètes.

### 3. Collecte périodique (disposition remplacée par l’[ADR 0021](0021-collecte-a-la-demande-selon-le-cv.md))

La décision d’origine démarrait `node-cron` depuis `bootstrap.ts` dans le processus serveur. Il appelait directement `CreateFetchRunUseCase` et `ExecuteFetchRunLifecycleUseCase`. Les erreurs restaient isolées et tracées par source. L’exploitation conserve une commande manuelle, `yarn run-jobs`, qui appelle `FetchRunScheduler.triggerRun()` sans exposer de route supplémentaire.

### 4. Quotas et tickets

Introduire `ioredis` derrière `RateLimiterPort` et `MatchTicketStorePort`. Le premier compte deux dépôts par IP et par jour avec expiration à minuit UTC, à partir de l’adresse vue par le proxy de confiance. Le second conserve pendant dix minutes l’identifiant, l’état et les résultats. Les deux configurations Compose disposent d’un service Redis. Après validation par multer et `validateCvUpload`, extraire le texte en mémoire avec `pdf-parse` ou `mammoth`, puis construire `CvContext` par règles déterministes. Exécuter le traitement en arrière-plan dans le processus Node avec `queueMicrotask`. Une file durable telle que BullMQ obligerait à sérialiser des données du CV.

## Conséquences

Un redémarrage peut interrompre une demande en cours. Le ticket terminé expose `{ results: ScoredJob[] }` après filtrage, sélection par date, évaluation et classement. Les [ADR 0017](0017-simulation-initiale-de-la-notation.md) puis 0020 retracent le passage du simulateur au fournisseur réel. La migration du schéma et des routes a été réalisée. Les consultations globales `GET /api/jobs` et `GET /api/runs` restent à livrer.
