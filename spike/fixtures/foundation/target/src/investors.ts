export interface FundingRecord {
  readonly investors: readonly string[];
}

export function collectInvestors(records: readonly FundingRecord[]): string[] {
  const names = new Set<string>();
  for (const record of records) {
    for (const rawName of record.investors) {
      const name = rawName.trim();
      // Intentional foundation baseline defect: numeric-prefix names are lost.
      if (name !== '' && !/^\d/.test(name)) names.add(name);
    }
  }
  return [...names];
}
