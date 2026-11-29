# ADR 0022 — Organisation du serveur par domaine métier

**Statut** — Acceptée.  
**Date** — 2026-09-15

## Contexte

La disposition `src/{couche}/{module}` éparpillait chaque domaine entre trois répertoires. Les dépendances hexagonales étaient déjà orientées correctement. Le changement vise à rendre les responsabilités lisibles dès l’ouverture du serveur.

## Décision

Regrouper `cv`, `fetch-runs`, `jobs`, `match`, `rate-limiting` et `scoring` directement sous `apps/back/src`. Chaque domaine contient uniquement ses couches utiles : `domain`, `application/ports`, `application/usecases` et `infrastructure/adapters`. Ainsi, la limitation du débit est consommée via un port et n’a pas besoin de cas d’usage propre.

Réserver `shared` aux éléments utilisés par plusieurs domaines : `contract-type.ts`, `french-region.ts`, `raw-job.entity.ts`, les jetons d’injection et `LoggerPort`. Donner `RawJob` à un seul des deux modules créerait un cycle entre collecte et normalisation. En revanche, `parse-date.ts` et `first-non-blank.ts`, propres aux connecteurs, restent auprès d’eux.

Regrouper points d’entrée, configuration, journalisation, clients PostgreSQL/Redis, commandes et conteneur Inversify dans `composition-root`. Renommer `bind-services.ts` en `bind-fetch-run-scheduler.ts` et sa fonction en `bindFetchRunScheduler`. Utiliser les alias TypeScript pour les imports entre modules, les chemins relatifs à l’intérieur. `tsx` résout les alias en développement, `moduleNameMapper` les résout dans Jest et `tsc-alias` réécrit le JavaScript compilé pour Node.

Déplacer les modules par dépendances : d’abord `shared`, puis `cv`, `rate-limiting`, `jobs`, `scoring`, `fetch-runs` et enfin `match`. Vérifier types et tests à chaque étape.

## Conséquences

Les 239 tests passaient avant et après le déplacement, complété par un essai de démarrage et de compilation. Les règles métier, les jetons d’injection et le mécanisme de collecte de l’époque ont été conservés. L’[ADR 0021](0021-collecte-a-la-demande-selon-le-cv.md) traite séparément son remplacement. Le contrôle des frontières entre modules reste assuré en revue de code.
