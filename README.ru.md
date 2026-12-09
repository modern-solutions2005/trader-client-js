# Клиент терминала

[English version](README.md)

[trader-client-js](https://github.com/modern-solutions2005/trader-client-js)

## Оглавление

- [Начало работы](#начало-работы)
  - [Установка](#установка)
  - [Требования](#требования)
  - [Создание клиента](#создание-клиента)
  - [Подключение](#подключение)
  - [Вход](#вход)
  - [Смена торгового счёта](#смена-торгового-счёта)
  - [Переподключение](#переподключение)
  - [Завершение](#завершение)
  - [Вызов метода](#вызов-метода)
  - [Ошибки](#ошибки)
- [Состояние](#состояние)
  - [Данные инициализации](#данные-инициализации)
  - [События](#события)
  - [Актуальное состояние](#актуальное-состояние)
- [Рыночные данные](#рыночные-данные)
  - [subscribeQuotes](#subscribequotes)
  - [subscribeDepth](#subscribedepth)
  - [quotesHistory](#quoteshistory)
  - [getServerTime](#getservertime)
- [Ордера](#ордера)
  - [Торговые команды](#торговые-команды)
  - [orderOpen](#orderopen)
  - [orderModify](#ordermodify)
  - [orderClose](#orderclose)
  - [orderDelete](#orderdelete)
  - [orderTransfer](#ordertransfer)
  - [ordersClose](#ordersclose)
  - [ordersHistory](#ordershistory)
  - [Уведомления](#уведомления)
- [Сообщения](#сообщения)
- [Аккаунт](#аккаунт)
- [Числа](#числа)
  - [Хелперы конвертации](#хелперы-конвертации)
  - [Наценки](#наценки)
- [Типы](#типы)

# Начало работы

Пакет — браузерный клиент WebSocket терминала (`/websockets?session=trader`). Он покрывает то, что нужно торговому терминалу: состояние счёта, котировки, стакан, историю, ордера, сообщения брокера и сессии клиента.

Пакет написан на TypeScript и не имеет зависимостей. Он подключается и через `import`, и через `require`.

## Установка

```bash
npm install trader-client
```

## Требования

Терминал, который использует эту библиотеку, должен быть на том же домене, что и терминал, настроенный у брокера. Если терминал брокера — `terminal.broker.com`, этот может быть `external.broker.com`: кука сессии ставится для `broker.com`.

Сессия хранится в куке `JWT`. Она `httpOnly`, поэтому библиотека её не читает и не пишет. Браузер сам отправляет её при подключении к WebSocket и в `POST /login`. Страница с другого домена куку не получит, и сокет закроется как неавторизованный.

## Создание клиента

```ts
import { TerminalClient } from 'trader-client';

const client = new TerminalClient({
  url: 'https://broker.example',
  lang: 'ru',
});
```

Параметры:

| Параметр             | Описание                                                                                                                                       | По умолчанию         |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| url                  | Хост терминала брокера, `https://host` или `wss://host`. Вход, смена счёта и сокет идут на этот хост, не на хост страницы. Путь не учитывается |                      |
| lang                 | Язык серверных текстов в этой сессии                                                                                                           | `en`                 |
| requestTimeout       | Таймаут запроса в мс                                                                                                                           | `30000`              |
| reconnectionAttempts | Попыток переподключения после обрыва                                                                                                           | `Infinity`           |
| pingInterval         | Интервал пинга в мс, `0` выключает его                                                                                                         | `20000`              |
| fetch                | Реализация `fetch` для `login` и `useAccount`                                                                                                  | `globalThis.fetch`   |
| socketFactory        | Создаёт сокет, `(url) => WebSocket`. Для тестов                                                                                                | нативный `WebSocket` |
| schedule             | Таймер, `(fn, ms) => cancel`. Для тестов                                                                                                       | `setTimeout`         |

Один клиент держит одну сессию. Создайте его один раз и используйте дальше.

## Подключение

`connect()` открывает сокет и возвращает [данные инициализации](#данные-инициализации), когда сервер прислал всё состояние счёта.

```ts
import { TerminalClient, TerminalError } from 'trader-client';

try {
  const state = await client.connect();
  console.log(state.symbols, state.orders);
} catch (error) {
  if (error instanceof TerminalError && error.key === 'Unauthorized') {
    // Куки сессии нет: показываем форму входа.
  }
}
```

Возможны два исхода:

1. У браузера есть кука сессии. Сервер авторизует клиента, присылает состояние, и `connect()` завершается успешно.
2. Куки нет или она истекла. Сервер сразу закрывает сокет, и `connect()` отклоняется с `TerminalError` с ключом `Unauthorized`. Дальше нужен [вход](#вход).

`connect()` отклоняется с `ConnectTimeout`, если состояние не пришло за 30 секунд. Повторный вызов `connect()` закрывает текущий сокет и отклоняет предыдущий незавершённый вызов с `Closed`.

## Вход

```ts
await client.login({ login: 'trader@example.com', password: 'secret' });
```

`login` отправляет `POST /login` на хост из `url`, терминал брокера, с `credentials: 'include'`. Хост страницы не вызывается. При `url: 'https://terminal.broker.com'` запрос — `POST https://terminal.broker.com/login`. Сервер записывает куку сессии. Затем `login` вызывает `connect()` и возвращает данные инициализации.

| Ключ ошибки     | Значение                                                                                         |
| --------------- | ------------------------------------------------------------------------------------------------ |
| Login           | Ответ не в JSON, или вход не удался и сервер не прислал свою ошибку. Ошибки полей лежат в `args` |
| InvalidPassword | Неверный пароль                                                                                  |
| UserNotFound    | Неизвестный логин                                                                                |
| другой          | Другой ключ сервера, например клиент заблокирован                                                |

Пароль уходит только на `/login` терминала. Библиотека его не хранит.

## Смена торгового счёта

```ts
const state = await client.useAccount(tradingAccountId);
```

`useAccount` вызывает `GET /trading-account/set/:id`, и сервер сохраняет выбор в куке `anid`. Затем клиент открывает новый сокет и возвращает данные инициализации этого счёта. Срабатывает событие `reconnected`.

Id счетов — в `state.tradingAccounts`. Для нецелого id или id меньше 1 метод бросает `TradingAccount` без запроса.

## Переподключение

После обрыва сокет переподключается с растущей задержкой: 1, 2, 4, 8, 16 секунд и дальше каждые 30. Браузер снова отправляет куку, и сервер присылает новые данные инициализации в событии `reconnected`.

Сервер может и сам перезапустить сессию: приходит `reconnecting` с номером попытки `0`, а за ним новые данные инициализации.

Если после переподключения данные инициализации не пришли за 30 секунд, клиент закрывает сокет и пробует снова.

Переподключение останавливается, когда сервер отправляет на страницу входа, разлогинивает клиента или выкидывает сессию с другого устройства. Срабатывает событие `redirect` с адресом, и сокет остаётся закрытым.

Подписки на новый сокет не переносятся. Подпишитесь заново в `reconnected`:

```ts
client.on('reconnected', () => {
  client.subscribeQuotes(watched);
  client.subscribeDepth(depthSymbols);
});
```

## Завершение

```ts
client.destroy();
```

`destroy()` закрывает сокет, останавливает переподключение и пинг. Незавершённый `connect()` отклоняется с `Closed`. Кука сессии остаётся, и следующий `connect()` снова авторизует клиента.

## Вызов метода

Именованные методы — обёртки. Любой метод сокета можно вызвать напрямую. Каждый аргумент `callNode` и `callResult` становится одним элементом списка аргументов. Таблица `{ fields, data }` в ответе разворачивается в объекты.

`callNode` ждёт колбэк в стиле Node.js: `(error, result)`. Так отвечают ордера и история.

`callResult` ждёт объект `{ Result, Error }`. Так отвечают сообщения, язык и сессии клиента.

`send` отправляет метод без колбэка. `args` — список аргументов. Если сокет не открыт, метод бросает `Closed`.

```ts
const orders = await client.callNode<Order[]>('OrdersHistory', {
  TimeFrom: from,
  TimeTo: to,
});

const page = await client.callResult<BrokerMessagesPage>('Messages', request);

client.send('SubscribeQuote', [{ Symbols: [1, 2] }]);
```

`GetServerTime` отвечает одним числом, поэтому ни один из хелперов ему не подходит. Используйте `getServerTime()`.

## Ошибки

Все ошибки — `TerminalError`:

| Поле    | Описание                                               |
| ------- | ------------------------------------------------------ |
| key     | Ключ ошибки, например `OffQuotes` или `NotEnoughMoney` |
| message | Текст от сервера или сам ключ                          |
| args    | Аргументы ошибки, например `{ Ticket: 15 }`            |

Ключи, которые выставляет сам клиент:

| Ключ            | Когда                                                                        |
| --------------- | ---------------------------------------------------------------------------- |
| Unauthorized    | Сессии нет, клиент вышел или отключён. В `message` — адрес страницы входа    |
| Login           | `login` не удался                                                            |
| TradingAccount  | В `useAccount` передан неверный id, или сервер его отклонил                  |
| Redirect        | Сессию выкинули с другого устройства или токен неверный. В `message` — адрес |
| ConnectTimeout  | Состояние не пришло за 30 секунд                                             |
| Timeout         | Нет ответа за `requestTimeout`                                               |
| Closed          | Сокет закрыт или заменён. С этим ключом падают и вызовы до открытия сокета   |
| ReconnectFailed | Закончились попытки `reconnectionAttempts`                                   |

Остальные ключи приходят от сервера без изменений.

`Unauthorized`, `Redirect`, `ConnectTimeout` и `ReconnectFailed` отклоняют незавершённый `connect`, `login` или `useAccount`. Если сессия уже работает, её завершение видно по событиям `redirect` и `close`.

# Состояние

## Данные инициализации

`connect`, `login` и `useAccount` возвращают `TerminalSnapshot`: данные, с которых терминал начинает работу. Это символы, счета, ордера, котировки и настройки на момент подключения. Последние такие данные лежат в `client.current`.

| Поле               | Описание                                                                                                                                           |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| client             | `{ Info, Money }`. `Info` — профиль: валюта счёта `Info.CurrencyId`, плечо, уровни margin call и stop out. `Money` — `Balance`, `Bonus` и `Credit` |
| tradingAccounts    | Торговые счета клиента                                                                                                                             |
| orders             | Открытые рыночные и отложенные ордера                                                                                                              |
| symbols            | Символы по id                                                                                                                                      |
| symbolSettings     | Настройки символов для счёта: наценки, комиссия, видимость, торговля в стакане                                                                     |
| symbolCategories   | Категории символов                                                                                                                                 |
| symbolSessions     | Торговые сессии по дням недели                                                                                                                     |
| symbolSets         | Наборы символов обзора рынка                                                                                                                       |
| currencies         | Валюты по id                                                                                                                                       |
| quotes             | Последняя котировка каждого символа: `SymbolId`, `Time`, `Ask`, `Bid`                                                                              |
| firstBarTimes      | Время первого бара по символу и таймфрейму                                                                                                         |
| serverTime         | Время сервера в мс на момент этих данных                                                                                                           |
| historyPackageSize | Баров в пакете истории, см. [quotesHistory](#quoteshistory)                                                                                        |
| ip                 | IP клиента, каким его видит сервер                                                                                                                 |

## События

`on(event, handler)` подписывает на событие и возвращает функцию отписки.

```ts
const off = client.on('quote', (ticks) => {
  for (const tick of ticks) {
    render(tick.SymbolId, tick.Ask, tick.Bid);
  }
});

off();
```

| Событие       | Данные                                   | Когда                                                                                     |
| ------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------- |
| open          |                                          | Сокет открыт, состояние ещё загружается                                                   |
| ready         | `TerminalSnapshot`                       | `connect` или `login` завершился                                                          |
| reconnected   | `TerminalSnapshot`                       | Новые данные инициализации после переподключения, `useAccount` или перезапуска на сервере |
| reconnecting  | `number`                                 | Номер попытки переподключения. `0` — сервер перезапускает сессию                          |
| close         | `{ code, reason }`                       | Сокет закрылся                                                                            |
| redirect      | `string`                                 | Сервер прислал редирект, например `/auth/login`                                           |
| quote         | `QuoteTick[]`                            | Новые тики подписанных символов                                                           |
| depth         | `DepthFrame[]`                           | Кадры стакана подписанных символов                                                        |
| symbols       | `Record<string, Symbol>`                 | Символы изменились                                                                        |
| currencies    | `Record<string, Currency>`               | Валюты изменились                                                                         |
| symbolSets    | `SymbolSet[]`                            | Наборы символов изменились                                                                |
| firstBarTimes | `Record<string, Record<string, number>>` | Время первых баров изменилось                                                             |
| notify        | `TradeNotify`                            | Изменения счёта и ордеров, см. [Уведомления](#уведомления)                                |
| order         | `OrderServerMessage`                     | Ошибки [ordersClose](#ordersclose)                                                        |

## Актуальное состояние

Данные инициализации — это состояние на момент подключения, и клиент не применяет к ним события. Держите свою копию и обновляйте её по событиям:

- `quote` обновляет `quotes`;
- `symbols`, `currencies`, `symbolSets` и `firstBarTimes` заменяют соответствующие записи;
- `notify` меняет ордера, баланс и профиль;
- после `reconnected` замените копию новыми данными инициализации.

# Рыночные данные

## subscribeQuotes

```ts
client.subscribeQuotes([1, 2, 5]);
```

Задаёт символы для события `quote`. Каждый вызов заменяет прежний список, пустой массив отписывает от всех. Для каждого нового символа сервер сразу присылает текущую котировку.

Тик — `{ SymbolId, Time, Ask, Bid }`: время в unix мс, цены целыми числами без наценки счёта (см. [Наценки](#наценки)). Тики приходят пачками.

## subscribeDepth

```ts
client.subscribeDepth([1]);

client.on('depth', (frames) => {
  for (const frame of frames) {
    render(frame.SymbolId, frame.Kind, frame.Asks, frame.Bids);
  }
});
```

Задаёт символы для события `depth`. Каждый вызов заменяет прежний список и присылает полный стакан по каждому символу из него.

| Поле       | Описание                                                                                              |
| ---------- | ----------------------------------------------------------------------------------------------------- |
| SymbolId   | Символ                                                                                                |
| Seq        | Номер кадра. Дифф приходит с номером на 1 больше предыдущего                                          |
| Time       | Время в мс                                                                                            |
| Kind       | `0` полный стакан, `1` дифф                                                                           |
| Asks, Bids | Уровни. Полный стакан: `{ Price, Volume, Ticket, Type }`. Дифф: `{ Op, Price, Volume, Ticket, Type }` |
| Checksum   | Контрольная сумма стакана после кадра                                                                 |
| Epoch      | Эпоха потока. В новой эпохе `Seq` начинается заново                                                   |

Полный стакан заменяет текущий. Дифф меняет уровни по `Ticket`: `Op` `1` добавляет или заменяет уровень, `Op` `0` удаляет его. Если пропущен `Seq` или сменилась `Epoch`, вызовите `subscribeDepth` ещё раз, чтобы получить полный стакан.

## quotesHistory

```ts
const bars = await client.quotesHistory(symbolId, 'H1', packageId);
```

Загружает один пакет баров. Таймфреймы: `M1`, `H1`, `W1`, `MN1`. Старшие таймфреймы собираются из них на клиенте.

В пакете `historyPackageSize` баров из данных инициализации. `historyPackageId` переводит unix-время в номер этого пакета, а `historyPackageTime` — номер обратно в его первую секунду. Время можно передать в секундах или в миллисекундах. Пакет 0 начинается с unix-секунды 1.

```ts
import { historyPackageId, historyPackageTime } from 'trader-client';

const id = historyPackageId(time, 'H1', state.historyPackageSize);
const from = historyPackageTime(id, 'H1', state.historyPackageSize);
```

Бар — объект. В проводе каждая цена, кроме `AskHigh`, записана как `AskHigh` минус эта цена. Библиотека возвращает абсолютные цены.

| Поле        | Описание                                         |
| ----------- | ------------------------------------------------ |
| Time        | Unix секунды                                     |
| AskOpen     | Ask open                                         |
| AskHigh     | Ask high                                         |
| AskLow      | Ask low                                          |
| AskClose    | Ask close                                        |
| AskVolume   | Число тиков. Отдельный объём сервер не присылает |
| BidOpen     | Bid open                                         |
| BidHigh     | Bid high                                         |
| BidLow      | Bid low                                          |
| BidClose    | Bid close                                        |
| BidVolume   | Число тиков, то же значение, что `AskVolume`     |
| TicksVolume | Число тиков                                      |

Цены целые, без наценки. Пустой пакет возвращается как `[]`. История начинается с `firstBarTimes[symbolId][timeFrame]`.

## getServerTime

```ts
const now = await client.getServerTime();
```

Время сервера в unix мс. Подходит, чтобы узнать расхождение часов браузера.

# Ордера

Все цены и объёмы в ордерах — целые числа, см. [Числа](#числа).

## Торговые команды

| TradeCmd | Ордер                          |
| -------- | ------------------------------ |
| 0        | Buy                            |
| 1        | Sell                           |
| 2        | Buy limit                      |
| 3        | Sell limit                     |
| 4        | Buy stop                       |
| 5        | Sell stop                      |
| 6        | Балансовая операция, в истории |
| 7        | Бонус, в истории               |
| 8        | Кредит, в истории              |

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

| Поле         | Описание                                                                                                |
| ------------ | ------------------------------------------------------------------------------------------------------- |
| SymbolId     | Символ                                                                                                  |
| TradeCmd     | `0`–`5`, см. [Торговые команды](#торговые-команды)                                                      |
| Volume       | Объём в валюте маржи символа                                                                            |
| Price        | Уровень отложенного ордера. Для рыночного — цена, которую видел трейдер; сервер сверяет её с `Slippage` |
| Sl, Tp       | Стоп-лосс и тейк-профит, `0` — не задан                                                                 |
| Slippage     | Допустимое отклонение от `Price` в пунктах                                                              |
| Expiration   | Срок отложенного ордера, unix секунды, `0` — без срока                                                  |
| TrailingStop | Дистанция трейлинг-стопа в пунктах                                                                      |
| Comment      | Комментарий к ордеру                                                                                    |
| UserData     | Любое число, сохраняется в ордере                                                                       |

Возвращает `{ Orders }`: ордера, которые операция создала или изменила, с `Ticket`, ценами и комиссией. Тот же ордер приходит и уведомлением `NotifyOrderOpen`.

`Price` отправляется без наценки, см. [Наценки](#наценки).

## orderModify

```ts
await client.orderModify({ Ticket: 15, Sl: priceToInt(1.081, symbol) });
```

Меняет открытый или отложенный ордер. Передайте `Ticket` и поля, которые меняются: `Sl`, `Tp`, `Price` (уровень отложенного), `Expiration`, `TrailingStop`, `Comment`. Возвращает `{ result: true }`. Затем ордер приходит уведомлением `NotifyOrderModify`.

## orderClose

```ts
await client.orderClose({ Ticket: 15 });
await client.orderClose({
  Ticket: 15,
  Volume: volumeToInt(0.1, marginCurrency),
});
```

Закрывает рыночный ордер. Без `Volume` ордер закрывается целиком. С `Volume` закрывается только эта часть, остаток остаётся открытым. `Price` и `Slippage` работают так же, как в `orderOpen`.

Возвращает пустой объект. Результат приходит уведомлениями: `NotifyOrderClose` для закрытого ордера и `NotifyOrderPartialCloseChild` для остатка при частичном закрытии.

## orderDelete

```ts
await client.orderDelete({ Ticket: 16 });
```

Удаляет отложенный ордер. Возвращает `{ result: true }`. Ордер приходит уведомлением `NotifyOrderDelete`.

## orderTransfer

```ts
await client.orderTransfer({ Ticket: 15 });
```

Превращает открытую позицию в валюту, которую она держит. Позиция закрывается по цене открытия, а деньги переходят на счёт клиента в этой валюте. Возвращает `{ result: true }`.

Условия:

- ордер — открытый рыночный;
- счёт реальный или тестовый, и брокер разрешил для него перевод;
- покупка разрешена, когда валюта счёта — валюта прибыли символа, продажа — когда валюта маржи. На USD-счёте: купить EURUSD или продать USDJPY.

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

Закрывает несколько ордеров сразу. Сервер не отвечает на этот вызов, поэтому метод ничего не возвращает. Закрытые ордера приходят уведомлением `NotifyOrderClose`. Ордер, который не удалось закрыть, приходит в событии `order`:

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

Закрытые ордера и удалённые отложенные ордера с `CloseTime` в `[timeFrom, timeTo)`. Обе границы — unix мс. Балансовые операции, бонусы и кредиты тоже входят в историю (`TradeCmd` `6`–`8`).

## Уведомления

Событие `notify` несёт `TradeNotify` с полями `Cmd` и `Result`.

| Cmd                                                           | Result                                                                             |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| NotifyOrderOpen                                               | Новый ордер                                                                        |
| NotifyOrderModify                                             | Изменённый ордер                                                                   |
| NotifyOrderClose                                              | Закрытый ордер, он уходит в историю                                                |
| NotifyOrderDelete                                             | Удалённый отложенный ордер                                                         |
| NotifyOrderPartialCloseChild                                  | Часть частично закрытого ордера, которая осталась открытой                         |
| NotifyBalanceChanged                                          | `{ Balance }`                                                                      |
| NotifyBonusChanged                                            | `{ Bonus }`                                                                        |
| NotifyCreditChanged                                           | `{ Credit }`                                                                       |
| NotifyClient                                                  | `{ Client: { Info } }`, новый профиль                                              |
| NotifyChangeClient                                            | Изменённые поля профиля                                                            |
| NotifyChangeTradingAccount                                    | Изменённый торговый счёт. `SymbolSettings`, если есть, — полный новый список счёта |
| NotifyChangeDisplayName                                       | `{ Id, DisplayName }`                                                              |
| NotifyChangeClientStatus                                      | `{ Id, ClientStatus }`                                                             |
| NotifyChangeClientSort                                        | `{ Id, ClientSort }`                                                               |
| NotifyMessage                                                 | Новое сообщение брокера, перезагрузите [сообщения](#сообщения)                     |
| NotifyClientSessions                                          | Изменился список [сессий клиента](#аккаунт)                                        |
| NotifyTraderLogin, NotifyTraderLogout, NotifyTraderDisconnect | Торговые сессии клиента, для журнала событий                                       |
| NotifyTraderReload                                            | Брокер просит перезагрузить состояние. Вызовите `connect()` заново                 |

`TradeNotify` — объединение по `Cmd`, поэтому после проверки `Cmd` TypeScript знает тип `Result`.

На уведомления по ордерам сервер ждёт подтверждение доставки и без него закрывает сокет. Клиент отправляет подтверждение сам.

# Сообщения

Сообщения от брокера клиенту.

| Метод                                 | Результат              | Описание                                                                 |
| ------------------------------------- | ---------------------- | ------------------------------------------------------------------------ |
| messagesFrom()                        | `BrokerMessageSenders` | Отправители: id → имя по языкам                                          |
| messages({ From, Limit, Offset })     | `{ count, rows }`      | Страница сообщений от заданных отправителей                              |
| messageRead(id)                       | `boolean`              | Отмечает сообщение прочитанным                                           |
| checkNewMessages()                    | `boolean`              | `true`, если есть непрочитанные                                          |
| messageDevelopersSend(email, message) | `boolean`              | Отправляет сообщение разработчикам платформы. `email` — адрес для ответа |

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

Тексты лежат в `I18n` по языкам. Сообщения приходят на языке сессии.

# Аккаунт

| Метод                        | Результат         | Описание                                                   |
| ---------------------------- | ----------------- | ---------------------------------------------------------- |
| changeLang(lang)             | `boolean`         | Сохраняет язык в профиле клиента                           |
| clientSessions()             | `ClientSession[]` | Открытые сессии клиента на всех устройствах                |
| clientSessionKick(sessionId) | `boolean`         | Закрывает сессию. `''` закрывает все сессии, кроме текущей |

`changeLang` оставляет язык открытой сессии прежним. Чтобы сменить его, создайте клиент с новым `lang`.

В `ClientSession` есть `Id`, `IP`, `UserAgent`, `OS`, `Device`, `TimeLogin` и `LastActive`. `Current` отмечает текущую сессию. `clientSessionKick` возвращает `false` для текущей сессии. Когда список меняется, приходит `notify` с `NotifyClientSessions`.

# Числа

## Хелперы конвертации

Сервер отдаёт и принимает целые числа. У каждого вида значений своё число знаков после запятой:

| Поля                                                                                           | Знаков                                                           |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `OpenPrice`, `ClosePrice`, `Price`, `Sl`, `Tp`, `TrailingStop`, цены котировки и бара, наценки | `symbol.FractionalDigits`                                        |
| `Volume`                                                                                       | `VolumeFractionalDigits` у `currencies[symbol.MarginCurrencyId]` |
| `Balance`, `Bonus`, `Credit`, `Profit`, `Swap`, `Commission`, `Margin`, `Equity`, `FreeMargin` | `DepositFractionalDigits` валюты счёта                           |

Одно число переводят `priceToFloat` / `priceToInt`, `volumeToFloat` / `volumeToInt`, `moneyToFloat` / `moneyToInt`. `pricesToFloat` / `pricesToInt`, `volumesToFloat` / `volumesToInt`, `moneyFieldsToFloat` / `moneyFieldsToInt` возвращают копию, в которой переведены все такие поля. Исходный объект не меняется. Формат объёма в лотах терминал считает отдельно, эти функции его не применяют.

`Balance`, `Bonus` и `Credit` приходят в `client.Money`. `Profit`, `Swap` и `Commission` — в ордере. `Margin`, `Equity` и `FreeMargin` в данных инициализации нет: терминал считает их из баланса и ордеров в тех же единицах, и те же функции их переводят.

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

`toInt` отбрасывает лишние знаки после запятой. Обе функции бросают `RangeError` на `NaN`, `Infinity` и неверное число знаков. Запятая сдвигается в строковой записи числа, поэтому `toInt(1.1, 5)` даёт ровно `110000`.

## Наценки

Брокер может задать наценку на символ для счёта: `MarkupAsk` и `MarkupBid` в `state.symbolSettings`, в пунктах цены. В протоколе цены приходят без неё: котировки, бары, стакан и цены ордеров. Официальный терминал добавляет наценку при показе. Делайте так же, чтобы трейдер видел те же цены.

```ts
const settings = state.symbolSettings.find((s) => s.SymbolId === symbolId);
const markupAsk = settings?.MarkupAsk ?? 0;
const markupBid = settings?.MarkupBid ?? 0;

const shownAsk = ask + markupAsk;
const shownBid = Math.max(0, bid - markupBid);
```

| Значение                               | Цена для показа            |
| -------------------------------------- | -------------------------- |
| Ask в котировках, барах, стакане       | `ask + MarkupAsk`          |
| Bid в котировках, барах, стакане       | `bid - MarkupBid`          |
| `OpenPrice` ордера                     | `OpenPrice + OpenMarkup`   |
| `ClosePrice` закрытого ордера          | `ClosePrice + CloseMarkup` |
| Текущая цена закрытия открытой покупки | Показанный bid             |
| Текущая цена закрытия открытой продажи | Показанный ask             |

При отправке `Price` в `orderOpen`, `orderModify`, `orderClose` и `ordersClose` уберите наценку из показанной цены. Правило зависит от `TradeCmd` ордера, в том числе при закрытии:

| TradeCmd                   | `Price` в протоколе |
| -------------------------- | ------------------- |
| Buy, buy stop, sell limit  | `shown - MarkupAsk` |
| Sell, sell stop, buy limit | `shown + MarkupBid` |

`Sl` и `Tp` отправляются как показаны, с наценкой.

# Типы

Пакет экспортирует типы всего, что отправляет и получает:

| Область   | Типы                                                                                                                                                                                                                |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Клиент    | `TerminalClient`, `TerminalClientOptions`, `TerminalError`, `TerminalErrorBody`                                                                                                                                     |
| Состояние | `TerminalSnapshot`, `ClientState`, `ClientInfo`, `AccountMoney`, `TradingAccount`, `SymbolSettings`, `ClientSession`                                                                                                |
| Рынок     | `Symbol`, `SymbolCategory`, `SymbolSession`, `SymbolSet`, `Currency`, `QuoteTick`, `DepthFrame`, `Bar`                                                                                                              |
| Ордера    | `Order`, `OpenedOrder`, `OrderOpenRequest`, `OrderOpenResult`, `OrderModifyRequest`, `OrderCloseRequest`, `OrderCloseResult`, `OrderDeleteRequest`, `OrderTransferRequest`, `OrdersCloseRequest`, `OrderFlagResult` |
| События   | `TerminalEvents`, `TradeNotify`, `OrderServerMessage`, `CloseInfo`                                                                                                                                                  |
| Сообщения | `BrokerMessage`, `BrokerMessagesPage`, `BrokerMessageSenders`, `MessagesRequest`                                                                                                                                    |
