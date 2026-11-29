# ADR 0012 — Ports locaux de Caddy et hôte autorisé par Vite

**Statut** — Acceptée.  
**Date** — 2026-07-11

## Contexte

Un autre conteneur occupait déjà les ports 80 et 443. Une fois ces ports libérés pour Caddy par remappage, Vite 6 rejetait encore les requêtes portant l’en-tête `Host: qjfit` à cause de sa protection contre le DNS rebinding.

## Décision

Publier Caddy sur `8080:80` et `8443:443` en développement. Déclarer `server.allowedHosts: ['qjfit']` dans `apps/front/vite.config.ts` et documenter l’adresse locale.

## Conséquences

L’application est accessible sur `https://qjfit:8443`. Tout autre nom local utilisé par le proxy devra figurer dans la liste des hôtes autorisés.
