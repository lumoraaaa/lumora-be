import type { Response } from 'express';
import type { ChatStreamEvent } from '../ai.types.js';

/**
 * Runs one assistant turn as a Server-Sent Events response: sets headers,
 * sends heartbeats, aborts the turn when the client disconnects and always
 * ends the response. Used by the customer chat and the admin playground.
 */
export async function streamTurn(
  response: Response,
  controller: AbortController,
  run: (emit: (event: ChatStreamEvent) => void) => Promise<void>,
  onError: () => Promise<ChatStreamEvent>,
  /** Runs before the response ends (e.g. releasing the turn lock), so a
   * client that sends the next message right away never races it. */
  cleanup: () => Promise<void> | void = () => undefined,
) {
  response.status(200);
  response.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  response.setHeader('Cache-Control', 'no-cache, no-transform');
  response.setHeader('Connection', 'keep-alive');
  response.setHeader('X-Accel-Buffering', 'no');
  response.flushHeaders();
  const write = (event: ChatStreamEvent) => {
    if (!response.writableEnded)
      response.write(
        `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
      );
  };
  const heartbeat = setInterval(() => {
    if (!response.writableEnded) response.write(': ping\n\n');
  }, 15_000);
  response.on('close', () => {
    if (!response.writableFinished) controller.abort();
  });
  try {
    await run(write);
  } catch {
    write(await onError());
  } finally {
    clearInterval(heartbeat);
    try {
      await cleanup();
    } finally {
      response.end();
    }
  }
}
