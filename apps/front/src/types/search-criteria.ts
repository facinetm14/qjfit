export interface SearchCriteria {
  readonly targetRole?: string;
  readonly publishedWithinHours?: '24' | '48' | '72';
  readonly remotePolicy?: 'Full' | 'Hybrid' | 'OnSite';
  readonly minimumSalary?: number;
}
