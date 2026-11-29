# ADR 0017 — Simulation initiale de la notation

**Statut** — Historique. L’[ADR 0020](0020-fournisseur-de-notation-provisoire-via-openrouter.md) remplace le branchement simulé. L’[ADR 0024](0024-classement-par-note-de-correspondance.md) remplace la pondération du classement par ancienneté.

**Date** — 2026-07-24

## Contexte

L’interface des résultats (#6) dépend de la notation (#5). Le filtrage, le tri par date et le classement sont déterministes. Seul l’appel au modèle exige un fournisseur externe.

## Décision

Implémenter `filterRelevantJobs`, `selectRecentCandidates`, l’orchestration de `ScoreMatchCandidatesUseCase` et `computeRankingScore`. Brancher provisoirement `StubScoringProviderAdapter` sur `ScoringProviderPort`. Il calcule un score stable à partir de l’identifiant de l’offre, signale explicitement la simulation dans le résumé et renvoie des listes vides pour les raisons et compétences manquantes. Le ticket terminé passe de `{ jobs: Job[] }` à `{ results: ScoredJob[] }` avec `score`, `summary`, `matchReasons`, `missingSkills`, `seniorityFit`, `redFlags` et `rankingScore`.

**Amendement du 25 juillet 2026 (#15).** Le port reçoit également `cvMarkdown`. Une conversion déterministe conserve les sections et listes du texte du CV et supprime courriels, numéros de téléphone et URL. Le cas d’usage produit ce Markdown et le contexte de filtrage à partir du même texte en mémoire. Le simulateur ignore ce nouveau paramètre.

## Conséquences

L’interface peut travailler avec le contrat final. La présélection est limitée par défaut à 50 offres et la décroissance à 14 jours (`SCORING_CANDIDATE_LIMIT`, `SCORING_DECAY_DAYS`). Au maximum cinq appels s’exécutent simultanément. Seul le ticket éphémère contient les résultats. L’[ADR 0020](0020-fournisseur-de-notation-provisoire-via-openrouter.md) remplace le branchement simulé.
