import { setDefaultResultOrder } from 'node:dns';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { getBotToken } from 'nestjs-telegraf';
import { Telegraf, TelegramError } from 'telegraf';
import { loadEnv } from './config/env.js';
import { FreezeCheck } from './freeze-check.js';
import { redactSecrets } from './bot/utils/trace.js';

/** EX_CONFIG. The service file does not restart on this one: only you can fix it. */
const EXIT_BAD_CONFIG = 78;
const EXIT_RETRY = 1;

const logger = new Logger('Main');

process.on('unhandledRejection', (reason) => {
  const msg =
    reason instanceof Error ? (reason.stack ?? reason.message) : String(reason);
  logger.error(`[Process] rejected promise: ${redactSecrets(msg)}`);
});
process.on('uncaughtException', (error) => {
  logger.error(
    `[Process] uncaught exception: ${redactSecrets(error.stack ?? error.message)}`,
  );
  process.exit(EXIT_RETRY);
});

// Node allows each address of a host 250 ms, less than a distant server needs,
// and then hangs on the last one: often IPv6, which many networks cannot reach.
setDefaultResultOrder('ipv4first');
setDefaultAutoSelectFamilyAttemptTimeout(5000);

const problems = loadEnv();
if (problems.length > 0) {
  logger.error(`Fix your .env file:\n  - ${problems.join('\n  - ')}`);
  process.exit(EXIT_BAD_CONFIG);
}

const freezeCheck = new FreezeCheck();
freezeCheck.start();

try {
  // Imported late: modules read the environment while they are being loaded.
  const { AppModule } = await import('./app.module.js');
  const { BotService } = await import('./bot/bot.service.js');
  const { BotUpdate } = await import('./bot/bot.update.js');
  const app = await NestFactory.create(AppModule, { abortOnError: false });
  // Without this, stopping the service never tells Telegram we have gone.
  app.enableShutdownHooks();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  const http = app.getHttpAdapter().getInstance() as {
    disable?: (name: string) => void;
    use?: (
      fn: (
        req: unknown,
        res: { setHeader: (k: string, v: string) => void },
        next: () => void,
      ) => void,
    ) => void;
  };
  http.disable?.('x-powered-by');
  http.use?.((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  if (process.env.CORS_ORIGIN) {
    app.enableCors({ origin: process.env.CORS_ORIGIN.split(',') });
  }

  const port = Number(process.env.PORT || 9500);
  // This machine only, unless HOST says otherwise.
  await app.listen(port, process.env.HOST || '127.0.0.1');
  logger.log(`HTTP API on port ${port}`);

  const bot = app.get<Telegraf>(getBotToken());
  freezeCheck.watch(bot);
  // Resolves only when polling ends, so this is where the process waits.
  await bot.launch(
    {
      allowedUpdates: [
        'message',
        'channel_post',
        'edited_channel_post',
        'callback_query',
        'inline_query',
        // Sent only when asked for by name: who joins and leaves the channel.
        'chat_member',
      ],
    },
    () => {
      logger.log(`🤖 @${bot.botInfo?.username} is running`);
      void app
        .get(BotService)
        .notifyStarted(bot.botInfo?.username)
        .then(() => app.get(BotUpdate).publishProfile());
    },
  );
} catch (error) {
  const code = error instanceof TelegramError ? error.code : undefined;
  if (code === 401 || code === 404) {
    logger.error('Telegram rejected BOT_TOKEN. Get a new one from @BotFather.');
    process.exit(EXIT_BAD_CONFIG);
  }
  if (code === 409) {
    logger.error(
      'Another copy of this bot is already running somewhere. Stop that one.',
    );
  } else {
    logger.error(error instanceof Error ? error.stack : String(error));
  }
  process.exit(EXIT_RETRY);
}
