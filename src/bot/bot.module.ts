import { Module } from '@nestjs/common';
import { BotService } from './bot.service.js';
import { BotController } from './bot.controller.js';
import { InterviewQuestionsController } from './interview-questions.controller.js';
import { JobsController } from './jobs.controller.js';
import { JoinLinksService } from './join-links.service.js';
import { DraftsService } from './drafts.service.js';
import { ExpectationsService } from './expectations.service.js';
import { VoiceService } from './voice.service.js';
import { VoicePostsService } from './voice-posts.service.js';
import { ChannelInfoService } from './channel-info.service.js';
import { PortfolioService } from './portfolio/portfolio.service.js';
import { MenuService } from './menu.service.js';
import { SubscriptionService } from './subscription.service.js';
import { QuestionsService } from './questions.service.js';
import { ResourcesService } from './resources.service.js';
import { ReferralsService } from './referrals.service.js';
import { InterviewQuestionsService } from './interview-questions.service.js';
import { SubmissionsService } from './submissions.service.js';
import { StatsService } from './stats.service.js';
import { JobsService } from './jobs.service.js';
import { JobAppOutboxService } from './job-app-outbox.service.js';
import { InlineService } from './inline.service.js';
import { BookmarksService } from './bookmarks.service.js';
import { RecapService } from './recap.service.js';
import { AlertsService } from './alerts.service.js';
import { PageReaderService } from './page-reader.service.js';
import { ContributeFormService } from './contribute-form.service.js';
import { CommunityService } from './community.service.js';
import { DailyQuestionsService } from './daily/daily-questions.service.js';
import { JobDeadlinesService } from './job-deadlines.service.js';
import { BotUpdate } from './bot.update.js';
import { NewsModule } from '../news/news.module.js';
import { PostsModule } from '../posts/posts.module.js';
import { AiModule } from '../ai/ai.module.js';

@Module({
  imports: [NewsModule, PostsModule, AiModule],
  controllers: [BotController, JobsController, InterviewQuestionsController],
  providers: [
    BotService,
    ExpectationsService,
    DraftsService,
    VoiceService,
    VoicePostsService,
    QuestionsService,
    JoinLinksService,
    ChannelInfoService,
    PortfolioService,
    MenuService,
    SubscriptionService,
    ResourcesService,
    ReferralsService,
    InterviewQuestionsService,
    SubmissionsService,
    StatsService,
    JobsService,
    JobAppOutboxService,
    InlineService,
    BookmarksService,
    RecapService,
    AlertsService,
    PageReaderService,
    ContributeFormService,
    CommunityService,
    DailyQuestionsService,
    JobDeadlinesService,
    BotUpdate,
  ],
})
export class BotModule {}
