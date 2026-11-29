# ADR 0020 — Fournisseur de notation provisoire via OpenRouter

**Statut** — Acceptée.  
**Date** — 2026-09-03

## Contexte

Le quota gratuit de Gemini 2.5 Flash Lite ne permettait pas de servir fiablement une seule demande. Claude reste la cible payante. Lors de la décision, le catalogue OpenRouter ne proposait aucun Qwen gratuit. GLM et Nemotron acceptaient les sorties structurées, tandis que MiniMax offrait une fenêtre d’un million de jetons.

## Décision

Brancher `OpenRouterScoringProviderAdapter` sur `ScoringProviderPort` avec `minimax/minimax-m3:free`. Fournir des exemples JSON dans le message système et conserver la validation élément par élément de l’[ADR 0019](0019-notation-des-offres-par-lots.md). Utiliser le `fetch` natif injectable, la route `{OPENROUTER_BASE_URL}/chat/completions` et l’authentification Bearer. Un statut HTTP en erreur ou un contenu `choices[0].message.content` qui ne se décode pas en tableau JSON fait échouer le lot.

Exiger `OPENROUTER_API_KEY` au démarrage. Rendre le modèle et l’URL configurables (base par défaut `https://openrouter.ai/api/v1`). Porter la taille par défaut des lots de 10 à 50. Aux quotas observés lors de la décision (50 appels par jour sans crédit acheté, 1 000 avec au moins 10 dollars de crédit), traiter les 50 candidats en un appel permettait jusqu’à environ 50 demandes quotidiennes au lieu de dix.

## Conséquences

Les scores, explications et compétences manquantes proviennent désormais du modèle. Surveiller les rejets de lots et `scoring_errors_total`, car MiniMax ne garantit pas le JSON strict. Claude peut être intégré derrière le même port. Le filtre d’intitulés conserve l’approximation de l’[ADR 0018](0018-approximation-lexicale-des-intitules-de-poste.md), Anthropic ne proposant pas de service vectoriel et son partenaire Voyage AI étant payant.
