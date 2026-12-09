import { unpack } from './struct.js';
import type {
  ClientState,
  SymbolSettings,
  TradingAccount,
} from './types/account.js';
import { toQuotes } from './rows.js';
import type {
  Currency,
  Symbol,
  SymbolCategory,
  SymbolSession,
  SymbolSet,
} from './types/market.js';
import type { Order } from './types/orders.js';
import type { TerminalSnapshot } from './types/snapshot.js';

export type InitChunk = {
  count: number;
  index: number;
  data: Record<string, unknown>;
};

/** Plain object. `null` and arrays are not records. */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/** Symbol map. A non-object becomes `{}`. */
export const symbolsOf = (value: unknown): Record<string, Symbol> => {
  if (!isRecord(value)) {
    return {};
  }
  const symbols: Record<string, Symbol> = {};
  Object.entries(value).forEach(([key, item]) => {
    symbols[key] = item as Symbol;
  });
  return symbols;
};

/** Settings rows. A `{ fields, data }` table becomes objects. */
export const symbolSettingsOf = (value: unknown): SymbolSettings[] =>
  unpack<SymbolSettings>(value as SymbolSettings[] | undefined);

/** Merge a chunk. Object fields are assigned. A repeated key of another shape replaces the previous value. */
const mergeChunk = (
  target: Record<string, unknown>,
  data: Record<string, unknown>,
) => {
  Object.entries(data).forEach(([key, value]) => {
    const previous = target[key];
    if (isRecord(previous) && isRecord(value)) {
      Object.assign(previous, value);
      return;
    }

    target[key] = value;
  });
};

/** Snapshot with empty collections. */
const emptySnapshot = (): TerminalSnapshot => ({
  ip: '',
  serverTime: 0,
  historyPackageSize: 0,
  client: null,
  tradingAccounts: [],
  symbolSettings: [],
  orders: [],
  quotes: {},
  symbols: {},
  currencies: {},
  symbolCategories: [],
  symbolSessions: [],
  symbolSets: [],
  firstBarTimes: {},
});

/** Public snapshot from the two init streams. */
export const toSnapshot = (
  part: Record<string, unknown>,
  extra: Record<string, unknown>,
): TerminalSnapshot => {
  const snapshot = emptySnapshot();
  const source = { ...part, ...extra };

  snapshot.ip = typeof source.IP === 'string' ? source.IP : '';
  snapshot.serverTime = Number(source.ServerTime) || 0;
  snapshot.historyPackageSize = Number(source.HistoryPackageSize) || 0;
  snapshot.client = isRecord(source.Client)
    ? (source.Client as ClientState)
    : null;
  snapshot.tradingAccounts = unpack<TradingAccount>(
    source.TradingAccounts as TradingAccount[] | undefined,
  );
  snapshot.symbolSettings = symbolSettingsOf(source.SymbolSettings);
  snapshot.orders = unpack<Order>(source.Orders as Order[] | undefined);
  snapshot.quotes = toQuotes(source.Quotes);
  snapshot.symbols = symbolsOf(source.Symbols);
  snapshot.currencies = isRecord(source.Currencies)
    ? (source.Currencies as Record<string, Currency>)
    : {};
  snapshot.symbolCategories = unpack<SymbolCategory>(
    source.SymbolCategories as SymbolCategory[] | undefined,
  );
  snapshot.symbolSessions = Array.isArray(source.SymbolSessions)
    ? (source.SymbolSessions as SymbolSession[])
    : [];
  snapshot.symbolSets = Array.isArray(source.SymbolSets)
    ? (source.SymbolSets as SymbolSet[])
    : [];
  snapshot.firstBarTimes = isRecord(source.FirstBarTimes)
    ? (source.FirstBarTimes as Record<string, Record<string, number>>)
    : {};

  const rest = snapshot as TerminalSnapshot & Record<string, unknown>;
  Object.assign(rest, source);

  return snapshot;
};

/** Collect `initPart` and `initExtra` until both streams are complete. */
export class InitAssembler {
  private part: Record<string, unknown> = {};

  private extra: Record<string, unknown> = {};

  private readonly partIndexes = new Set<number>();

  private readonly extraIndexes = new Set<number>();

  private partDone = false;

  private extraDone = false;

  /** Drop the chunks gathered so far. */
  reset(): void {
    this.part = {};
    this.extra = {};
    this.partIndexes.clear();
    this.extraIndexes.clear();
    this.partDone = false;
    this.extraDone = false;
  }

  /**
   * Merge one chunk. A repeated index is merged again and is not counted twice.
   *
   * @returns The snapshot once both streams have `count` unique indexes.
   */
  push(
    stream: 'part' | 'extra',
    chunk: InitChunk,
  ): TerminalSnapshot | undefined {
    const target = stream === 'part' ? this.part : this.extra;
    mergeChunk(target, chunk.data ?? {});

    const indexes = stream === 'part' ? this.partIndexes : this.extraIndexes;
    indexes.add(chunk.index);
    const done = chunk.count > 0 && indexes.size >= chunk.count;
    if (stream === 'part') {
      this.partDone = done;
    } else {
      this.extraDone = done;
    }

    if (!this.partDone || !this.extraDone) {
      return undefined;
    }

    return toSnapshot(this.part, this.extra);
  }
}
