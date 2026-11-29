# ADR 0005 — Câblage des cas d’usage de l’API

**Statut** — Acceptée.  
**Date** — 2026-05-25

## Contexte

Deux implémentations coexistent. Les routes et `bootstrap.ts` utilisent encore `src/core/*`, alors que les nouvelles couches se trouvent dans `src/domain`, `src/application` et `src/infra`.

## Décision

Relier `src/bootstrap.ts`, `src/app.ts` et les routes REST aux cas d’usage de `src/application/usecases`. Les adaptateurs dépendent uniquement de `src/application/ports/output` et du domaine. Compléter les ports manquants pour rendre la couche applicative autonome.

## Conséquences

La direction des dépendances devient explicite. La migration progressive maintient les tests au vert. Le déplacement des contrôleurs, le renommage de `infra` et la suppression de `core` sont traités par l’[ADR 0006](0006-regroupement-des-adaptateurs-et-retrait-du-code-historique.md).
