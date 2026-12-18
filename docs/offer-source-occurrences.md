# Observations par source d’une offre

Un emploi canonique conserve désormais une occurrence par source et identifiant natif. Une collecte qui contient une offre enregistre cette observation ; un rapprochement réutilise le même emploi sans effacer le lien secondaire. Les lignes historiques reçoivent uniquement un identifiant non vérifié. Elles ne sont ni ouvertes ni clôturées par la migration.

- Seules les preuves explicites d’une source autorisée clôturent une occurrence. Une absence dans une collecte ciblée, une erreur, une réponse non vérifiée ou une ancienne observation ne suffit jamais.
- Une annonce vue sur un lien public officiel peut être proposée si l’observation est récente. La plateforme n’appelle aucun lien externe pour ce contrôle : seules les URLs source par source sont validées localement. Un lien partenaire non officiel ne devient pas une preuve d’ouverture.
- Si toutes les sources sont explicitement fermées, le filtre avant notation écarte l’emploi sans supprimer la ligne. Le futur rendu de la sauvegarde peut garder sa note et relire le statut par identifiant canonique. Si une source est inconnue, l’emploi ne passe pas au statut fermé.
- Les tests Postgres simulent des preuves de deux sources, y compris les fermetures et les liens invalides. Aucun nouveau connecteur ni contrôle de statut distant n’est activé par ce socle.
