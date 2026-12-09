import type {
  Bar,
  DepthDiffLevel,
  DepthFrame,
  DepthLevel,
  QuoteTick,
} from './types/market.js';

// The history service stores every OHLC except AskHigh as AskHigh minus the price.
const BAR_DELTAS = [1, 3, 4, 6, 7, 8, 9];

/** Finite number, or `0`. */
const num = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** `Array.isArray` as a type guard. */
const isRow = (value: unknown): value is unknown[] => Array.isArray(value);

/**
 * One wire bar. Indexes 1, 3, 4, 6, 7, 8 and 9 are `AskHigh` minus the price.
 * A row shorter than the ten prices is dropped.
 */
export const toBar = (row: unknown): Bar | undefined => {
  if (!isRow(row) || row.length < 10) {
    return undefined;
  }
  const values = row.map(num);
  const askHigh = values[2];
  BAR_DELTAS.forEach((index) => {
    values[index] = askHigh - values[index];
  });
  return {
    Time: values[0],
    AskOpen: values[1],
    AskHigh: askHigh,
    AskLow: values[3],
    AskClose: values[4],
    AskVolume: values[5],
    BidOpen: values[6],
    BidHigh: values[7],
    BidLow: values[8],
    BidClose: values[9],
    BidVolume: values[10] ?? 0,
    TicksVolume: values[11] ?? values[10] ?? 0,
  };
};

/** Bars from a history callback. `null` and a non-array become `[]`. */
export const toBars = (value: unknown): Bar[] => {
  if (!isRow(value)) {
    return [];
  }
  return value.flatMap((row) => {
    const bar = toBar(row);
    return bar ? [bar] : [];
  });
};

/** `[symbolId, time, ask, bid]`. Time is unix milliseconds, prices are integer points. */
export const toQuoteTick = (row: unknown): QuoteTick | undefined => {
  if (!isRow(row) || row.length < 4 || typeof row[0] !== 'number') {
    return undefined;
  }
  return {
    SymbolId: num(row[0]),
    Time: num(row[1]),
    Ask: num(row[2]),
    Bid: num(row[3]),
  };
};

/** A batch of ticks, or one tick when the value itself is four numbers. */
export const toQuoteTicks = (value: unknown): QuoteTick[] => {
  if (!isRow(value)) {
    return [];
  }
  if (value.length === 4 && typeof value[0] === 'number') {
    const tick = toQuoteTick(value);
    return tick ? [tick] : [];
  }
  return value.flatMap((row) => {
    const tick = toQuoteTick(row);
    return tick ? [tick] : [];
  });
};

/** Snapshot map of symbol id to the last tick. */
export const toQuotes = (value: unknown): Record<string, QuoteTick> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  const quotes: Record<string, QuoteTick> = {};
  Object.entries(value).forEach(([key, row]) => {
    const tick = toQuoteTick(row);
    if (tick) {
      quotes[key] = tick;
    }
  });
  return quotes;
};

/**
 * One book level. A diff row is `[op, price, volume, ticket, type]`.
 * `op` 1 adds or replaces by ticket, `op` 0 removes it.
 */
const toLevel = (
  row: unknown,
  diff: boolean,
): DepthLevel | DepthDiffLevel | undefined => {
  if (!isRow(row)) {
    return undefined;
  }
  if (diff) {
    if (row.length < 5) {
      return undefined;
    }
    return {
      Op: num(row[0]),
      Price: num(row[1]),
      Volume: num(row[2]),
      Ticket: num(row[3]),
      Type: num(row[4]),
    };
  }
  if (row.length < 4) {
    return undefined;
  }
  return {
    Price: num(row[0]),
    Volume: num(row[1]),
    Ticket: num(row[2]),
    Type: num(row[3]),
  };
};

/** Book rows. A malformed row is dropped. */
const toLevels = (
  value: unknown,
  diff: boolean,
): DepthLevel[] | DepthDiffLevel[] => {
  if (!isRow(value)) {
    return [];
  }
  return value.flatMap((row) => {
    const level = toLevel(row, diff);
    return level ? [level] : [];
  });
};

/**
 * `[symbolId, seq, time, kind, asks, bids, checksum, epoch?]`.
 * Kind `0` is a snapshot, kind `1` is a diff.
 */
export const toDepthFrame = (row: unknown): DepthFrame | undefined => {
  if (!isRow(row) || row.length < 7) {
    return undefined;
  }
  const kind = num(row[3]);
  const diff = kind === 1;
  const frame: DepthFrame = {
    SymbolId: num(row[0]),
    Seq: num(row[1]),
    Time: num(row[2]),
    Kind: kind,
    Asks: toLevels(row[4], diff),
    Bids: toLevels(row[5], diff),
    Checksum: String(row[6] ?? ''),
  };
  if (row.length > 7 && row[7] != null) {
    frame.Epoch = num(row[7]);
  }
  return frame;
};

/** Depth batch. A non-array becomes `[]`. */
export const toDepthFrames = (value: unknown): DepthFrame[] => {
  if (!isRow(value)) {
    return [];
  }
  return value.flatMap((row) => {
    const frame = toDepthFrame(row);
    return frame ? [frame] : [];
  });
};
