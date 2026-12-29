import { deepStrictEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { collectInvestors } from '../target/src/investors.ts';

test('FIX-01 trims, discards blanks and deduplicates in first-seen order', () => {
  deepStrictEqual(collectInvestors([
    { investors: [' Cedar Test Ventures ', '', 'Harbor Test Fund'] },
    { investors: ['Cedar Test Ventures', '   ', 'Maple Test Partners'] },
  ]), ['Cedar Test Ventures', 'Harbor Test Fund', 'Maple Test Partners']);
});

test('FIX-02 preserves numeric-prefix investor names', () => {
  deepStrictEqual(collectInvestors([
    { investors: ['42 North Test Capital', 'Cedar Test Ventures'] },
    { investors: ['42 North Test Capital'] },
  ]), ['42 North Test Capital', 'Cedar Test Ventures']);
});

test('FIX-03 returns an empty list for absent investors', () => {
  deepStrictEqual(collectInvestors([]), []);
  deepStrictEqual(collectInvestors([{ investors: [] }]), []);
});
