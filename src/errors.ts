export type TerminalErrorBody = {
  Key: string;
  Message: string;
  Args: Record<string, unknown>;
};

/**
 * Failure from the socket, login, or a timed-out call.
 * `key` is a server key such as `OffQuotes`, or a client key such as `Closed` and `Timeout`.
 */
export class TerminalError extends Error {
  readonly key: string;

  readonly args: Record<string, unknown>;

  /** `message` falls back to `key` when the server sent none. */
  constructor(key: string, message = '', args: Record<string, unknown> = {}) {
    super(message || key);
    this.name = 'TerminalError';
    this.key = key;
    this.args = args;
  }
}

/** A {@link TerminalError}, a string key, or `{ Key, Message, Args }` from the server. */
export const toTerminalError = (error: unknown): TerminalError => {
  if (error instanceof TerminalError) {
    return error;
  }

  if (typeof error === 'string') {
    return new TerminalError(error);
  }

  if (error && typeof error === 'object') {
    const record = error as {
      Key?: unknown;
      key?: unknown;
      Message?: unknown;
      message?: unknown;
      Args?: unknown;
    };
    const key = stringField(record.Key) || stringField(record.key) || 'Error';
    const message = stringField(record.Message) || stringField(record.message);
    const args =
      record.Args && typeof record.Args === 'object'
        ? (record.Args as Record<string, unknown>)
        : {};
    return new TerminalError(key, message, args);
  }

  return new TerminalError('Error', String(error));
};

/** The value when it is a string, otherwise `''`. */
const stringField = (value: unknown): string =>
  typeof value === 'string' ? value : '';

/**
 * Node callback `(error, result)`.
 *
 * @throws {TerminalError} When `error` is not nullish.
 */
export const unwrapNode = <T>(args: unknown[]): T => {
  const [error, result] = args;
  if (error != null) {
    throw toTerminalError(error);
  }
  return result as T;
};

/**
 * Callback object `{ Result, Error }`. A payload without `Result` is returned as it is.
 *
 * @throws {TerminalError} When `Error` is not nullish.
 */
export const unwrapResult = <T>(args: unknown[]): T => {
  const payload = args[0];
  if (payload && typeof payload === 'object') {
    const record = payload as { Result?: T; Error?: unknown };
    if (record.Error != null) {
      throw toTerminalError(record.Error);
    }
    if ('Result' in record) {
      return record.Result as T;
    }
  }
  return payload as T;
};
