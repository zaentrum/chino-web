// chino-api's side of a person's devices, for the tests: the connection's
// route as a stream a test writes to, the answers to asks, and the examples of
// the contract (spec/portal/people.md, A person's own devices). Nothing of
// Vitest here: the tests under node --test use it too.

export const CONNECT = '/api/v1/me/devices/connect';

/** The contract's example of a hello. */
export const HELLO = {
  arrived: 1794768120000,
  ref: 'd_7Qm…',
  devices: [
    {
      ref: 'd_x81…',
      name: 'Living Room TV',
      kind: 'tv',
      connected: true,
      can: ['play', 'pause', '…'],
      playing: {
        session: '…',
        itemId: '…',
        extraId: null,
        title: 'Pioneer One',
        code: 'S01E03',
        state: 'playing',
        positionSec: 1043,
        ageMs: 400,
        durationSec: 2483,
        rate: 1,
        audio: 'a0',
        subtitle: null,
        volume: 80,
        muted: false,
        part: null,
        startedAt: '2026-11-15T18:42:00Z',
      },
    },
  ],
};

/** The contract's example of an ask. */
export const ASK = { id: '…', from: "Alex's phone", until: 1794768133000, do: 'seek', positionSec: 1200 };

export interface Opened {
  /** Who connected: the request's body. */
  body: { device: { id: string; name: string; kind: string }; client: string; shown: boolean; can: string[] };
  authorization: string;
  /** The stream is over: closed by either side. */
  over: boolean;
  /** Raw text, in whatever pieces. */
  write(text: string): void;
  event(name: string, data: unknown): void;
  comment(text: string): void;
  hello(data?: unknown): void;
  /** The server ends the stream. */
  close(): void;
}

export interface Sent {
  url: string;
  method: string;
  authorization: string | undefined;
  body: unknown;
  keepalive: boolean;
}

export interface Refusal {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}

export function devicesServer() {
  const server = {
    /** Every connection, in the order opened. */
    opened: [] as Opened[],
    /** Every other request. */
    sent: [] as Sent[],
    /** How many connect requests came, refused ones too. */
    tries: 0,
    /** A test's own answer to a connect request; 'never' for none. */
    refuse: null as null | (() => Refusal | 'never' | 'down' | undefined),
    /** The last connection opened. */
    last: (): Opened => server.opened[server.opened.length - 1],
    live: (): Opened[] => server.opened.filter((c) => !c.over),
    answers: () => server.sent.filter((s) => s.url.startsWith('/api/v1/me/devices/asks/')),
    fetch: async (url: string, init: RequestInit = {}): Promise<Response> => {
      const headers = (init.headers ?? {}) as Record<string, string>;
      if (url !== CONNECT) {
        server.sent.push({
          url,
          method: init.method ?? 'GET',
          authorization: headers.Authorization,
          body: typeof init.body === 'string' ? JSON.parse(init.body) : null,
          keepalive: init.keepalive === true,
        });
        return new Response(null, { status: 204 });
      }
      server.tries++;
      const refused = server.refuse?.();
      if (refused === 'down') throw new TypeError('Failed to fetch');
      if (refused === 'never') {
        return new Promise<Response>((_, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        });
      }
      if (refused) return new Response(JSON.stringify(refused.body ?? {}), { status: refused.status, headers: refused.headers });
      const encoder = new TextEncoder();
      let controller!: ReadableStreamDefaultController<Uint8Array>;
      const stream = new ReadableStream<Uint8Array>({
        start: (c) => {
          controller = c;
        },
        cancel: () => {
          opened.over = true;
        },
      });
      const opened: Opened = {
        body: JSON.parse(String(init.body)) as Opened['body'],
        authorization: headers.Authorization,
        over: false,
        write: (text) => {
          if (!opened.over) controller.enqueue(encoder.encode(text));
        },
        event: (name, data) => opened.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`),
        comment: (text) => opened.write(`: ${text}\n\n`),
        hello: (data = HELLO) => opened.event('hello', data),
        close: () => {
          if (opened.over) return;
          opened.over = true;
          controller.close();
        },
      };
      init.signal?.addEventListener('abort', () => {
        if (opened.over) return;
        opened.over = true;
        controller.error(new Error('aborted'));
      });
      // The place goes to the connection that came last.
      for (const before of server.opened) {
        if (!before.over && before.body.device.id === opened.body.device.id) {
          before.comment('replaced');
          before.close();
        }
      }
      server.opened.push(opened);
      return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    },
  };
  return server;
}
