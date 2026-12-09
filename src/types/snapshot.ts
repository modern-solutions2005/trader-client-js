import type { ClientState, SymbolSettings, TradingAccount } from './account.js';
import type {
  Currency,
  QuoteTick,
  Symbol,
  SymbolCategory,
  SymbolSession,
  SymbolSet,
} from './market.js';
import type { Order } from './orders.js';

/** State after `initPart` and `initExtra` have both arrived. */
export type TerminalSnapshot = {
  ip: string;
  serverTime: number;
  historyPackageSize: number;
  client: ClientState | null;
  tradingAccounts: TradingAccount[];
  symbolSettings: SymbolSettings[];
  orders: Order[];
  quotes: Record<string, QuoteTick>;
  symbols: Record<string, Symbol>;
  currencies: Record<string, Currency>;
  symbolCategories: SymbolCategory[];
  symbolSessions: SymbolSession[];
  symbolSets: SymbolSet[];
  firstBarTimes: Record<string, Record<string, number>>;
};
