import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { ConfigService } from '@nestjs/config';
import { PrismaClient } from '../../prisma/generated/prisma/client.js';

const MAX_ATTEMPTS = 5;

@Injectable()
export class DatabaseService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(DatabaseService.name);

  constructor(config: ConfigService) {
    super({
      adapter: new PrismaPg({
        connectionString: config.getOrThrow<string>('DATABASE_URL'),
        // The default is to wait for ever, which looks like a running bot.
        connectionTimeoutMillis: 20_000,
        max: 10,
        idleTimeoutMillis: 30_000,
      }),
    });
  }

  async onModuleInit() {
    for (let attempt = 1; ; attempt++) {
      try {
        // A real query: $connect() alone succeeds without reaching the server.
        await this.$queryRaw`SELECT 1`;
        this.logger.log('✅ Connected to the database');
        return;
      } catch (error) {
        this.logger.error(
          `Database attempt ${attempt} of ${MAX_ATTEMPTS} failed: ${(error as Error).message}`,
        );
        if (attempt === MAX_ATTEMPTS) throw error;
        await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
      }
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
