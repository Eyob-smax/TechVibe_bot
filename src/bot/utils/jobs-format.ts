import { CHANNEL_MENTION, escapeHtml } from './post-text.js';
import { communityBotTag } from './menu-buttons.js';

export const MAX_CV_BYTES = 10 * 1024 * 1024;
export const MAX_NOTE_LENGTH = 500;
export const MAX_COMMENT_LENGTH = 1000;
export const MAX_APPLY_URL_LENGTH = 500;
const MAX_TITLE_LENGTH = 120;
const MAX_LOCATION_LENGTH = 80;
const MAX_DETAILS_LENGTH = 1500;
const MAX_COMPENSATION_LENGTH = 80;
const MAX_DEADLINE_LENGTH = 60;
const MAX_CAPTION_LENGTH = 1000;

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const ALLOWED_EXTENSIONS = /\.(?:pdf|doc|docx)$/i;

export interface JobInput {
  title: string;
  location: string;
  compensation?: string;
  details: string;
  deadline?: string;
  applyUrl?: string;
}

export interface JobRecord {
  id: number;
  title: string;
  location: string;
  compensation?: string | null;
  details: string;
  deadline?: string | null;
  applyUrl?: string | null;
  status: string;
  channelMessageId?: number | null;
}

export interface ApplicationRecord {
  id: number;
  jobId: number;
  applicantName: string;
  applicantUsername: string | null;
  cvFileName: string;
  note: string | null;
  status: string;
  adminComment: string | null;
}

export function validateApplyUrl(
  raw?: string,
): { ok: true; url?: string } | { ok: false; error: string } {
  const url = raw?.trim();
  if (!url) return { ok: true, url: undefined };
  if (url.length > MAX_APPLY_URL_LENGTH) {
    return {
      ok: false,
      error: `Apply link is too long (${url.length}/${MAX_APPLY_URL_LENGTH} chars).`,
    };
  }
  try {
    const parsed = new URL(url);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      !parsed.hostname
    ) {
      return {
        ok: false,
        error: 'Apply link must be a valid http:// or https:// URL.',
      };
    }
    return { ok: true, url };
  } catch {
    return {
      ok: false,
      error: 'Apply link must be a valid http:// or https:// URL.',
    };
  }
}

export function parseJobInput(
  raw: string,
): { ok: true; data: JobInput } | { ok: false; error: string } {
  const parts = raw.split('|').map((part) => part.trim());
  if (parts.length < 3) {
    return {
      ok: false,
      error:
        'Use:\ntitle | location | details | compensation (optional) | deadline (optional) | apply_link (optional)\n\nExample:\nBackend Intern | Remote | Build NestJS & Postgres APIs | Paid | Jan 30 | https://example.com/apply',
    };
  }

  let compensationRaw: string | undefined;
  let deadlineRaw: string | undefined;
  let applyUrlRaw: string | undefined;
  if (parts.length === 4 && /^https?:\/\//i.test(parts[3])) {
    applyUrlRaw = parts[3];
  } else if (parts.length === 5 && /^https?:\/\//i.test(parts[4])) {
    compensationRaw = parts[3];
    applyUrlRaw = parts[4];
  } else {
    compensationRaw = parts[3];
    deadlineRaw = parts[4];
    applyUrlRaw = parts[5];
  }

  const [title, location, details] = parts;
  if (!title) return { ok: false, error: 'Job title cannot be empty.' };
  if (title.length > MAX_TITLE_LENGTH) {
    return {
      ok: false,
      error: `Title is too long (${title.length}/${MAX_TITLE_LENGTH} chars).`,
    };
  }
  if (!location) return { ok: false, error: 'Location cannot be empty.' };
  if (location.length > MAX_LOCATION_LENGTH) {
    return {
      ok: false,
      error: `Location is too long (${location.length}/${MAX_LOCATION_LENGTH} chars).`,
    };
  }
  if (!details) return { ok: false, error: 'Job details cannot be empty.' };
  if (details.length > MAX_DETAILS_LENGTH) {
    return {
      ok: false,
      error: `Details are too long (${details.length}/${MAX_DETAILS_LENGTH} chars).`,
    };
  }

  const compensation = compensationRaw || undefined;
  if (compensation && compensation.length > MAX_COMPENSATION_LENGTH) {
    return {
      ok: false,
      error: `Compensation is too long (${compensation.length}/${MAX_COMPENSATION_LENGTH} chars).`,
    };
  }
  const deadline = deadlineRaw || undefined;
  if (deadline && deadline.length > MAX_DEADLINE_LENGTH) {
    return {
      ok: false,
      error: `Deadline is too long (${deadline.length}/${MAX_DEADLINE_LENGTH} chars).`,
    };
  }

  const validatedUrl = validateApplyUrl(applyUrlRaw);
  if (!validatedUrl.ok) {
    return { ok: false, error: validatedUrl.error };
  }

  return {
    ok: true,
    data: {
      title,
      location,
      details,
      compensation,
      deadline,
      ...(validatedUrl.url ? { applyUrl: validatedUrl.url } : {}),
    },
  };
}

export function validateCvDocument(doc?: {
  file_id?: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
}):
  | { ok: true; fileId: string; fileName: string }
  | { ok: false; error: string } {
  if (!doc?.file_id) {
    return {
      ok: false,
      error:
        'Please send your CV as a PDF or Word (.doc/.docx) document (up to 10 MB).',
    };
  }
  const fileName = doc.file_name?.trim() || 'cv.pdf';
  const mimeOk = doc.mime_type ? ALLOWED_MIME_TYPES.has(doc.mime_type) : false;
  const extOk = ALLOWED_EXTENSIONS.test(fileName);
  if (!mimeOk && !extOk) {
    return {
      ok: false,
      error:
        'Only PDF or Word (.doc/.docx) files are accepted for CVs. Please try again.',
    };
  }
  if (doc.file_size !== undefined && doc.file_size > MAX_CV_BYTES) {
    return {
      ok: false,
      error:
        'That file is larger than 10 MB. Please send a smaller PDF or Word document.',
    };
  }
  return { ok: true, fileId: doc.file_id, fileName };
}

export function formatChannelJobPost(
  job: JobRecord,
  botUsername?: string,
): string {
  return [
    `💼 <b>Hiring: ${escapeHtml(job.title)}</b>`,
    '',
    `📍 <b>Location:</b> ${escapeHtml(job.location)}`,
    ...(job.compensation
      ? [`💰 <b>Compensation:</b> ${escapeHtml(job.compensation)}`]
      : []),
    ...(job.deadline
      ? [`🗓 <b>Deadline:</b> ${escapeHtml(job.deadline)}`]
      : []),
    '',
    escapeHtml(job.details),
    '',
    communityBotTag(botUsername),
    `<b>${CHANNEL_MENTION}</b>`,
    '#TechVibe #jobs',
  ].join('\n');
}

export function formatChannelJobTeaser(
  job: JobRecord,
  botUsername?: string,
): string {
  const meta = [
    `📍 ${escapeHtml(job.location)}`,
    ...(job.compensation ? [`💰 ${escapeHtml(job.compensation)}`] : []),
  ].join(' · ');
  return [
    '💼 <b>New Job on the Bot — Go Check It Out!</b>',
    '',
    `<b>${escapeHtml(job.title)}</b>`,
    meta,
    '',
    'A new job opening is live on the bot. Tap below to view the full details and apply with your CV!',
    '',
    communityBotTag(botUsername),
    `<b>${CHANNEL_MENTION}</b>`,
    '#TechVibe #jobs',
  ].join('\n');
}

export function formatChannelJobClosed(
  job: JobRecord,
  botUsername?: string,
): string {
  return [
    `🔒 <b>[CLOSED] ${escapeHtml(job.title)}</b>`,
    '<i>This position has been filled and is no longer accepting applications.</i>',
    '',
    `📍 <b>Location:</b> ${escapeHtml(job.location)}`,
    ...(job.compensation
      ? [`💰 <b>Compensation:</b> ${escapeHtml(job.compensation)}`]
      : []),
    ...(job.deadline
      ? [`🗓 <b>Deadline:</b> ${escapeHtml(job.deadline)}`]
      : []),
    '',
    escapeHtml(job.details),
    '',
    communityBotTag(botUsername),
    `<b>${CHANNEL_MENTION}</b>`,
    '#TechVibe #jobs #closed',
  ].join('\n');
}

export const statusBadge = (status: string): string => {
  if (status === 'approved') return '✅ Approved';
  if (status === 'rejected') return '❌ Rejected';
  return '⏳ Pending';
};

export function applicationRecipientIds(
  adminId: number,
  postedById?: bigint | number | null,
): number[] {
  const recipients = [adminId];
  if (postedById !== null && postedById !== undefined) {
    const posterId = Number(postedById);
    if (
      Number.isSafeInteger(posterId) &&
      posterId > 0 &&
      posterId !== adminId
    ) {
      recipients.push(posterId);
    }
  }
  return recipients;
}

export function formatJobCard(
  job: JobRecord,
  opts: {
    isAdmin: boolean;
    isPoster?: boolean;
    applicantCount?: number;
    userApplication?: { status: string; adminComment: string | null } | null;
  },
): string {
  const lines = [
    `💼 <b>${escapeHtml(job.title)}</b>`,
    job.status === 'closed'
      ? '<i>(Closed — no longer accepting applications)</i>'
      : '',
    '',
    `📍 <b>Location:</b> ${escapeHtml(job.location)}`,
    ...(job.compensation
      ? [`💰 <b>Compensation:</b> ${escapeHtml(job.compensation)}`]
      : []),
    ...(job.deadline
      ? [`🗓 <b>Deadline:</b> ${escapeHtml(job.deadline)}`]
      : []),
    '',
    escapeHtml(job.details),
  ].filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''));

  if (job.applyUrl) {
    lines.push(
      '',
      "🔗 <b>External application:</b> tap the Apply Now button below to apply on the employer's site.",
    );
  }

  if (opts.isAdmin) {
    lines.push(
      '',
      `<i>Admin: Job #${job.id} · ${opts.applicantCount ?? 0} applicants (/applicants ${job.id})</i>`,
    );
  } else if (opts.isPoster) {
    lines.push(
      '',
      `<i>Your job: Job #${job.id} · ${opts.applicantCount ?? 0} applicants (/applicants ${job.id})</i>`,
    );
  }
  if (opts.userApplication) {
    lines.push(
      '',
      `<b>Your application:</b> ${statusBadge(opts.userApplication.status)}`,
      ...(opts.userApplication.adminComment
        ? [`<b>Feedback:</b> ${escapeHtml(opts.userApplication.adminComment)}`]
        : []),
    );
  }
  return lines.join('\n');
}

export function formatApplicationCaption(
  app: ApplicationRecord,
  jobTitle: string,
): string {
  const applicant = app.applicantUsername
    ? `${app.applicantName} (@${app.applicantUsername.replace(/^@/, '')})`
    : app.applicantName;

  const header = [
    `📄 <b>Application #${app.id}</b> — <b>${escapeHtml(jobTitle)}</b> (Job #${app.jobId})`,
    `<b>Applicant:</b> ${escapeHtml(applicant)}`,
    `<b>File:</b> ${escapeHtml(app.cvFileName)}`,
    `<b>Status:</b> ${statusBadge(app.status)}`,
  ].join('\n');

  const extras: string[] = [];
  if (app.note) extras.push(`<b>Note:</b> ${escapeHtml(app.note)}`);
  if (app.adminComment) {
    extras.push(`<b>Comment:</b> ${escapeHtml(app.adminComment)}`);
  }

  let caption = extras.length > 0 ? `${header}\n${extras.join('\n')}` : header;
  if (caption.length > MAX_CAPTION_LENGTH) {
    caption = `${caption.slice(0, MAX_CAPTION_LENGTH - 1)}…`;
  }
  return caption;
}

export function formatApplicantDecision(
  jobTitle: string,
  decision: 'approved' | 'rejected' | 'comment',
  comment?: string,
  reviewerLabel = 'Eyob',
): string {
  const head =
    decision === 'approved'
      ? `🎉 <b>Good news!</b> Your application for <b>${escapeHtml(jobTitle)}</b> has been <b>approved</b>.`
      : decision === 'rejected'
        ? `Thank you for applying for <b>${escapeHtml(jobTitle)}</b>. Unfortunately, your application was not selected this time.`
        : `💬 <b>Update on your application</b> for <b>${escapeHtml(jobTitle)}</b>:`;

  return comment
    ? `${head}\n\n<b>Note from ${escapeHtml(reviewerLabel)}:</b>\n${escapeHtml(comment)}`
    : head;
}

export function formatPositionFilled(jobTitle: string): string {
  return `Thank you for applying for <b>${escapeHtml(jobTitle)}</b>. This position has now been filled — keep building and watch ${CHANNEL_MENTION} for the next opportunity!`;
}
