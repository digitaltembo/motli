type EventMap = Record<string, unknown>;

class TypedEvent<
  EM extends EventMap,
  ET extends keyof EM & string,
> extends Event {
  payload: EM[ET];
  constructor(eventType: ET, payload: EM[ET]) {
    super(eventType);
    this.payload = payload;
  }
}

export class TypedEventTarget<EM extends EventMap> extends EventTarget {
  constructor() {
    super();
  }
  dispatchTypedEvent = <ET extends keyof EM & string>(
    eventType: ET,
    payload: EM[ET],
  ) => {
    this.dispatchEvent(new TypedEvent<EM, ET>(eventType, payload));
  };

  /** Listens for events of the type, until the function returned is called */
  addTypedListener = <ET extends keyof EM & string>(
    eventType: ET,
    listener: (payload: EM[ET]) => void,
  ): (() => void) => {
    const handler = (e: Event) => listener((e as TypedEvent<EM, ET>).payload);
    this.addEventListener(eventType, handler);
    return () => this.removeEventListener(eventType, handler);
  };

  dispatch = this.dispatchTypedEvent;
  listen = this.addTypedListener;
}
