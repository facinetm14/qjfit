# ADR 0013 — Publication et déploiement par SSH

**Statut** — Acceptée.  
**Date** — 2026-07-11

## Contexte

Compose attend des images GHCR étiquetées par SHA. Le VPS minimal ne contient ni sources ni outils de compilation. Construire la cible de migration sur le serveur exigeait pourtant une copie du dépôt.

## Décision

Déclencher `.github/workflows/cd.yml` lors de la publication d’un tag `v*.*.*`. Le job `quality` relance lint, vérification des types et tests, y compris pour un tag créé hors PR. Après réussite, `build-and-push` publie `qjfit-back`, `qjfit-front` et `qjfit-migrate` (cibles `prod`, `prod`, `migrate`). Chaque image porte le SHA du commit et le tag de version. Utiliser `GITHUB_TOKEN` avec `packages: write`.

Le job `deploy` copie le fichier Compose par SCP, puis lance via SSH `docker compose pull`, `up -d --remove-orphans` avec `GITHUB_SHA`, et `docker image prune -f`. Le service de migration utilise `ghcr.io/facinetm14/qjfit-migrate:${GITHUB_SHA}`. Configurer `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY` et `VPS_DEPLOY_PATH` dans Actions.

## Conséquences

Préparer le répertoire de déploiement, le réseau et Traefik sur le VPS. La matrice des images doit suivre les services Compose. À cette date, redéployer une même version exige de republier son tag, et le fichier d’environnement est préparé manuellement. L’[ADR 0014](0014-configuration-du-vps-depuis-les-secrets-github.md) automatise ce dernier point.
