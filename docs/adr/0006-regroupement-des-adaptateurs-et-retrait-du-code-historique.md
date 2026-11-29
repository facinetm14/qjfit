# ADR 0006 — Regroupement des adaptateurs et retrait du code historique

**Statut** — Acceptée.  
**Date** — 2026-05-26

## Contexte

Les routes REST et les adaptateurs occupent encore des répertoires distincts. L’ancien `src/core` duplique la logique applicative. Des fichiers JavaScript et des déclarations générées figurent parmi les sources TypeScript du client.

## Décision

Déplacer les entrées REST dans `src/infrastructure/adapters/input/rest` et nommer les contrôleurs `*.controller.ts`. Regrouper les sorties dans `src/infrastructure/adapters/output` et le client de base de données dans `src/infrastructure/db`. Supprimer `src/core` devenu inutilisé et retirer de `apps/web/src` les fichiers générés, en conservant les déclarations écrites à la main.

## Conséquences

Le rôle de chaque adaptateur se lit dans son emplacement. Les tests de l’API et la vérification des types passent après le déplacement.
