export interface SearchCriteria {
  readonly targetRole?: string;
  readonly publishedWithinHours?: '24' | '48' | '72' | undefined;
  readonly remotePolicy?: 'Full' | 'Hybrid' | 'OnSite' | undefined;
  readonly minimumSalary?: number | undefined;
}
