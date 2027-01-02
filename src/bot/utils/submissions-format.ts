import { findSecret } from './post-rules.js';
import { postedWhen } from './dates.js';
import { escapeHtml } from './post-text.js';
import {
  InterviewQuestionInput,
  validateQuestion,
} from './interview-question.js';
import { JobInput, checkJob } from './jobs-format.js';
import {
  normalizeCategory,
  RESOURCE_CATEGORIES,
  ResourceInput,
} from './resources-format.js';

export type SubmissionKind = 'resource' | 'interview_question' | 'job';

const THING: Record<SubmissionKind, { name: string; place: string }> = {
  resource: { name: 'resource', place: 'Resources' },
  interview_question: {
    name: 'interview question',
    place: 'the daily Interview Questions',
  },
  job: { name: 'job', place: 'Jobs' },
};

/** Who it is, as a link to them, since not everyone has a username. */
export function contributorLink(name: string, userId?: number): string {
  const shown = escapeHtml(name);
  if (!userId) return shown;
  const link = `<a href="tg://user?id=${userId}">${shown}</a>`;
  return name.startsWith('@') ? link : `${link} (no username)`;
}

/** Plain text, sent as soon as something arrives. */
export function thanksForSubmitting(
  kind: SubmissionKind,
  firstName?: string,
): string {
  const { name, place } = THING[kind];
  const person = firstName?.trim().slice(0, 64);
  return [
    `🙏 Thank you${person ? `, ${person}` : ''}! You are helping someone on the other side, and this is for the whole tech community 💚`,
    '',
    `✅ Sent to Eyob for review, with your name. Once approved, your ${name} will appear in ${place}, and I will tell you.`,
  ].join('\n');
}

/** HTML, sent when it goes live. */
export function thanksForPublished(kind: SubmissionKind, title: string) {
  const { name, place } = THING[kind];
  const news =
    kind === 'interview_question'
      ? 'is approved and will be one of the daily questions soon'
      : `is now live in ${place}`;
  return `🎉 Your ${name} ${news}:\n\n<b>${escapeHtml(title)}</b>\n\nThank you! You are helping someone on the other side, and this is for the whole tech community 💚`;
}

/** For the admin, when something could not be sent. Never what was in it. */
export function formatFailedAttempt(
  kind: SubmissionKind,
  contributor: string,
  userId: number,
  problem: string,
): string {
  return `⚠️ ${contributorLink(contributor, userId)} tried to send ${kind === 'interview_question' ? 'an' : 'a'} ${THING[kind].name}, but ${problem}. I told them how to fix it.`;
}

export function findResourceSecret(data: ResourceInput): string | undefined {
  return findSecret(
    [data.title, data.url, data.note].filter(Boolean).join('\n'),
  );
}

export function findQuestionSecret(
  data: InterviewQuestionInput,
): string | undefined {
  return findSecret(
    [data.question, ...data.options, data.explanation]
      .filter(Boolean)
      .join('\n'),
  );
}

export function findJobSecret(data: JobInput): string | undefined {
  return findSecret(
    [
      data.title,
      data.location,
      data.details,
      data.compensation,
      data.deadline,
      data.applyUrl,
    ]
      .filter(Boolean)
      .join('\n'),
  );
}

export function formatResourceReview(
  id: number,
  data: ResourceInput,
  contributor?: string,
  userId?: number,
): string {
  const lines = [
    `📥 <b>Resource submission #${id}</b>`,
    '',
    ...(contributor
      ? [`<b>From:</b> ${contributorLink(contributor, userId)}`]
      : []),
    `<b>Category:</b> ${RESOURCE_CATEGORIES[data.category]}`,
    `<b>Title:</b> ${escapeHtml(data.title)}`,
    ...(data.url ? [`<b>URL:</b> ${escapeHtml(data.url)}`] : []),
    ...(data.note ? [`<b>Note:</b> ${escapeHtml(data.note)}`] : []),
  ];
  return lines.join('\n');
}

export function formatQuestionReview(
  id: number,
  data: InterviewQuestionInput,
  contributor?: string,
  userId?: number,
): string {
  const options = data.options.map(
    (option, index) =>
      `${index === data.correctOptionId ? '✅' : '•'} ${escapeHtml(option)}`,
  );
  const lines = [
    `📥 <b>Interview question submission #${id}</b>`,
    '',
    ...(contributor
      ? [`<b>From:</b> ${contributorLink(contributor, userId)}`]
      : []),
    `<b>Q:</b> ${escapeHtml(data.question)}`,
    '',
    ...options,
    ...(data.explanation
      ? ['', `<b>Explanation:</b> ${escapeHtml(data.explanation)}`]
      : []),
  ];
  return lines.join('\n');
}

export function formatJobReview(
  id: number,
  data: JobInput,
  contributor?: string,
  userId?: number,
): string {
  const lines = [
    `📥 <b>Job submission #${id}</b> (${data.applyUrl ? '🔗 External link' : '💼 Direct hiring — CV in bot'})`,
    '',
    ...(contributor
      ? [`<b>From:</b> ${contributorLink(contributor, userId)}`]
      : []),
    `<b>Title:</b> ${escapeHtml(data.title)}`,
    `<b>Location:</b> ${escapeHtml(data.location)}`,
    ...(data.compensation
      ? [`<b>Compensation:</b> ${escapeHtml(data.compensation)}`]
      : []),
    ...(data.deadline ? [`<b>Deadline:</b> ${escapeHtml(data.deadline)}`] : []),
    ...(data.postedAt
      ? [`<b>Posted:</b> ${postedWhen(new Date(data.postedAt))}`]
      : []),
    ...(data.applyUrl
      ? [`<b>Apply link:</b> ${escapeHtml(data.applyUrl)}`]
      : []),
    '',
    escapeHtml(data.details),
  ];
  return lines.join('\n');
}

export function parseStoredResource(
  payload: unknown,
): ResourceInput | undefined {
  if (!payload || typeof payload !== 'object') return;
  const record = payload as Record<string, unknown>;
  if (typeof record.category !== 'string' || typeof record.title !== 'string') {
    return;
  }
  const category = normalizeCategory(record.category);
  const title = record.title.trim();
  if (!category || !title) return;

  const url =
    typeof record.url === 'string' && /^https?:\/\//i.test(record.url)
      ? record.url
      : undefined;
  const note =
    typeof record.note === 'string' && record.note.trim()
      ? record.note.trim()
      : undefined;
  return {
    category,
    title,
    ...(url ? { url } : {}),
    ...(note ? { note } : {}),
  };
}

export function parseStoredQuestion(
  payload: unknown,
): InterviewQuestionInput | undefined {
  if (!payload || typeof payload !== 'object') return;
  const record = payload as Record<string, unknown>;
  if (
    typeof record.question !== 'string' ||
    !Array.isArray(record.options) ||
    !record.options.every((opt) => typeof opt === 'string') ||
    typeof record.correctOptionId !== 'number'
  ) {
    return;
  }
  const explanation =
    typeof record.explanation === 'string' ? record.explanation : undefined;
  const checked = validateQuestion({
    question: record.question,
    options: record.options,
    correctOptionId: record.correctOptionId,
    explanation,
  });
  return checked.ok ? checked.data : undefined;
}

export function parseStoredJob(payload: unknown): JobInput | undefined {
  if (!payload || typeof payload !== 'object') return;
  const record = payload as Record<string, unknown>;
  if (
    typeof record.title !== 'string' ||
    typeof record.location !== 'string' ||
    typeof record.details !== 'string'
  ) {
    return;
  }
  const optional = (key: string) => {
    const value = record[key];
    return typeof value === 'string' ? value.trim() || undefined : undefined;
  };
  const checked = checkJob({
    title: record.title,
    location: record.location,
    details: record.details,
    compensation: optional('compensation'),
    deadline: optional('deadline'),
    applyUrl: optional('applyUrl'),
    postedAt: optional('postedAt'),
  });
  return checked.ok ? checked.data : undefined;
}
