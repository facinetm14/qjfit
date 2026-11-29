# ADR 0019 — Notation des offres par lots

**Statut** — Acceptée.  
**Date** — 2026-07-25

## Contexte

Avec environ 4 910 offres dans le vivier et un CV Markdown désormais complet, envoyer le même texte pour chaque offre multiplie les jetons et les allers-retours.

## Décision

Remplacer la méthode unitaire par `scoreBatch(cvMarkdown: string, jobs: readonly Job[]): Promise<readonly unknown[]>`. Découper les candidats avec `chunk()` selon `SCORING_BATCH_SIZE`, initialement 10. Appliquer `mapWithConcurrency` aux lots, avec cinq appels simultanés au plus. Adapter également le simulateur.

Valider chaque élément brut avec le schéma Zod de `parseScoreResult`, qui renvoie un `ScoreResult` ou `null`. Associer chaque résultat à une offre du lot par son identifiant. Une réponse mal formée ou portant un identifiant étranger est journalisée et écartée. Si l’appel réseau entier échoue, journaliser une fois et écarter ce lot.

## Conséquences

Le fournisseur reçoit le CV une fois par lot. Le cas d’usage garde les autres résultats valides. Le contrat du modèle inclut désormais `job_id`. Les tests de concurrence portent sur les lots. L’[ADR 0020](0020-fournisseur-de-notation-provisoire-via-openrouter.md) porte leur taille par défaut à 50.
