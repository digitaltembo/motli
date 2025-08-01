type ReplEventPayloadMap = {
  output: string;
  waiting: null;
};

type ReplEventType = keyof ReplEventPayloadMap;
type ReplEventPayload<ET extends ReplEventType> = ReplEventPayloadMap[ET];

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
    payload: EM[ET]
  ) => {
    this.dispatchEvent(new TypedEvent<EM, ET>(eventType, payload));
  };

  addTypedListener = <ET extends keyof EM & string>(
    eventType: ET,
    listener: (payload: EM[ET]) => void
  ) => {
    this.addEventListener(eventType, (e) =>
      listener((e as TypedEvent<EM, ET>).payload)
    );
  };

  dispatch = this.dispatchTypedEvent;
  listen = this.addTypedListener;
}
