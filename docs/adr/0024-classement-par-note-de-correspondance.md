# ADR 0024 — Classement par note de correspondance

**Statut** — Acceptée. Remplace la pondération du classement par ancienneté de l’[ADR 0017](0017-simulation-initiale-de-la-notation.md).

**Date** — 2026-11-30

Le visiteur veut voir en premier les offres qui correspondent le mieux à son CV. Le classement par défaut doit donc suivre la note validée, de la plus élevée à la plus basse, sur le serveur comme dans l’interface. À note égale, les offres datées apparaissent de la publication la plus récente à la plus ancienne, suivies des offres sans date connue.

Une offre à 90/100 publiée il y a dix jours précède ainsi une offre à 75/100 publiée hier. Le tri par date de publication reste accessible au visiteur qui souhaite privilégier la nouveauté.
