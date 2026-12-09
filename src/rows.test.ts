import { describe, expect, it } from 'vitest';

import { toBar, toDepthFrame, toQuoteTick, toQuoteTicks } from './rows.js';

describe('rows', () => {
  it('restores bar prices from the AskHigh delta', () => {
    expect(toBar([60, 2, 16, 3, 1, 9, 6, 4, 7, 5, 9, 9])).toEqual({
      Time: 60,
      AskOpen: 14,
      AskHigh: 16,
      AskLow: 13,
      AskClose: 15,
      AskVolume: 9,
      BidOpen: 10,
      BidHigh: 12,
      BidLow: 9,
      BidClose: 11,
      BidVolume: 9,
      TicksVolume: 9,
    });
  });

  it('reads a quote tick and a batch', () => {
    expect(toQuoteTick([4, 1000, 12, 11])).toEqual({
      SymbolId: 4,
      Time: 1000,
      Ask: 12,
      Bid: 11,
    });
    expect(
      toQuoteTicks([
        [4, 1000, 12, 11],
        [5, 1001, 20, 19],
      ]),
    ).toHaveLength(2);
  });

  it('reads a depth snapshot and a diff', () => {
    expect(
      toDepthFrame([1, 3, 50, 0, [[110, 2, 7, 0]], [[100, 1, 8, 0]], 'ab', 2]),
    ).toMatchObject({
      SymbolId: 1,
      Kind: 0,
      Epoch: 2,
      Asks: [{ Price: 110, Volume: 2, Ticket: 7, Type: 0 }],
    });
    expect(
      toDepthFrame([1, 4, 51, 1, [[0, 110, 2, 7, 0]], [], 'cd']),
    ).toMatchObject({
      Kind: 1,
      Asks: [{ Op: 0, Price: 110, Volume: 2, Ticket: 7, Type: 0 }],
    });
  });
});
