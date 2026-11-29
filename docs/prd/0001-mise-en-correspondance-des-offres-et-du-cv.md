# PRD 0001 — Trouver les offres qui correspondent à un CV

**Version** — 1.0 · **Statut initial** — Brouillon · **Date** — juillet 2026

Le [PRD 0002](0002-collecte-ciblee-a-la-demande.md) remplace la collecte périodique du §3.2.1 et précise la première étape du §3.4. Les phases ci-dessous décrivent le périmètre produit.

## 1. Besoin

Une personne en recherche d’emploi consulte parfois cinq à huit plateformes pour comparer manuellement des annonces. Pour un développeur qui y passe trois heures par jour, c’est autant de temps en moins pour préparer ses entretiens. Des offres pertinentes passent inaperçues, même lorsque leur intitulé ressemble au poste recherché.

QJFit propose de **déposer son CV et de voir quelles offres méritent une candidature**. Le visiteur obtient un classement expliqué, sans inscription ni formulaire de profil. Les offres des plateformes françaises et européennes alimentent un vivier commun dédoublonné. Les quotas des sources et les coûts du modèle sont partagés entre visiteurs.

## 2. Public et parcours

Au lancement, l’instance publique gratuite doit d’abord permettre à chacun d’évaluer QJFit sur son propre CV, sans compte. Aider le visiteur à poursuivre sa recherche les jours suivants est un objectif secondaire, à concilier avec le coût de la notation.

Le public principal travaille dans la tech en France (développement, données, design) et cherche un emploi activement ou occasionnellement. La personne dépose un CV, suit le traitement, consulte le classement et peut l’exporter. Sous le classement, elle peut choisir « Garder cette analyse sur cet appareil ». Ce choix explicite lui permet de retrouver cette analyse datée lors d’une visite ultérieure dans le même navigateur. Cette lecture locale ne consomme aucun dépôt du quota et ne sollicite pas le modèle. Pour obtenir un classement à jour, elle lance elle-même une nouvelle demande en déposant son CV.

Sur l’accueil de l’instance publique, placer le lien secondaire « Voir un exemple de classement » sous le bouton de dépôt du CV. Le lien est accessible avant de choisir un fichier, y compris lorsque le quota gratuit est épuisé (§3.2.3). Le visiteur peut consulter un CV clairement présenté comme fictif et son classement déjà calculé. Pour chaque offre, il peut lire la note et les raisons qui l’expliquent. La consultation se fait sans dépôt de CV, sans appel au modèle et sans décompte d’essai.

Par défaut, une nouvelle demande produit un classement complet selon les critères choisis. Si le visiteur a sauvegardé une analyse sur cet appareil et relance sa recherche avec le même fichier, le même texte final de CV destiné à la notation, le même poste recherché, le même seuil salarial applicable et le même modèle de notation, proposer « Analyser uniquement les nouvelles offres ». Si le texte final, le poste recherché, le seuil ou le modèle change, lancer un classement complet parmi les offres admissibles lors de la prochaine analyse demandée par le visiteur. Un changement de modèle laisse le classement sauvegardé consultable avec sa date et ne déclenche aucune analyse automatique. Ce mode de recherche des nouvelles offres écarte avant notation les offres déjà évaluées dont les conditions sont inchangées. Une modification du salaire ou du mode de travail, par exemple le passage du travail sur site au télétravail intégral, rend l’offre de nouveau candidate si elle satisfait aux critères du visiteur. Une nouvelle collecte à l’identique conserve le suivi existant. Une offre envoyée au modèle mais restée sans évaluation valide demeure admissible. Le filtre de date de publication reste indépendant.

À fichier, texte final, poste recherché, seuil salarial et modèle de notation identiques, chaque sauvegarde remplace le classement affiché et met à jour le suivi des versions évaluées sur cet appareil. Après 10 offres sauvegardées lundi puis 3 nouvelles mardi, le classement sauvegardé affiche les 3 du mardi. La prochaine recherche de nouvelles offres écarte les 13 si leurs conditions sont inchangées. Sauvegarder un classement obtenu après un changement de texte final, de poste recherché, de seuil ou de modèle fait repartir le suivi des offres évaluées à partir de cette analyse.

Le navigateur reconnaît le CV par une empreinte du contenu du fichier, calculée sur l’appareil et conservée localement lors de la sauvegarde. Renommer un fichier identique préserve le suivi. Si le contenu du fichier change, les offres évaluées avec la version précédente redeviennent candidates, y compris lorsqu’un nouvel export modifie le PDF malgré un texte identique.

En première version, le navigateur garde le suivi d’un seul CV. Tester un autre CV laisse la sauvegarde précédente disponible. Avant de sauvegarder le résultat pour cet autre CV, avertir le visiteur que son choix remplacera le classement, l’empreinte et les identifiants d’offres associés à l’ancien CV. S’il redépose ensuite l’ancien fichier, sa recherche repart sans exclusions antérieures.

Pendant le traitement, un double clic sur « Lancer l’analyse » ou un rechargement de la page dans le même navigateur reprend le suivi de la demande initiale via son ticket temporaire. Une seule demande est comptée et traitée selon les règles du §3.2.2. Deux visiteurs sur le même réseau disposent chacun de leur propre ticket.

Si la connexion coupe avant la réception du ticket, proposer « Réessayer » pour le même dépôt. Si le serveur a déjà accepté la demande, restituer son ticket et reprendre son suivi. Sinon, créer la demande une seule fois. Même si le premier envoi et sa reprise arrivent en même temps, ce dépôt déclenche un seul traitement et consomme au plus un essai selon le §3.2.2.

| Besoin du visiteur | Résultat attendu | Priorité |
| --- | --- | --- |
| US-01 · Déposer un PDF ou DOCX | Commencer sans créer de compte | P0 |
| US-02 · Suivre le traitement | Savoir que la comparaison est en cours | P0 |
| US-03 · Consulter un classement | Prioriser les candidatures | P0 |
| US-04 · Lire la note et son explication | Comprendre pourquoi une offre correspond | P0 |
| US-05 · Repérer les compétences demandées à confirmer | Identifier les exigences de l’offre que le CV ne documente pas | P1 |
| US-06 · Filtrer ou trier par score, date, source ou lieu | Examiner les offres selon ses priorités | P1 |
| US-07 · Connaître le quota restant et son renouvellement | Savoir quand déposer un autre CV | P1 |
| US-08 · Exporter les résultats visibles en CSV | Pouvoir les retrouver ou les partager | P2 |
| US-09 · Consulter des statistiques | Repérer les compétences demandées et la distribution des scores | P2 |

## 3. Fonctionnalités

### 3.1 Dépôt du CV

Accepter un seul PDF ou DOCX de 5 Mo maximum. Refuser un format ou une taille incorrects avant l’analyse. Extraire en mémoire le poste cible, les technologies, l’expérience, le lieu, les mots à exclure, les contrats et le salaire plancher lorsqu’ils sont disponibles. Afficher avant le dépôt que le contexte du CV est transmis au fournisseur de notation et que QJFit ne conserve ni le fichier, ni le texte, ni le profil extrait. Pour relancer une comparaison, déposer à nouveau le CV dans la limite quotidienne.

Avant « Lancer l’analyse », afficher le champ « Poste recherché », prérempli avec le métier détecté dans le texte visible du CV. Le visiteur peut le corriger pour cette analyse. Utiliser le poste choisi pour la collecte, la présélection et l’évaluation des missions de chaque offre. Pour évaluer l’expérience et les compétences, la notation se fonde sur le texte final du CV.

Après le choix du fichier, proposer « Voir le texte qui sera envoyé ». Cet aperçu facultatif affiche le texte exact du CV destiné au fournisseur de notation, après retrait des courriels, des numéros de téléphone français et des liens détectés. Le nom et l’adresse postale peuvent encore y figurer. Ouvrir l’aperçu ne consomme aucun essai et ne déclenche aucun appel au modèle. Le visiteur peut sélectionner un passage, par exemple son adresse postale, puis choisir « Masquer pour cette analyse ». Le passage est retiré du texte destiné au fournisseur de notation. L’aperçu se met à jour pour que le visiteur puisse vérifier le texte final sans redéposer son CV.

Si le texte sélectionné apparaît aussi ailleurs dans le CV, masquer uniquement le passage sélectionné et afficher « Ce texte apparaît aussi ailleurs dans le CV ». L’action « Voir le passage » amène le visiteur à l’autre occurrence dans son contexte. Il peut alors la masquer à son tour ou la garder visible. Pour cette première version, la détection tolère uniquement les différences de casse et d’espacement, y compris les retours à la ligne. Ainsi, une adresse reste repérable si la ville apparaît en majuscules sur la ligne suivante.

Avant de lancer l’analyse, le visiteur peut choisir « Annuler » à côté de chaque passage qu’il a masqué. Seul ce passage réapparaît dans l’aperçu. Le visiteur peut ainsi rétablir sa préférence de mobilité tout en gardant son adresse masquée.

Après un masquage ou son annulation, QJFit déduit les critères de collecte et de présélection du texte encore visible. Si le visiteur masque « 12 rue des Lilas, Lyon » et que cette adresse était le seul indice de mobilité, la signature de recherche omet la mobilité. Si « Mobilité souhaitée autour de Lyon » reste visible ailleurs dans le CV, cette préférence peut guider la recherche.

Fermer l’aperçu conserve les masquages pour l’analyse en cours. À la réouverture, le visiteur retrouve le texte tel qu’il l’a laissé.

Dès que le visiteur choisit un fichier de remplacement, désactiver « Lancer l’analyse » pendant la validation et la lecture du fichier. Réactiver le bouton après affichage du nom du CV retenu, que le remplacement ait réussi ou échoué.

Si le visiteur choisit un autre fichier pendant la lecture, seul ce dernier choix détermine le résultat du remplacement. Par exemple, avec A déjà validé, si le visiteur choisit B puis C pendant la lecture de B, ignorer tout résultat ultérieur de B, y compris une erreur. Le bouton reste désactivé jusqu’au résultat de C. Si C est accepté, afficher C. Si C est refusé, conserver A avec ses masquages.

Le remplacement prend effet une fois le format et la taille validés et le texte du nouveau CV prêt à être affiché, même si le visiteur laisse l’aperçu fermé. En cas de refus, conserver le CV précédent et ses masquages. Indiquer le motif du refus et le maintien de la sélection, par exemple « Ce fichier dépasse 5 Mo. Votre CV précédent reste sélectionné. » Si l’extraction ne fournit aucun texte lisible, appliquer la même règle. Pour un PDF, afficher « Aucun texte lisible trouvé dans ce PDF. Votre CV précédent reste sélectionné. » Afficher le nom du CV retenu près de « Lancer l’analyse ».

Quand le visiteur remplace son CV avant de lancer l’analyse, l’aperçu repart du texte du nouveau fichier et les masquages manuels du CV précédent sont effacés. Si au moins un masquage était encore actif, afficher près du bouton d’aperçu « Vous avez changé de CV. Vérifiez les passages à masquer dans le nouveau fichier. »

Avant de lancer l’analyse, le visiteur peut choisir « Retirer le CV », y compris pendant la lecture d’un fichier de remplacement. Cette action efface la sélection, l’aperçu et les masquages, puis ramène le visiteur à la zone de dépôt. Ignorer le résultat de toute lecture en cours au moment du retrait. Effacer également les critères extraits du CV retiré. Conserver les filtres choisis manuellement (période de publication, mode de travail et salaire) tant que la page reste ouverte. Ces choix restent disponibles pour le prochain dépôt.

Le visiteur peut choisir « Lancer l’analyse » directement ou après avoir vérifié l’aperçu. Même si l’aperçu est fermé, l’analyse utilise le texte qui tient compte des masquages en cours. Cette action autorise l’envoi si la présélection retient des offres à noter.

Avant de lancer une analyse, le visiteur peut préciser une période de publication (« Publiées dans les dernières 24 h / 48 h / 72 h »), un mode de travail (hybride, télétravail intégral ou sur site) et un critère de salaire. La période se mesure à partir de la date de publication chez la source. Collecter à nouveau une annonce ne la rend pas plus récente. Une offre dont la date de publication est inconnue reste admissible si le visiteur laisse la période libre. Choisir une période exclut cette offre avant notation. Chaque filtre est facultatif et indépendant. La présélection applique les critères renseignés avant de choisir les offres à envoyer au modèle. Sans critère renseigné, la présélection habituelle à partir du CV s’applique.

Si le visiteur choisit le télétravail intégral, retenir avant notation les offres qui confirment que le poste peut être exercé entièrement à distance. La seule mention « télétravail possible » est insuffisante. Sans préférence de mode de travail, une annonce dont le mode est inconnu reste admissible.

Le champ « Salaire fixe minimum (brut annuel) » exprime le minimum souhaité en euros. Comparer ce seuil à la part fixe annoncée, hors primes et rémunération variable. Ainsi, une offre à 42 000 € fixes avec un bonus sur objectifs pouvant atteindre 8 000 € est écartée pour un minimum de 45 000 €. Dès que le filtre est renseigné, sa valeur prime sur le salaire plancher extrait du CV pour la présélection. Par exemple, avec un filtre à 45 000 € et un CV mentionnant 50 000 €, une offre plafonnée à 47 000 € reste admissible sur le critère salarial. Pour une offre dont la fourchette de salaire fixe est connue, conserver l’offre si sa borne haute atteint ou dépasse le minimum souhaité et afficher la fourchette complète. Pour un minimum de 45 000 €, une offre à 40 000–50 000 € reste admissible et une offre plafonnée à 44 000 € est écartée avant notation.

Si le visiteur indique un minimum, écarter avant notation les offres sans salaire annoncé. Une estimation calculée par une plateforme ne constitue pas un salaire annoncé. Par exemple, si la plateforme estime le salaire à 45 000–55 000 € et que l’annonce ne chiffre aucun salaire, un minimum de 50 000 € écarte l’offre. Le préciser à côté du champ de saisie. Si le champ reste vide, ces offres restent admissibles.

En V1, les missions freelance rémunérées au forfait ou au tarif journalier restent admissibles sur le critère salarial lorsque le champ est vide. Un minimum de salaire fixe les écarte. Conserver le tarif dans son unité d’origine, sans conversion en salaire annuel. Le filtre par tarif journalier minimum est reporté après la V1.

### 3.2 Sources des offres

Chaque connecteur transforme une réponse externe en offres brutes. Le premier contrat produit prévoyait un connecteur nommé et une méthode `fetch(since: Date): Promise<RawJob[]>`. Le PRD 0002 introduit les critères de recherche par demande.

| Source prévue en v1 | Accès envisagé | État dans QJFit |
| --- | --- | --- |
| France Travail | API REST officielle avec identifiants client | Active |
| Welcome to the Jungle | Flux RSS public | Connecteur écrit. Activer dès validation sur un flux réel, indépendamment du lancement public |
| Adzuna | API REST européenne, quota envisagé de 250 appels/jour | Prévue |
| JSearch (RapidAPI) | Agrégation Indeed, LinkedIn et Glassdoor, budget estimé à 10 €/mois lors du cadrage | Prévue |
| HelloWork | RSS selon la catégorie, sinon analyse HTML | Prévue |

Les pistes v2 comprennent l’API partenaire LinkedIn Jobs, l’API RemoteOK et la collecte optionnelle de Leboncoin Emploi avec Playwright.

#### 3.2.1 Actualisation du vivier

Le premier cadrage prévoyait un intervalle fixe pour garder une consommation prévisible des quotas après le retrait des comptes. Le PRD 0002 remplace cet intervalle par une collecte à la demande avec fraîcheur par signature. Dans les deux modèles, consigner chaque erreur de source dans `fetch_logs` et poursuivre avec les autres sources.

#### 3.2.2 Quota de demandes

Sur l’instance publique, accorder deux essais par adresse IP et par jour civil. Les visiteurs qui utilisent la même adresse IP publique partagent ces deux essais. Si la présélection ne retient aucune offre et qu’aucun appel de notation n’a eu lieu, le solde d’essais reste inchangé. Indiquer au visiteur qu’il peut ajuster ses critères et réessayer. Lire l’adresse à partir du saut de proxy de confiance immédiat (Caddy en local, Traefik en production). Le compteur Redis associe l’IP et la date, avec expiration à minuit UTC. La lecture d’un ticket est gratuite. Au dépassement, renvoyer `429 Too Many Requests` et l’heure de remise à zéro.

Si des offres ont été envoyées en notation et qu’une défaillance du fournisseur empêche de restituer tout résultat exploitable, rendre l’essai au visiteur. Lui signaler la panne pour qu’il puisse réessayer avec les mêmes critères. Toute dépense effectivement facturée reste imputée au budget IA de l’instance.

Si la notation aboutit partiellement, restituer les résultats valides et décompter un essai. Afficher le nombre d’offres évaluées sur le nombre envoyé en notation, par exemple « 8 offres évaluées sur 10 ».

#### 3.2.3 Budget IA de l’instance publique

Au lancement, le plafond de dépense IA de l’instance publique est de 0 €. La notation utilise exclusivement la capacité gratuite du fournisseur. Lorsque ce quota est épuisé, suspendre les nouvelles analyses jusqu’au retour de capacité gratuite. Le passage à une offre payante relève d’une décision ultérieure.

Si le fournisseur de notation indique un délai avant de réessayer, suspendre les nouvelles analyses pour tous les visiteurs de l’instance publique pendant ce délai. À l’échéance, les analyses peuvent reprendre si la tranche horaire dispose encore d’appels gratuits.

Si le fournisseur signale une surcharge sans indiquer de délai, suspendre les nouvelles analyses pendant une minute. Ensuite, si les quotas le permettent, utiliser la prochaine demande d’un visiteur ayant des offres à noter pour vérifier la reprise. Seule cette demande peut appeler le fournisseur pendant la vérification. Si la notation donne un classement, même partiel, le restituer au visiteur et rouvrir les analyses aux autres visiteurs dans la limite des quotas. En cas de nouvelle surcharge, respecter le délai indiqué ou, à défaut, attendre de nouveau une minute.

Dès que QJFit connaît une suspension, la signaler avant le dépôt du CV. Si l’heure du prochain essai est connue, l’afficher. Pendant la vérification, indiquer que la reprise est en cours. Chaque visiteur conserve ses essais pendant l’attente et peut relire le classement sauvegardé sur son appareil.

Sur l’instance publique, chaque essai déclenche au plus un appel de notation. Si le nombre d’offres admissibles dépasse la capacité d’un lot, retenir les premières selon la présélection du §3.4. Avec le réglage par défaut, un lot contient jusqu’à 50 offres. Pour 80 offres admissibles et 50 évaluations valides, afficher « 50 offres analysées sur 80 admissibles ». En cas de résultat partiel, préciser aussi combien d’offres envoyées ont reçu une évaluation valide (§3.2.2).

Au lancement, réserver la moitié des appels gratuits de la journée jusqu’à 14 h, heure de Paris. À 14 h, ouvrir cette réserve. Les appels inutilisés le matin restent disponibles l’après-midi. Si la capacité du matin est consommée, annoncer avant le dépôt l’heure d’ouverture de la tranche suivante. Cette attente préserve les essais du visiteur.

#### 3.2.4 Auto-hébergement personnel

L’opérateur fournit sa propre clé IA. Le quota quotidien par IP et la réserve horaire sont configurables et désactivés par défaut pour une installation personnelle. L’opérateur peut les activer si plusieurs personnes partagent son instance. Les limites de son fournisseur continuent de s’appliquer.

### 3.3 Normalisation et dédoublonnage

| Champs | Règle |
| --- | --- |
| `title`, `company`, `location` | Intitulé, employeur et lieu normalisés |
| `contract_type` | `CDI`, `CDD`, `Freelance`, `Internship`, `Apprenticeship` ou `Other` pour un autre contrat indiqué. Un contrat omis reste inconnu. |
| `remote_policy` | `Full`, `Hybrid`, `On-site` ou `Unknown` |
| `description` | Pour la notation, sélectionner dans l’annonce complète les passages à transmettre, dans la limite de 2 000 caractères au total. Donner la priorité aux exigences explicitement éliminatoires et aux missions du poste, même en fin d’annonce. Conserver les termes de l’employeur, y compris les conditions et les alternatives qui en précisent le sens. |
| `url`, `source`, `fetched_at` | Lien de candidature d’origine, source et date de collecte |
| `published_at` | Date de publication de l’offre chez la source, lorsqu’elle est connue |
| `salary_min`, `salary_max`, `experience_min`, `experience_max` | Entiers facultatifs, expérience exprimée en années |

À la collecte, repérer les doublons possibles à partir de l’intitulé, de l’employeur et du lieu normalisés. Lorsque deux annonces ont des types de contrat connus et différents, conserver deux offres distinctes, chacune avec ses sources et son lien de candidature. Ainsi, un CDI et un CDD au même intitulé chez le même employeur dans la même ville restent filtrables séparément. Si une annonce omet le contrat, la rattacher à une offre seulement si elles partagent la même référence de poste chez l’employeur ou la même page de candidature propre au poste. Si aucun de ces indices ne permet d’identifier une seule offre, conserver l’annonce séparément avec un contrat inconnu. Pour les annonces reconnues comme doublons, garder la première offre reçue et la liste de ses sources. L’opération porte sur le vivier partagé.

Pour un même poste, dès que la fourchette publiée par l’employeur est disponible, elle prime sur celle reprise par une plateforme, quel que soit l’ordre de collecte. Utiliser cette même fourchette pour le filtrage salarial, la notation et l’affichage. Si elle modifie le salaire retenu lors d’une précédente évaluation, appliquer la règle du §2 sur les offres dont les conditions ont changé.

Pour une offre publiée sur plusieurs sources, suivre la clôture de chaque annonce. Si une source ferme son annonce et qu’une autre accepte encore les candidatures, garder l’offre admissible et diriger le visiteur vers le lien encore ouvert, y compris depuis un classement sauvegardé. Marquer l’offre « Offre clôturée » et l’écarter des prochaines analyses lorsque toutes ses sources connues ont confirmé la clôture de leur annonce. L’absence d’une annonce dans une collecte ciblée ne suffit pas à établir sa clôture.

### 3.4 Évaluation et classement

1. **Filtrer localement** selon les compétences, le métier, le lieu et le contrat du CV. Pour une région française, résoudre le département de l’offre à partir du format France Travail « XX - Ville ». Pour une ville, rechercher une correspondance littérale. Pour un poste en télétravail intégral, appliquer le critère géographique au territoire de travail autorisé par l’employeur. Ainsi, une offre rattachée à Lille et ouverte au télétravail depuis toute la France est admissible depuis Lyon. Pour le métier, rechercher d’abord le poste recherché du §3.1 dans l’intitulé de l’offre. À défaut, conserver la comparaison par trigrammes pour rapprocher les graphies voisines. Si le choix d’un modèle d’embeddings est rouvert, appliquer le protocole de comparaison hors ligne de l’[ADR 0018](../adr/0018-approximation-lexicale-des-intitules-de-poste.md#condition-dadoption-dun-modèle-local).

   Pour être admissible à la notation, au moins une source de l’offre doit décrire une mission ou une exigence du poste. Conserver dans le vivier les annonces limitées à des informations telles que l’intitulé, l’employeur et le lieu. Les écarter avant la sélection des N offres à noter. Si une source complète ensuite l’annonce avec une mission ou une exigence, réexaminer son admissibilité à la prochaine analyse.

   Pour une première recherche d’emploi, conserver les offres qui ne précisent aucun niveau d’expérience lorsque les missions correspondent au poste recherché et que les autres critères sont satisfaits. Les classer selon les missions et les compétences démontrées dans le CV. Dans l’explication, conserver la distinction entre « niveau d’expérience non précisé » et « débutant accepté ».

   En V1, une offre à l’intitulé ambigu reste admissible si elle satisfait aux filtres du visiteur et si les compétences demandées correspondent bien à celles du CV. Par exemple, pour un CV de développeur backend Python, une offre « Consultant technique » dont la mission consiste à développer des API en Python peut entrer dans le lot à noter.

   Fonder la correspondance métier sur les missions confiées à la personne qui postule. Pour ce même CV, écarter avant notation une offre de « Recruteur IT » qui mentionne Python et Django pour décrire les développeurs à recruter.

2. **Sélectionner les offres à noter** par pertinence décroissante pour le CV. À pertinence égale, placer d’abord les offres datées, de la publication la plus récente à la plus ancienne, puis les offres dont la date de publication est inconnue. Garder les N premières (50 par défaut).
3. **Noter par lots.** Envoyer une fois par lot le texte du CV en Markdown consultable dans l’aperçu du §3.1, avec les descriptions des offres et le poste recherché. Pour la note, évaluer la place du métier visé dans les missions décrites et les compétences documentées dans le texte final du CV. À CV identique, une offre principalement backend avec quelques missions de données correspond davantage à une cible backend qu’à une cible d’ingénierie des données. Si le visiteur a renseigné le filtre de salaire, transmettre ce seuil au modèle comme minimum de salaire fixe brut annuel pour la note et son explication. Comparer le fixe annoncé à ce seuil en excluant les primes et la part variable. Dans l’exemple du §3.1, le montant de 50 000 € mentionné dans le CV ne justifie ni une pénalité ni un écart signalé pour l’offre plafonnée à 47 000 €. Une compétence présentée par l’annonce comme un atout peut renforcer la note lorsque le texte final du CV la documente. Son absence du CV laisse la note inchangée. Le modèle renvoie un tableau JSON contenant par offre `job_id`, `score` (0 à 100), `summary`, `match_reasons`, `missing_skills`, `seniority_fit` et `red_flags`. La taille initiale de 10 est passée à 50 avec OpenRouter. Appliquer le plafond d’un appel du §3.2.3 sur l’instance publique. Pour les déploiements qui traitent plusieurs lots par demande, limiter à cinq appels simultanés. Valider chaque entrée et son identifiant. Journaliser avec Pino et écarter la seule entrée invalide. Une panne réseau écarte le lot concerné. [ADR 0019](../adr/0019-notation-des-offres-par-lots.md) · [ADR 0020](../adr/0020-fournisseur-de-notation-provisoire-via-openrouter.md)
   Pour une cible technique, une offre « Lead développeur » consacrée principalement au recrutement et à l’encadrement reçoit une note de correspondance plus faible, à compétences comparables, qu’une offre centrée sur la conception et le développement. Évaluer les missions décrites. L’ancienneté dans le CV ne suffit pas à déduire un souhait de management.

   Pour apprécier l’ancienneté, compter uniquement l’expérience directement liée au poste recherché. Une alternance dans le métier visé compte pour toute sa durée documentée. Par exemple, pour un poste de data analyst, expliquer « deux ans d’expérience en alternance comme data analyst » lorsque le CV atteste ces deux années. Accorder jusqu’à 3 points sur 100 au total par offre pour l’ensemble des expériences voisines dont le CV documente le lien avec les missions. Ces expériences ne contribuent pas aux années d’expérience retenues. Appliquer le plafond de 74/100, lorsqu’il est justifié, après prise en compte du bonus. Ainsi, pour un poste de data analyst, un an dans ce métier et huit ans en marketing avec une pratique du reporting donnent un an d’expérience directe. Le reporting peut justifier un léger bonus.

   Lorsqu’une annonce demande une durée minimale d’expérience, le critère est satisfait dès que l’expérience directe documentée atteint ce seuil. Par exemple, huit ans dans le métier satisfont à « au moins deux ans ». Garder l’offre admissible sur ce critère et évaluer les missions au regard du poste recherché, sans pénalité automatique de surqualification.

   Pour un projet personnel lié au poste, valoriser les compétences et les réalisations documentées. Par exemple, la maintenance d’un outil Python utilisé par une association peut étayer la pratique de Python et la maintenance en production. La date de création du projet ne suffit pas à établir une durée d’expérience professionnelle.

   Si l’annonce présente explicitement une qualification comme éliminatoire et que le texte final du CV ne permet pas de la confirmer, conserver l’offre dans les résultats si elle est par ailleurs admissible. Plafonner sa note finale à 74/100 avant le classement. Une note déjà inférieure reste inchangée.

4. **Classer les résultats** par note de correspondance décroissante (0 à 100). À note égale, reprendre l’ordre par date de publication du point 2. Chaque dépôt produit ses propres scores. Les résultats restent disponibles via le serveur pendant la durée du ticket. [ADR 0015](../adr/0015-mise-en-correspondance-anonyme-et-sans-etat.md) · [ADR 0024](../adr/0024-classement-par-note-de-correspondance.md)

### 3.5 Présentation des résultats

Au lancement public, indiquer France Travail comme source sur chaque offre issue de ce connecteur.

Lorsqu’une sauvegarde locale existe, la page de résultats propose « Effacer de cet appareil », y compris lors d’une visite ultérieure sans nouveau dépôt de CV. Cette action efface ensemble le classement sauvegardé et sa date, l’empreinte du CV et tous les identifiants d’offres mémorisés pour ce CV. Si le visiteur redépose le même CV, toutes les offres correspondant à ses critères sont de nouveau admissibles.

Dans un classement sauvegardé, garder l’offre à sa place avec sa note d’origine. Si QJFit a connaissance de sa clôture confirmée, afficher « Offre clôturée ».

Les citations du CV sont consultables pendant l’analyse. Lorsque le visiteur choisit « Garder cette analyse sur cet appareil », conserver les notes et les compétences retenues, en excluant les passages cités du CV de tous les champs sauvegardés, y compris les explications. À la réouverture du classement, présenter les résultats sans ces extraits.

La sauvegarde entière expire 30 jours après la dernière sauvegarde volontaire. La simple consultation conserve l’échéance initiale. Après expiration, la prochaine visite commence avec un suivi vide.

Au clic sur « Lancer l’analyse », la demande renvoie immédiatement un ticket opaque. L’interface affiche l’attente et consulte périodiquement ce ticket. Si le traitement est encore en cours deux minutes après le clic, indiquer que l’analyse prend plus de temps que prévu. Continuer à suivre le même ticket et afficher le classement dès qu’il est prêt. Cette attente ne déclenche aucune nouvelle demande et ne consomme aucun essai supplémentaire.

Si la connexion est interrompue après réception du ticket, reprendre automatiquement la consultation du même ticket dès le retour du réseau. Afficher le classement s’il est prêt ou poursuivre le suivi si le traitement est en cours. Si le serveur confirme que le ticket a expiré, arrêter le suivi, informer le visiteur et lui laisser le choix de lancer une nouvelle analyse.
Pour chaque offre, présenter titre, entreprise, lieu, contrat, description courte, ancienneté, raisons de correspondance, compétences demandées à confirmer, détail dépliable et lien d’origine. Colorer le badge du score en vert à partir de 75, en orange de 50 à 74, en rouge en dessous de 50. Si le classement contient au moins une offre et que la meilleure note est strictement inférieure à 50/100, conserver toutes les offres et leurs explications. Afficher au-dessus du classement « Aucune des offres analysées n’atteint 50/100 pour votre CV. »

Sous « Compétences demandées à confirmer », signaler les compétences exigées par l’annonce dont la maîtrise n’est pas établie par le texte final du CV. Réserver cette rubrique aux exigences du poste. Lorsqu’une qualification entraîne le plafond de 74/100, la nommer, préciser son caractère éliminatoire dans l’annonce et expliquer que le CV ne permet pas de la confirmer. Une mention comme « Terraform serait un plus » reste facultative. Décrire ce que les deux textes permettent de constater. Par exemple, « Terraform est exigé dans l’annonce et n’apparaît pas dans votre CV. »

Dans le détail dépliable de chaque offre, accompagner chaque compétence présentée comme acquise d’un court extrait exact du texte final du CV utilisé pour la notation. Choisir un passage qui justifie la compétence au niveau annoncé. Par exemple, « maintenance d’une API Django » étaye « pratique de Django ».

Afficher le quota quotidien restant. Présenter le classement par note du §3.4 par défaut. Le visiteur peut choisir le tri par date de publication, filtrer localement par seuil de score, sources (toutes sélectionnées initialement), contrat et télétravail (sur site, hybride, intégral), et exporter les offres visibles en CSV. Exclure les citations du CV de toutes les colonnes du CSV, y compris les explications, même si les extraits sont visibles dans le détail d’une offre au moment de l’export.

### 3.6 Fonctions retirées

Les comptes, la connexion, la vérification de courriel, la réinitialisation du mot de passe et les sessions sortent du périmètre. Le suivi des candidatures (tableau, notes et rappels) et les notifications exigeraient une identité entre les visites. L’historique des collectes relève de l’exploitation. Réintroduire un compte demanderait une nouvelle décision produit.

## 4. Confidentialité et exploitation

Le parcours public fonctionne sans compte ni cookie de session. Les offres publiques ne portent aucune donnée personnelle du visiteur. Garder les clés des sources et du modèle dans l’environnement de l’opérateur. Limiter la conservation du ticket à quelques minutes. Le quota protège les ressources communes.

Journaliser les collectes par source et produire des journaux structurés avec Pino. Le périmètre prévoit un point Prometheus `/api/metrics` pour `offers_fetched_total`, `scoring_errors_total`, `fetch_duration_seconds`, `match_requests_total` et `match_requests_rate_limited_total`.

## 5. Étapes prévues au cadrage

| Phase | Périmètre |
| --- | --- |
| 1 · MVP | Monorepo, Compose, CI/CD, France Travail comme seule source requise au lancement public, dépôt du CV, présélection et notation, tickets, quotas, résultats et procédure de déploiement VPS |
| 2 · Sources | JSearch, Adzuna, HelloWork et dédoublonnage multisource |
| 3 · Exploitation | Chaîne GitHub Actions complète, TLS Caddy/Traefik, sauvegarde du vivier par `pg_dump` en local ou sur S3, supervision UptimeRobot ou Healthcheck.io |

## 6. Critères de succès

| Indicateur | Objectif |
| --- | --- |
| Du clic sur « Lancer l’analyse » à l’affichage du classement, collecte à la demande comprise lorsqu’elle est nécessaire | Moins de 2 minutes |
| Exactitude du dédoublonnage | Plus de 95 % |
| Affichage après la fin du traitement | Moins de 300 ms |
| Offres non pertinentes parmi celles notées au moins 75 | Moins de 10 % avant le lancement public |
| Rang de l’offre choisie à l’avance pour chaque CV fictif | Parmi les cinq premiers résultats pour chaque CV avant le lancement public |
| Part des demandes rejetées pour dépassement du quota | À suivre sans cible fixe pour repérer un quota trop bas ou un usage excessif |

Avant l’ouverture au public, analyser plusieurs CV fictifs représentatifs du public cible et faire examiner par une personne chaque couple CV–offre noté au moins 75/100. Examiner au moins 30 couples distincts notés au moins 75/100, dont au moins 10 pour chacun des métiers visés par les CV : développement, données et design. Diviser le nombre de couples jugés hors sujet par le nombre total de couples examinés. Par exemple, un poste de recruteur IT proposé à un développeur Python compte comme hors sujet si les compétences Python décrivent les candidats à recruter. Ouvrir au public seulement si le taux mesuré est strictement inférieur à 10 %. Sur 30 couples examinés, deux offres hors sujet satisfont au seuil (6,7 %) et trois le font manquer (10 %). Tant que le minimum requis pour un métier manque, le critère reste à vérifier.

Pour chaque CV fictif du test, faire choisir par une personne, avant de lancer l’analyse, une offre du vivier particulièrement adaptée au profil et aux critères de la recherche. Vérifier sa position dans le classement présenté au visiteur. Pour ouvrir au public, chaque offre choisie doit figurer parmi les cinq premiers résultats de son CV. Une offre écartée en présélection, absente des résultats ou classée au-delà du cinquième rang fait échouer ce second critère.

Avant le lancement, reprendre ce contrôle avec deux CV fictifs dont seul le nom diffère. Utiliser le même ensemble d’offres, les mêmes filtres et les mêmes réglages de notation pour les deux analyses. Choisir à l’avance la même offre pertinente pour les deux CV. Elle doit figurer parmi les cinq premiers résultats des deux classements.

Pendant cette revue humaine, vérifier chaque qualification attribuée au visiteur dans les explications examinées en la confrontant au texte final du CV utilisé pour la notation. Une seule attribution sans appui dans ce texte bloque le lancement, même si le classement est pertinent. Par exemple, la mention « Python » ne justifie pas « cinq ans d’expérience en Python ».

Conserver les CV fictifs, un jeu fixe d’offres et les offres pertinentes choisies à l’avance. Avant chaque changement de modèle de notation en production, rejouer sur ce jeu les quatre contrôles de lancement : taux d’offres hors sujet, rang des offres attendues, comparaison des deux CV dont seul le nom diffère et fidélité des qualifications attribuées au texte final du CV. Mettre le modèle remplaçant en service uniquement si les quatre contrôles satisfont aux mêmes critères qu’au lancement.
