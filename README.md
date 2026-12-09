# Terminal client

[Русская версия](README.ru.md)

[trader-client-js](https://github.com/modern-solutions2005/trader-client-js)

## Contents

- [Getting started](#getting-started)
  - [Installation](#installation)
  - [Requirements](#requirements)
  - [Creating a client](#creating-a-client)
  - [Connecting](#connecting)
  - [Login](#login)
  - [Switching the trading account](#switching-the-trading-account)
  - [Reconnecting](#reconnecting)
  - [Closing](#closing)
  - [Calling a method](#calling-a-method)
  - [Errors](#errors)
- [State](#state)
  - [Initial data](#initial-data)
  - [Events](#events)
  - [Keeping state up to date](#keeping-state-up-to-date)
- [Market data](#market-data)
  - [subscribeQuotes](#subscribequotes)
  - [subscribeDepth](#subscribedepth)
  - [quotesHistory](#quoteshistory)
  - [getServerTime](#getservertime)
- [Orders](#orders)
  - [Trade commands](#trade-commands)
  - [orderOpen](#orderopen)
  - [orderModify](#ordermodify)
  - [orderClose](#orderclose)
  - [orderDelete](#orderdelete)
  - [orderTransfer](#ordertransfer)
  - [ordersClose](#ordersclose)
  - [ordersHistory](#ordershistory)
  - [Notifications](#notifications)
- [Messages](#messages)
- [Account](#account)
- [Numbers](#numbers)
  - [Conversion helpers](#conversion-helpers)
  - [Markups](#markups)
- [Types](#types)

# Getting started

The package is a browser client for the terminal WebSocket (`/websockets?session=trader`). It covers what a trading terminal needs: account state, quotes, depth, history, orders, broker messages and client sessions.

The package is written in TypeScript and has no runtime dependencies. It loads with `import` and with `require`.

## Installation

```bash
npm install trader-client
```

## Requirements

The terminal that uses this library must be on the same domain as the terminal configured for the broker. If the broker's terminal is `terminal.broker.com`, this one can be `external.broker.com`: the session cookie is set for `broker.com`.

The session lives in the `JWT` cookie. It is `httpOnly`, so the library never reads or writes it. The browser sends it on the WebSocket handshake and on `POST /login`. A page on another domain does not get the cookie, and the socket closes as unauthorized.

## Creating a client

```ts
import { TerminalClient } from 'trader-client';

const client = new TerminalClient({
  url: 'https://broker.example',
  lang: 'en',
});
```

Options:

| Option               | Description                                                                                                                                               | Default            |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| url                  | Host of the broker's terminal, `https://host` or `wss://host`. Login, account switch and the socket use this host, not the page host. The path is ignored |                    |
| lang                 | Language of server texts for this session                                                                                                                 | `en`               |
| requestTimeout       | Request timeout in ms                                                                                                                                     | `30000`            |
| reconnectionAttempts | Reconnect attempts after a dropped socket                                                                                                                 | `Infinity`         |
| pingInterval         | Keep-alive ping interval in ms, `0` turns it off                                                                                                          | `20000`            |
| fetch                | `fetch` implementation for `login` and `useAccount`                                                                                                       | `globalThis.fetch` |
| socketFactory        | Creates the socket, `(url) => WebSocket`. For tests                                                                                                       | native `WebSocket` |
| schedule             | Timer, `(fn, ms) => cancel`. For tests                                                                                                                    | `setTimeout`       |

One client holds one session. Create it once and reuse it.

## Connecting

`connect()` opens the socket and resolves with the [initial data](#initial-data) once the server has sent the whole account state.

```ts
import { TerminalClient, TerminalError } from 'trader-client';

try {
  const state = await client.connect();
  console.log(state.symbols, state.orders);
} catch (error) {
  if (error instanceof TerminalError && error.key === 'Unauthorized') {
    // No session cookie: show the login form.
  }
}
```

There are two outcomes:

1. The browser has the session cookie. The server logs in, streams the state, and `connect()` resolves.
2. There is no cookie or it has expired. The server closes the socket right away, and `connect()` rejects with `TerminalError` key `Unauthorized`. Call [login](#login).

`connect()` rejects with `ConnectTimeout` if the state does not arrive within 30 seconds. A second `connect()` call closes the current socket and rejects the previous pending call with `Closed`.

## Login

```ts
await client.login({ login: 'trader@example.com', password: 'secret' });
```

`login` sends `POST /login` to the host from `url`, the broker's terminal, with `credentials: 'include'`. The page host is not called. For `url: 'https://terminal.broker.com'` the request is `POST https://terminal.broker.com/login`. The server writes the session cookie. Then `login` calls `connect()` and resolves with the initial data.

| Error key       | Meaning                                                                                                         |
| --------------- | --------------------------------------------------------------------------------------------------------------- |
| Login           | The response was not JSON, or it was not a successful login and had no server error. Field errors are in `args` |
| InvalidPassword | Wrong password                                                                                                  |
| UserNotFound    | Unknown login                                                                                                   |
| other           | Another key from the server, for example a blocked client                                                       |

The password goes only to `/login` of the terminal. The library does not keep it.

## Switching the trading account

```ts
const state = await client.useAccount(tradingAccountId);
```

`useAccount` calls `GET /trading-account/set/:id`, and the server stores the choice in the `anid` cookie. The client then opens a new socket and resolves with the initial data of that account. The `reconnected` event fires.

Account ids are in `state.tradingAccounts`. A non-positive or fractional id throws `TradingAccount` without a request.

## Reconnecting

A dropped socket reconnects with exponential backoff: 1, 2, 4, 8, 16 and then every 30 seconds. The browser sends the cookie again, and the server sends fresh initial data as the `reconnected` event.

The server can also restart the session by itself: `reconnecting` fires with attempt `0`, and fresh initial data follows the same way.

If the initial data does not arrive within 30 seconds after a reconnect, the client closes the socket and tries again.

Reconnecting stops when the server redirects to the login page, logs the client out, or kicks the session from another device. The `redirect` event fires with the address, and the socket stays closed.

Subscriptions do not carry over to a new socket. Subscribe again on `reconnected`:

```ts
client.on('reconnected', () => {
  client.subscribeQuotes(watched);
  client.subscribeDepth(depthSymbols);
});
```

## Closing

```ts
client.destroy();
```

`destroy()` closes the socket and stops reconnecting and the ping. A pending `connect()` rejects with `Closed`. The session cookie stays, so the next `connect()` logs in again.

## Calling a method

The named methods are wrappers. Any socket method can be called directly. Each argument of `callNode` and `callResult` becomes one entry of the argument list. A `{ fields, data }` table in the result is expanded into objects.

`callNode` waits for a Node-style callback `(error, result)`. Orders and history use this shape.

`callResult` waits for `{ Result, Error }`. Messages, the language and client sessions use this shape.

`send` sends a method that has no callback. `args` is the argument list. It throws `Closed` when the socket is not open.

```ts
const orders = await client.callNode<Order[]>('OrdersHistory', {
  TimeFrom: from,
  TimeTo: to,
});

const page = await client.callResult<BrokerMessagesPage>('Messages', request);

client.send('SubscribeQuote', [{ Symbols: [1, 2] }]);
```

`GetServerTime` answers with a single number, so it fits neither helper. Use `getServerTime()`.

## Errors

All errors are `TerminalError`:

| Field   | Description                                            |
| ------- | ------------------------------------------------------ |
| key     | Error key, for example `OffQuotes` or `NotEnoughMoney` |
| message | Text from the server, or the key                       |
| args    | Error arguments, for example `{ Ticket: 15 }`          |

Keys raised by the client itself:

| Key             | When                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------- |
| Unauthorized    | No session, or the client was logged out or disabled. `message` holds the login page address      |
| Login           | `login` failed                                                                                    |
| TradingAccount  | `useAccount` got a bad id, or the server refused it                                               |
| Redirect        | The session was kicked from another device or the token is invalid. `message` holds the address   |
| ConnectTimeout  | The state did not arrive within 30 seconds                                                        |
| Timeout         | No answer within `requestTimeout`                                                                 |
| Closed          | The socket is closed or was replaced. Calls made before the socket is open fail with this key too |
| ReconnectFailed | `reconnectionAttempts` ran out                                                                    |

Every other key comes from the server as is.

`Unauthorized`, `Redirect`, `ConnectTimeout` and `ReconnectFailed` reject a pending `connect`, `login` or `useAccount`. When the session is already running, the end of the session shows up as the `redirect` and `close` events.

# State

## Initial data

`connect`, `login` and `useAccount` resolve with `TerminalSnapshot`: the data the terminal starts from. It holds symbols, accounts, orders, quotes and settings at connect time. The latest copy is `client.current`.

| Field              | Description                                                                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| client             | `{ Info, Money }`. `Info` is the profile: account currency `Info.CurrencyId`, leverage, margin call and stop-out. `Money` is `Balance`, `Bonus` and `Credit` |
| tradingAccounts    | Trading accounts of the client                                                                                                                               |
| orders             | Open market and pending orders                                                                                                                               |
| symbols            | Symbols keyed by id                                                                                                                                          |
| symbolSettings     | Account settings per symbol: markups, commission, visibility, depth trading                                                                                  |
| symbolCategories   | Symbol categories                                                                                                                                            |
| symbolSessions     | Trading sessions by weekday                                                                                                                                  |
| symbolSets         | Symbol sets of the market watch                                                                                                                              |
| currencies         | Currencies keyed by id                                                                                                                                       |
| quotes             | Last quote per symbol: `SymbolId`, `Time`, `Ask`, `Bid`                                                                                                      |
| firstBarTimes      | Earliest bar time per symbol and time frame                                                                                                                  |
| serverTime         | Server time in ms at that moment                                                                                                                             |
| historyPackageSize | Bars per history package, see [quotesHistory](#quoteshistory)                                                                                                |
| ip                 | Client IP as the server sees it                                                                                                                              |

## Events

`on(event, handler)` subscribes and returns a function that unsubscribes.

```ts
const off = client.on('quote', (ticks) => {
  for (const tick of ticks) {
    render(tick.SymbolId, tick.Ask, tick.Bid);
  }
});

off();
```

| Event         | Payload                                  | When                                                                   |
| ------------- | ---------------------------------------- | ---------------------------------------------------------------------- |
| open          |                                          | The socket is open, the state is still loading                         |
| ready         | `TerminalSnapshot`                       | `connect` or `login` finished                                          |
| reconnected   | `TerminalSnapshot`                       | Fresh initial data after a reconnect, `useAccount` or a server restart |
| reconnecting  | `number`                                 | Reconnect attempt number. `0` means the server restarts the session    |
| close         | `{ code, reason }`                       | The socket closed                                                      |
| redirect      | `string`                                 | The server sent a redirect, for example `/auth/login`                  |
| quote         | `QuoteTick[]`                            | New ticks of the subscribed symbols                                    |
| depth         | `DepthFrame[]`                           | Depth frames of the subscribed symbols                                 |
| symbols       | `Record<string, Symbol>`                 | Symbols changed                                                        |
| currencies    | `Record<string, Currency>`               | Currencies changed                                                     |
| symbolSets    | `SymbolSet[]`                            | Symbol sets changed                                                    |
| firstBarTimes | `Record<string, Record<string, number>>` | First bar times changed                                                |
| notify        | `TradeNotify`                            | Account and order changes, see [Notifications](#notifications)         |
| order         | `OrderServerMessage`                     | Errors of [ordersClose](#ordersclose)                                  |

## Keeping state up to date

The initial data is the state at connect time, and the client does not apply events to it. Keep your own copy and update it from events:

- `quote` updates `quotes`;
- `symbols`, `currencies`, `symbolSets` and `firstBarTimes` replace the matching entries;
- `notify` changes orders, balance and the profile;
- after `reconnected`, replace your copy with the fresh initial data.

# Market data

## subscribeQuotes

```ts
client.subscribeQuotes([1, 2, 5]);
```

Sets the symbols for the `quote` event. Each call replaces the previous list, and an empty array unsubscribes. The server sends the current quote of every newly added symbol right away.

A tick is `{ SymbolId, Time, Ask, Bid }`: time in unix ms, prices as integers without the account markup (see [Markups](#markups)). Ticks arrive in batches.

## subscribeDepth

```ts
client.subscribeDepth([1]);

client.on('depth', (frames) => {
  for (const frame of frames) {
    render(frame.SymbolId, frame.Kind, frame.Asks, frame.Bids);
  }
});
```

Sets the symbols for the `depth` event. Each call replaces the previous list and sends a full book for every symbol in it.

| Field      | Description                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------- |
| SymbolId   | Symbol                                                                                            |
| Seq        | Frame number. A diff comes with the previous `Seq + 1`                                            |
| Time       | Time in ms                                                                                        |
| Kind       | `0` full book, `1` diff                                                                           |
| Asks, Bids | Levels. Full book: `{ Price, Volume, Ticket, Type }`. Diff: `{ Op, Price, Volume, Ticket, Type }` |
| Checksum   | Book checksum after this frame                                                                    |
| Epoch      | Feed epoch. `Seq` starts over in a new epoch                                                      |

A full book replaces the current one. A diff changes levels by `Ticket`: `Op` `1` adds or replaces the level, `Op` `0` removes it. If a `Seq` is skipped or the `Epoch` changes, call `subscribeDepth` again to get a full book.

## quotesHistory

```ts
const bars = await client.quotesHistory(symbolId, 'H1', packageId);
```

Loads one package of bars. Time frames: `M1`, `H1`, `W1`, `MN1`. Larger frames are built from them on the client.

A package holds `historyPackageSize` bars from the initial data. `historyPackageId` turns a unix time into that package, and `historyPackageTime` turns the id back into its first second. Pass seconds or milliseconds. Package 0 starts at unix second 1.

```ts
import { historyPackageId, historyPackageTime } from 'trader-client';

const id = historyPackageId(time, 'H1', state.historyPackageSize);
const from = historyPackageTime(id, 'H1', state.historyPackageSize);
```

Each bar is an object. On the wire every price except `AskHigh` is stored as `AskHigh` minus that price. The library restores the absolute prices.

| Field       | Description                                            |
| ----------- | ------------------------------------------------------ |
| Time        | Unix seconds                                           |
| AskOpen     | Ask open                                               |
| AskHigh     | Ask high                                               |
| AskLow      | Ask low                                                |
| AskClose    | Ask close                                              |
| AskVolume   | Tick count. The server does not send a separate volume |
| BidOpen     | Bid open                                               |
| BidHigh     | Bid high                                               |
| BidLow      | Bid low                                                |
| BidClose    | Bid close                                              |
| BidVolume   | Tick count, the same value as `AskVolume`              |
| TicksVolume | Tick count                                             |

Prices are integers without the markup. An empty package returns `[]`. History starts at `firstBarTimes[symbolId][timeFrame]`.

## getServerTime

```ts
const now = await client.getServerTime();
```

Server time in unix ms. Use it to measure the browser clock offset.

# Orders

All prices and volumes in orders are integers, see [Numbers](#numbers).

## Trade commands

| TradeCmd | Order                         |
| -------- | ----------------------------- |
| 0        | Buy                           |
| 1        | Sell                          |
| 2        | Buy limit                     |
| 3        | Sell limit                    |
| 4        | Buy stop                      |
| 5        | Sell stop                     |
| 6        | Balance operation, in history |
| 7        | Bonus, in history             |
| 8        | Credit, in history            |

## orderOpen

```ts
const { Orders } = await client.orderOpen({
  SymbolId: 1,
  TradeCmd: 0,
  Volume: volumeToInt(0.5, marginCurrency),
  Price: priceToInt(1.0852, symbol),
  Sl: priceToInt(1.08, symbol),
  Tp: priceToInt(1.09, symbol),
  Slippage: 20,
});
```

| Field        | Description                                                                                                     |
| ------------ | --------------------------------------------------------------------------------------------------------------- |
| SymbolId     | Symbol                                                                                                          |
| TradeCmd     | `0`–`5`, see [Trade commands](#trade-commands)                                                                  |
| Volume       | Volume in the margin currency of the symbol                                                                     |
| Price        | Level of a pending order. For a market order, the price the trader saw; the server checks it against `Slippage` |
| Sl, Tp       | Stop loss and take profit, `0` for none                                                                         |
| Slippage     | Allowed deviation from `Price`, in points                                                                       |
| Expiration   | Expiry of a pending order, unix seconds, `0` for none                                                           |
| TrailingStop | Trailing stop distance in points                                                                                |
| Comment      | Order comment                                                                                                   |
| UserData     | Any number, stored on the order                                                                                 |

Resolves with `{ Orders }`: the orders the operation created or changed, with `Ticket`, prices and commission. The same order also arrives as `NotifyOrderOpen`.

`Price` goes without the markup, see [Markups](#markups).

## orderModify

```ts
await client.orderModify({ Ticket: 15, Sl: priceToInt(1.081, symbol) });
```

Changes an open or pending order. Pass `Ticket` and the fields to change: `Sl`, `Tp`, `Price` (pending level), `Expiration`, `TrailingStop`, `Comment`. Resolves with `{ result: true }`. The order then arrives as `NotifyOrderModify`.

## orderClose

```ts
await client.orderClose({ Ticket: 15 });
await client.orderClose({
  Ticket: 15,
  Volume: volumeToInt(0.1, marginCurrency),
});
```

Closes a market order. Without `Volume` the whole order closes. With `Volume` only that part closes, and the rest stays open. `Price` and `Slippage` work as in `orderOpen`.

Resolves with an empty object. The result arrives as notifications: `NotifyOrderClose` for the closed order and `NotifyOrderPartialCloseChild` for the remainder of a partial close.

## orderDelete

```ts
await client.orderDelete({ Ticket: 16 });
```

Deletes a pending order. Resolves with `{ result: true }`. The order arrives as `NotifyOrderDelete`.

## orderTransfer

```ts
await client.orderTransfer({ Ticket: 15 });
```

Turns an open position into the currency it holds. The position closes at its open price, and the money moves to the client's account in that currency. Resolves with `{ result: true }`.

Conditions:

- the order is an open market order;
- the account is real or test, and the broker allows transfers for it;
- a buy is allowed when the account currency is the profit currency of the symbol, a sell when it is the margin currency. On a USD account: buy EURUSD or sell USDJPY.

## ordersClose

```ts
client.ordersClose({
  Orders: [
    { Ticket: 15 },
    { Ticket: 17, Volume: volumeToInt(0.2, marginCurrency) },
  ],
  Slippage: 20,
});
```

Closes several orders at once. The server sends no reply to this call, so the method returns nothing. Closed orders arrive as `NotifyOrderClose`. An order that failed to close arrives on the `order` event:

```ts
client.on('order', ({ Error }) => {
  if (Error) {
    showError(Error.Key, Error.Args);
  }
});
```

## ordersHistory

```ts
const orders = await client.ordersHistory(Date.UTC(2026, 0, 1), Date.now());
```

Closed orders and deleted pending orders with `CloseTime` in `[timeFrom, timeTo)`. Both bounds are unix ms. Balance, bonus and credit operations are in the history too (`TradeCmd` `6`–`8`).

## Notifications

The `notify` event carries `TradeNotify` with `Cmd` and `Result`.

| Cmd                                                           | Result                                                                                       |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| NotifyOrderOpen                                               | New order                                                                                    |
| NotifyOrderModify                                             | Changed order                                                                                |
| NotifyOrderClose                                              | Closed order, it moves to history                                                            |
| NotifyOrderDelete                                             | Deleted pending order                                                                        |
| NotifyOrderPartialCloseChild                                  | The part of a partially closed order that stays open                                         |
| NotifyBalanceChanged                                          | `{ Balance }`                                                                                |
| NotifyBonusChanged                                            | `{ Bonus }`                                                                                  |
| NotifyCreditChanged                                           | `{ Credit }`                                                                                 |
| NotifyClient                                                  | `{ Client: { Info } }`, the new profile                                                      |
| NotifyChangeClient                                            | Changed profile fields                                                                       |
| NotifyChangeTradingAccount                                    | Changed trading account. `SymbolSettings`, when present, is the full new list of the account |
| NotifyChangeDisplayName                                       | `{ Id, DisplayName }`                                                                        |
| NotifyChangeClientStatus                                      | `{ Id, ClientStatus }`                                                                       |
| NotifyChangeClientSort                                        | `{ Id, ClientSort }`                                                                         |
| NotifyMessage                                                 | A new broker message, reload [messages](#messages)                                           |
| NotifyClientSessions                                          | The list of [client sessions](#account) changed                                              |
| NotifyTraderLogin, NotifyTraderLogout, NotifyTraderDisconnect | Trader sessions of the client, for an event log                                              |
| NotifyTraderReload                                            | The broker asks to reload the state. Call `connect()` again                                  |

`TradeNotify` is a union by `Cmd`, so TypeScript narrows `Result` after a `Cmd` check.

The server waits for a delivery receipt for order notifications and closes the socket without it. The client sends the receipt itself.

# Messages

Messages from the broker to the client.

| Method                                | Result                 | Description                                                              |
| ------------------------------------- | ---------------------- | ------------------------------------------------------------------------ |
| messagesFrom()                        | `BrokerMessageSenders` | Senders: id → name by language                                           |
| messages({ From, Limit, Offset })     | `{ count, rows }`      | A page of messages from the given senders                                |
| messageRead(id)                       | `boolean`              | Marks a message as read                                                  |
| checkNewMessages()                    | `boolean`              | `true` when there are unread messages                                    |
| messageDevelopersSend(email, message) | `boolean`              | Sends a message to the platform developers. `email` is the reply address |

```ts
const senders = await client.messagesFrom();
const page = await client.messages({
  From: Object.keys(senders).map(Number),
  Limit: 20,
  Offset: 0,
});

for (const message of page.rows) {
  const text = message.I18n[lang] ?? Object.values(message.I18n)[0];
  console.log(text.Title, text.Message, message.DateRead > 0);
}
```

Texts are in `I18n` by language. Messages come in the language of the session.

# Account

| Method                       | Result            | Description                                                |
| ---------------------------- | ----------------- | ---------------------------------------------------------- |
| changeLang(lang)             | `boolean`         | Saves the language in the client profile                   |
| clientSessions()             | `ClientSession[]` | Open sessions of the client on all devices                 |
| clientSessionKick(sessionId) | `boolean`         | Closes a session. `''` closes all sessions except this one |

`changeLang` keeps the language of the open session. To switch it, create a client with the new `lang`.

`ClientSession` holds `Id`, `IP`, `UserAgent`, `OS`, `Device`, `TimeLogin` and `LastActive`. `Current` marks this session. `clientSessionKick` returns `false` for the current session. When the list changes, `notify` fires with `NotifyClientSessions`.

# Numbers

## Conversion helpers

The server sends and expects integers. Each kind of value has its own number of fraction digits:

| Fields                                                                                         | Digits                                                            |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `OpenPrice`, `ClosePrice`, `Price`, `Sl`, `Tp`, `TrailingStop`, quote and bar prices, markups  | `symbol.FractionalDigits`                                         |
| `Volume`                                                                                       | `VolumeFractionalDigits` of `currencies[symbol.MarginCurrencyId]` |
| `Balance`, `Bonus`, `Credit`, `Profit`, `Swap`, `Commission`, `Margin`, `Equity`, `FreeMargin` | `DepositFractionalDigits` of the account currency                 |

`priceToFloat` / `priceToInt`, `volumeToFloat` / `volumeToInt` and `moneyToFloat` / `moneyToInt` convert one number. `pricesToFloat` / `pricesToInt`, `volumesToFloat` / `volumesToInt` and `moneyFieldsToFloat` / `moneyFieldsToInt` return a copy with every such field converted. The input stays as it was. The terminal's lots display format is separate and these functions do not apply it.

`Balance`, `Bonus` and `Credit` arrive on `client.Money`. `Profit`, `Swap` and `Commission` arrive on the order. `Margin`, `Equity` and `FreeMargin` are not in the initial data: the terminal calculates them from the balance and the orders, in the same units, and the same functions convert them.

```ts
import {
  moneyFieldsToFloat,
  pricesToFloat,
  volumesToFloat,
} from 'trader-client';

const symbol = state.symbols[order.SymbolId];
const marginCurrency = state.currencies[symbol.MarginCurrencyId];
const accountCurrency = state.currencies[state.client!.Info.CurrencyId];

const shown = moneyFieldsToFloat(
  volumesToFloat(pricesToFloat(order, symbol), marginCurrency),
  accountCurrency,
);
const money = moneyFieldsToFloat(state.client!.Money, accountCurrency);
```

`toInt` drops extra fraction digits. Both directions throw `RangeError` for `NaN`, `Infinity` and a bad number of digits. The decimal point moves in the string form of the number, so `toInt(1.1, 5)` is exactly `110000`.

## Markups

The broker can set a markup per symbol for the account: `MarkupAsk` and `MarkupBid` in `state.symbolSettings`, in price points. Prices on the wire come without it: quotes, bars, depth and order prices. The official terminal adds the markup on display. Do the same so the trader sees the same prices.

```ts
const settings = state.symbolSettings.find((s) => s.SymbolId === symbolId);
const markupAsk = settings?.MarkupAsk ?? 0;
const markupBid = settings?.MarkupBid ?? 0;

const shownAsk = ask + markupAsk;
const shownBid = Math.max(0, bid - markupBid);
```

| Value                               | Shown price                |
| ----------------------------------- | -------------------------- |
| Ask in quotes, bars, depth          | `ask + MarkupAsk`          |
| Bid in quotes, bars, depth          | `bid - MarkupBid`          |
| `OpenPrice` of an order             | `OpenPrice + OpenMarkup`   |
| `ClosePrice` of a closed order      | `ClosePrice + CloseMarkup` |
| Current close price of an open buy  | Shown bid                  |
| Current close price of an open sell | Shown ask                  |

When sending `Price` in `orderOpen`, `orderModify`, `orderClose` and `ordersClose`, remove the markup from the shown price. The rule depends on the `TradeCmd` of the order, also when closing:

| TradeCmd                   | `Price` on the wire |
| -------------------------- | ------------------- |
| Buy, buy stop, sell limit  | `shown - MarkupAsk` |
| Sell, sell stop, buy limit | `shown + MarkupBid` |

`Sl` and `Tp` go as shown, with the markup.

# Types

The package exports types for everything it sends and receives:

| Area     | Types                                                                                                                                                                                                               |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Client   | `TerminalClient`, `TerminalClientOptions`, `TerminalError`, `TerminalErrorBody`                                                                                                                                     |
| State    | `TerminalSnapshot`, `ClientState`, `ClientInfo`, `AccountMoney`, `TradingAccount`, `SymbolSettings`, `ClientSession`                                                                                                |
| Market   | `Symbol`, `SymbolCategory`, `SymbolSession`, `SymbolSet`, `Currency`, `QuoteTick`, `DepthFrame`, `Bar`                                                                                                              |
| Orders   | `Order`, `OpenedOrder`, `OrderOpenRequest`, `OrderOpenResult`, `OrderModifyRequest`, `OrderCloseRequest`, `OrderCloseResult`, `OrderDeleteRequest`, `OrderTransferRequest`, `OrdersCloseRequest`, `OrderFlagResult` |
| Events   | `TerminalEvents`, `TradeNotify`, `OrderServerMessage`, `CloseInfo`                                                                                                                                                  |
| Messages | `BrokerMessage`, `BrokerMessagesPage`, `BrokerMessageSenders`, `MessagesRequest`                                                                                                                                    |
