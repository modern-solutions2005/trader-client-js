import { Emitter } from './emitter.js';
import {
  TerminalError,
  toTerminalError,
  unwrapNode,
  unwrapResult,
} from './errors.js';
import type { HistoryTimeFrame } from './history.js';
import { InitAssembler, symbolSettingsOf, symbolsOf } from './init.js';
import { toBars, toDepthFrames, toQuoteTicks } from './rows.js';
import { unpack, unpackIfStruct } from './struct.js';
import { Transport, type SocketFactory } from './transport.js';
import type { ClientSession } from './types/account.js';
import type {
  NotifyOrderCommand,
  TerminalEvents,
  TradeNotify,
} from './types/events.js';
import type {
  BrokerMessageSenders,
  BrokerMessagesPage,
  MessagesRequest,
} from './types/messages.js';
import type { Bar, Currency, SymbolSet } from './types/market.js';
import type {
  Order,
  OrderCloseRequest,
  OrderCloseResult,
  OrderDeleteRequest,
  OrderFlagResult,
  OrderModifyRequest,
  OrderOpenRequest,
  OrderOpenResult,
  OrderTransferRequest,
  OrdersCloseRequest,
} from './types/orders.js';
import type { TerminalSnapshot } from './types/snapshot.js';

const PING_MS = 20_000;

const SESSION_TIMEOUT_MS = 30_000;

/** Reject a list that is not exactly the union `Expected`, including a missing member. */
const exact =
  <Expected extends string>() =>
  <const Actual extends readonly Expected[]>(
    values: Exclude<Expected, Actual[number]> extends never ? Actual : never,
  ) =>
    values;

const orderNotify = exact<NotifyOrderCommand>()([
  'NotifyOrderOpen',
  'NotifyOrderModify',
  'NotifyOrderDelete',
  'NotifyOrderClose',
  'NotifyOrderPartialCloseChild',
]);

const otherNotify = exact<Exclude<TradeNotify['Cmd'], NotifyOrderCommand>>()([
  'NotifyBalanceChanged',
  'NotifyBonusChanged',
  'NotifyCreditChanged',
  'NotifyClient',
  'NotifyChangeClient',
  'NotifyChangeTradingAccount',
  'NotifyChangeDisplayName',
  'NotifyChangeClientStatus',
  'NotifyChangeClientSort',
  'NotifyTraderLogin',
  'NotifyTraderLogout',
  'NotifyTraderDisconnect',
  'NotifyMessage',
  'NotifyTraderReload',
  'NotifyClientSessions',
]);

const TRADE_NOTIFY: ReadonlySet<string> = new Set([
  ...orderNotify,
  ...otherNotify,
]);

export type TerminalClientOptions = {
  /** Terminal origin, `https://host` or `wss://host`. */
  url: string;
  lang?: string;
  fetch?: typeof fetch;
  socketFactory?: SocketFactory;
  schedule?: (fn: () => void, ms: number) => () => void;
  requestTimeout?: number;
  reconnectionAttempts?: number;
  /** Set to 0 in tests. Default is 20 seconds. */
  pingInterval?: number;
};

/** HTTP origin and the trader websocket URL. `lang` is a query parameter. */
const endpoints = (raw: string, lang: string) => {
  const url = new URL(raw);
  const secure = url.protocol === 'https:' || url.protocol === 'wss:';
  const httpBase = `${secure ? 'https:' : 'http:'}//${url.host}`;
  const wsUrl = `${secure ? 'wss:' : 'ws:'}//${url.host}/websockets?session=trader&lang=${encodeURIComponent(lang)}`;
  return { httpBase, wsUrl };
};

/** `/auth`, `/logout`, kickout and a bad token end the session. */
const isFatalRedirect = (url: string): boolean =>
  url.startsWith('/auth') ||
  url.startsWith('/logout') ||
  url.includes('/error/Kickout') ||
  url.includes('/error/Token');

/** `initPart` or `initExtra` chunk with a numeric `count` and `index`. */
const isInitChunk = (
  value: unknown,
): value is { count: number; index: number; data: Record<string, unknown> } => {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const chunk = value as { count?: unknown; index?: unknown; data?: unknown };
  return (
    typeof chunk.count === 'number' &&
    typeof chunk.index === 'number' &&
    !!chunk.data &&
    typeof chunk.data === 'object' &&
    !Array.isArray(chunk.data)
  );
};

/** Plain object, or `undefined` for `null`, arrays and scalars. */
const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : undefined;

/** `Cmd` is a notification this client emits. The rest of the payload is not checked. */
const isTradeNotify = (value: unknown): value is TradeNotify => {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const cmd = (value as { Cmd?: unknown }).Cmd;
  return typeof cmd === 'string' && TRADE_NOTIFY.has(cmd);
};

/**
 * Browser client for one trader session.
 * The page must be on the same site as the terminal: the JWT cookie is httpOnly.
 */
export class TerminalClient extends Emitter<TerminalEvents> {
  private readonly httpBase: string;

  private readonly fetchImpl: typeof fetch;

  private readonly transport: Transport;

  private readonly init = new InitAssembler();

  private readonly pingInterval: number;

  private readonly schedule: (fn: () => void, ms: number) => () => void;

  private pingTimer?: ReturnType<typeof setInterval>;

  private cancelSessionTimer?: () => void;

  private resolve?: (snapshot: TerminalSnapshot) => void;

  private reject?: (error: TerminalError) => void;

  private sessionEmit: 'ready' | 'reconnected' = 'ready';

  private settled = false;

  private snapshot?: TerminalSnapshot;

  /** Does not connect. `url` is the terminal origin, `https://host` or `wss://host`. */
  constructor(options: TerminalClientOptions) {
    super();
    const lang = options.lang ?? 'en';
    const points = endpoints(options.url, lang);
    this.httpBase = points.httpBase;
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.pingInterval = options.pingInterval ?? PING_MS;
    this.schedule =
      options.schedule ??
      ((fn, ms) => {
        const timer = setTimeout(fn, ms);
        return () => clearTimeout(timer);
      });
    this.transport = new Transport({
      url: points.wsUrl,
      socketFactory: options.socketFactory,
      schedule: this.schedule,
      requestTimeout: options.requestTimeout,
      reconnectionAttempts: options.reconnectionAttempts,
    });

    this.transport.on('open', () => {
      this.settled = false;
      this.init.reset();
      this.armSessionTimer();
      this.emit('open', undefined);
    });
    this.transport.on('close', (info) => {
      this.stopPing();
      this.emit('close', info);
      if (this.reject && !this.transport.hasOpened) {
        this.fail(new TerminalError('Closed'));
      }
    });
    this.transport.on('reconnecting', (attempt) => {
      this.sessionEmit = 'reconnected';
      this.emit('reconnecting', attempt);
    });
    this.transport.on('error', (error) => {
      if (error.key === 'ReconnectFailed') {
        this.fail(error);
      }
    });
    this.transport.on('event', ({ name, args }) => {
      this.onEvent(name, args);
    });
  }

  /** Latest initial data, or `undefined` before the first init completes. */
  get current(): TerminalSnapshot | undefined {
    return this.snapshot;
  }

  /**
   * Open the socket and resolve once both init streams have finished.
   *
   * @throws {TerminalError} `Unauthorized`, `Redirect`, `ConnectTimeout`, `Closed`, `ReconnectFailed`.
   */
  connect(): Promise<TerminalSnapshot> {
    return this.openSession('ready');
  }

  /**
   * `POST /login` with the cookie jar, then {@link connect}.
   * The JWT stays httpOnly and is never returned.
   *
   * @throws {TerminalError} `Login` when the response is not a successful login.
   */
  async login(input: {
    login: string;
    password: string;
  }): Promise<TerminalSnapshot> {
    const response = await this.fetchImpl(`${this.httpBase}/login`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        login: input.login,
        password: input.password,
        session: 'trader',
      }),
    });

    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch {
      throw new TerminalError('Login', 'Invalid response');
    }
    const body = asRecord(parsed);
    if (!body) {
      throw new TerminalError('Login', 'Invalid response');
    }
    if (body.status !== 'ok') {
      throw loginError(body);
    }

    return this.connect();
  }

  /**
   * `GET /trading-account/set/:id`, then a new socket.
   * The server stores the choice in the host-only `anid` cookie.
   * An opaque redirect (`status` 0) counts as success, and the result is that account's initial data.
   *
   * @throws {TerminalError} `TradingAccount` for an id below 1 or a failed response.
   */
  async useAccount(tradingAccountId: number): Promise<TerminalSnapshot> {
    if (!Number.isInteger(tradingAccountId) || tradingAccountId < 1) {
      throw new TerminalError('TradingAccount', 'Invalid id');
    }

    const response = await this.fetchImpl(
      `${this.httpBase}/trading-account/set/${tradingAccountId}`,
      { method: 'GET', credentials: 'include', redirect: 'manual' },
    );
    if (
      response.status !== 0 &&
      (response.status < 200 || response.status >= 400)
    ) {
      throw new TerminalError('TradingAccount', String(response.status));
    }
    return this.openSession('reconnected');
  }

  /**
   * Close the socket and stop reconnecting and the ping.
   * A pending {@link connect} rejects with `Closed`. The session cookie stays.
   */
  destroy(): void {
    this.stopPing();
    this.fail(new TerminalError('Closed'));
  }

  /** Stream quotes for these symbols. Ticks arrive on `quote`, without account markup. */
  subscribeQuotes(symbolIds: number[]): void {
    this.send('SubscribeQuote', [{ Symbols: symbolIds }]);
  }

  /**
   * Stream the book for these symbols. Frames arrive on `depth`.
   * A skipped `Seq` or a new `Epoch` means the book was missed: subscribe again.
   */
  subscribeDepth(symbolIds: number[]): void {
    this.send('SubscribeDepth', [{ Symbols: symbolIds }]);
  }

  /**
   * Closed and deleted orders with `CloseTime` in `[timeFrom, timeTo)`, unix milliseconds.
   * Balance, bonus and credit rows are included (`TradeCmd` 6–8).
   */
  ordersHistory(timeFrom: number, timeTo: number): Promise<Order[]> {
    return this.callNode<Order[] | Order>('OrdersHistory', {
      TimeFrom: timeFrom,
      TimeTo: timeTo,
    }).then(unpack<Order>);
  }

  /**
   * One stored history package. The stored frames are `M1`, `H1`, `W1` and `MN1`.
   * Every price except `AskHigh` arrives as a delta from `AskHigh` and is restored here.
   * Volumes are the tick count. A missing package is `[]`.
   *
   * @param packageId - From {@link historyPackageId}.
   */
  quotesHistory(
    symbolId: number,
    timeFrame: HistoryTimeFrame,
    packageId: number,
  ): Promise<Bar[]> {
    return this.callNode<Bar[] | null>('QuotesHistory', {
      SymbolId: symbolId,
      TimeFrame: timeFrame,
      PackageId: packageId,
    }).then(toBars);
  }

  /** Server clock, unix milliseconds. The callback is one number, not an error pair. */
  getServerTime(): Promise<number> {
    return this.transport
      .request('GetServerTime', [])
      .then(([time]) => Number(time));
  }

  /**
   * Open a market or pending order. Prices and volume are server integers, without markup.
   *
   * @returns Orders this call created or changed. The same order also arrives as `NotifyOrderOpen`.
   */
  orderOpen(request: OrderOpenRequest): Promise<OrderOpenResult> {
    return this.callNode('OrderOpen', request);
  }

  /**
   * Close one order. Resolves with an empty object.
   * `NotifyOrderClose` carries the closed order, `NotifyOrderPartialCloseChild` the part that stays open.
   */
  orderClose(request: OrderCloseRequest): Promise<OrderCloseResult> {
    return this.callNode('OrderClose', request);
  }

  /**
   * Change an open or pending order. Resolves with `{ result: true }`.
   * The updated order arrives as `NotifyOrderModify`.
   */
  orderModify(request: OrderModifyRequest): Promise<OrderFlagResult> {
    return this.callNode('OrderModify', request);
  }

  /**
   * Delete a pending order. Resolves with `{ result: true }`.
   * The order arrives as `NotifyOrderDelete`.
   */
  orderDelete(request: OrderDeleteRequest): Promise<OrderFlagResult> {
    return this.callNode('OrderDelete', request);
  }

  /**
   * Close an open market order at its open price and move the money into the symbol's other currency.
   * A buy is allowed when the account currency is the profit currency, a sell when it is the margin currency.
   * The account must be real or test and allow transfers. Resolves with `{ result: true }`.
   */
  orderTransfer(request: OrderTransferRequest): Promise<OrderFlagResult> {
    return this.callNode('OrderTransfer', request);
  }

  /**
   * Close several orders. The server sends no reply.
   * A ticket that fails arrives on `order`. Closed orders arrive as `NotifyOrderClose`.
   */
  ordersClose(request: OrdersCloseRequest): void {
    this.send('OrdersClose', [request]);
  }

  /** Switch the session language. */
  changeLang(lang: string): Promise<boolean> {
    return this.callResult('ChangeLang', { Lang: lang });
  }

  /** One page of broker messages. */
  messages(request: MessagesRequest): Promise<BrokerMessagesPage> {
    return this.callResult('Messages', request);
  }

  /** Senders that have messages for this client. */
  messagesFrom(): Promise<BrokerMessageSenders> {
    return this.callResult('MessagesFrom');
  }

  /** Mark a broker message as read. */
  messageRead(id: number): Promise<boolean> {
    return this.callResult('MessageRead', id);
  }

  /** Whether this client has an unread broker message. */
  checkNewMessages(): Promise<boolean> {
    return this.callResult('CheckNewMessages');
  }

  /** Send a message to the platform developers. */
  messageDevelopersSend(email: string, message: string): Promise<boolean> {
    return this.callResult('MessageDevelopersSend', {
      Email: email,
      Message: message,
    });
  }

  /** Sessions of this client. `Current` is this socket. */
  async clientSessions(): Promise<ClientSession[]> {
    const sessions = await this.callResult<ClientSession[]>('ClientSessions');
    return Array.isArray(sessions) ? sessions.map(omitBots) : [];
  }

  /** End another session. Resolves with `false` for the current one. */
  clientSessionKick(sessionId: string): Promise<boolean> {
    return this.callResult('ClientSessionKick', { SessionId: sessionId });
  }

  /** Replace the socket. A previous {@link connect} rejects with `Closed`. */
  private openSession(
    emitAs: 'ready' | 'reconnected',
  ): Promise<TerminalSnapshot> {
    this.clearSessionTimer();
    const previousReject = this.reject;
    this.resolve = undefined;
    this.reject = undefined;
    previousReject?.(new TerminalError('Closed'));
    this.transport.stop();
    this.sessionEmit = emitAs;
    this.settled = false;
    this.init.reset();
    const promise = new Promise<TerminalSnapshot>((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
    this.armSessionTimer();
    this.transport.connect();
    return promise;
  }

  /**
   * Send a socket method that has no callback.
   *
   * @param args - Argument list on the wire.
   * @throws {TerminalError} `Closed` when the socket is not open.
   */
  send(name: string, args: unknown[]): void {
    if (!this.transport.isOpen) {
      throw new TerminalError('Closed', name);
    }
    this.transport.send(name, args);
  }

  /**
   * Call a socket method whose callback is `(error, result)`.
   * Each argument is one entry of the wire list.
   * A `{ fields, data }` table in the result becomes objects.
   *
   * @throws {TerminalError} The server error, `Timeout`, or `Closed`.
   */
  async callNode<T>(name: string, ...args: unknown[]): Promise<T> {
    const response = await this.transport.request(name, args);
    return unpackIfStruct(unwrapNode<T>(response));
  }

  /**
   * Call a socket method whose callback is `{ Result, Error }`.
   * Arguments and `{ fields, data }` tables are handled as in {@link callNode}.
   *
   * @throws {TerminalError} The server error, `Timeout`, or `Closed`.
   */
  async callResult<T>(name: string, ...args: unknown[]): Promise<T> {
    const response = await this.transport.request(name, args);
    return unpackIfStruct(unwrapResult<T>(response));
  }

  /** Publish a server frame, or ignore one this client does not handle. */
  private onEvent(name: string, args: unknown[]): void {
    if (name === 'initPart' || name === 'initExtra') {
      const chunk = args[0];
      if (!isInitChunk(chunk)) {
        return;
      }
      const snapshot = this.init.push(
        name === 'initPart' ? 'part' : 'extra',
        chunk,
      );
      if (snapshot && !this.settled) {
        this.finish(snapshot);
      }
      return;
    }

    if (name === 'Redirect') {
      const url = String(args[0] ?? '');
      this.emit('redirect', url);
      if (isFatalRedirect(url)) {
        this.fail(
          new TerminalError(
            url.startsWith('/auth') ? 'Unauthorized' : 'Redirect',
            url,
          ),
        );
      }
      return;
    }

    if (name === 'Reconnecting') {
      this.settled = false;
      this.init.reset();
      this.sessionEmit = 'reconnected';
      this.armSessionTimer();
      this.emit('reconnecting', 0);
      return;
    }

    if (name === 'NotifyQuote') {
      this.emit('quote', toQuoteTicks(args[0]));
      return;
    }

    if (name === 'NotifyDepth') {
      this.emit('depth', toDepthFrames(args[0]));
      return;
    }

    if (name === 'NotifyChangeSymbols') {
      this.emit('symbols', symbolsOf(args[0]));
      return;
    }

    if (name === 'NotifyChangeCurrencies') {
      this.emit('currencies', (args[0] ?? {}) as Record<string, Currency>);
      return;
    }

    if (name === 'NotifyChangeSymbolSets') {
      this.emit('symbolSets', (args[0] ?? []) as SymbolSet[]);
      return;
    }

    if (name === 'NotifyChangeFirstBarTimes') {
      this.emit(
        'firstBarTimes',
        (args[0] ?? {}) as Record<string, Record<string, number>>,
      );
      return;
    }

    if (name === 'NotifyClientSessions') {
      this.emit('notify', { Cmd: 'NotifyClientSessions' });
      return;
    }

    if (name === 'OrderServerMessage') {
      const message = (args[0] ?? {}) as TerminalEvents['order'];
      this.emit('order', message);
      return;
    }

    if (name === 'TradeServerNotify') {
      const message = args[0];
      if (!isTradeNotify(message)) {
        return;
      }
      if (message.DeliveryReport != null) {
        this.transport.send('Delivered', [message.DeliveryReport]);
      }
      if (
        message.Cmd === 'NotifyChangeTradingAccount' &&
        message.Result?.SymbolSettings != null
      ) {
        message.Result.SymbolSettings = symbolSettingsOf(
          message.Result.SymbolSettings,
        );
      }
      this.emit('notify', message);
    }
  }

  /** Resolve the pending connect and emit `ready` or `reconnected`. */
  private finish(snapshot: TerminalSnapshot): void {
    this.clearSessionTimer();
    this.settled = true;
    this.snapshot = snapshot;
    this.startPing();
    const resolve = this.resolve;
    const emitAs = this.sessionEmit;
    this.resolve = undefined;
    this.reject = undefined;
    this.sessionEmit = 'reconnected';
    this.emit(emitAs, snapshot);
    resolve?.(snapshot);
  }

  /** Reject the pending connect and stop the socket. */
  private fail(error: TerminalError): void {
    this.clearSessionTimer();
    const reject = this.reject;
    this.resolve = undefined;
    this.reject = undefined;
    this.transport.stop();
    reject?.(error);
  }

  /**
   * Bound the wait for init.
   * The first session fails with `ConnectTimeout`. A later one drops the socket so reconnect continues.
   */
  private armSessionTimer(): void {
    this.clearSessionTimer();
    this.cancelSessionTimer = this.schedule(() => {
      this.cancelSessionTimer = undefined;
      if (!this.reject) {
        this.transport.drop();
        return;
      }
      this.fail(new TerminalError('ConnectTimeout'));
    }, SESSION_TIMEOUT_MS);
  }

  /** Cancel the init deadline. */
  private clearSessionTimer(): void {
    this.cancelSessionTimer?.();
    this.cancelSessionTimer = undefined;
  }

  /** Send `CheckPing` on the interval. An interval of 0 leaves it off. */
  private startPing(): void {
    if (this.pingTimer || this.pingInterval <= 0) {
      return;
    }
    this.pingTimer = setInterval(() => {
      this.transport.send('CheckPing', [Date.now()]);
    }, this.pingInterval);
  }

  /** Stop `CheckPing`. */
  private stopPing(): void {
    if (!this.pingTimer) {
      return;
    }
    clearInterval(this.pingTimer);
    this.pingTimer = undefined;
  }
}

/** The public session has no bot flag. */
const omitBots = (
  session: ClientSession & { Bots?: unknown },
): ClientSession => {
  const { Bots: _bots, ...rest } = session;
  return rest;
};

/** `errors.all` when it is present, otherwise the field messages joined. */
const loginError = (body: Record<string, unknown>): TerminalError => {
  const errors = asRecord(body.errors);
  const all = errors?.all;
  if (all != null) {
    return toTerminalError(all);
  }
  const text = errors ? Object.values(errors).map(String).join(', ') : 'Login';
  return new TerminalError('Login', text, errors ?? {});
};
