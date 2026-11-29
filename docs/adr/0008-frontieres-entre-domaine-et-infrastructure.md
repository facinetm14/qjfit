# ADR 0008 — Frontières entre domaine et infrastructure

**Statut** — Acceptée.  
**Date** — 2026-07-11

## Contexte

L’audit de `apps/back` relève des dépendances à Pino et Zod dans les couches internes, une entité Prisma exposée au domaine et deux définitions de `ContractType`. La documentation mentionne aussi le paquet vide `apps/shared` et un ancien déploiement Railway déjà retirés.

## Décision

Introduire `LoggerPort` pour les cas d’usage et construire les instances Pino dans les adaptateurs ou au point de composition. Déplacer le schéma Zod dans `score-result.schema.ts` à la frontière du fournisseur. À cette date, `ScoringProviderPort.score` renvoie un `ScoreResult` validé. Convertir explicitement le modèle Prisma avec la fonction pure et testée `toDomainJob` de `job.mapper.ts`. Mutualiser `ContractType` dans `domain/shared/contract-type.ts` et le réexporter depuis les entités offre et profil. Corriger l’arborescence dans `AGENTS.md`.

## Conséquences

Changer de bibliothèque de journalisation ou ajouter une colonne Prisma ne modifie plus implicitement le domaine. La restauration du déploiement attend la décision sur sa cible. L’[ADR 0019](0019-notation-des-offres-par-lots.md) précise ensuite la validation des réponses par lots.
