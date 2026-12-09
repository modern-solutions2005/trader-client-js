import { describe, expect, it } from 'vitest';

import { InitAssembler } from './init.js';

describe('InitAssembler', () => {
  it('merges both streams', () => {
    const init = new InitAssembler();

    expect(
      init.push('part', {
        count: 2,
        index: 0,
        data: {
          IP: '10.0.0.1',
          I18nVersion: 3,
          Client: {
            Info: { ClientId: 4 },
            Money: { Balance: 10, Bonus: 0, Credit: 0 },
          },
          Orders: {
            fields: ['Ticket', 'SymbolId'],
            data: [[11, 1]],
          },
        },
      }),
    ).toBeUndefined();

    expect(
      init.push('extra', {
        count: 2,
        index: 0,
        data: {
          Symbols: { '1': { Id: 1, Name: 'EURUSD' } },
        },
      }),
    ).toBeUndefined();

    expect(
      init.push('extra', {
        count: 2,
        index: 1,
        data: {
          Symbols: { '2': { Id: 2, Name: 'GBPUSD' } },
        },
      }),
    ).toBeUndefined();

    const snapshot = init.push('part', {
      count: 2,
      index: 1,
      data: {
        ServerTime: 50,
        HistoryPackageSize: 200,
        TradingAccounts: [{ Id: 3, Name: 'main' }],
      },
    });

    expect(snapshot).toMatchObject({
      ip: '10.0.0.1',
      I18nVersion: 3,
      serverTime: 50,
      historyPackageSize: 200,
      client: {
        Info: { ClientId: 4 },
        Money: { Balance: 10, Bonus: 0, Credit: 0 },
      },
      orders: [{ Ticket: 11, SymbolId: 1 }],
      tradingAccounts: [{ Id: 3, Name: 'main' }],
      symbols: {
        '1': { Id: 1, Name: 'EURUSD' },
        '2': { Id: 2, Name: 'GBPUSD' },
      },
    });
  });

  it('does not treat a repeated chunk index as a new part', () => {
    const init = new InitAssembler();
    const chunk = {
      count: 2,
      index: 0,
      data: { IP: '10.0.0.1', Orders: [], Quotes: {} },
    };

    expect(init.push('part', chunk)).toBeUndefined();
    expect(init.push('part', chunk)).toBeUndefined();
    expect(
      init.push('extra', {
        count: 1,
        index: 0,
        data: { Symbols: {}, Currencies: {} },
      }),
    ).toBeUndefined();
  });
});
