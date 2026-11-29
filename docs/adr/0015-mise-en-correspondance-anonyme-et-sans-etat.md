# ADR 0015 — Mise en correspondance anonyme et sans état

**Statut** — Acceptée. La collecte périodique est remplacée par l’[ADR 0021](0021-collecte-a-la-demande-selon-le-cv.md).  
La consultation locale après expiration du ticket est précisée par l’[ADR 0023](0023-conservation-locale-du-classement.md).

**Date** — 2026-07-20

## Contexte

La conception initiale prévoyait comptes, validation d’adresse et sessions. Aucun modèle utilisateur n’avait été livré. Un unique profil et un score par offre rendaient impossible l’évaluation indépendante d’un CV junior et d’un CV expérimenté déposés simultanément.

## Décision

Retirer la phase consacrée aux comptes. Le visiteur dépose un PDF ou un DOCX de 5 Mo maximum. Traiter en mémoire le fichier, son texte et le profil extrait. Chaque demande possède son propre ticket, y compris pour deux CV identiques. Calculer à nouveau les scores et les restituer uniquement pendant la durée du ticket. Retirer les routes de profil et de réévaluation. Retenir `POST /api/match` (202 avec ticket) et `GET /api/match/:id` pour le suivi. Les routes prévues `GET /api/jobs` et `GET /api/runs` concernent le vivier partagé.

La décision initiale prévoit une collecte périodique indépendante des visites afin de maîtriser les quotas. L’[ADR 0021](0021-collecte-a-la-demande-selon-le-cv.md) remplace cette partie. Limiter les dépôts à deux par IP et par jour civil, avec un compteur Redis indexé par IP et date. Lire l’adresse transmise par le proxy de confiance immédiat. Retirer également le suivi des candidatures et les notifications.

## Conséquences

Le visiteur obtient un instantané. Il peut fermer la page sans laisser de compte ni de CV stocké. Les anciens invariants sur les scores et les règles de cloisonnement par compte doivent disparaître. L’[ADR 0016](0016-migration-du-schema-des-routes-et-des-tickets-redis.md) détaille la migration de `Score`, de `Job.status` et des routes.
