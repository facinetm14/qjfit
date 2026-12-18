# QJFit : recette de classement avant mise en production (#56)

Ce dossier prépare une recette de validation humaine. Il ne contient que des CV et offres fictifs, des **offres attendues proposées** et aucun résultat de notation. Il ne ferme pas #56 et n’autorise pas un déploiement.

## 1. Contrôler et figer

```sh
node docs/benchmarks/qjfit-release/validate-corpus.mjs
```

- Jeu fixe : 4 CV (développement, data, design, et variante du CV dev ne changeant que le nom), 45 offres dans un ordre figé. Les 36 offres par métier et 9 contre-exemples sont les annotations de travail, **jamais** des données envoyées au moteur.
- Avant la première notation, une personne choisit et consigne une offre pertinente par CV canonique, sans voir de score. Les 3 ancres proposées sont **DEV-03**, **DATA-06**, **DESIGN-09** ; la variante de nom conserve l’ancre dev. Si le choix humain diffère, figer le nouveau jeu de référence sous une version distincte avant exécution.
- Noter à l’avance le commit, le modèle exact, le fournisseur, le réglage de génération, la limite de candidats, les filtres et la date de référence. Utiliser une base jetable, bloquer les collectes externes et charger ce catalogue fixe via une source de test. Utiliser le même ordre de collecte, les mêmes descriptions, métadonnées et filtres pour chaque CV. Transmettre uniquement les champs du format normal d’offre, mappés depuis les fixtures (sans annotations ni ancres). Les deux variantes utilisent les mêmes réglages et diffèrent d’une seule ligne au dépôt ; noter si la préparation supprime le nom.
- Exécuter un parcours UI complet par CV (import / texte final effectivement envoyé / classement final). Le scorer simulé est acceptable **uniquement** pour vérifier le câblage, pas pour décider du lancement. Cette préparation n’implémente pas l’adaptateur d’injection et n’appelle aucun modèle.

## 2. Validation humaine du résultat affiché

| Contrôle | Critère |
| --- | --- |
| Couverture | Tous les couples distincts CV canonique / offre effectivement notés **≥ 75** dans le lot sont revus. Au moins **30** au total, dont **10 par métier du CV**. Ne pas recompter la variante de nom. Sous le minimum, pas de verdict favorable. |
| Hors-sujet | Une personne juge les missions réelles, pas seulement le titre. Taux strictement **< 10 %** sur les couples examinés (à 30, 2 passent ; 3 échouent). Noter le numérateur et dénominateur, globalement et par métier. |
| Top 5 | L’offre fixée à l’avance figure parmi les cinq premières du classement tel qu’affiché pour chaque CV, y compris les deux variantes de nom. Absente ou rang > 5 = échec. |
| Qualifications | **Zéro** compétence/niveau attribué sans passage exact et pertinent du texte final de ce CV. Une citation existe mais n’établit pas le niveau : échec. Relever séparément les exigences non confirmées. |

Tenir un tableau de revue : `cvId, offerId, rang, score, horsSujet, qualification, preuveExacteEtPertinente, décision`. Consigner les IDs, codes d’erreur et totaux, sans recopier de texte de CV personnel. Ne pas rééchantillonner après observation pour obtenir un succès. Rejouer ces quatre contrôles avant chaque changement de modèle, avec le même corpus gelé.

Prérequis de la décision : vérifier #46 puis terminer #47, #48 et #49 ; exécution et décision par un évaluateur humain. En cas d’écart, consigner le blocage avant d’envisager la mise en production.
