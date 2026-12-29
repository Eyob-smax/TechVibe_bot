import { findSecret } from './post-rules.js';
import { escapeHtml } from './post-text.js';
import {
  InterviewQuestionInput,
  validateQuestion,
} from './interview-question.js';
import { JobInput, parseJobInput } from './jobs-format.js';
import {
  normalizeCategory,
  RESOURCE_CATEGORIES,
  ResourceInput,
} from './resources-format.js';

export type SubmissionKind = 'resource' | 'interview_question' | 'job';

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
): string {
  const lines = [
    `📥 <b>Resource submission #${id}</b>`,
    '',
    ...(contributor ? [`<b>From:</b> ${escapeHtml(contributor)}`] : []),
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
): string {
  const options = data.options.map(
    (option, index) =>
      `${index === data.correctOptionId ? '✅' : '•'} ${escapeHtml(option)}`,
  );
  const lines = [
    `📥 <b>Interview question submission #${id}</b>`,
    '',
    ...(contributor ? [`<b>From:</b> ${escapeHtml(contributor)}`] : []),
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
): string {
  const lines = [
    `📥 <b>Job submission #${id}</b> (${data.applyUrl ? '🔗 External link' : '💼 Direct hiring — CV in bot'})`,
    '',
    ...(contributor ? [`<b>From:</b> ${escapeHtml(contributor)}`] : []),
    `<b>Title:</b> ${escapeHtml(data.title)}`,
    `<b>Location:</b> ${escapeHtml(data.location)}`,
    ...(data.compensation
      ? [`<b>Compensation:</b> ${escapeHtml(data.compensation)}`]
      : []),
    ...(data.deadline ? [`<b>Deadline:</b> ${escapeHtml(data.deadline)}`] : []),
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
  const applyUrl =
    typeof record.applyUrl === 'string' ? record.applyUrl.trim() : '';
  const parts = [
    record.title,
    record.location,
    record.details,
    typeof record.compensation === 'string' ? record.compensation : '',
    typeof record.deadline === 'string' ? record.deadline : '',
    ...(applyUrl ? [applyUrl] : []),
  ];
  const parsed = parseJobInput(parts.join(' | '));
  return parsed.ok ? parsed.data : undefined;
}
