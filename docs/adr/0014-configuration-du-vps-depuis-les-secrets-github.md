# ADR 0014 — Configuration du VPS depuis les secrets GitHub

**Statut** — Acceptée.  
**Date** — 2026-07-11

## Contexte

Une configuration saisie uniquement sur le VPS est difficile à reconstruire. De plus, le modèle d’environnement omettait les trois variables nécessaires à l’initialisation de PostgreSQL en production.

## Décision

Documenter `POSTGRES_USER`, `POSTGRES_PASSWORD` et `POSTGRES_DB` dans `.env.example` et les garder cohérents avec `DATABASE_URL`. À chaque déploiement, reconstruire `.env` à partir des secrets GitHub Actions, y compris `NODE_ENV`, `PORT`, `CORS_ORIGIN` et `VITE_API_URL`. Pour un seul VPS, ce choix évite l’exploitation d’un gestionnaire de secrets dédié.

Transmettre les valeurs par l’environnement de la session SSH (`envs` de `appleboy/ssh-action`). Écrire le fichier par heredoc sous `umask 077`, puis appliquer `chmod 600`. Les noms intermédiaires `APP_NODE_ENV` et `APP_PORT` évitent les collisions avec l’environnement de l’outil.

## Conséquences

Les modifications manuelles sur le VPS sont écrasées au déploiement suivant. Chaque nouvelle variable exige une mise à jour du modèle, des secrets GitHub et du workflow. Le choix initial suppose un seul mainteneur. Réévaluer les droits sur les secrets avant d’ouvrir les accès à d’autres contributeurs.
