import { Markup } from 'telegraf';
import type { Screen } from '../portfolio/screens.js';
import { escapeHtml } from '../utils/post-text.js';
import { TOPICS } from './questions.js';

const { callback, url } = Markup.button;
const LETTERS = 'ABCDEFGHIJ';

export interface Question {
  id: number;
  question: string;
  options: string[];
  correctOptionId: number;
  explanation: string | null;
  topic: string | null;
  source: string | null;
}

export interface Progress {
  streak: number;
  bestStreak: number;
  answered: number;
  correct: number;
}

const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
const topicName = (topic: string | null) =>
  topic && Object.hasOwn(TOPICS, topic)
    ? TOPICS[topic as keyof typeof TOPICS]
    : 'From the community';

const progressLines = (me: Progress) => [
  `🔥 Streak: <b>${days(me.streak)}</b>${me.bestStreak > me.streak ? ` (best: ${me.bestStreak})` : ''}`,
  ...(me.answered
    ? [
        `✅ Right so far: <b>${me.correct} of ${me.answered}</b> (${Math.round((me.correct / me.answered) * 100)}%)`,
      ]
    : []),
];

const reminderLabel = (hour: number | null) =>
  hour === null ? '🔕 Reminder: off' : `🔔 Reminder: ${hour}:00`;

export function homeScreen(state: {
  total: number;
  done: number;
  me?: Progress & { remindHour: number | null };
  admin?: { left: number; players: number };
}): Screen {
  const { total, done, me, admin } = state;
  const open = done < total;
  return {
    text: [
      '🎯 <b>Daily interview questions</b>',
      '',
      total === 0
        ? 'There are no new questions today. Your streak is safe, and new ones are coming.'
        : !open
          ? `You finished today's questions 👏 The next ones open at midnight.`
          : done > 0
            ? `You answered ${done} of today's ${total}. Finish them to keep your streak.`
            : `${total} real interview questions a day, the same for everyone. They are open until midnight, and then they are gone.`,
      '',
      ...(me
        ? progressLines(me)
        : [
            'Finish every day to build a streak 🔥 Wrong answers do not break it, and one missed day a week is forgiven.',
            '',
            '<i>Your first name shows on the leaderboard. You can hide it there.</i>',
          ]),
      ...(admin
        ? [
            '',
            `<i>Admin: ${admin.left} questions left, enough for ${days(Math.ceil(admin.left / 3))}. ${admin.players} people play.</i>`,
          ]
        : []),
    ].join('\n'),
    buttons: [
      ...(open ? [[callback(done ? '▶️ Continue' : '▶️ Start', 'dq:go')]] : []),
      [
        callback('🏆 Leaderboard', 'dq:top:week'),
        ...(me ? [callback(reminderLabel(me.remindHour), 'dq:remind')] : []),
      ],
      [callback('➕ Suggest a question', 'iq:add')],
      ...(admin
        ? [
            [
              callback('📣 Invite everyone', 'dq:ask:invite'),
              callback('📢 Post on channel', 'dq:ask:channel'),
            ],
          ]
        : []),
    ],
  };
}

const header = (q: Question, at: number, total: number) =>
  `<b>Question ${at} of ${total}</b> · ${escapeHtml(topicName(q.topic))}`;

export function questionScreen(q: Question, at: number, total: number): Screen {
  const buttons = q.options.map((_, i) =>
    callback(LETTERS[i], `dq:a:${q.id}:${i}`),
  );
  return {
    text: [
      header(q, at, total),
      '',
      `<b>${escapeHtml(q.question)}</b>`,
      '',
      ...q.options.map((one, i) => `<b>${LETTERS[i]}.</b> ${escapeHtml(one)}`),
    ].join('\n'),
    buttons: buttons.flatMap((_, i) =>
      i % 5 ? [] : [buttons.slice(i, i + 5)],
    ),
  };
}

/** The same message after the answer: what was right, and why. */
export function answeredScreen(
  q: Question,
  choice: number,
  at: number,
  total: number,
  more: boolean,
): Screen {
  const right = choice === q.correctOptionId;
  return {
    text: [
      header(q, at, total),
      '',
      `<b>${escapeHtml(q.question)}</b>`,
      '',
      ...q.options.map((one, i) => {
        const text = `${LETTERS[i]}. ${escapeHtml(one)}`;
        if (i === q.correctOptionId) return `✅ <b>${text}</b>`;
        return i === choice ? `❌ ${text}` : `▫️ ${text}`;
      }),
      '',
      right ? '🎉 <b>Right!</b>' : '<b>Not this time.</b>',
      ...(q.explanation ? [`💡 ${escapeHtml(q.explanation)}`] : []),
      ...(q.source
        ? [
            '',
            `<i>Asked in <a href="${escapeHtml(q.source)}">this list of interview questions</a></i>`,
          ]
        : []),
    ].join('\n'),
    buttons: more ? [[callback('Next question ▶️', 'dq:go')]] : [],
  };
}

const MILESTONES: Record<number, string> = {
  3: '3 days in a row. It is becoming a habit!',
  7: 'One full week! 🏅',
  14: 'Two full weeks! 🏅🏅',
  30: 'A whole month. That is rare 👑',
};

export function resultScreen(
  today: { correct: number; total: number; forgiven: boolean },
  me: Progress,
  shareUrl: string,
): Screen {
  return {
    text: [
      `🏁 <b>Today: ${today.correct} of ${today.total} right</b>`,
      '',
      ...progressLines(me),
      ...(MILESTONES[me.streak] ? ['', MILESTONES[me.streak]] : []),
      ...(today.forgiven
        ? [
            '',
            '🛟 You missed a day, and it is forgiven. That works once a week.',
          ]
        : []),
      '',
      'The next questions open at midnight.',
    ].join('\n'),
    buttons: [
      [
        callback('🏆 Leaderboard', 'dq:top:week'),
        url('⚔️ Challenge a friend', shareUrl),
      ],
    ],
  };
}

export interface Rank {
  userId: bigint;
  name: string;
  correct: number;
  answered: number;
  streak: number;
}

/** Most right answers first; with the same number, whoever needed fewer tries. */
export const sortRanks = (ranks: Rank[]) =>
  [...ranks].sort(
    (a, b) =>
      b.correct - a.correct ||
      a.answered - b.answered ||
      b.streak - a.streak ||
      Number(a.userId - b.userId),
  );

const SHOWN = 10;

export function leaderboardScreen(
  ranks: Rank[],
  userId: bigint,
  period: 'week' | 'all',
  /** Whether their name shows; undefined for someone who does not play. */
  showName?: boolean,
): Screen {
  const line = (one: Rank, i: number) => {
    const place = ['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`;
    const text = `${place} ${escapeHtml(one.name)}: ${one.correct} of ${one.answered} right${one.streak > 1 ? ` · 🔥${one.streak}` : ''}`;
    return one.userId === userId ? `<b>${text}</b> 👈` : text;
  };
  const mine = ranks.findIndex((one) => one.userId === userId);
  return {
    text: [
      `🏆 <b>Leaderboard, ${period === 'week' ? 'this week' : 'all time'}</b>`,
      '',
      ...(ranks.length
        ? ranks.slice(0, SHOWN).map(line)
        : ['Nobody has answered yet. Be the first!']),
      ...(mine >= SHOWN ? ['', `You: ${line(ranks[mine], mine)}`] : []),
      '',
      period === 'week'
        ? '<i>It starts again every Monday.</i>'
        : '<i>Everything since the first day.</i>',
    ].join('\n'),
    buttons: [
      [
        period === 'week'
          ? callback('📅 All time', 'dq:top:all')
          : callback('📅 This week', 'dq:top:week'),
        callback("🎯 Today's questions", 'dq:home'),
      ],
      ...(showName === undefined
        ? []
        : [
            [
              callback(
                showName ? '🙈 Hide my name' : '🙂 Show my name',
                `dq:name:${period}`,
              ),
            ],
          ]),
    ],
  };
}

export const REMINDER_HOURS = [8, 13, 18, 21];

export const reminderScreen = (now: number | null): Screen => ({
  text: '🔔 <b>When should I remind you?</b>\n\nI only write if you have not finished that day.',
  buttons: [
    REMINDER_HOURS.map((hour) =>
      callback(`${hour}:00${now === hour ? ' ✓' : ''}`, `dq:at:${hour}`),
    ),
    [callback(`🔕 No reminders${now === null ? ' ✓' : ''}`, 'dq:at:off')],
  ],
});

/** A first name, unless it is an advertisement. */
export const playerName = (raw: string | undefined) => {
  const name = raw?.replace(/\s+/g, ' ').trim().slice(0, 24) ?? '';
  return !name || /https?:|t\.me|@|\.\w{2,}\b/i.test(name) ? 'Player' : name;
};

export const leftMessage = (left: number) =>
  left === 0
    ? '🚨 The daily questions have run out: today has the last ones. Add more, or people will see "no new questions" tomorrow.'
    : `⏳ ${left} daily questions are left, enough for ${days(Math.ceil(left / 3))}. Time for a new set.`;
