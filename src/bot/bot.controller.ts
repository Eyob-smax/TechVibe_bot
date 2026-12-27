import { Controller, Get } from '@nestjs/common';
import { BotService } from './bot.service.js';
import { StatsService } from './stats.service.js';

@Controller('bot')
export class BotController {
  constructor(
    private readonly botService: BotService,
    private readonly stats: StatsService,
  ) {}

  @Get('health')
  health() {
    return this.stats.healthSnapshot();
  }
}
