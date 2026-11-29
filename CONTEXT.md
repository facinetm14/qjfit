# QJFit — Vocabulaire métier

Un visiteur dépose un CV pour savoir à quelles offres candidater. Les offres sont partagées entre les visites.

| Terme | Sens dans QJFit |
| --- | --- |
| **Vivier d’offres** (*Job Pool*) | Ensemble cumulatif des offres normalisées et dédoublonnées dans la table PostgreSQL `jobs`. Chaque visiteur est évalué sur ce vivier, quelle que soit la collecte qui l’a enrichi. |
| **Poste recherché** | Métier que le visiteur vise pour une analyse, déduit du CV ou précisé par le visiteur. |
| **Signature de recherche** (*Query Signature*) | Clé catégorielle tirée du poste recherché, complétée si possible par la mobilité, la tranche d’expérience et le type de contrat. Elle permet de retrouver la dernière collecte pertinente sans conserver le CV ni identifier le visiteur. |
| **Fenêtre de fraîcheur** (*Freshness Window*) | Période de deux heures après la fin d’une collecte pendant laquelle une demande de même signature réutilise le vivier. Deux métiers distincts peuvent ainsi nécessiter des collectes à quelques minutes d’intervalle. |
| **Exécution de collecte** (*Fetch Run*) | Tentative d’enrichir le vivier auprès des sources. L’historique conserve l’exécution (`FetchRun`) et le résultat de chaque source (`FetchLog`). Une demande de correspondance déclenche une collecte ciblée si nécessaire. La commande d’exploitation peut lancer une collecte sans signature. |
| **Demande de correspondance** | Comparaison ponctuelle d’un CV au vivier. Le visiteur reçoit un ticket temporaire pour en consulter l’état puis les résultats. Le score appartient au couple CV–offre pour cette demande. |
| **Aperçu du texte du CV** | Texte exact du CV destiné au fournisseur de notation, après retrait des coordonnées détectées et des passages que le visiteur a choisi de masquer pour cette analyse. |
| **Offre clôturée** | Offre pour laquelle toutes les sources connues ont confirmé la fin des candidatures. |
| **Offre admissible** | Offre retenue pour le CV, les filtres et le mode de recherche choisis, avant application de la limite de notation. |
| **Dernière analyse** | Classement expliqué issu de la dernière demande de correspondance terminée avec succès. Il reflète les offres évaluées au moment de cette demande. |
| **Exemple de classement** | Classement préparé à partir d’un CV fictif pour montrer comment QJFit explique la note de chaque offre. |

Les règles de fraîcheur, de verrouillage et de conservation de la signature sont détaillées dans l’[ADR 0021](docs/adr/0021-collecte-a-la-demande-selon-le-cv.md).
