export type BrokerMessageText = {
  Title: string;
  Message: string;
};

export type BrokerMessage = {
  Id: number;
  DateRead: number;
  DateCreate: number;
  FromId: number;
  I18n: Record<string, BrokerMessageText>;
};

export type BrokerMessagesPage = {
  count: number;
  rows: BrokerMessage[];
};

/** Sender id to localized display name. */
export type BrokerMessageSenders = Record<string, Record<string, string>>;

export type MessagesRequest = {
  From: number[];
  Limit: number;
  Offset: number;
};
