import { Emitter } from './emitter.js';
import { TerminalError } from './errors.js';

const OPEN = 1;

export type SocketLike = {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
};

export type SocketFactory = (url: string) => SocketLike;

export type TransportEvents = {
  open: undefined;
  close: { code: number; reason: string };
  reconnecting: number;
  event: { name: string; args: unknown[] };
  error: TerminalError;
};

export type TransportOptions = {
  url: string;
  socketFactory?: SocketFactory;
  reconnection?: boolean;
  reconnectionDelay?: number;
  reconnectionDelayMax?: number;
  reconnectionAttempts?: number;
  requestTimeout?: number;
  schedule?: (fn: () => void, ms: number) => () => void;
};

type Pending = {
  resolve: (args: unknown[]) => void;
  reject: (error: TerminalError) => void;
  cancel: () => void;
};

/** `setTimeout` whose return value cancels it. */
const defaultSchedule = (fn: () => void, ms: number): (() => void) => {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
};

/** Socket payload as text. An `ArrayBuffer` is decoded as UTF-8. */
const textOf = (data: unknown): string => {
  if (typeof data === 'string') {
    return data;
  }
  if (data instanceof ArrayBuffer) {
    return new TextDecoder().decode(data);
  }
  return String(data);
};

/** Frames `[name, args]` and `[name, args, id]`, with reconnect. */
export class Transport extends Emitter<TransportEvents> {
  private readonly url: string;

  private readonly factory: SocketFactory;

  private readonly reconnection: boolean;

  private readonly reconnectionDelay: number;

  private readonly reconnectionDelayMax: number;

  private readonly reconnectionAttempts: number;

  private readonly requestTimeout: number;

  private readonly schedule: (fn: () => void, ms: number) => () => void;

  private socket?: SocketLike;

  private stopped = false;

  private attempt = 0;

  private nextId = 1;

  private readonly pending = new Map<number, Pending>();

  private cancelReconnect?: () => void;

  private opened = false;

  /** Does not open the socket. */
  constructor(options: TransportOptions) {
    super();
    this.url = options.url;
    this.factory =
      options.socketFactory ??
      ((url) => new WebSocket(url) as unknown as SocketLike);
    this.reconnection = options.reconnection !== false;
    this.reconnectionDelay = options.reconnectionDelay ?? 1000;
    this.reconnectionDelayMax = options.reconnectionDelayMax ?? 30000;
    this.reconnectionAttempts =
      options.reconnectionAttempts ?? Number.POSITIVE_INFINITY;
    this.requestTimeout = options.requestTimeout ?? 30000;
    this.schedule = options.schedule ?? defaultSchedule;
  }

  /** Open the socket, including another open after {@link stop}. */
  connect(): void {
    this.stopped = false;
    this.openSocket();
  }

  /** The current socket `readyState` is open. */
  get isOpen(): boolean {
    return this.socket?.readyState === OPEN;
  }

  /** True after the first successful open. Stays true across reconnects. */
  get hasOpened(): boolean {
    return this.opened;
  }

  /** Write `[name, args]`. A closed socket drops the frame. */
  send(name: string, args: unknown[]): void {
    this.write([name, args]);
  }

  /**
   * Write `[name, args, id]` and resolve with the callback arguments.
   *
   * @throws {TerminalError} `Closed` when the socket is not open, `Timeout` when the callback does not arrive.
   */
  request(name: string, args: unknown[]): Promise<unknown[]> {
    if (!this.isOpen) {
      return Promise.reject(new TerminalError('Closed', name));
    }

    const id = this.nextId;
    this.nextId += 1;

    return new Promise((resolve, reject) => {
      const cancel = this.schedule(() => {
        this.pending.delete(id);
        reject(new TerminalError('Timeout', name));
      }, this.requestTimeout);

      this.pending.set(id, { resolve, reject, cancel });
      this.write([name, args, id]);
    });
  }

  /** Stop reconnecting and close the socket. */
  stop(): void {
    this.stopped = true;
    this.cancelReconnect?.();
    this.cancelReconnect = undefined;
    this.rejectPending(new TerminalError('Closed'));
    const socket = this.socket;
    this.socket = undefined;
    if (!socket) {
      return;
    }
    socket.close();
    this.emit('close', { code: 1000, reason: '' });
  }

  /** Close the current socket and reconnect as after a network drop. */
  drop(): void {
    this.socket?.close();
  }

  /** JSON frame. No-op unless the socket is open. */
  private write(frame: unknown[]): void {
    if (!this.socket || this.socket.readyState !== OPEN) {
      return;
    }
    this.socket.send(JSON.stringify(frame));
  }

  /** Attach handlers to a new socket. A close from an older socket is ignored. */
  private openSocket(): void {
    const socket = this.factory(this.url);
    this.socket = socket;

    socket.onopen = () => {
      this.attempt = 0;
      this.opened = true;
      this.emit('open', undefined);
    };

    socket.onmessage = (event) => {
      this.onMessage(textOf(event.data));
    };

    socket.onerror = () => {
      this.emit('error', new TerminalError('Socket'));
    };

    socket.onclose = (event) => {
      if (this.socket !== socket) {
        return;
      }
      this.socket = undefined;
      this.rejectPending(new TerminalError('Closed'));
      this.emit('close', {
        code: event.code ?? 0,
        reason: String(event.reason ?? ''),
      });
      this.scheduleReconnect();
    };
  }

  /** `cb` settles the matching request. Any other name is an event. */
  private onMessage(raw: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      this.emit('error', new TerminalError('Parse'));
      return;
    }

    if (!Array.isArray(parsed)) {
      this.emit('error', new TerminalError('Parse'));
      return;
    }

    const [name, args, id] = parsed as [unknown, unknown, unknown];
    const list = Array.isArray(args) ? args : [];

    if (name === 'cb' && typeof id === 'number') {
      const pending = this.pending.get(id);
      if (!pending) {
        return;
      }
      this.pending.delete(id);
      pending.cancel();
      pending.resolve(list);
      return;
    }

    if (typeof name !== 'string') {
      this.emit('error', new TerminalError('Parse'));
      return;
    }

    // Ack before listeners. An unknown command or a throw used to skip Delivered,
    // and the server then closed the socket.
    this.acknowledgeDelivery(list);
    this.emit('event', { name, args: list });
  }

  /** Confirm `DeliveryReport` as soon as the frame is parsed. */
  private acknowledgeDelivery(args: unknown[]): void {
    for (const arg of args) {
      if (!arg || typeof arg !== 'object') {
        continue;
      }

      const report = (arg as { DeliveryReport?: unknown }).DeliveryReport;

      if (typeof report === 'number' && Number.isFinite(report)) {
        this.send('Delivered', [report]);
      }
    }
  }

  /** The delay doubles each attempt, up to 32× the base delay and `reconnectionDelayMax`. */
  private scheduleReconnect(): void {
    if (this.stopped || !this.reconnection || !this.opened) {
      return;
    }

    this.attempt += 1;
    if (this.attempt > this.reconnectionAttempts) {
      this.emit('error', new TerminalError('ReconnectFailed'));
      return;
    }

    const delay = Math.min(
      this.reconnectionDelayMax,
      this.reconnectionDelay * 2 ** Math.min(this.attempt - 1, 5),
    );

    this.cancelReconnect = this.schedule(() => {
      this.cancelReconnect = undefined;
      if (this.stopped) {
        return;
      }
      this.emit('reconnecting', this.attempt);
      this.openSocket();
    }, delay);
  }

  /** Fail every in-flight request. */
  private rejectPending(error: TerminalError): void {
    for (const pending of this.pending.values()) {
      pending.cancel();
      pending.reject(error);
    }
    this.pending.clear();
  }
}
