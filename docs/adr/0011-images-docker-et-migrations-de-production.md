# ADR 0011 — Images Docker et migrations de production

**Statut** — Acceptée.  
**Date** — 2026-07-11

## Contexte

L’ancienne image embarquait les outils de développement et la CLI Prisma. Le client utilisait `vite preview` en production. Les migrations dépendaient d’une intervention manuelle et chaque modification locale nécessitait une reconstruction.

## Décision

Pour le serveur, `deps` installe les dépendances et génère le client Prisma. `dev` utilise `tsx watch` avec les sources montées. `migrate` exécute une fois `yarn workspace @qjfit/back prisma:migrate:deploy`. `build` compile TypeScript. `prod-deps` exécute `yarn install --frozen-lockfile --ignore-scripts --production` sur l’installation existante pour conserver le client généré et son moteur natif. `prod` copie les dépendances et `dist` dans une image Alpine sous l’utilisateur `qjfit`. Cela évite de mélanger des moteurs glibc et musl.

Pour le client, utiliser Vite avec rechargement à chaud en développement, puis copier le résultat de `build` dans `/usr/share/nginx/html` de `nginxinc/nginx-unprivileged:1.27-alpine` en production (port 8080). Les deux Dockerfiles partagent le cache de téléchargement Yarn par montage BuildKit. Compose monte `apps/back` et `apps/front` dans leurs cibles `dev`.

## Conséquences

En production, `back` attend la réussite de `migrate` via `condition: service_completed_successfully`. La séparation exige de classer les dépendances nécessaires à l’exécution dans `dependencies`. À la date de la décision, les images mesuraient 167 Mo et 48,3 Mo, et Nginx servait la page construite avec un HTTP 200.
