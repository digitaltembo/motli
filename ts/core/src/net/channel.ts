/**
 * A two-way connection that carries messages (plain JSON objects) between a surface and the
 * relay. Implementations might be in memory, a socket, a websocket, a worker...
 */
export interface Channel<Send, Receive> {
  send: (message: Send) => void;
  /** Registers a handler for messages arriving from the other end */
  onMessage: (handler: (message: Receive) => void) => void;
  /** Registers a handler for the connection closing (from either end) */
  onClose: (handler: () => void) => void;
  close: () => void;
}

/**
 * Two connected in-memory channels. Messages are delivered asynchronously and round
 * tripped through JSON, like they would be over a real transport
 */
export function channelPair<A, B>(): [Channel<A, B>, Channel<B, A>] {
  type End<S, R> = {
    handlers: ((m: R) => void)[];
    closeHandlers: (() => void)[];
    channel?: Channel<S, R>;
  };
  const a: End<A, B> = { handlers: [], closeHandlers: [] };
  const b: End<B, A> = { handlers: [], closeHandlers: [] };
  let closed = false;
  const close = () => {
    if (closed) {
      return;
    }
    closed = true;
    queueMicrotask(() => {
      a.closeHandlers.forEach((h) => h());
      b.closeHandlers.forEach((h) => h());
    });
  };
  const deliver = <M>(handlers: ((m: M) => void)[], message: unknown) => {
    if (closed) {
      return;
    }
    const copy = JSON.parse(JSON.stringify(message)) as M;
    queueMicrotask(() => handlers.forEach((h) => h(copy)));
  };
  return [
    {
      send: (m) => deliver(b.handlers, m),
      onMessage: (h) => a.handlers.push(h),
      onClose: (h) => a.closeHandlers.push(h),
      close,
    },
    {
      send: (m) => deliver(a.handlers, m),
      onMessage: (h) => b.handlers.push(h),
      onClose: (h) => b.closeHandlers.push(h),
      close,
    },
  ];
}
