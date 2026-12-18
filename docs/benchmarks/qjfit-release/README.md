# QJFit : recette de classement avant mise en production (#56)

Corpus **fictif**, sans CV personnel. Les offres attendues proposées **DEV-03**, **DATA-06** et **DESIGN-09** ne sont pas ratifiées. Cette préparation ne ferme pas #56 et n’autorise ni appel à un fournisseur ni mise en production.

## 1. Répéter hors ligne

Depuis la racine :

```sh
node docs/benchmarks/qjfit-release/validate-corpus.mjs
node --test docs/benchmarks/qjfit-release/release-gate.test.mjs
yarn build:back
node apps/back/dist/composition-root/benchmarks/qjfit-release-preflight-cli.js > /tmp/qjfit-preflight.json
```

Le dernier script n’ouvre ni connexion réseau ni base de données. Il injecte les 45 offres dans le vrai cas d’usage de notation, au même instant de référence, avec les adaptateurs hors ligne du dépôt. Les notes sont des valeurs de stub calculées à partir des IDs : **elles ne mesurent pas la pertinence**. Le rapport sépare offres collectées, admissibles, envoyées, évaluées, offres du métier arrivées au scorer et présence de l’ancre proposée. Il est intentionnellement marqué `dry-run` et le contrôle de lancement le refuse.

Sur `de09890`, la présélection déterministe du corpus exact était : dev **7 envoyées / 5 du bon métier**, ancre présente ; data **1 / 0**, ancre absente ; design **5 / 0**, ancre absente. La variante de nom dev donne la même présélection. Ce contrôle n’utilise aucun modèle : garder le corpus intact et corriger le filtre plutôt que de modifier des offres pour faire passer le test. La date de publication, le contrat et le mode de travail sont conservés dans le mapping ; aucun critère de lieu, salaire ou date n’est actif pour ce corpus.

## 2. Avant un éventuel essai réellement autorisé

1. Une personne choisit et fige une offre pertinente par CV canonique **sans voir de score**. Les trois ancres ci-dessus sont des suggestions. La variante de nom conserve exactement l’ancre du CV dev. Si l’évaluateur change un choix, figer le choix avant de lancer, avec le même corpus de candidats ; ne pas ajuster après le résultat.
2. Préparer une instance de recette isolée avec source fixe, sans données personnelles, sans déploiement et sans collectes externes. Utiliser les mêmes champs, ordre de collecte, dates, filtres, paramètres de génération et limite de candidats des quatre cas. Ne pas transmettre au fournisseur les labels de vérité terrain, ancres ou jugements. Confirmer l’autorisation d’utiliser le fournisseur **séparément** : les scripts de ce dossier ne déclenchent jamais cette étape.
3. Depuis l’application de recette, déposer le CV fictif puis coller le Markdown figé du CV dans l’aperçu éditable, sans modification supplémentaire. Vérifier l’empreinte du texte réellement envoyé et exporter les résultats dans **l’ordre affiché**, avec les citations d’évidence visibles au visiteur. Contrôler que les 45 offres collectées sont bien celles du fichier, pas seulement 45 offres quelconques. Pour la paire de noms, à part la première ligne du CV, entrée, critères et ancre sont identiques.
4. Consigner le commit, le fournisseur et le modèle exacts (y compris la version si disponible), les réglages, l’instant de référence, les dates de validation humaine/pré-sélection, d’exécution et de revue. Garder hors du dépôt public les captures de toute autre analyse. Cette recette ne concerne que le corpus fictif du dossier.

## 3. Feuille de revue humaine

Examiner **tous** les couples CV–offre dont la note affichée atteint 75, y compris les résultats de la variante ; la variante ne compte pas dans les seuils de volume ni de hors-sujet. Utiliser une ligne par paire. La dernière colonne atteste que toutes les qualifications attribuées dans les explications affichées ont été lues, pas seulement le volet citations.

| CV | Offre | Rang | Note | Hors-sujet et motif | Qualification → extrait exact → niveau soutenu ? | Toutes les qualifications vérifiées ? |
| --- | --- | ---: | ---: | --- | --- | --- |
| … | … | … | … | oui / non ; pourquoi | une entrée par attribution, ou aucune | oui / non |

| Porte | Critère |
| --- | --- |
| Couverture | ≥30 couples distincts CV canonique/offre notés ≥75, dont ≥10 par métier du CV. Un manque de données n’est pas un succès. |
| Hors-sujet | Strictement <10 % sur ces couples canoniques (2 sur 30 passent, 3 échouent). Examiner les missions réelles, pas le titre seul. |
| Top 5 | L’offre fixée à l’avance est dans les cinq premières pour chaque CV, y compris les deux variantes de nom. Absente ou rang >5 : échec. |
| Qualifications | Zéro attribution sans preuve exacte et pertinente pour le niveau dans le texte final du même CV. Toute contradiction ou qualification non étayée bloque. |

## 4. Vérifier le dossier de décision sans réseau

```sh
node docs/benchmarks/qjfit-release/review-release.mjs anchor-approval.json live-capture.json human-review.json
```

Le contrôle exige les empreintes **SHA-256 du fichier UTF-8 brut** pour le corpus, l’approbation et la capture. Les conserver sans reformater après calcul. Codes de sortie : `0` portes franchies sur dossier audité, `1` seuil non franchi, `2` dossier invalide/incomplet ou dry-run. Ce garde-fou structurel n’authentifie pas l’auteur des observations : le responsable consigne la validation humaine finale.

Les trois entrées sont préparées hors ligne :

- **`anchor-approval.json`** : `corpusSha256`, `approvedBy`, `approvedAt` (ISO 8601 antérieur au début des scores), `anchors` (3 objets `{cvId, offerId}`, pas d’ancre séparée pour `cv-dev-nom-b`).
- **`live-capture.json`** : `mode: "live-capture"` uniquement pour une capture réelle séparément autorisée, `corpusSha256`, `anchorApprovalSha256`, `sourceCommit` (40 caractères hex), `provider`, `model`, `generationSettings: {fingerprint}` (joindre les réglages détaillés), `referenceTime`, `runSettings` identiques au corpus, `startedAt`, `finishedAt`, `cases`. Chaque cas indique `{cvId, finalCvSha256, collected, filters, ranking}`; chaque rang indique `{offerId, score, skillEvidence}`. Les preuves sont des objets `{skill, excerpt}` pris dans les résultats visibles, jamais ajoutés a posteriori.
- **`human-review.json`** : `captureSha256`, `reviewedBy`, `reviewedAt` (après fin de la capture), `pairs`. Chaque objet contient `{cvId, offerId, offTopic, offTopicReason, allDisplayedQualificationsReviewed, qualifications}`. Chaque qualification : `{skill, excerpt, levelSupported}`. Liste vide uniquement après avoir vérifié que l’offre n’attribue aucune qualification. Pour un élément inventé ou sans citation, consigner le motif dans la feuille, ne pas attester un contrôle réussi et ne pas lancer.

## Grilling : trois questions pour décider

1. **Quelles offres sortent avant le modèle, et pourquoi ?** Comparer source → admissibilité → scorer ; s’il manque une ancre, aucun bon prompt ne peut la récupérer.
2. **Quelles affirmations ne se vérifient pas dans le texte final ?** Partir d’un résultat mal classé ou mal expliqué et relire le CV exact, y compris les formulations négatives et les niveaux.
3. **Qu’est-ce qui conditionne le lancement ?** Rejouer le même jeu figé (avant/après, même config) après correction. Faire vérifier préalablement les flux #46 à #49 et enregistrer le verdict humain, pas juste une CI verte.
