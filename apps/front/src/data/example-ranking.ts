import type { MatchedJob } from '../types/job.js';

export const EXAMPLE_CV = 'Développeuse backend à Nantes. Trois ans de développement en Python. Maintenance d’une API Django. Optimisation de requêtes PostgreSQL.';

const shared = { source: 'france-travail', full: '', url: '' } as const;

export const EXAMPLE_RANKING: readonly MatchedJob[] = [
  {
    ...shared,
    id: 'sillage',
    title: 'Développeuse backend Python',
    company: 'Atelier Sillage',
    location: 'Nantes',
    remote: 'Hybrid',
    contract: 'CDI',
    publishedAt: '2026-11-26T12:00:00Z',
    daysAgo: 2,
    score: 92,
    summary: 'Faire évoluer l’API de gestion des expéditions.',
    reasons: ['La maintenance d’une API Django correspond au cœur des missions. Les trois ans de pratique Python couvrent l’expérience demandée.'],
    citation: 'Maintenance d’une API Django.',
    gaps: ['L’annonce demande de rédiger des tests avec pytest. Le CV ne précise pas l’outil utilisé.'],
  },
  {
    ...shared,
    id: 'rivage',
    title: 'Ingénieure logiciel Python',
    company: 'Maison Rivage',
    location: 'Rennes',
    remote: 'Full',
    contract: 'CDI',
    publishedAt: '2026-11-28T12:00:00Z',
    daysAgo: 0,
    score: 84,
    summary: 'Développer les services de traitement de données de vente.',
    reasons: ['La pratique de Python et de PostgreSQL répond aux besoins du poste, ouvert dès deux ans d’expérience.'],
    citation: 'Optimisation de requêtes PostgreSQL.',
    gaps: ['Le déploiement sur AWS est demandé. Le CV ne documente pas cette pratique.'],
  },
  {
    ...shared,
    id: 'orme',
    title: 'Développeuse full stack',
    company: 'Bureau Orme',
    location: 'Nantes',
    remote: 'OnSite',
    contract: 'CDD',
    publishedAt: '2026-11-27T12:00:00Z',
    daysAgo: 1,
    score: 68,
    summary: 'Construire les écrans de suivi et maintenir les services Python.',
    reasons: ['La partie backend correspond à l’expérience documentée. La moitié des missions porte sur les écrans React.'],
    citation: 'Trois ans de développement en Python.',
    gaps: ['React est exigé pour les missions frontend et ne figure pas dans le CV.'],
  },
];
