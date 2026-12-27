import { Agent, type RequestOptions } from 'node:https';
import type { Duplex } from 'node:stream';
import { connect, type ConnectionOptions } from 'node:tls';

const TRIES = 5;
const TRY_MS = 2000;

type Connected = (error: Error | null, socket: Duplex) => void;

/**
 * Opens connections that do not get stuck. On a poor line some never open, and
 * Node would wait two minutes for one, or for IPv6 where there is none.
 */
class RetryingAgent extends Agent {
  override createConnection(
    options: RequestOptions,
    connected?: Connected,
  ): undefined {
    this.attempt(options, connected!, TRIES);
  }

  private attempt(
    options: RequestOptions,
    connected: Connected,
    triesLeft: number,
  ) {
    const socket = connect({ ...options, family: 4 } as ConnectionOptions);
    const failed = (error: Error) => {
      clearTimeout(timer);
      // Closing it can still raise an error, which nobody waits for any more.
      socket.off('connect', opened).on('error', () => undefined);
      socket.destroy();
      if (triesLeft > 1) this.attempt(options, connected, triesLeft - 1);
      else connected(error, socket);
    };
    const opened = () => {
      clearTimeout(timer);
      socket.off('error', failed);
      connected(null, socket);
    };
    const timer = setTimeout(
      () => failed(new Error('Telegram did not accept a connection')),
      TRY_MS,
    );
    socket.once('error', failed).once('connect', opened);
  }
}

export const telegramAgent = new RetryingAgent({
  keepAlive: true,
  keepAliveMsecs: 10000,
});
