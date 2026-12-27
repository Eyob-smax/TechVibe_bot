import { Logger } from '@nestjs/common';
import { Telegraf } from 'telegraf';

/** Longer than one long poll (50 s) and the slowest handler (90 s) together. */
const FROZEN_AFTER_S = 180;

/**
 * Ends the process when Telegram has not answered for a while, so that the
 * service starts it again. A request stuck on a dead connection, as after the
 * computer slept, would otherwise wait forever.
 *
 * performance.now() stands still while the computer sleeps.
 */
export class FreezeCheck {
  private readonly logger = new Logger(FreezeCheck.name);
  private readonly limit =
    (Number(process.env.FROZEN_AFTER_S) || FROZEN_AFTER_S) * 1000;
  private lastAnswer = performance.now();

  /** Started before anything connects, as starting up can get stuck too. */
  start() {
    setInterval(() => {
      if (performance.now() - this.lastAnswer < this.limit) return;
      this.logger.error(
        `No answer from Telegram for ${this.limit / 1000} seconds. Restarting.`,
      );
      process.exit(1);
    }, this.limit / 6).unref();
  }

  /** Every answered request for updates shows that the bot is alive. */
  watch({ telegram }: Telegraf) {
    const callApi = telegram.callApi.bind(telegram) as typeof telegram.callApi;
    telegram.callApi = async (method, payload, options) => {
      const result = await callApi(method, payload, options);
      if (method === 'getUpdates') this.lastAnswer = performance.now();
      return result;
    };
  }
}
