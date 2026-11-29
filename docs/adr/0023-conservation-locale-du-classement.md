# ADR 0023 — Conservation locale du classement à la demande

**Statut** — Acceptée.  
**Date** — 2026-11-29

Pour retrouver un classement après l’expiration du ticket sans relancer la notation, le visiteur peut choisir « Garder cette analyse sur cet appareil ». Le navigateur conserve alors le classement expliqué et sa date. Sur un appareil partagé, fermer la page sans avoir choisi cette option évite de conserver une copie locale du classement pour la visite suivante.

L’[ADR 0015](0015-mise-en-correspondance-anonyme-et-sans-etat.md) continue de régir la durée de restitution côté serveur. Le fichier du CV, son texte et le profil extrait restent en mémoire pendant le traitement. Une nouvelle analyse demande un nouveau dépôt.

Pour un même CV, chaque sauvegarde explicite remplace le classement local et mémorise, pour chaque identifiant d’offre, la dernière version des conditions ayant reçu une évaluation valide sauvegardée. Le mode « Analyser uniquement les nouvelles offres » utilise ce suivi pour éviter de renoter une offre inchangée et permettre sa réévaluation après une modification du salaire ou du mode de travail.

Le navigateur associe ces identifiants à une empreinte des octets du CV, calculée et conservée exclusivement sur l’appareil. Le nom du fichier peut changer sans interrompre le suivi. Une modification des octets donne lieu à une comparaison indépendante, car le classement dépend du CV soumis.

En première version, un navigateur conserve le suivi d’un seul CV à la fois. Une analyse avec une autre empreinte laisse le suivi existant intact jusqu’à la sauvegarde explicite du nouveau résultat. Le visiteur est informé que cette sauvegarde remplace ensemble le classement, l’empreinte et les identifiants des offres évaluées.

Le visiteur peut aussi supprimer ce suivi depuis les résultats avec « Effacer de cet appareil ». L’effacement porte sur toute la sauvegarde du navigateur, y compris les identifiants cumulés lors des analyses précédentes.

L’ensemble du suivi expire 30 jours après la dernière sauvegarde volontaire. Seule une nouvelle sauvegarde explicite renouvelle le délai. Si QJFit est fermé à l’échéance, il efface les données expirées à la prochaine ouverture, avant d’afficher le classement ou d’utiliser les identifiants.
