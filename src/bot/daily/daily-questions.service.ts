import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from 'nestjs-telegraf';
import { Context, Markup, Telegraf } from 'telegraf';
import { DatabaseService } from '../../database/database.service.js';
import type { Screen } from '../portfolio/screens.js';
import { StatsService } from '../stats.service.js';
import { CHANNEL_MENTION } from '../utils/post-text.js';
import {
  answeredScreen,
  homeScreen,
  leaderboardScreen,
  leftMessage,
  playerName,
  type Progress,
  questionScreen,
  reminderScreen,
  REMINDER_HOURS,
  resultScreen,
  sortRanks,
} from './format.js';
import { DAILY_QUESTIONS } from './questions.js';
import {
  addDays,
  dayOf,
  finishDay,
  hourOf,
  PER_DAY,
  placeAnswer,
  streakToday,
  weekStart,
} from './rules.js';

const CHECK_INTERVAL_MS = 5 * 60 * 1000;
/** The admin hears about it when this many questions are left. */
const LOW = [15, 6, 0];
const LAST_CALL_HOUR = 21;
const LAST_CALL_STREAK = 3;
/** Nobody is reminded after this many days without playing. */
const GIVE_UP_DAYS = 7;
/** Telegram's own party effect, for three right answers. */
const PARTY = '5046509860389126442';
const HTML = {
  parse_mode: 'HTML' as const,
  link_preview_options: { is_disabled: true },
};

const { callback, url } = Markup.button;
const pause = () => new Promise((resolve) => setTimeout(resolve, 40));
const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
const isBlocked = (error: unknown) =>
  (error as { response?: { error_code?: number } }).response?.error_code ===
  403;

/** Three interview questions a day, the same for everyone. */
@Injectable()
export class DailyQuestionsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DailyQuestionsService.name);
  private readonly adminId: number;
  private readonly channelId: string;
  private timer?: NodeJS.Timeout;
  private synced = false;
  private checking = false;
  /** Confirmations already tapped: each one sends once, however often it is tapped. */
  private readonly confirmed = new Set<number>();
  private picking: Promise<unknown> = Promise.resolve();

  constructor(
    config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
    private readonly database: DatabaseService,
    private readonly stats: StatsService,
  ) {
    this.adminId = Number(config.getOrThrow<string>('BOT_ADMIN_ID'));
    this.channelId = config.getOrThrow<string>('CHANNEL_ID').trim();
  }

  onModuleInit() {
    this.timer = setInterval(
      () => void this.check(new Date()),
      CHECK_INTERVAL_MS,
    );
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Takes over new questions from the file, and corrections to unasked ones. */
  private async sync() {
    if (this.synced) return;
    const saved = new Map(
      (
        await this.database.interviewQuestion.findMany({
          where: { position: { not: null } },
        })
      ).map((one) => [one.position, one]),
    );
    const wanted = DAILY_QUESTIONS.map((one, i) => ({
      position: i + 1,
      question: one.question,
      ...placeAnswer(one.right, one.wrong, i + 1),
      explanation: one.why,
      topic: one.topic,
      source: one.source,
    }));
    await this.database.interviewQuestion.createMany({
      data: wanted.filter((one) => !saved.has(one.position)),
      skipDuplicates: true,
    });
    for (const one of wanted) {
      const old = saved.get(one.position);
      if (!old || old.askedOn) continue;
      const same =
        old.question === one.question &&
        old.explanation === one.explanation &&
        old.source === one.source &&
        old.options.join('\n') === one.options.join('\n');
      if (!same) {
        await this.database.interviewQuestion.update({
          where: { id: old.id },
          data: one,
        });
      }
    }
    this.synced = true;
  }

  /** The questions of that day. The first one to ask chooses them for everyone. */
  private today(day: string) {
    const work = this.picking.catch(() => undefined).then(() => this.pick(day));
    this.picking = work;
    return work;
  }

  private async pick(day: string) {
    await this.sync();
    const order = [
      { position: { sort: 'asc', nulls: 'last' } },
      { id: 'asc' },
    ] as const;
    const chosen = await this.database.interviewQuestion.findMany({
      where: { askedOn: day },
      orderBy: [...order],
    });
    if (chosen.length) return chosen;
    const next = await this.database.interviewQuestion.findMany({
      where: { askedOn: null },
      orderBy: [...order],
      take: PER_DAY,
    });
    if (next.length === 0) return [];
    await this.database.interviewQuestion.updateMany({
      where: { id: { in: next.map(({ id }) => id) } },
      data: { askedOn: day },
    });
    await this.tellIfLow(next.length);
    return next;
  }

  private async tellIfLow(taken: number) {
    const left = await this.left();
    if (!LOW.some((limit) => left <= limit && left + taken > limit)) return;
    await this.bot.telegram
      .sendMessage(this.adminId, leftMessage(left))
      .catch((error) => {
        this.logger.warn(`Could not tell the admin: ${errorMessage(error)}`);
      });
  }

  private left() {
    return this.database.interviewQuestion.count({ where: { askedOn: null } });
  }

  /** Days with questions between the last finished day and today. */
  private async missedDays(lastDay: string | null, day: string) {
    if (!lastDay) return 0;
    const missed = await this.database.interviewQuestion.groupBy({
      by: ['askedOn'],
      where: { askedOn: { gt: lastDay, lt: day } },
    });
    return missed.length;
  }

  private async progress(userId: bigint, day: string) {
    const [player, answered, correct] = await Promise.all([
      this.database.quizPlayer.findUnique({ where: { userId } }),
      this.database.quizAnswer.count({ where: { userId } }),
      this.database.quizAnswer.count({ where: { userId, correct: true } }),
    ]);
    if (!player) return;
    const missed = await this.missedDays(player.lastDay, day);
    return {
      ...player,
      answered,
      correct,
      streak: streakToday(player, missed, day),
    };
  }

  private answersOf(userId: bigint, ids: number[]) {
    return this.database.quizAnswer.findMany({
      where: { userId, questionId: { in: ids } },
      select: { questionId: true, correct: true },
    });
  }

  async sendHome(ctx: Context) {
    await this.show(ctx, await this.buildHome(ctx));
  }

  private async buildHome(ctx: Context): Promise<Screen> {
    const userId = BigInt(ctx.from?.id ?? 0);
    const day = dayOf(new Date());
    const questions = await this.today(day);
    const isAdmin = ctx.from?.id === this.adminId;
    const [answers, me, left, players] = await Promise.all([
      this.answersOf(
        userId,
        questions.map(({ id }) => id),
      ),
      this.progress(userId, day),
      isAdmin ? this.left() : 0,
      isAdmin ? this.database.quizPlayer.count() : 0,
    ]);
    return homeScreen({
      total: questions.length,
      done: answers.length,
      me,
      admin: isAdmin ? { left, players } : undefined,
    });
  }

  async sendLeaderboard(ctx: Context) {
    await this.show(ctx, await this.buildLeaderboard(ctx, 'week'));
  }

  private async buildLeaderboard(ctx: Context, period: 'week' | 'all') {
    const userId = BigInt(ctx.from?.id ?? 0);
    const day = dayOf(new Date());
    const where = period === 'week' ? { day: { gte: weekStart(day) } } : {};
    const [answered, correct, players, asked] = await Promise.all([
      this.database.quizAnswer.groupBy({ by: ['userId'], where, _count: true }),
      this.database.quizAnswer.groupBy({
        by: ['userId'],
        where: { ...where, correct: true },
        _count: true,
      }),
      this.database.quizPlayer.findMany(),
      this.database.interviewQuestion.groupBy({
        by: ['askedOn'],
        where: { askedOn: { lt: day } },
      }),
    ]);
    const right = new Map(correct.map((one) => [one.userId, one._count]));
    const tries = new Map(answered.map((one) => [one.userId, one._count]));
    const ranks = players
      .filter((one) => tries.has(one.userId))
      .map((one) => {
        const { lastDay } = one;
        const missed = lastDay
          ? asked.filter(({ askedOn }) => askedOn! > lastDay).length
          : 0;
        return {
          userId: one.userId,
          name: one.showName || one.userId === userId ? one.name : '🙈 Hidden',
          correct: right.get(one.userId) ?? 0,
          answered: tries.get(one.userId)!,
          streak: streakToday(one, missed, day),
        };
      });
    return leaderboardScreen(
      sortRanks(ranks),
      userId,
      period,
      players.find((one) => one.userId === userId)?.showName,
    );
  }

  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    const data = query && 'data' in query ? query.data : '';
    // Buttons from before the questions were daily.
    if (/^iq:(?:home|lock|check|q:\d+)$/.test(data)) {
      await ctx.answerCbQuery();
      await this.sendHome(ctx);
      return true;
    }
    if (!data.startsWith('dq:')) return false;
    const [, action, value, choice] = data.split(':');
    const userId = BigInt(ctx.from?.id ?? 0);

    if (action === 'a') {
      await this.answer(ctx, Number(value), Number(choice));
      return true;
    }
    if (action === 'ask' || action === 'send') {
      await this.handleAdmin(ctx, action, value);
      return true;
    }
    if (action === 'at') {
      const hour = Number(value);
      if (value !== 'off' && !REMINDER_HOURS.includes(hour)) {
        await ctx.answerCbQuery();
        return true;
      }
      const remindHour = value === 'off' ? null : hour;
      await this.database.quizPlayer.updateMany({
        where: { userId },
        data: { remindHour },
      });
      await ctx.answerCbQuery('Saved.');
      await this.change(ctx, reminderScreen(remindHour));
      return true;
    }

    await ctx.answerCbQuery();
    if (action === 'go') await this.sendNext(ctx);
    else if (action === 'home') await this.sendHome(ctx);
    else if (action === 'top') {
      const board = await this.buildLeaderboard(
        ctx,
        value === 'all' ? 'all' : 'week',
      );
      // Switching the period changes the leaderboard in place.
      const text = (query?.message as { text?: string } | undefined)?.text;
      if (text?.startsWith('🏆 Leaderboard')) await this.change(ctx, board);
      else await this.show(ctx, board);
    } else if (action === 'name') {
      const me = await this.database.quizPlayer.findUnique({
        where: { userId },
      });
      if (me) {
        await this.database.quizPlayer.update({
          where: { userId },
          data: { showName: !me.showName },
        });
        await this.change(
          ctx,
          await this.buildLeaderboard(ctx, value === 'all' ? 'all' : 'week'),
        );
      }
    } else if (action === 'remind') {
      const me = await this.database.quizPlayer.findUnique({
        where: { userId },
      });
      await this.show(ctx, reminderScreen(me?.remindHour ?? null));
    }
    return true;
  }

  private async sendNext(ctx: Context) {
    const now = new Date();
    const day = dayOf(now);
    const userId = BigInt(ctx.from?.id ?? 0);
    const questions = await this.today(day);
    const answers = await this.answersOf(
      userId,
      questions.map(({ id }) => id),
    );
    const done = new Set(answers.map(({ questionId }) => questionId));
    const at = questions.findIndex(({ id }) => !done.has(id));
    if (at < 0) {
      await this.sendHome(ctx);
      return;
    }
    const name = playerName(ctx.from?.first_name);
    await this.database.quizPlayer.upsert({
      where: { userId },
      // They are here now, so the first reminder can wait until tomorrow.
      create: { userId, name, remindedOn: day },
      update: { name },
    });
    await this.show(
      ctx,
      questionScreen(questions[at], at + 1, questions.length),
    );
  }

  private async answer(ctx: Context, questionId: number, choice: number) {
    const day = dayOf(new Date());
    const userId = BigInt(ctx.from?.id ?? 0);
    const questions = await this.today(day);
    const at = questions.findIndex(({ id }) => id === questionId);
    if (at < 0) {
      await ctx.answerCbQuery(
        'This question has closed. Open Interview Questions for the ones of today.',
        { show_alert: true },
      );
      return;
    }
    const question = questions[at];
    if (!question.options[choice]) {
      await ctx.answerCbQuery();
      return;
    }
    const correct = choice === question.correctOptionId;
    try {
      await this.database.quizAnswer.create({
        data: { userId, questionId, day, choice, correct },
      });
    } catch (error) {
      if ((error as { code?: string }).code !== 'P2002') throw error;
      await ctx.answerCbQuery('You already answered this one.');
      return;
    }
    await ctx.answerCbQuery(correct ? '✅ Right!' : '❌ Not this time');
    this.stats.trackFrom(ctx, 'quiz_played');
    await this.database.quizPlayer.updateMany({
      where: { userId },
      data: { lastPlayed: day },
    });
    const answers = await this.answersOf(
      userId,
      questions.map(({ id }) => id),
    );
    const more = answers.length < questions.length;
    await this.change(
      ctx,
      answeredScreen(question, choice, at + 1, questions.length, more),
    );
    if (!more) {
      await this.finish(
        ctx,
        day,
        questions.length,
        answers.filter((one) => one.correct).length,
      );
    }
  }

  private async finish(
    ctx: Context,
    day: string,
    total: number,
    correct: number,
  ) {
    const userId = BigInt(ctx.from?.id ?? 0);
    const player = await this.database.quizPlayer.findUnique({
      where: { userId },
    });
    if (!player) return;
    const missed = await this.missedDays(player.lastDay, day);
    const { forgiven, ...after } = finishDay(player, missed, day);
    // Two last answers at once must not count the day twice.
    const { count } = await this.database.quizPlayer.updateMany({
      where: { userId, OR: [{ lastDay: null }, { lastDay: { not: day } }] },
      data: after,
    });
    if (count === 0) return;
    const me = (await this.progress(userId, day)) as Progress;
    const screen = resultScreen(
      { correct, total, forgiven },
      me,
      this.shareUrl(correct, total),
    );
    if (correct === total) {
      try {
        await this.show(ctx, screen, { message_effect_id: PARTY });
        return;
      } catch (error) {
        this.logger.warn(`Sent without the effect: ${errorMessage(error)}`);
      }
    }
    await this.show(ctx, screen);
  }

  private link() {
    return `https://t.me/${this.bot.botInfo?.username}?start=daily`;
  }

  private shareUrl(correct: number, total: number) {
    const text = `I got ${correct} of ${total} in today's interview questions. Can you beat me?`;
    return `https://t.me/share/url?url=${encodeURIComponent(this.link())}&text=${encodeURIComponent(text)}`;
  }

  /** Inviting everyone and posting on the channel, both only after a second tap. */
  private async handleAdmin(ctx: Context, action: string, what: string) {
    if (ctx.from?.id !== this.adminId) {
      await ctx.answerCbQuery();
      return;
    }
    if (action === 'send') {
      const id = ctx.callbackQuery?.message?.message_id ?? 0;
      if (this.confirmed.has(id)) {
        await ctx.answerCbQuery('Already done.');
        return;
      }
      this.confirmed.add(id);
    }
    const players = await this.database.quizPlayer.findMany({
      select: { userId: true },
    });
    const people = await this.database.botSubscriber.findMany({
      where: {
        alertsEnabled: true,
        userId: {
          notIn: [BigInt(this.adminId), ...players.map((one) => one.userId)],
        },
      },
      select: { userId: true },
    });
    const text =
      what === 'channel'
        ? `🎯 <b>3 real interview questions, every day</b>\n\nBackend, databases and system design. Answer them, build your streak 🔥 and climb the leaderboard 🏆\n\nThey are free, and open only until midnight.\n\n<b>${CHANNEL_MENTION}</b>\n#TechVibe #interview`
        : '🎯 <b>New: 3 real interview questions, every day</b>\n\nAnswer them, build your streak 🔥 and climb the leaderboard 🏆 They are free, and open only until midnight.';
    if (action === 'ask') {
      await ctx.answerCbQuery();
      await ctx.reply(
        `${text}\n\n<b>Send this ${what === 'channel' ? 'to the channel' : `to ${people.length} people who use the bot and do not play yet`}?</b>`,
        {
          ...HTML,
          ...Markup.inlineKeyboard([
            [callback('✅ Send it', `dq:send:${what}`)],
            [callback('✖️ Cancel', 'dq:send:no')],
          ]),
        },
      );
      return;
    }
    await ctx.answerCbQuery();
    await ctx.editMessageReplyMarkup(undefined).catch(() => undefined);
    if (what === 'channel') {
      await this.bot.telegram.sendMessage(this.channelId, text, {
        ...HTML,
        ...Markup.inlineKeyboard([[url('▶️ Play now', this.link())]]),
      });
      await ctx.reply('📢 Posted on the channel.');
    } else if (what === 'invite') {
      let sent = 0;
      for (const { userId } of people) {
        try {
          await this.bot.telegram.sendMessage(Number(userId), text, {
            ...HTML,
            ...Markup.inlineKeyboard([[callback('▶️ Start', 'dq:go')]]),
          });
          sent++;
        } catch (error) {
          this.logger.warn(`Invitation not sent: ${errorMessage(error)}`);
        }
        await pause();
      }
      await ctx.reply(`📣 Invited ${sent} of ${people.length} people.`);
    } else await ctx.reply('Cancelled. Nothing was sent.');
  }

  /** Opens the questions of the day, and reminds whoever has not finished. */
  async check(now: Date) {
    if (this.checking) return;
    this.checking = true;
    try {
      const day = dayOf(now);
      const hour = hourOf(now);
      const questions = await this.today(day);
      if (questions.length === 0 || hour < REMINDER_HOURS[0] || hour > 22) {
        return;
      }
      const players = await this.database.quizPlayer.findMany({
        where: {
          remindHour: { not: null, lte: hour },
          lastPlayed: { gte: addDays(day, -GIVE_UP_DAYS) },
          OR: [{ lastDay: null }, { lastDay: { not: day } }],
        },
      });
      for (const player of players) {
        const first = player.remindedOn !== day;
        if (!first && (hour < LAST_CALL_HOUR || player.lastCallOn === day)) {
          continue;
        }
        // At the last call, a reminder that was just sent is enough.
        if (!first && player.remindHour === LAST_CALL_HOUR) continue;
        const streak = streakToday(
          player,
          await this.missedDays(player.lastDay, day),
          day,
        );
        if (!first && streak < LAST_CALL_STREAK) continue;
        await this.remind(player.userId, day, first, hour, streak);
        await pause();
      }
    } catch (error) {
      this.logger.warn(`Daily questions check failed: ${errorMessage(error)}`);
    } finally {
      this.checking = false;
    }
  }

  private async remind(
    userId: bigint,
    day: string,
    first: boolean,
    hour: number,
    streak: number,
  ) {
    // Marked first: after a crash, no reminder is better than two.
    await this.database.quizPlayer.update({
      where: { userId },
      data: first
        ? {
            remindedOn: day,
            ...(hour >= LAST_CALL_HOUR ? { lastCallOn: day } : {}),
          }
        : { lastCallOn: day },
    });
    const text = !first
      ? `⏳ Your ${streak} day streak 🔥 ends at midnight. Three questions keep it alive.`
      : streak > 0
        ? `🎯 Today's questions are waiting. Keep your ${streak} day streak 🔥`
        : "🎯 Today's interview questions are waiting. Start a new streak 🔥";
    try {
      await this.bot.telegram.sendMessage(
        Number(userId),
        text,
        Markup.inlineKeyboard([
          [callback('▶️ Answer now', 'dq:go')],
          [callback('🔔 Change the reminder', 'dq:remind')],
        ]),
      );
    } catch (error) {
      if (isBlocked(error)) {
        await this.database.quizPlayer.update({
          where: { userId },
          data: { remindHour: null },
        });
      } else this.logger.warn(`Reminder not sent: ${errorMessage(error)}`);
    }
  }

  private async show(ctx: Context, screen: Screen, extra: object = {}) {
    await ctx.reply(screen.text, {
      ...HTML,
      ...extra,
      reply_markup: { inline_keyboard: screen.buttons },
    });
  }

  private async change(ctx: Context, screen: Screen) {
    try {
      await ctx.editMessageText(screen.text, {
        ...HTML,
        reply_markup: { inline_keyboard: screen.buttons },
      });
    } catch (error) {
      if (!/not modified/i.test(errorMessage(error))) throw error;
    }
  }
}
