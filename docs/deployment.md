# Déploiement QJFit sur le VPS

## Déclenchement

GitHub Actions lance le CD quand **un nouveau tag `v*.*.*` est poussé sur GitHub** (par exemple `v0.1.0`). Un push de branche lance la CI, jamais le CD. Un déplacement ou une suppression de tag ne déploie pas. Ne pas déplacer un tag de release : corriger sur une branche, relancer la CI, puis créer une nouvelle version.

Le CD réutilise la même CI que les PR : lint, types, PostgreSQL, Redis, migrations, tests et validation du Compose. Les trois images sont publiées sur GHCR avec le SHA et le tag de version. Le VPS tire exclusivement les images au SHA de ce commit. Les déploiements ne se chevauchent pas.

## Titres de PR et notes de release

Nommer les PR au format Angular `type(scope): sujet`. Le scope est facultatif. Exemples : `fix(ops): fiabiliser le CD`, `docs: préciser la procédure`, `feat(api)!: changer le contrat`. Le check **Angular PR title** se relance quand le titre est modifié.

Après un déploiement vérifié par HTTPS, le CD prépare un **brouillon** dans GitHub Releases pour le tag existant. Les notes générées par GitHub résument les PR fusionnées ; vérifier les changements incompatibles et les consignes de migration avant de publier. Un brouillon ou une release existante n'est jamais écrasé. Si la préparation des notes échoue, GitHub signale l'échec de ce job ; l'application a déjà été déployée et n'est pas restaurée automatiquement.

## Préparer le VPS

- Docker Compose v2.32.4 ou plus récent ; l'utilisateur SSH doit pouvoir l'exécuter et lire les trois images GHCR.
- Réseau externe `proxy-network` partagé avec Traefik. Le DNS de `qjfit.facinetkouyate.dev` doit pointer sur le VPS ; Traefik doit exposer `websecure` et le résolveur `letsencrypt`. Vérifier que le backend écoute sur le port 3000.
- Conserver les secrets de déploiement existants, dont `VPS_DEPLOY_PATH`, dans GitHub Actions. Ne pas afficher `.env` ni la sortie complète de `docker compose config`. Le frontend ne reçoit pas les secrets du backend.

## Sources d’offres

France Travail est retiré de la collecte. Les anciennes données et migrations restent intactes mais ne participent plus aux nouvelles analyses. Le CD ne transmet plus les identifiants France Travail. Sans activation explicite de `WTTJ_RSS_ENABLED=true` (variable GitHub Actions) et secret `WTTJ_RSS_FEED_URL` contenant un flux HTTPS autorisé, aucune collecte réelle n’est effectuée ; l’exemple fictif reste accessible. Ne pas configurer un flux tiers avant d’avoir vérifié les conditions de réutilisation.

## Vérifications et incident

Le Compose attend PostgreSQL, lance `prisma migrate deploy` dans son conteneur non root, attend sa réussite et la santé de Redis avant de lancer l'API. Il ne supprime ni les volumes ni les images précédentes. Après démarrage, le CD vérifie le HTML et une réponse JSON de l'API de disponibilité par HTTPS, sans CV ni appel aux sources ou à OpenRouter. Un échec arrête la release GitHub Actions ; il ne revert pas à lui seul un déploiement déjà appliqué.

Sur le VPS, utiliser `docker compose -f docker-compose.prod.yml ps -a` depuis le répertoire de déploiement en définissant le SHA attendu. Vérifier la migration, les conteneurs et la route qui échoue. En cas de retour arrière, restaurer le fichier Compose et le SHA de la dernière release saine **seulement si le schéma appliqué est compatible** ; sinon corriger en avant. Ne jamais effacer les volumes pour revenir en arrière.
