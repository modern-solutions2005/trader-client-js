import { afterEach, describe, expect, it, vi } from 'vitest';

import { TerminalClient } from './client.js';
import { TerminalError } from './errors.js';
import type { SocketLike } from './transport.js';

class FakeSocket implements SocketLike {
  static sockets: FakeSocket[] = [];

  readyState = 0;

  sent: string[] = [];

  onopen: ((event: unknown) => void) | null = null;

  onmessage: ((event: { data: unknown }) => void) | null = null;

  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;

  onerror: ((event: unknown) => void) | null = null;

  constructor(readonly url: string) {
    FakeSocket.sockets.push(this);
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = 3;
    this.onclose?.({ code: 1000, reason: '' });
  }

  push(frame: unknown): void {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }

  serverClose(): void {
    this.readyState = 3;
    this.onclose?.({ code: 1006, reason: '' });
  }
}

const feedInit = (socket: FakeSocket) => {
  socket.push([
    'initPart',
    [
      {
        count: 1,
        index: 0,
        data: {
          IP: '10.0.0.8',
          ServerTime: 20,
          HistoryPackageSize: 100,
          Client: {
            Info: { ClientId: 5, Email: 'a@b.c' },
            Money: { Balance: 100, Bonus: 0, Credit: 0 },
          },
          TradingAccounts: { fields: ['Id', 'Name'], data: [[4, 'main']] },
          Orders: [],
          Quotes: {},
        },
      },
    ],
  ]);
  socket.push([
    'initExtra',
    [
      {
        count: 1,
        index: 0,
        data: {
          Symbols: { '1': { Id: 1, Name: 'EURUSD' } },
          Currencies: {},
        },
      },
    ],
  ]);
};

const clientWith = (extra?: {
  fetch?: typeof fetch;
  schedule?: (fn: () => void, ms: number) => () => void;
}) =>
  new TerminalClient({
    url: 'https://broker.example',
    pingInterval: 0,
    fetch: extra?.fetch,
    schedule: extra?.schedule,
    socketFactory: (url) => new FakeSocket(url),
  });

describe('TerminalClient', () => {
  afterEach(() => {
    FakeSocket.sockets = [];
  });

  it('resolves connect from the cookie session', async () => {
    const client = clientWith();
    const pending = client.connect();
    const socket = FakeSocket.sockets[0];
    expect(socket?.url).toBe(
      'wss://broker.example/websockets?session=trader&lang=en',
    );
    socket?.open();
    feedInit(socket!);

    const snapshot = await pending;
    expect(snapshot.client).toEqual({
      Info: { ClientId: 5, Email: 'a@b.c' },
      Money: { Balance: 100, Bonus: 0, Credit: 0 },
    });
    expect(snapshot.tradingAccounts).toEqual([{ Id: 4, Name: 'main' }]);
    client.destroy();
  });

  it('rejects connect when the server sends the login redirect', async () => {
    const client = clientWith();
    const pending = client.connect();
    const socket = FakeSocket.sockets[0]!;
    socket.open();
    socket.push(['Redirect', ['/auth/login']]);

    await expect(pending).rejects.toBeInstanceOf(TerminalError);
    await expect(pending).rejects.toMatchObject({ key: 'Unauthorized' });
    client.destroy();
  });

  it('posts login, then opens the socket', async () => {
    const fetch = vi.fn(async () => ({
      status: 200,
      json: async () => ({ status: 'ok', url: '/app/' }),
    }));
    const client = clientWith({
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    const pending = client.login({ login: 'a@b.c', password: 'secret' });

    await vi.waitFor(() => {
      expect(FakeSocket.sockets).toHaveLength(1);
    });
    expect(fetch).toHaveBeenCalledWith(
      'https://broker.example/login',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );

    const socket = FakeSocket.sockets[0]!;
    socket.open();
    feedInit(socket);
    await expect(pending).resolves.toMatchObject({ ip: '10.0.0.8' });
    client.destroy();
  });

  it('does not open a socket when login fails', async () => {
    const fetch = vi.fn(async () => ({
      status: 200,
      json: async () => ({ status: 'error' }),
    }));
    const client = clientWith({
      fetch: fetch as unknown as typeof globalThis.fetch,
    });

    await expect(
      client.login({ login: 'a@b.c', password: 'secret' }),
    ).rejects.toMatchObject({ key: 'Login' });
    expect(FakeSocket.sockets).toHaveLength(0);
    client.destroy();
  });

  it('acks order notifications', async () => {
    const client = clientWith();
    const orders: unknown[] = [];
    const notifies: unknown[] = [];
    client.on('order', (message) => orders.push(message));
    client.on('notify', (message) => notifies.push(message));

    const pending = client.connect();
    const socket = FakeSocket.sockets[0]!;
    socket.open();
    feedInit(socket);
    await pending;

    socket.push([
      'TradeServerNotify',
      [{ Cmd: 'NotifyOrderOpen', Result: { Ticket: 9 }, DeliveryReport: 15 }],
    ]);
    socket.push([
      'OrderServerMessage',
      [{ Error: { Key: 'OffQuotes', Message: '', Args: {} } }],
    ]);

    socket.push([
      'TradeServerNotify',
      [
        {
          Cmd: 'NotifyChangeTradingAccount',
          Result: {
            Id: 4,
            SymbolSettings: {
              fields: ['SymbolId', 'MarkupAsk'],
              data: [[1, 3]],
            },
          },
        },
      ],
    ]);

    expect(JSON.parse(socket.sent.at(-1) ?? '')).toEqual(['Delivered', [15]]);
    expect(notifies).toEqual([
      { Cmd: 'NotifyOrderOpen', Result: { Ticket: 9 }, DeliveryReport: 15 },
      {
        Cmd: 'NotifyChangeTradingAccount',
        Result: { Id: 4, SymbolSettings: [{ SymbolId: 1, MarkupAsk: 3 }] },
      },
    ]);
    expect(orders).toEqual([
      { Error: { Key: 'OffQuotes', Message: '', Args: {} } },
    ]);
    client.destroy();
  });

  it('unwraps both callback styles', async () => {
    const client = clientWith();
    const pending = client.connect();
    const socket = FakeSocket.sockets[0]!;
    socket.open();
    feedInit(socket);
    await pending;

    const opened = client.orderOpen({
      SymbolId: 1,
      Volume: 100,
      TradeCmd: 0,
    });
    const frame = JSON.parse(socket.sent.at(-1) ?? '') as [
      string,
      unknown[],
      number,
    ];
    expect(frame[0]).toBe('OrderOpen');
    expect(frame[1]).toEqual([{ SymbolId: 1, Volume: 100, TradeCmd: 0 }]);
    socket.push(['cb', [null, { Orders: [{ Ticket: 3 }] }], frame[2]]);
    await expect(opened).resolves.toEqual({ Orders: [{ Ticket: 3 }] });

    const lang = client.changeLang('ru');
    const langFrame = JSON.parse(socket.sent.at(-1) ?? '') as [
      string,
      unknown[],
      number,
    ];
    socket.push([
      'cb',
      [{ Error: { Key: 'Forbidden', Message: 'no', Args: {} } }],
      langFrame[2],
    ]);
    await expect(lang).rejects.toMatchObject({
      key: 'Forbidden',
      message: 'no',
    });
    client.destroy();
  });

  it('reconnects and emits reconnected', async () => {
    let retry: (() => void) | undefined;
    const client = clientWith({
      schedule: (fn) => {
        retry = fn;
        return () => {
          retry = undefined;
        };
      },
    });
    const snapshots: string[] = [];
    client.on('ready', () => snapshots.push('ready'));
    client.on('reconnected', () => snapshots.push('reconnected'));

    const pending = client.connect();
    const first = FakeSocket.sockets[0]!;
    first.open();
    feedInit(first);
    await pending;

    first.serverClose();
    retry?.();
    const second = FakeSocket.sockets[1]!;
    second.open();
    feedInit(second);

    await vi.waitFor(() => {
      expect(snapshots).toEqual(['ready', 'reconnected']);
    });
    client.destroy();
  });

  it('reconnects when init stalls after a reconnect', async () => {
    const timers: { fn: () => void; ms: number; active: boolean }[] = [];
    const runNext = (ms: number) => {
      const timer = timers.find((item) => item.active && item.ms === ms);
      expect(timer).toBeDefined();
      timer!.active = false;
      timer!.fn();
    };
    const client = clientWith({
      schedule: (fn, ms) => {
        const timer = { fn, ms, active: true };
        timers.push(timer);
        return () => {
          timer.active = false;
        };
      },
    });
    const attempts: number[] = [];
    client.on('reconnecting', (attempt) => attempts.push(attempt));

    const pending = client.connect();
    const first = FakeSocket.sockets[0]!;
    first.open();
    feedInit(first);
    await pending;

    first.serverClose();
    runNext(1000);
    const second = FakeSocket.sockets[1]!;
    second.open();
    runNext(30_000);

    expect(second.readyState).toBe(3);
    runNext(1000);
    const third = FakeSocket.sockets[2]!;
    const snapshots: string[] = [];
    client.on('reconnected', () => snapshots.push('reconnected'));
    third.open();
    feedInit(third);

    expect(attempts).toEqual([1, 1]);
    expect(snapshots).toEqual(['reconnected']);
    client.destroy();
  });

  it('passes a trading account notify without a result', async () => {
    const client = clientWith();
    const notifies: unknown[] = [];
    client.on('notify', (message) => notifies.push(message));
    const pending = client.connect();
    const socket = FakeSocket.sockets[0]!;
    socket.open();
    feedInit(socket);
    await pending;

    expect(() =>
      socket.push([
        'TradeServerNotify',
        [{ Cmd: 'NotifyChangeTradingAccount' }],
      ]),
    ).not.toThrow();
    expect(notifies).toEqual([{ Cmd: 'NotifyChangeTradingAccount' }]);
    client.destroy();
  });

  it('drops an unhandled notification', async () => {
    const client = clientWith();
    const notifies: unknown[] = [];
    client.on('notify', (message) => notifies.push(message));
    const pending = client.connect();
    const socket = FakeSocket.sockets[0]!;
    socket.open();
    feedInit(socket);
    await pending;

    socket.push(['CheckPong', [1]]);
    socket.push([
      'TradeServerNotify',
      [{ Cmd: 'NotifyUnused', Result: {}, DeliveryReport: 7 }],
    ]);
    socket.push([
      'TradeServerNotify',
      [{ Cmd: 'NotifyBalanceChanged', Result: { Balance: 10 } }],
    ]);

    expect(notifies).toEqual([
      { Cmd: 'NotifyBalanceChanged', Result: { Balance: 10 } },
    ]);
    expect(socket.sent.map((frame) => JSON.parse(frame))).toContainEqual([
      'Delivered',
      [7],
    ]);
    client.destroy();
  });

  it('rejects a connect that never receives init', async () => {
    let fire: (() => void) | undefined;
    const client = clientWith({
      schedule: (fn) => {
        fire = fn;
        return () => {
          fire = undefined;
        };
      },
    });
    const pending = client.connect();
    FakeSocket.sockets[0]?.open();
    fire?.();

    await expect(pending).rejects.toMatchObject({ key: 'ConnectTimeout' });
    client.destroy();
  });

  it('rejects the previous connect when a new one starts', async () => {
    const client = clientWith();
    const first = client.connect();
    const second = client.connect();

    await expect(first).rejects.toMatchObject({ key: 'Closed' });
    const socket = FakeSocket.sockets.at(-1)!;
    socket.open();
    feedInit(socket);
    await expect(second).resolves.toMatchObject({ ip: '10.0.0.8' });
    client.destroy();
  });

  it('rejects a pending connect on destroy', async () => {
    const client = clientWith();
    const pending = client.connect();
    client.destroy();

    await expect(pending).rejects.toMatchObject({ key: 'Closed' });
  });

  it('calls a server method without a wrapper', async () => {
    const client = clientWith();
    const pending = client.connect();
    const socket = FakeSocket.sockets[0]!;
    socket.open();
    feedInit(socket);
    await pending;

    const opened = client.callNode<{ Ticket: number }>('OrderOpen', {
      SymbolId: 1,
    });
    const nodeFrame = JSON.parse(socket.sent.at(-1) ?? '') as [
      string,
      unknown[],
      number,
    ];
    expect(nodeFrame[0]).toBe('OrderOpen');
    expect(nodeFrame[1]).toEqual([{ SymbolId: 1 }]);
    socket.push(['cb', [null, { Ticket: 8 }], nodeFrame[2]]);
    await expect(opened).resolves.toEqual({ Ticket: 8 });

    const read = client.callResult<boolean>('MessageRead', 4);
    const resultFrame = JSON.parse(socket.sent.at(-1) ?? '') as [
      string,
      unknown[],
      number,
    ];
    expect(resultFrame[1]).toEqual([4]);
    socket.push(['cb', [{ Result: true }], resultFrame[2]]);
    await expect(read).resolves.toBe(true);

    client.send('SubscribeQuote', [{ Symbols: [1] }]);
    expect(JSON.parse(socket.sent.at(-1) ?? '')).toEqual([
      'SubscribeQuote',
      [{ Symbols: [1] }],
    ]);
    client.destroy();
  });

  it('rejects requests sent before the socket is open', async () => {
    const client = clientWith();
    const pending = client.connect();

    await expect(
      client.orderOpen({ SymbolId: 1, Volume: 100, TradeCmd: 0 }),
    ).rejects.toMatchObject({ key: 'Closed' });
    expect(() => client.ordersClose({ Orders: [{ Ticket: 1 }] })).toThrow(
      TerminalError,
    );

    client.destroy();
    await expect(pending).rejects.toMatchObject({ key: 'Closed' });
  });

  it('turns an empty quotes history into an empty list', async () => {
    const client = clientWith();
    const pending = client.connect();
    const socket = FakeSocket.sockets[0]!;
    socket.open();
    feedInit(socket);
    await pending;

    const bars = client.quotesHistory(1, 'M1', 0);
    const frame = JSON.parse(socket.sent.at(-1) ?? '') as [
      string,
      unknown[],
      number,
    ];
    expect(frame[0]).toBe('QuotesHistory');
    socket.push(['cb', [null, null], frame[2]]);
    await expect(bars).resolves.toEqual([]);
    client.destroy();
  });

  it('rejects login when the response is not JSON', async () => {
    const fetch = vi.fn(async () => ({
      status: 502,
      json: async () => {
        throw new SyntaxError('not json');
      },
    }));
    const client = clientWith({
      fetch: fetch as unknown as typeof globalThis.fetch,
    });

    await expect(
      client.login({ login: 'a@b.c', password: 'secret' }),
    ).rejects.toMatchObject({ key: 'Login' });
    expect(FakeSocket.sockets).toHaveLength(0);
    client.destroy();
  });

  it('rejects an account id the server cannot store', async () => {
    const fetch = vi.fn();
    const client = clientWith({
      fetch: fetch as unknown as typeof globalThis.fetch,
    });

    await expect(client.useAccount(0)).rejects.toMatchObject({
      key: 'TradingAccount',
    });
    await expect(client.useAccount(1.5)).rejects.toMatchObject({
      key: 'TradingAccount',
    });
    expect(fetch).not.toHaveBeenCalled();
    client.destroy();
  });
});
