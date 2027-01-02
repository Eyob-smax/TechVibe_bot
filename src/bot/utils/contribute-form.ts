import { Markup } from 'telegraf';
import type { Screen } from '../portfolio/screens.js';
import { formatDate, parseDeadline, postedWhen } from './dates.js';
import { checkJob, type JobInput, validateApplyUrl } from './jobs-format.js';
import { clip, type PageInfo } from './page-info.js';
import { escapeHtml } from './post-text.js';
import {
  checkResource,
  RESOURCE_CATEGORIES,
  type ResourceCategory,
  type ResourceInput,
} from './resources-format.js';

export type FormKind = 'hiring' | 'external' | 'resource';
export type FormField =
  | 'link'
  | 'category'
  | 'title'
  | 'place'
  | 'details'
  | 'pay'
  | 'deadline'
  | 'note';

/** An empty string means the person skipped that question. */
export interface FormState {
  form: FormKind;
  data: Partial<Record<FormField, string>>;
  asking?: FormField;
  /** When the job was posted at its source, if the page said so. */
  postedAt?: string;
}

export const FORM_FIELDS: Record<FormKind, FormField[]> = {
  hiring: ['title', 'place', 'details', 'pay', 'deadline'],
  external: ['link', 'title', 'place', 'details', 'pay', 'deadline'],
  resource: ['link', 'category', 'title', 'note'],
};

const LABELS: Record<FormField, string> = {
  link: 'Link',
  category: 'Category',
  title: 'Title',
  place: 'Place',
  details: 'Details',
  pay: 'Pay',
  deadline: 'Deadline',
  note: 'Note',
};

const { callback } = Markup.button;
const MAX_DETAILS = 1500;

export const canSkip = (form: FormKind, field: FormField) =>
  ['pay', 'deadline', 'note'].includes(field) ||
  (form === 'resource' && field === 'link');

/** The first question without an answer, or nothing when all are answered. */
export const nextField = ({ form, data }: FormState): FormField | undefined =>
  FORM_FIELDS[form].find((field) => data[field] === undefined);

const QUESTIONS: Record<FormKind, Partial<Record<FormField, string>>> = {
  hiring: {
    title: 'What is the job called?\n\nFor example: Backend Intern',
    place: 'Where is it? Tap one, or type a city.',
    details:
      'What will they do, and what do you need from them? A few sentences are enough.',
    pay: 'What does it pay?\n\nFor example: 30,000 ETB per month',
    deadline:
      'When should people stop applying? The job closes by itself after that day.\n\nFor example: 9 Feb 2027',
  },
  external: {
    link: 'Paste the link where people apply. I will read the page and fill in what I can.',
    title: 'What is the job called, and at which company?',
    place: 'Where is it? Tap one, or type a city.',
    details: 'What is the job about? A few sentences are enough.',
    pay: 'What does it pay?',
    deadline:
      'When is the last day to apply? The job closes by itself after that day.\n\nFor example: 9 Feb 2027',
  },
  resource: {
    link: 'Paste the link. I will read the page and fill in what I can.',
    category: 'What is it?',
    title: 'What is it called?',
    note: 'Why is it good? One or two sentences.',
  },
};

const NAMES: Record<FormKind, string> = {
  hiring: '💼 Post a job, and get CVs here',
  external: '🔗 Share a job link',
  resource: '📚 Share a resource',
};

const pairs = <T>(items: T[]) =>
  items.flatMap((_, i) => (i % 2 ? [] : [items.slice(i, i + 2)]));

export function questionScreen(state: FormState, intro?: string): Screen {
  const { form } = state;
  const field = state.asking!;
  const fields = FORM_FIELDS[form];
  const choices =
    field === 'place'
      ? [
          [
            callback('🌍 Remote', 'form:set:Remote'),
            callback('🏙 Addis Ababa', 'form:set:Addis Ababa'),
          ],
        ]
      : field === 'category'
        ? pairs(
            (Object.keys(RESOURCE_CATEGORIES) as ResourceCategory[]).map(
              (key) => callback(RESOURCE_CATEGORIES[key], `form:set:${key}`),
            ),
          )
        : [];
  return {
    text: [
      ...(intro ? [intro, ''] : []),
      `<b>${NAMES[form]}</b> · ${fields.indexOf(field) + 1} of ${fields.length}`,
      '',
      escapeHtml(QUESTIONS[form][field]!),
    ].join('\n'),
    buttons: [
      ...choices,
      [
        ...(canSkip(form, field)
          ? [
              callback(
                field === 'link'
                  ? 'It has no link'
                  : field === 'deadline'
                    ? 'No deadline'
                    : '⏭️ Skip',
                'form:skip',
              ),
            ]
          : []),
        callback('✖️ Cancel', 'form:cancel'),
      ],
    ],
  };
}

/** Checks one typed answer. */
export function checkAnswer(
  form: FormKind,
  field: FormField,
  raw: string,
  now = new Date(),
): { ok: true; value: string } | { ok: false; error: string } {
  const typed = raw.trim();
  if (!typed) return { ok: false, error: 'Please type your answer as text.' };
  if (field === 'link') {
    const link = /^www\./i.test(typed) ? `https://${typed}` : typed;
    const checked = validateApplyUrl(link);
    return checked.ok
      ? { ok: true, value: link }
      : {
          ok: false,
          error:
            'That does not look like a link. Paste one that starts with https://',
        };
  }
  if (field === 'category') {
    return Object.hasOwn(RESOURCE_CATEGORIES, typed)
      ? { ok: true, value: typed }
      : { ok: false, error: 'Tap one of the buttons above.' };
  }
  const value = field === 'details' ? typed : typed.replace(/\s+/g, ' ');
  const max = {
    title: 120,
    place: 80,
    details: MAX_DETAILS,
    pay: 80,
    deadline: 60,
    note: 240,
  }[field];
  if (value.length > max) {
    return {
      ok: false,
      error: `That is ${value.length - max} characters too long. Please send a shorter one.`,
    };
  }
  if (field === 'deadline') {
    const date = parseDeadline(value, now);
    if (!date) {
      return {
        ok: false,
        error:
          'I could not read that date. Write it like 9 Feb 2027, or press No deadline.',
      };
    }
    if (date < now) {
      return { ok: false, error: 'That day has already passed.' };
    }
    return { ok: true, value: formatDate(date) };
  }
  return { ok: true, value };
}

const guessCategory = (link: string): ResourceCategory | undefined =>
  /youtube\.com|youtu\.be|vimeo\.com/i.test(link)
    ? 'videos'
    : /\.pdf(?:$|\?)|goodreads\.com|oreilly\.com/i.test(link)
      ? 'books'
      : /leetcode\.com|hackerrank\.com|neetcode\.io/i.test(link)
        ? 'interview'
        : undefined;

/** Fills in what the page says. What the person typed always stays. */
export function fillFromPage(
  state: FormState,
  page: PageInfo | undefined,
  now = new Date(),
): FormState {
  const found: FormState['data'] = {};
  const line = (value: string | undefined, max: number) =>
    value ? clip(value.replace(/\s+/g, ' ').trim(), max) : undefined;
  let { postedAt } = state;
  if (state.form === 'resource') {
    found.category = guessCategory(state.data.link ?? '');
    found.title = line(page?.title, 120);
    if (found.title) found.note = line(page?.description, 240);
  } else {
    const job = page?.job;
    found.title = line(job?.title ?? page?.title, 120);
    found.place = line(job?.place, 80);
    const details = job?.details ?? page?.description;
    found.details = details && clip(details, MAX_DETAILS - 50);
    found.pay = line(job?.pay, 80);
    const until = parseDeadline(job?.deadline, now);
    if (until && until >= now) found.deadline = job!.deadline;
    // A real job page that names neither has neither.
    if (job?.title) {
      found.pay ??= '';
      if (!job.deadline) found.deadline ??= '';
    }
    if (job?.postedAt && job.postedAt <= now) {
      postedAt = job.postedAt.toISOString();
    }
  }
  const known = Object.fromEntries(
    Object.entries(found).filter(([, value]) => value !== undefined),
  );
  return { ...state, postedAt, data: { ...known, ...state.data } };
}

/** Everything once more before it is sent, with a way to change each part. */
export function reviewScreen(
  state: FormState,
  isAdmin: boolean,
  now = new Date(),
): Screen {
  const { form, data } = state;
  const lines = FORM_FIELDS[form].map((field) => {
    const value = data[field];
    const shown = !value
      ? '<i>none</i>'
      : field === 'category'
        ? RESOURCE_CATEGORIES[value as ResourceCategory]
        : escapeHtml(field === 'details' ? clip(value, 900) : value);
    return field === 'details'
      ? `\n<b>${LABELS[field]}:</b>\n${shown}\n`
      : `<b>${LABELS[field]}:</b> ${shown}`;
  });
  return {
    text: [
      '👀 <b>Is this right?</b>',
      '',
      ...lines,
      ...(state.postedAt
        ? [`🕒 <b>Posted:</b> ${postedWhen(new Date(state.postedAt), now)}`]
        : []),
    ].join('\n'),
    buttons: [
      [callback(isAdmin ? '✅ Continue' : '✅ Send to Eyob', 'form:send')],
      ...pairs(
        FORM_FIELDS[form].map((field) =>
          callback(`✏️ ${LABELS[field]}`, `form:edit:${field}`),
        ),
      ),
      [callback('✖️ Cancel', 'form:cancel')],
    ],
  };
}

export function toJob({
  data,
  postedAt,
}: FormState): ReturnType<typeof checkJob> {
  const job: JobInput = {
    title: data.title ?? '',
    location: data.place ?? '',
    details: data.details ?? '',
    compensation: data.pay || undefined,
    deadline: data.deadline || undefined,
    applyUrl: data.link || undefined,
    ...(postedAt ? { postedAt } : {}),
  };
  return checkJob(job);
}

export const toResource = ({
  data,
}: FormState):
  | { ok: true; data: ResourceInput }
  | { ok: false; error: string } =>
  checkResource({
    category: data.category as ResourceCategory,
    title: data.title ?? '',
    url: data.link || undefined,
    note: data.note || undefined,
  });
