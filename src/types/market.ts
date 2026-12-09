/** Integer price in server points. Use `priceToFloat` for display. */
export type Price = number;

/** One quote. `Time` is unix milliseconds. Prices are points, without markup. */
export type QuoteTick = {
  SymbolId: number;
  Time: number;
  Ask: Price;
  Bid: Price;
};

/**
 * One history bar with absolute prices.
 * The wire stores every price except `AskHigh` as `AskHigh` minus that price.
 * `AskVolume` and `BidVolume` are the tick count.
 */
export type Bar = {
  Time: number;
  AskOpen: Price;
  AskHigh: Price;
  AskLow: Price;
  AskClose: Price;
  AskVolume: number;
  BidOpen: Price;
  BidHigh: Price;
  BidLow: Price;
  BidClose: Price;
  BidVolume: number;
  TicksVolume: number;
};

export type DepthLevel = {
  Price: number;
  Volume: number;
  Ticket: number;
  Type: number;
};

export type DepthDiffLevel = {
  Op: number;
  Price: number;
  Volume: number;
  Ticket: number;
  Type: number;
};

/** `Kind` 0 is a snapshot, 1 is a diff. */
export type DepthFrame = {
  SymbolId: number;
  Seq: number;
  Time: number;
  Kind: number;
  Asks: DepthLevel[] | DepthDiffLevel[];
  Bids: DepthLevel[] | DepthDiffLevel[];
  Checksum: string;
  Epoch?: number;
};

export type Symbol = {
  Id: number;
  Name: string;
  Description: string;
  FractionalDigits: number;
  Percentage: number;
  ProfitCurrencyId: number;
  MarginCurrencyId: number;
  QuoteCurrencyType: number;
  SwapEnabled: boolean;
  SwapLongPosition: number;
  SwapShortPosition: number;
  State: number;
  ContractSize: number;
  DepthTradingAccountId: number;
  HistoryVersion: number;
  TradingDelay: number;
  SessionId: number;
  CategoryId: number;
  AdminCategoryId: number;
  LogoType: number;
  Hedging: boolean;
  FeedName?: string;
};

export type SymbolCategory = {
  Id: number;
  Name: string;
  Sort: number;
};

export type SymbolSessionTime = {
  from: number;
  to: number;
};

export type SymbolSession = {
  Id: number;
  Name: string;
  SessionTimeMonday: SymbolSessionTime[];
  SessionTimeTuesday: SymbolSessionTime[];
  SessionTimeWednesday: SymbolSessionTime[];
  SessionTimeThursday: SymbolSessionTime[];
  SessionTimeFriday: SymbolSessionTime[];
  SessionTimeSaturday: SymbolSessionTime[];
  SessionTimeSunday: SymbolSessionTime[];
};

export type SymbolSetGroup = {
  Id: number | null;
  Name: string | null;
  Color: string | null;
  Symbols: number[];
};

export type SymbolSet = {
  Id: number | string;
  Name: string;
  Groups: SymbolSetGroup[];
  IsSystem: boolean;
  Sort: number;
};

export type Currency = {
  Id: number;
  Name: string;
  Sign: string;
  CoinName: string;
  CoinSign: string;
  FractionalDigits: number;
  DisplayFractionalDigits: number;
  DepositFractionalDigits: number;
  VolumeFractionalDigits: number;
  CoinDisplayFractionalDigits: number;
  ConversionSymbolId: number;
  ConversionSecondSymbolId: number;
  OperationType: number;
  Status: number;
  Color: string;
  VolumeSign: string;
  VolumeMin: number;
  VolumeMax: number;
  LogoVersion: number;
};
