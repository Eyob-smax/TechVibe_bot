import { formatDate } from './dates.js';

/** What a page says about the job or resource on it. */
export interface PageInfo {
  title?: string;
  description?: string;
  job?: {
    title?: string;
    place?: string;
    details?: string;
    pay?: string;
    deadline?: string;
    postedAt?: Date;
  };
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
  bull: '•',
};

const decode = (text: string) =>
  text.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|\w{2,8});/gi, (all, code: string) => {
    if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? all;
    const point = /^#x/i.test(code)
      ? parseInt(code.slice(2), 16)
      : Number(code.slice(1));
    return point > 31 && point <= 0x10ffff ? String.fromCodePoint(point) : ' ';
  });

const oneLine = (text: string) => decode(text).replace(/\s+/g, ' ').trim();

export const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;

/** HTML from a job description, as plain lines. */
export function toPlainText(html: string): string {
  // Some sites escape the whole description once more.
  const source = /<\w+/.test(html) ? html : decode(html);
  return decode(
    source
      .replace(/<(script|style)\b[^]*?<\/\1>/gi, '')
      .replace(/<li\b[^>]*>/gi, '\n• ')
      .replace(/<(?:br|\/p|\/div|\/h\d|\/ul|\/ol)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) =>
  typeof value === 'string' && value.trim() ? oneLine(value) : undefined;
const list = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : value === undefined ? [] : [value];
const dateOf = (value: unknown) => {
  const date = typeof value === 'string' ? new Date(value) : undefined;
  return date && !Number.isNaN(date.getTime()) ? date : undefined;
};

function findJobPosting(value: unknown, depth = 0): Json | undefined {
  if (depth > 4) return;
  for (const item of list(value)) {
    if (!isObject(item)) continue;
    if (list(item['@type']).includes('JobPosting')) return item;
    const inside = findJobPosting(item['@graph'] ?? item.mainEntity, depth + 1);
    if (inside) return inside;
  }
}

function placeOf(job: Json): string | undefined {
  const names = (value: unknown) =>
    list(value)
      .map((one) => text(isObject(one) ? one.name : one))
      .filter((name): name is string => Boolean(name));
  if (list(job.jobLocationType).includes('TELECOMMUTE')) {
    const from = names(job.applicantLocationRequirements).slice(0, 3);
    return from.length ? `Remote (${from.join(', ')})` : 'Remote';
  }
  for (const place of list(job.jobLocation)) {
    const address = isObject(place) ? place.address : undefined;
    if (!isObject(address)) continue;
    const parts = [
      ...names(address.addressLocality),
      ...names(address.addressCountry),
    ];
    if (parts.length) return parts.join(', ');
  }
}

function payOf(job: Json): string | undefined {
  const salary = list(job.baseSalary).find(isObject);
  const value = salary && list(salary.value).find(isObject);
  if (!salary || !value) return;
  const amounts = [value.minValue ?? value.value, value.maxValue]
    .map(Number)
    .filter((amount) => Number.isFinite(amount) && amount > 0);
  if (!amounts.length) return;
  const unit = text(value.unitText)?.toLowerCase();
  const range = [...new Set(amounts)].map((one) => one.toLocaleString('en-US'));
  return [
    text(salary.currency),
    range.join('–'),
    unit && /^(?:hour|day|week|month|year)$/.test(unit) ? `per ${unit}` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** What a page shows when it does not let the bot in. */
const NOT_THE_PAGE =
  /just a moment|access denied|attention required|sign in|log ?in|captcha|not found|forbidden|are you (?:a )?human/i;

export function parsePage(html: string): PageInfo {
  const info: PageInfo = {};
  const meta = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\b[^>]{1,4000}>/gi)) {
    const attribute = (name: string) => {
      const found = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i');
      const match = found.exec(tag);
      return match?.[2] ?? match?.[3];
    };
    const key = (attribute('property') ?? attribute('name'))?.toLowerCase();
    const content = attribute('content');
    if (key && content && !meta.has(key)) meta.set(key, oneLine(content));
  }
  const title =
    meta.get('og:title') ||
    oneLine(/<title\b[^>]*>([^<]{1,500})/i.exec(html)?.[1] ?? '');
  if (title && !NOT_THE_PAGE.test(title)) {
    info.title = title;
    info.description =
      meta.get('og:description') || meta.get('description') || undefined;
  }

  for (const [, json] of html.matchAll(
    /<script\b[^>]*application\/ld\+json[^>]*>([^]*?)<\/script>/gi,
  )) {
    let job: Json | undefined;
    try {
      job = findJobPosting(JSON.parse(json));
    } catch {
      continue;
    }
    if (!job) continue;
    const company = isObject(job.hiringOrganization)
      ? text(job.hiringOrganization.name)
      : text(job.hiringOrganization);
    const name = text(job.title);
    const until = dateOf(job.validThrough);
    info.job = {
      title: name && company ? `${name} — ${company}` : name,
      place: placeOf(job),
      details:
        typeof job.description === 'string'
          ? toPlainText(job.description) || undefined
          : undefined,
      pay: payOf(job),
      deadline: until && formatDate(until),
      postedAt: dateOf(job.datePosted),
    };
    break;
  }
  return info;
}
