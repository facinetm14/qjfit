# QJFit

QJFit aide les professionnels de la tech en France à choisir les offres auxquelles candidater. Le visiteur dépose un CV, puis consulte des offres classées avec une explication des correspondances et des compétences manquantes. Chaque demande est indépendante. QJFit traite le CV en mémoire et limite l’accès aux résultats à la durée du ticket.

## Comprendre le projet

| Pour… | Lire… |
| --- | --- |
| Comprendre le vivier, la signature de recherche et la fenêtre de fraîcheur | [Vocabulaire métier](CONTEXT.md) |
| Suivre le parcours du dépôt aux résultats | [PRD 0001 · Correspondance entre CV et offres](docs/prd/0001-mise-en-correspondance-des-offres-et-du-cv.md) |
| Savoir quand QJFit interroge France Travail | [PRD 0002 · Collecte ciblée à la demande](docs/prd/0002-collecte-ciblee-a-la-demande.md) |
| Retrouver une décision, sa date et son statut | [Décisions d’architecture](docs/adr/) |
| Essayer le dépôt et le suivi d’un ticket | [Requêtes HTTP](contract/main.http) |

France Travail est la source active. Le connecteur RSS Welcome to the Jungle attend un flux vérifié. OpenRouter assure la notation par lots. Le rapprochement des intitulés utilise encore une approximation lexicale. [ADR sur la notation](docs/adr/0020-fournisseur-de-notation-provisoire-via-openrouter.md) · [ADR sur les intitulés](docs/adr/0018-approximation-lexicale-des-intitules-de-poste.md)

## Démarrage local avec Docker

Prérequis : Docker et Docker Compose. Depuis la racine, copier le modèle de configuration :

```sh
cp .env.example .env
```

Renseigner `OPENROUTER_API_KEY`, `FRANCE_TRAVAIL_CLIENT_ID` et `FRANCE_TRAVAIL_CLIENT_SECRET` dans `.env`. Pour l’accès via Caddy, associer `qjfit` à `127.0.0.1` dans le fichier hosts de la machine et définir `CORS_ORIGIN=https://qjfit:8443`.

```sh
docker compose up -d db redis
docker compose run --rm api yarn workspace @qjfit/back prisma:migrate:deploy
docker compose up --build
```

Ouvrir `https://qjfit:8443` (certificat local Caddy). L’API et le serveur Vite sont également publiés sur les ports 3000 et 5173.

## Développement avec Yarn

Installer Node.js 20 et activer Yarn Classic via Corepack. Pour exécuter les applications sur l’hôte avec PostgreSQL et Redis dans Docker, remplacer les noms d’hôte `db` et `redis` par `localhost` dans les URL de `.env`. Définir `CORS_ORIGIN=http://localhost:5173`.

```sh
corepack enable
yarn install --frozen-lockfile
docker compose up -d db redis
yarn workspace @qjfit/back dotenv -e ../../.env -- prisma migrate deploy --schema prisma/schema.prisma
```

Lancer `yarn dev:back` et `yarn dev:front` dans deux terminaux. Les commandes de vérification sont `yarn typecheck`, `yarn lint` et `yarn test`. Les tests d’intégration du serveur utilisent PostgreSQL et Redis.

## Se repérer dans le code

Le [serveur TypeScript et Express](apps/back/src/) regroupe les cas d’usage par domaine. Le [client Vue](apps/front/src/) gère le dépôt et la consultation du ticket. Prisma utilise PostgreSQL pour les offres et l’historique de collecte. Redis gère les tickets, les quotas, la fraîcheur et les verrous.

Pour suivre une offre, partir du [cas d’usage de notation](apps/back/src/scoring/application/usecases/score-match-candidates.usecase.ts). Son test utilise un poste fictif de Backend Engineer chez Acme à Paris. TypeScript figure dans le CV et l’annonce. La note de 80 provient du double de test, ce qui permet de vérifier le classement indépendamment du modèle. [Test du cas d’usage](apps/back/src/scoring/application/usecases/score-match-candidates.usecase.spec.ts)

Le [Caddyfile](ops/Caddyfile) définit le routage local. La [configuration de production](docker-compose.prod.yml) déclare les routes Traefik et fait terminer les migrations avant de démarrer le serveur.
