/** Addis Ababa is three hours ahead of UTC all year. */
export const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

const dayNumber = (at: Date) =>
  Math.floor((at.getTime() + EAT_OFFSET_MS) / DAY_MS);

export const formatDate = (at: Date) =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Africa/Addis_Ababa',
  }).format(at);

/** "today", "1 day ago" up to "3 days ago", and then the date. */
export function postedWhen(at: Date, now = new Date()): string {
  const days = dayNumber(now) - dayNumber(at);
  if (days <= 0) return 'today';
  return days <= 3
    ? `${days} ${days === 1 ? 'day' : 'days'} ago`
    : formatDate(at);
}

/**
 * The same for a message that stays up, like a channel post. Telegram keeps
 * "2 days ago" right by itself; older apps show the date inside the tag.
 */
export function postedLive(at: Date, now = new Date()): string {
  if (dayNumber(now) - dayNumber(at) > 3) return formatDate(at);
  const unix = Math.floor(Math.min(at.getTime(), now.getTime()) / 1000);
  return `<tg-time unix="${unix}" format="r">${formatDate(at)}</tg-time>`;
}

const MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];
const MONTH =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';
const YEAR = '(?:,?\\s+(20\\d{2}))?(?!\\d)';
const DAY_FIRST = new RegExp(`\\b${DAY}\\s+(?:of\\s+)?${MONTH}\\b${YEAR}`, 'i');
const MONTH_FIRST = new RegExp(`\\b${MONTH}\\.?\\s+${DAY}\\b${YEAR}`, 'i');

/** The last moment of that day in Addis Ababa, if there is such a day. */
function endOfDay(year: number, month: number, day: number): Date | undefined {
  const date = new Date(Date.UTC(year, month, day));
  if (date.getUTCMonth() !== month || date.getUTCDate() !== day) return;
  return new Date(date.getTime() + DAY_MS - EAT_OFFSET_MS - 1000);
}

/**
 * Reads a deadline as people write it. Undefined when there is no clear date,
 * because closing a job on a wrong guess is worse than asking.
 */
export function parseDeadline(
  text: string | null | undefined,
  writtenAt: Date,
): Date | undefined {
  if (!text || /until filled|rolling|open until|asap/i.test(text)) return;
  const iso = /\b(20\d{2})-(\d{1,2})-(\d{1,2})(?!\d)/.exec(text);
  if (iso) return endOfDay(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));

  const numbers = /\b(\d{1,2})[/.](\d{1,2})[/.](20\d{2})\b/.exec(text);
  if (numbers) {
    const [first, second] = [Number(numbers[1]), Number(numbers[2])];
    // 01/02/2027 is February to some and January to others.
    if (first <= 12 && second <= 12 && first !== second) return;
    const [day, month] = second > 12 ? [second, first] : [first, second];
    return endOfDay(Number(numbers[3]), month - 1, day);
  }

  const dayFirst = DAY_FIRST.exec(text);
  const monthFirst = dayFirst ? null : MONTH_FIRST.exec(text);
  const found = dayFirst
    ? { day: dayFirst[1], month: dayFirst[2], year: dayFirst[3] }
    : monthFirst
      ? { day: monthFirst[2], month: monthFirst[1], year: monthFirst[3] }
      : undefined;
  if (!found) return;
  const day = Number(found.day);
  const month = MONTHS.indexOf(found.month.slice(0, 3).toLowerCase());
  if (found.year) return endOfDay(Number(found.year), month, day);
  // Without a year it is the next such day, unless that is almost a year away.
  const year = new Date(writtenAt.getTime() + EAT_OFFSET_MS).getUTCFullYear();
  for (const candidate of [year, year + 1]) {
    const date = endOfDay(candidate, month, day);
    if (!date || date < writtenAt) continue;
    return date.getTime() - writtenAt.getTime() > 300 * DAY_MS
      ? undefined
      : date;
  }
}

const POSTED_LINE = /^🕒 Posted: ([^\n]+)\n+/u;

/** The job app puts "🕒 Posted: 1 day ago" first. The bot works it out itself. */
export function takePostedLine(
  details: string,
  now = new Date(),
): { details: string; postedAt?: Date } {
  const line = POSTED_LINE.exec(details);
  if (!line) return { details };
  const rest = details.slice(line[0].length);
  const days = /^(\d) days? ago$/.exec(line[1]);
  if (line[1] === 'today') return { details: rest, postedAt: now };
  if (days) {
    return {
      details: rest,
      postedAt: new Date(now.getTime() - Number(days[1]) * DAY_MS),
    };
  }
  const date = parseDeadline(line[1], now);
  return date
    ? { details: rest, postedAt: new Date(date.getTime() - DAY_MS / 2) }
    : { details };
}
