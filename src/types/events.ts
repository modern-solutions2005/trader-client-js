import type { ClientInfo, SymbolSettings, TradingAccount } from './account.js';
import type {
  Currency,
  DepthFrame,
  QuoteTick,
  Symbol,
  SymbolSet,
} from './market.js';
import type { Order, OrderFlagResult, OrderOpenResult } from './orders.js';
import type { TerminalSnapshot } from './snapshot.js';
import type { TerminalErrorBody } from '../errors.js';

export type CloseInfo = {
  code: number;
  reason: string;
};

export type OrderServerMessage = {
  Result?: OrderOpenResult | OrderFlagResult | Order;
  Error?: TerminalErrorBody;
};

export type NotifyOrderCommand =
  | 'NotifyOrderOpen'
  | 'NotifyOrderModify'
  | 'NotifyOrderDelete'
  | 'NotifyOrderClose'
  | 'NotifyOrderPartialCloseChild';

export type TradeNotify =
  | {
      Cmd: NotifyOrderCommand;
      Result: Order;
      DeliveryReport?: number;
    }
  | {
      Cmd: 'NotifyBalanceChanged';
      Result: { Balance: number };
      DeliveryReport?: number;
    }
  | {
      Cmd: 'NotifyBonusChanged';
      Result: { Bonus: number };
      DeliveryReport?: number;
    }
  | {
      Cmd: 'NotifyCreditChanged';
      Result: { Credit: number };
      DeliveryReport?: number;
    }
  | {
      Cmd: 'NotifyClient';
      Result: { Client: { Info?: ClientInfo } };
      DeliveryReport?: number;
    }
  | {
      Cmd: 'NotifyChangeClient';
      Result: Partial<ClientInfo>;
      DeliveryReport?: number;
    }
  | {
      Cmd: 'NotifyChangeTradingAccount';
      Result: Partial<TradingAccount> & {
        Id: number;
        /** Full settings list of the account. It replaces `symbolSettings` from the initial data. */
        SymbolSettings?: SymbolSettings[];
        DisplayName?: string;
      };
      DeliveryReport?: number;
    }
  | {
      Cmd: 'NotifyChangeDisplayName';
      Result: { Id: number; DisplayName: string };
      DeliveryReport?: number;
    }
  | {
      Cmd: 'NotifyChangeClientStatus';
      Result: { Id: number; ClientStatus: number };
      DeliveryReport?: number;
    }
  | {
      Cmd: 'NotifyChangeClientSort';
      Result: { Id: number; ClientSort: number };
      DeliveryReport?: number;
    }
  | {
      Cmd:
        | 'NotifyTraderLogin'
        | 'NotifyTraderLogout'
        | 'NotifyTraderDisconnect';
      Result: Record<string, unknown>;
      DeliveryReport?: number;
    }
  | {
      Cmd: 'NotifyMessage' | 'NotifyTraderReload' | 'NotifyClientSessions';
      Result?: unknown;
      DeliveryReport?: number;
    };

/**
 * `reconnecting` is the client retry attempt. `0` means the server sent
 * `Reconnecting` and the next init replaces the current session.
 */
export type TerminalEvents = {
  open: undefined;
  close: CloseInfo;
  reconnecting: number;
  ready: TerminalSnapshot;
  reconnected: TerminalSnapshot;
  quote: QuoteTick[];
  depth: DepthFrame[];
  symbols: Record<string, Symbol>;
  currencies: Record<string, Currency>;
  symbolSets: SymbolSet[];
  firstBarTimes: Record<string, Record<string, number>>;
  order: OrderServerMessage;
  notify: TradeNotify;
  redirect: string;
};
