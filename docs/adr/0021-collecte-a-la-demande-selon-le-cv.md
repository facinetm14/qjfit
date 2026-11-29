# ADR 0021 — Collecte à la demande selon le CV

**Statut** — Acceptée.  
**Date** — 2026-09-15

## Contexte

Lors de l’audit, France Travail recevait uniquement le paramètre de pagination `range` et plafonnait à 1 150 résultats. Sur 1 292 offres stockées, seules 15 concernaient même indirectement la tech (1,2 %). Le filtre local écartait correctement la plupart des offres. Une horloge unique pour tout le vivier aurait aggravé ce biais : une collecte récente pour un poste en science des données aurait empêché de chercher des offres de développement frontend pendant deux heures.

## Décision

### Déclenchement et partage

Retirer `node-cron` et `fetch-run-cron.ts`. Depuis le traitement asynchrone de `POST /api/match`, appeler les sources avec les critères tirés du CV. Conserver la table `jobs` commune et cumulative, avec dédoublonnage à l’insertion. Chaque visiteur est évalué sur l’ensemble du vivier. Seule la décision d’appeler une source dépend de sa signature de recherche.

### Fraîcheur et concurrence

La signature associe un intitulé obligatoire à la mobilité, la tranche d’expérience et le type de contrat lorsqu’ils sont connus. Réutiliser une collecte terminée depuis moins de deux heures pour cette signature. Lire Redis en premier. Sur absence de clé, consulter la dernière exécution terminée dans `FetchRun.querySignature` et réalimenter le cache. Avant la collecte, acquérir un verrou Redis de courte durée par signature. Une demande concurrente attend brièvement le résultat de celle en cours. Garder les traces par source dans `FetchLog`. Si la collecte échoue entièrement et qu’aucun résultat antérieur utilisable n’existe, faire échouer le ticket avec un message explicite.

### Intitulé et filtrage local

Remplacer les douze libellés fixes par l’extraction d’un intitulé libre français ou anglais. À défaut, construire un terme de recherche à partir des technologies détectées et signaler sa moindre fiabilité. Sans aucun indice, renvoyer une erreur 4xx invitant à préciser le CV. Le filtre local reste nécessaire pour les résultats approximatifs et pour le futur flux RSS statique WTTJ. Les filtres choisis dans l’interface (ancienneté de 24 h, 3, 7 ou 14 jours et contrat) s’appliquent au résultat reçu et ne modifient jamais la signature.

### Vérification du contrat France Travail

Les essais authentifiés sur `/offres/search` ont ramené 499 729 offres sans filtre à 1 669 avec `motsCles=developpeur`. Le référentiel `/referentiel/typesContrats` confirme notamment `CCE`, `CDD`, `CDI`, `DDI`, `DIN`, `FRA`, `LIB` et `MIS`. Un code inconnu produit un HTTP 400. Le rapprochement pour `Internship` et `Apprenticeship` reste indéterminé. Les paramètres `commune`, `departement` et `region` fonctionnent indépendamment, vérifiés avec 75056, 75 et 11. Les référentiels géographiques associent aussi les départements à leur région.

L’API accepte les codes `experience` de 0 à 4. Les volumes observés (15 908, 22 955, 185 308, 25 778 et 249 780) ne permettent pas d’en déduire le sens. `/referentiel/niveauxExperience` renvoyait 404. Attendre le Swagger authentifié ou une réponse du support avant d’associer un code à une tranche du CV. Les bornes ISO `minCreationDate` et `maxCreationDate` proviennent d’un client de référence et n’ont pas été revérifiées en production.

## Conséquences

Cette décision remplace le §3 de l’[ADR 0016](0016-migration-du-schema-des-routes-et-des-tickets-redis.md). Le coût dépend désormais du nombre de signatures distinctes. En cas de cache vide, la pagination augmente le délai avant notation (ticket de dix minutes, suivi côté client d’environ trois minutes). La signature catégorielle peut être conservée pour la fraîcheur et l’audit, sans donnée permettant de retrouver le visiteur. La décision a précédé l’implémentation.
