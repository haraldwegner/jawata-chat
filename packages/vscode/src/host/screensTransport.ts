// The HTTP side of the screens' clients: a post that answers a status and text, and a server-sent event stream. The clients take a
// ScreensTransport, so the plain test can stand one in; fetchTransport is the one that talks to the network.

/** One server-sent event frame: its event name when it has an event line, and its data. */
export interface SseFrame {
  /** The event name, or undefined for a frame that has no event line. */
  event: string | undefined;
  /** The data lines of the frame, joined with newlines. */
  data: string;
}

/** The two calls a screens client makes over HTTP. */
export interface ScreensTransport {
  /**
   * Posts a body and answers the status and the text of the answer.
   * @param url the full address
   * @param headers the request headers
   * @param body the request body
   */
  post(url: string, headers: Record<string, string>, body: string): Promise<{ status: number; text: string }>;
  /**
   * Opens an event stream. Resolves once the response head has arrived with status 200; rejects with an Error naming the status otherwise.
   * @param url the full address of the stream
   * @param headers the request headers
   * @param onFrame called once per complete frame
   * @param onEnd called once when the stream ends or fails
   */
  stream(
    url: string,
    headers: Record<string, string>,
    onFrame: (frame: SseFrame) => void,
    onEnd: () => void,
  ): Promise<{ close(): void }>;
}

/**
 * Reads the complete frames of a text buffer of server-sent events. A frame ends at a blank line; the text after the last blank line
 * is returned as rest, to be joined with the next chunk. Comment frames (lines starting with a colon) and frames without data are dropped.
 * @param buffer the text received so far that has not yet been read
 * @returns the complete frames in order and the unread rest
 * @public read by the plain tests
 */
export function sseFrames(buffer: string): { frames: SseFrame[]; rest: string } {
  const cut = buffer.lastIndexOf('\n\n');
  if (cut < 0) {return { frames: [], rest: buffer };}
  const complete = buffer.slice(0, cut);
  const rest = buffer.slice(cut + 2);
  const frames: SseFrame[] = [];
  for (const block of complete.split('\n\n')) {
    let event: string | undefined;
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) {
        event = line.slice(6).replace(/^ /, '');
      } else if (line.startsWith('data:')) {
        data.push(line.slice(5).replace(/^ /, ''));
      }
    }
    if (data.length > 0) {frames.push({ event, data: data.join('\n') });}
  }
  return { frames, rest };
}

/**
 * Calls fetch and, when it rejects with an Error that has a cause, rethrows an Error whose message names the cause: the cause's code
 * when it is a non-empty string, otherwise the cause's message. With no usable cause the original error is rethrown unchanged.
 * @param url the full address
 * @param init the request init (method, headers and body or signal)
 * @returns the response of fetch
 */
async function fetchNamingCause(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    const cause = (error as { cause?: { code?: unknown; message?: unknown } | null }).cause;
    if (!(error instanceof Error) || !cause) {throw error;}
    const detail =
      typeof cause.code === 'string' && cause.code !== ''
        ? cause.code
        : typeof cause.message === 'string' && cause.message !== ''
          ? cause.message
          : '';
    if (detail === '') {throw error;}
    throw new Error(`${error.message}: ${detail}`, { cause: error });
  }
}

/** The transport over the global fetch: posts and event streams with the headers the caller gives. */
export const fetchTransport: ScreensTransport = {
  async post(url, headers, body) {
    const res = await fetchNamingCause(url, { method: 'POST', headers, body });
    return { status: res.status, text: await res.text() };
  },
  async stream(url, headers, onFrame, onEnd) {
    const controller = new AbortController();
    const res = await fetchNamingCause(url, { method: 'GET', headers, signal: controller.signal });
    if (res.status !== 200) {
      throw new Error(`the stream answered status ${res.status}`);
    }
    let ended = false;
    const finish = () => {
      if (!ended) {
        ended = true;
        onEnd();
      }
    };
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    void (async () => {
      let pending = '';
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) {break;}
          pending += decoder.decode(value, { stream: true });
          const parsed = sseFrames(pending);
          pending = parsed.rest;
          for (const frame of parsed.frames) {onFrame(frame);}
        }
      } catch {
        // The stream failed or was closed; onEnd below reports it.
      } finally {
        finish();
      }
    })();
    return {
      close() {
        controller.abort();
        finish();
      },
    };
  },
};
