# PRD 0002 — Collecter à la demande selon le poste recherché

**Version** — 2.0 · **Statut au cadrage** — Prêt pour réalisation · **Date** — 15 septembre 2026

Ce document remplace le §3.2.1 et précise le §3.4, étape 1, du [PRD 0001](0001-mise-en-correspondance-des-offres-et-du-cv.md). La décision technique et les vérifications effectuées auprès de France Travail figurent dans l’[ADR 0021](../adr/0021-collecte-a-la-demande-selon-le-cv.md).

## Besoin

Sur 1 292 offres collectées sans critères, seules 15 concernaient la tech, même au sens large. Un bon filtre local donnait donc souvent une liste vide. Le visiteur qui dépose un CV doit pouvoir découvrir les offres de son métier, même si personne ne l’a encore recherché sur QJFit.

## Parcours et critères d’acceptation

| Situation | Comportement attendu |
| --- | --- |
| 1. Première recherche ou collecte périmée pour un poste | Collecter les annonces ciblées avant de les noter. |
| 2. Même recherche effectuée il y a quelques minutes | Réutiliser le vivier pour réduire l’attente et préserver le quota de la source. |
| 3. CV sans poste ni technologie identifiable | Expliquer au visiteur comment préciser le métier ou les compétences dans son CV. |
| 4. Technologies identifiables mais intitulé absent | Construire un terme de recherche de repli et signaler sa moindre fiabilité. |
| 5. Échec de collecte sans résultat antérieur utilisable | Faire échouer le ticket avec une explication. Un incident ne doit pas ressembler à une recherche sans résultat. |
| 6. Correspondance amont approximative | Revérifier localement la pertinence avant la notation. |
| 7. Le visiteur affine les résultats | Filtrer localement par ancienneté (24 heures, 3, 7 ou 14 jours) et par contrat. |
| 8. Deux dépôts simultanés avec la même signature périmée | Mutualiser la collecte et attendre brièvement celle déjà en cours. |
| 9. Une source échoue | Conserver le détail par source et poursuivre les autres collectes. |
| 10. Des visiteurs cherchent des métiers différents | Enrichir le même vivier au fil des recherches, en dédoublonnant les offres. |
| 11. Déclenchement d’une collecte | Le traitement asynchrone de la demande suffit. Aucune route de collecte publique ou interne à ajouter. |
| 12. Appel à France Travail | Transmettre les paramètres dont l’effet a été vérifié sur l’API réelle. |
| 13. Ajout futur du RSS Welcome to the Jungle | Pouvoir filtrer localement les offres d’un flux statique. |
| 14. Vérification des règles de fraîcheur | Pouvoir tester réutilisation, collecte, attente et échec sans Redis ni PostgreSQL. |
| 15. Évolution du connecteur | Appuyer les jeux de test sur le contrat amont vérifié pour éviter de reproduire l’erreur historique sur la portée OAuth. |

## Règles métier

**Signature de recherche.** Pour la partie métier de la signature, utiliser le poste recherché corrigé par le visiteur lorsqu’il en a saisi un. À défaut, extraire en priorité un intitulé libre français ou anglais et conserver le texte reconnu. Cette extraction remplace la liste fermée de douze métiers. En l’absence d’intitulé, utiliser les technologies les plus pertinentes avec un terme métier générique. Sans aucun indice, renvoyer une erreur client du même niveau qu’un format de fichier invalide. Ajouter la mobilité, la tranche d’expérience et le type de contrat lorsqu’ils sont connus. Pour déterminer la tranche d’expérience, compter uniquement l’expérience directement liée au poste recherché. Inclure toute la durée documentée d’une alternance dans ce métier. La date de création d’un projet personnel ne suffit pas à déterminer la tranche d’expérience professionnelle. Une expérience voisine intervient seulement dans la notation.

**Fraîcheur.** Une collecte terminée pour cette signature ouvre une fenêtre de deux heures. Une absence de cache Redis conduit à relire l’historique durable et à réalimenter le cache. S’il n’existe aucune collecte réutilisable, acquérir le verrou temporaire de cette signature et lancer la collecte. Deux signatures différentes ont chacune leur fenêtre. Une horloge globale pénaliserait le deuxième métier recherché.

**Vivier.** Ajouter les offres normalisées et dédoublonnées à la table commune. Évaluer ensuite le CV sur le vivier disponible. La signature qualifie la collecte et sa fraîcheur. Elle ne réserve aucune offre à un visiteur.

**Traçabilité.** Associer l’exécution de collecte à la signature et consigner les résultats par source. En cas de panne, réutiliser les données disponibles pour cette signature lorsqu’elles sont exploitables. Si tout échoue et que rien n’est réutilisable, rendre l’échec visible dans le ticket.

**Confidentialité.** La signature catégorielle peut survivre à la demande dans Redis et dans l’historique de collecte. Ne l’associer à aucun identifiant permettant de retrouver le visiteur. Le CV, son texte et les scores individuels restent hors du stockage durable.

## Connecteurs et filtres

Le port de collecte reçoit les critères de la signature et l’identifiant d’exécution. Pour France Travail, employer `motsCles` pour le métier, `commune`, `departement` ou `region` pour la mobilité et `typeContrat` pour les contrats dont le code est connu. Conserver la pagination. L’API accepte cinq codes `experience` (0 à 4), mais leur sens n’a pas été établi. Pour une première recherche d’emploi, inclure dans la collecte les offres dont la source ne précise pas le niveau d’expérience. Conserver les offres dont le minimum d’expérience est inférieur à l’expérience directe du visiteur. Le filtrage amont par tranche d’expérience attend une documentation authentifiée ou une réponse du support.

Le filtre local reste nécessaire pour la recherche par mots-clés et pour le futur connecteur RSS. Le contrat détecté dans le CV peut orienter la collecte. Un contrat ou une ancienneté sélectionnés ensuite dans l’interface s’appliquent uniquement aux offres déjà renvoyées. Ces choix n’entraînent ni nouvelle recherche ni nouvelle clé de cache.

## Vérification

- Tester le cas d’usage avec de faux ports de fraîcheur, de verrouillage et de collecte. Couvrir cache vide, frais ou périmé, verrou déjà détenu, attente puis réutilisation, panne avec et sans données de repli.
- Pour France Travail, utiliser un client HTTP simulé pour vérifier la requête exacte, les vrais codes, la pagination et les reprises. Fonder les jeux de données sur la documentation ou sur des réponses observées.
- Tester l’extraction sur des textes de CV représentatifs des trois cas (intitulé, technologies seules, aucun indice), sans entrée-sortie.
- Tester les filtres d’ancienneté et de contrat comme fonctions pures sur les offres reçues, sans monter l’interface ni appeler le réseau.

## Hors périmètre

L’activation du flux RSS WTTJ, la détermination du sens des codes d’expérience et la livraison de `GET /api/jobs` et `GET /api/runs` sont des travaux distincts. Ce changement conserve le dépôt de CV, le quota, les tickets et leur consultation, la notation et le dédoublonnage du PRD 0001.
