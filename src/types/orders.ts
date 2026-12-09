import type { Price } from './market.js';

/**
 * Order as init and history send it.
 * Prices are integer points. Volume is an integer in the margin currency's volume digits.
 * Margin, equity and free margin are not fields of this object.
 */
export type Order = {
  Ticket: number;
  Alias?: number;
  TradingAccountId: number;
  TradeCmd: number;
  Volume: number;
  OpenTime: number;
  CloseTime: number;
  OpenPrice: Price;
  ClosePrice: Price;
  Sl: Price;
  Tp: Price;
  TrailingStop: Price;
  Profit: number;
  SymbolId: number;
  Comment: string;
  Swap: number;
  SwapTime?: number;
  Commission: number;
  Expiration: number;
  Slippage: number;
  OpenPriceClient?: Price;
  OpenPriceServer?: Price;
  ClosePriceClient?: Price;
  ClosePriceServer?: Price;
  BaseConversionRate: number;
  DepositConversionRate: number;
  StartFinishReasons: number;
  ParentTicket: number | null;
  UserData: number;
  OpenMarkup?: Price;
  CloseMarkup?: Price;
  OpenLoyalty?: number;
  CloseLoyalty?: number;
  DateUpdate?: number;
  HedgeTicket?: number;
  SourceTicket?: number;
};

/** Compact order returned by `orderOpen`. The server fills `ClientIP`. */
export type OpenedOrder = {
  Ticket: number;
  TradeCmd: number;
  Volume: number;
  OpenTime: number;
  CloseTime: number;
  OpenPrice: Price;
  ClosePrice: Price;
  Profit: number;
  Swap: number;
  Commission: number;
  SymbolId: number;
  BaseConversionRate: number;
  DepositConversionRate: number;
  HedgeTicket: number;
  SourceTicket: number;
};

/**
 * Fields of the socket `OrderOpen` frame.
 * `ClientIP` is set by the server and must not be sent.
 */
export type OrderOpenRequest = {
  SymbolId: number;
  Volume: number;
  TradeCmd: number;
  Sl?: number;
  Tp?: number;
  Price?: number;
  Slippage?: number;
  Expiration?: number;
  Comment?: string;
  FileId?: number;
  UserData?: number;
  TrailingStop?: number;
  Markup?: number;
  RequestTime?: number;
  RequestPlace?: string;
  SourceTicket?: number;
};

export type OrderOpenResult = {
  Orders: OpenedOrder[];
};

/** The close RPC returns an empty object. The closed order arrives on `notify`. */
export type OrderCloseResult = Record<string, unknown>;

export type OrderCloseRequest = {
  Ticket: number;
  Volume?: number;
  Price?: number;
  Slippage?: number;
  FileId?: number;
  UserData?: number;
};

export type OrderModifyRequest = {
  Ticket: number;
  Volume?: number;
  Sl?: number;
  Tp?: number;
  Price?: number;
  Slippage?: number;
  Expiration?: number;
  Comment?: string;
  FileId?: number;
  UserData?: number;
  TrailingStop?: number;
};

export type OrderDeleteRequest = {
  Ticket: number;
  FileId?: number;
  UserData?: number;
};

export type OrderTransferRequest = {
  Ticket: number;
};

export type OrderFlagResult = {
  result: boolean;
};

export type OrdersCloseOrder = {
  Ticket: number;
  Volume?: number;
  Price?: number;
};

/**
 * Close several orders. Per-order failures arrive on the `order` event.
 * The socket does not acknowledge a successful batch.
 */
export type OrdersCloseRequest = {
  Orders: OrdersCloseOrder[];
  Slippage?: number;
  FileId?: number;
  UserData?: number;
};
