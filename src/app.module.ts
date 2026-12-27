import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TelegrafModule } from 'nestjs-telegraf';
import { BotModule } from './bot/bot.module.js';
import { EmailModule } from './email_service/email_service.module.js';
import { DatabaseModule } from './database/database.module.js';
import { NewsModule } from './news/news.module.js';
import { PostsModule } from './posts/posts.module.js';
import { AiModule } from './ai/ai.module.js';
import { MessageModule } from './message/message.module.js';
import { telegramAgent } from './telegram-agent.js';

@Module({
  imports: [
    ConfigModule.forRoot({ cache: true, isGlobal: true }),
    TelegrafModule.forRootAsync({
      useFactory: (config: ConfigService) => {
        const apiRoot = config.get<string>('TELEGRAM_API_ROOT');
        return {
          token: config.getOrThrow<string>('BOT_TOKEN'),
          options: {
            telegram: apiRoot ? { apiRoot } : { agent: telegramAgent },
          },
          // main.ts launches the bot. Left to the library, the launch promise
          // is dropped and any failure kills the process with no explanation.
          launchOptions: false as const,
        };
      },
      inject: [ConfigService],
    }),
    BotModule,
    EmailModule,
    DatabaseModule,
    NewsModule,
    PostsModule,
    AiModule,
    MessageModule,
  ],
})
export class AppModule {}
