import { Module } from '@nestjs/common';
import { BotService } from './bot.service.js';
import { BotController } from './bot.controller.js';
import { JoinLinksService } from './join-links.service.js';
import { QuestionsService } from './questions.service.js';
import { BotUpdate } from './bot.update.js';
import { NewsModule } from '../news/news.module.js';
import { PostsModule } from '../posts/posts.module.js';
import { AiModule } from '../ai/ai.module.js';

@Module({
  imports: [NewsModule, PostsModule, AiModule],
  controllers: [BotController],
  providers: [BotService, QuestionsService, JoinLinksService, BotUpdate],
})
export class BotModule {}
