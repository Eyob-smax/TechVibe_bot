import dotenv from 'dotenv';

const REQUIRED = {
  BOT_TOKEN: 'the token @BotFather gave you',
  BOT_ADMIN_ID: 'your numeric Telegram user id',
  CHANNEL_ID: 'the channel to look after, as @name or -100...',
  DATABASE_URL: 'the Postgres connection string',
};

/** Loads .env and returns what is wrong with it, all at once. */
export function loadEnv(): string[] {
  dotenv.config({ quiet: true });

  const problems = Object.entries(REQUIRED)
    .filter(([name]) => !process.env[name]?.trim())
    .map(([name, hint]) => `${name} is missing (${hint})`);

  const adminId = process.env.BOT_ADMIN_ID?.trim();
  if (adminId && !/^\d+$/.test(adminId)) {
    problems.push('BOT_ADMIN_ID must be a number, not a username');
  }
  return problems;
}
