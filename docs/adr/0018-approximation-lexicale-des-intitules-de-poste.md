# ADR 0018 — Approximation lexicale des intitulés de poste

**Statut** — Acceptée.  
**Date** — 2026-07-25

## Contexte

La liste fixe `ROLE_FAMILY_TITLE_INDICATORS` exigeait d’ajouter manuellement chaque variante française ou anglaise d’un métier. Le choix d’un fournisseur de représentations vectorielles aurait retardé ce travail (#14).

## Décision

Introduire `EmbeddingProviderPort.embed(text): Promise<readonly number[]>` et injecter `StubEmbeddingProviderAdapter`. Celui-ci passe le texte en minuscules, retire les accents, décompose les mots en trigrammes, les hache dans 128 dimensions et normalise le vecteur en norme L2. Le produit scalaire mesure alors la ressemblance lexicale. Le domaine déclare son interface locale `RoleSimilarityProvider` pour éviter une dépendance à la couche applicative.

Rendre `computeRelevanceScore` et `filterRelevantJobs` asynchrones. Vérifier d’abord la sous-chaîne exacte avec `hasStrongRoleMatch`. Éviter le calcul vectoriel quand le titre correspond déjà ou que le CV ne donne aucun poste cible. Le seuil initial `ROLE_SIMILARITY_THRESHOLD=0.25` sépare les exemples proches (au moins 0,40) et éloignés (au plus 0,16) des tests.

## Conséquences

Les trigrammes rapprochent certaines graphies comme « developer » et « développeur ». Ils ne mesurent pas le sens. Un fournisseur réel nécessitera de recalibrer le seuil, d’adapter le branchement dans `bind-scoring.ts` et de maîtriser le nombre de calculs simultanés.

## Condition d’adoption d’un modèle local

Le 30 novembre 2026, le projet confirme le maintien des trigrammes pour la présélection métier. Le protocole ci-dessous s’appliquera si le projet envisage à nouveau un modèle d’embeddings.

Comparer hors ligne le filtre à trigrammes et le modèle d’embeddings sur un même ensemble figé d’annonces réelles de France Travail. Pour chaque recherche, juger la pertinence des offres à la lecture des missions confiées, indépendamment des résultats des deux méthodes. Inclure des intitulés vagues ou en anglais ainsi que des annonces qui citent une compétence dans un autre contexte.

Appliquer les mêmes critères et la même limite de 50 offres aux deux méthodes. Compter pour chaque recherche les offres jugées pertinentes qui entrent dans le lot. L’adoption du modèle local exige un gain mesuré sur ce critère. La comparaison porte sur la présélection et se fait sans appel au fournisseur de notation.
