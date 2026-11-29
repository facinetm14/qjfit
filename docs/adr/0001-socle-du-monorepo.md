# ADR 0001 — Socle du monorepo

**Statut** — Acceptée.  
**Date** — 2026-05-23

## Contexte

Le dépôt démarre à vide. L’équipe veut détecter les erreurs de configuration dès le démarrage et reproduire les mêmes images en développement et en production.

## Décision

Créer les workspaces npm `apps/api`, `apps/web` et `apps/shared`. Activer TypeScript strict dans `tsconfig.base.json`, journaliser avec Pino et quitter avec le code 1 si une variable obligatoire est invalide. Épingler la version des images de base, publier les images de production avec `${GITHUB_SHA}` et exécuter les conteneurs applicatifs sous l’utilisateur `qjfit`.

## Conséquences

Les premiers développements métier disposent ainsi d’un environnement commun. Les [ADR 0007](0007-noms-des-applications-du-monorepo.md) et 0010 font ensuite évoluer les noms des applications et le gestionnaire de paquets.
