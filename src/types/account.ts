export type TradingAccount = {
  Id: number;
  Alias?: number;
  Type: number;
  ClientStatus: number;
  ClientSort: number;
  Name: string;
  CurrencyId: number;
  LastDate?: number;
};

export type ClientInfo = {
  Name: string;
  LastName: string;
  Email: string;
  EmailConfirmed: boolean;
  TelegramUserId: string;
  Lang: string;
  ClientId: number;
  CommissionMultiplier: number;
  TradingAccountId: number;
  CurrencyId: number;
  Leverage: number;
  Flags: number;
  ClientFlags: number;
  StopoutLevel: number;
  MarginCallLevel: number;
  Type: number;
  Hedging: boolean;
  MaxOpenOrders?: number;
};

/** Balance, bonus and credit as the server sends them, in deposit units. */
export type AccountMoney = {
  Balance: number;
  Bonus: number;
  Credit: number;
};

export type ClientState = {
  Info: ClientInfo;
  Money: AccountMoney;
  [key: string]: unknown;
};

export type SymbolSettings = {
  SymbolId: number;
  MarkupAsk: number;
  MarkupBid: number;
  State: number;
  CommissionBase: number;
  CommissionType: number;
  Hidden: boolean;
  DepthTrading: boolean;
  Hedging: boolean;
  SwapLongPosition: number;
  SwapShortPosition: number;
};

export type ClientSession = {
  Id: string;
  IP: string;
  UserAgent: string;
  OS: string;
  Device: string;
  TimeLogin: number;
  LastActive: number;
  Current: boolean;
};
