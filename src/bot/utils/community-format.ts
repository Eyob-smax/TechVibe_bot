import { EAT_OFFSET_MS } from './dates.js';
import { CHANNEL_MENTION, escapeHtml } from './post-text.js';

export interface CommunityNumbers {
  people: number;
  subscribers?: number;
  contributors: number;
  contributions: number;
  openJobs: number;
  applications: number;
  resources: number;
  questions: number;
  articles: number;
}

export interface Contributor {
  name: string;
  jobs: number;
  resources: number;
  questions: number;
}

const MEDALS = ['🥇', '🥈', '🥉'];
const total = (one: Contributor) => one.jobs + one.resources + one.questions;

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const whatTheyShared = (one: Contributor) =>
  [
    one.jobs ? count(one.jobs, 'job') : '',
    one.resources ? count(one.resources, 'resource') : '',
    one.questions ? count(one.questions, 'question') : '',
  ]
    .filter(Boolean)
    .join(', ');

/** Adds up what each person shared, the most active first. */
export function rankContributors(
  rows: { userId: bigint; name: string; kind: string }[],
): Contributor[] {
  const people = new Map<bigint, Contributor>();
  for (const { userId, name, kind } of rows) {
    const one = people.get(userId) ?? {
      name,
      jobs: 0,
      resources: 0,
      questions: 0,
    };
    // Someone who changed their name is shown with the latest one.
    one.name = name;
    if (kind === 'job') one.jobs++;
    else if (kind === 'resource') one.resources++;
    else one.questions++;
    people.set(userId, one);
  }
  return [...people.values()].sort((a, b) => total(b) - total(a));
}

/** A table in fixed-width letters, which Telegram shows in columns. */
export function numbersTable(rows: [string, number][]): string {
  const values = rows.map(([, n]) => n.toLocaleString('en-US'));
  const left = Math.max(...rows.map(([label]) => label.length));
  const right = Math.max(...values.map((value) => value.length));
  return rows
    .map(([label], i) => `${label.padEnd(left)}  ${values[i].padStart(right)}`)
    .join('\n');
}

export function communityText(
  numbers: CommunityNumbers,
  top: Contributor[],
): string {
  const rows: [string, number][] = [
    ...(numbers.subscribers === undefined
      ? []
      : ([['Channel subscribers', numbers.subscribers]] as [string, number][])),
    ['People using the bot', numbers.people],
    ['People who contributed', numbers.contributors],
    ['Things they shared', numbers.contributions],
    ['Open jobs', numbers.openJobs],
    ['CVs sent', numbers.applications],
    ['Resources', numbers.resources],
    ['Interview questions', numbers.questions],
    ['Articles', numbers.articles],
  ];
  return [
    `👥 <b>The ${CHANNEL_MENTION} community</b>`,
    '',
    `<pre>${escapeHtml(numbersTable(rows))}</pre>`,
    '',
    ...(top.length
      ? [
          '🏆 <b>Top contributors</b>',
          ...top.map(
            (one, i) =>
              `${MEDALS[i] ?? '▫️'} ${escapeHtml(one.name)}: ${whatTheyShared(one)}`,
          ),
          '',
        ]
      : []),
    'Share a job, a resource or an interview question. You are helping someone on the other side 💚',
  ].join('\n');
}

/** "2027-01" for a moment in Addis Ababa. */
export const monthKey = (at: Date) =>
  new Date(at.getTime() + EAT_OFFSET_MS).toISOString().slice(0, 7);

/** When that month starts and ends in Addis Ababa. */
export function monthRange(key: string): { from: Date; to: Date } {
  const [year, month] = key.split('-').map(Number);
  return {
    from: new Date(Date.UTC(year, month - 1, 1) - EAT_OFFSET_MS),
    to: new Date(Date.UTC(year, month, 1) - EAT_OFFSET_MS),
  };
}

export const previousMonth = (now: Date) =>
  monthKey(new Date(monthRange(monthKey(now)).from.getTime() - 1));

/** The post for the channel, in plain text. Only people who agreed are in it. */
export function monthlyThanksText(key: string, people: Contributor[]): string {
  const month = monthRange(key).to.getTime() - 1;
  const name = new Intl.DateTimeFormat('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Africa/Addis_Ababa',
  }).format(month);
  return [
    `🏆 Thank you to everyone who shared something in ${name}!`,
    '',
    ...people.map(
      (one, i) => `${MEDALS[i] ?? '▫️'} ${one.name}: ${whatTheyShared(one)}`,
    ),
    '',
    'You helped someone on the other side, and this is for the whole tech community 💚',
    '',
    CHANNEL_MENTION,
    '#TechVibe',
  ].join('\n');
}
