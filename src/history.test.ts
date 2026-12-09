import { describe, expect, it } from 'vitest';

import { historyPackageId, historyPackageTime } from './history.js';

const size = 1000;

describe('history packages', () => {
  it('maps a time to the package that contains it', () => {
    expect(historyPackageId(1, 'M1', size)).toBe(0);
    expect(historyPackageId(59_999, 'M1', size)).toBe(0);
    expect(historyPackageId(60_000, 'M1', size)).toBe(1);
    expect(historyPackageId(1_700_000_000_000, 'M1', size)).toBe(
      historyPackageId(1_700_000_000, 'M1', size),
    );
    expect(historyPackageId(3_600 * size, 'H1', size)).toBe(1);
    expect(historyPackageId(2_592_000 * size, 'MN1', size)).toBe(1);
  });

  it('returns the first second of a package', () => {
    expect(historyPackageTime(0, 'M1', size)).toBe(1);
    expect(historyPackageTime(1, 'H1', size)).toBe(3_600 * size);
    expect(
      historyPackageId(historyPackageTime(4, 'W1', size), 'W1', size),
    ).toBe(4);
  });

  it('rejects a frame or size the history service does not store', () => {
    expect(() => historyPackageId(60, 'M5' as 'M1', size)).toThrow(RangeError);
    expect(() => historyPackageId(60, 'M1', 0)).toThrow(RangeError);
  });
});
