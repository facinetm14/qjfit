# ADR 0009 — Traefik et PostgreSQL en production

**Statut** — Acceptée.  
**Date** — 2026-07-11

## Contexte

Le VPS dispose déjà d’une instance Traefik commune à plusieurs projets et héberge une base par projet. L’ancienne configuration lançait Caddy, supposait une base externe et utilisait des noms d’images GHCR contenant des majuscules.

## Décision

Dans `docker-compose.prod.yml`, joindre `back` et `front` au réseau externe `proxy-network`. Router le préfixe `/api` de `qjfit.facinetkouyate.dev` vers le serveur, le reste vers le client. Traefik termine TLS avec le résolveur `letsencrypt`. Utiliser les images `qjfit-back` et `qjfit-front`. Ajouter `postgres:16.3-alpine` et limiter son écoute sur l’hôte à `127.0.0.1:5432`. Redis attend son premier consommateur. En local, conserver Caddy et `tls internal`.

## Conséquences

Provisionner Traefik et le réseau sur le VPS avant le démarrage (`docker network create proxy-network`). Toute modification de routage doit tenir compte des labels de production et de `ops/Caddyfile`. La publication des images étiquetées par SHA est traitée par l’[ADR 0013](0013-publication-et-deploiement-par-ssh.md).
