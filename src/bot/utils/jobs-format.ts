import { Markup } from 'telegraf';
import type { Screen } from '../portfolio/screens.js';
import { postedLive, postedWhen } from './dates.js';
import { CHANNEL_URL } from './menu-buttons.js';
import { CHANNEL_MENTION, escapeHtml } from './post-text.js';

export type JobKind = 'hiring' | 'external';
export const JOBS_PAGE_SIZE = 8;

export const jobKindOf = (job: { applyUrl?: string | null }): JobKind =>
  job.applyUrl ? 'external' : 'hiring';

export const isExternalJob = (job: { applyUrl?: string | null }): boolean =>
  jobKindOf(job) === 'external';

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
  /** When it was posted at its source, if that is known. */
  postedAt?: string;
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
  postedAt?: Date | null;
  createdAt?: Date;
}

/** When the job was posted: at its source if known, otherwise here. */
const postedAt = (job: JobRecord) => job.postedAt ?? job.createdAt;

/** For a screen of the bot, which is written again each time. */
const postedLine = (job: JobRecord) => {
  const at = postedAt(job);
  return at ? [`🕒 <b>Posted:</b> ${postedWhen(at)}`] : [];
};

/** For a message that stays, where Telegram keeps the time right. */
export const postedLineLive = (job: JobRecord) => {
  const at = postedAt(job);
  return at ? [`🕒 <b>Posted:</b> ${postedLive(at)}`] : [];
};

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
  if (parts.length >= 4 && /^https?:\/\//i.test(parts[3])) {
    applyUrlRaw = parts[3];
    compensationRaw = parts[4];
    deadlineRaw = parts[5];
  } else if (parts.length === 5 && /^https?:\/\//i.test(parts[4])) {
    compensationRaw = parts[3];
    applyUrlRaw = parts[4];
  } else {
    compensationRaw = parts[3];
    deadlineRaw = parts[4];
    applyUrlRaw = parts[5];
  }

  const [title, location, details] = parts;
  return checkJob({
    title,
    location,
    details,
    compensation: compensationRaw,
    deadline: deadlineRaw,
    applyUrl: applyUrlRaw,
  });
}

export function checkJob(
  input: JobInput,
): { ok: true; data: JobInput } | { ok: false; error: string } {
  const { title, location, details } = input;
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

  const compensation = input.compensation || undefined;
  if (compensation && compensation.length > MAX_COMPENSATION_LENGTH) {
    return {
      ok: false,
      error: `Compensation is too long (${compensation.length}/${MAX_COMPENSATION_LENGTH} chars).`,
    };
  }
  const deadline = input.deadline || undefined;
  if (deadline && deadline.length > MAX_DEADLINE_LENGTH) {
    return {
      ok: false,
      error: `Deadline is too long (${deadline.length}/${MAX_DEADLINE_LENGTH} chars).`,
    };
  }

  const validatedUrl = validateApplyUrl(input.applyUrl);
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
      ...(input.postedAt ? { postedAt: input.postedAt } : {}),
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

export function jobShareUrl(job: JobRecord, botUsername?: string): string {
  const targetUrl = botUsername
    ? `https://t.me/${botUsername}?start=apply-${job.id}`
    : job.channelMessageId
      ? `${CHANNEL_URL}/${job.channelMessageId}`
      : CHANNEL_URL;
  const icon = isExternalJob(job) ? '🔗' : '💼';
  const pay = job.compensation ? ` · ${job.compensation}` : '';
  const text = `${icon} ${job.title} (${job.location})${pay} — via ${CHANNEL_MENTION}`;
  return `https://t.me/share/url?url=${encodeURIComponent(targetUrl)}&text=${encodeURIComponent(text)}`;
}

export function formatChannelJobPost(job: JobRecord): string {
  const external = isExternalJob(job);
  return [
    external
      ? `🔗 <b>Job Opportunity: ${escapeHtml(job.title)}</b>`
      : `💼 <b>Hiring: ${escapeHtml(job.title)}</b>`,
    ...(external
      ? [
          '<i>External application — tap Apply Now to get the link on the bot.</i>',
        ]
      : []),
    '',
    `📍 <b>Location:</b> ${escapeHtml(job.location)}`,
    ...(job.compensation
      ? [`💰 <b>Compensation:</b> ${escapeHtml(job.compensation)}`]
      : []),
    ...(job.deadline
      ? [`🗓 <b>Deadline:</b> ${escapeHtml(job.deadline)}`]
      : []),
    ...postedLineLive(job),
    '',
    escapeHtml(job.details),
    '',
    `<b>${CHANNEL_MENTION}</b>`,
    '#TechVibe #jobs',
  ].join('\n');
}

export function formatChannelJobPostWithLink(
  job: JobRecord,
  botUsername?: string,
): string {
  const botRef = botUsername ? `@${botUsername}` : 'the TechVibe bot';
  return [
    `🔗 <b>Job Opportunity: ${escapeHtml(job.title)}</b>`,
    '',
    `📍 <b>Location:</b> ${escapeHtml(job.location)}`,
    ...(job.compensation
      ? [`💰 <b>Compensation:</b> ${escapeHtml(job.compensation)}`]
      : []),
    ...(job.deadline
      ? [`🗓 <b>Deadline:</b> ${escapeHtml(job.deadline)}`]
      : []),
    ...postedLineLive(job),
    '',
    escapeHtml(job.details),
    ...(job.applyUrl
      ? [
          '',
          `🔗 <b>Apply link:</b> <a href="${escapeHtml(job.applyUrl)}">${escapeHtml(job.applyUrl)}</a>`,
        ]
      : []),
    '',
    `🤖 <i>Shared from ${escapeHtml(botRef)}</i>`,
    `<b>${CHANNEL_MENTION}</b>`,
    '#TechVibe #jobs',
  ].join('\n');
}

export function formatChannelOpenJobsTeaser(
  jobs: JobRecord[],
  botUsername?: string,
): string {
  const botRef = botUsername ? `@${botUsername}` : 'the TechVibe bot';
  const hiringCount = jobs.filter((job) => !isExternalJob(job)).length;
  const externalCount = jobs.length - hiringCount;
  const lines = jobs.slice(0, 6).map((job) => {
    const icon = isExternalJob(job) ? '🔗' : '💼';
    const at = postedAt(job);
    return `${icon} <b>${escapeHtml(job.title)}</b> — ${escapeHtml(job.location)}${at ? ` · posted ${postedLive(at)}` : ''}`;
  });
  const overflow =
    jobs.length > 6 ? [`<i>…and ${jobs.length - 6} more open roles</i>`] : [];
  const breakdown = [
    ...(hiringCount > 0 ? [`💼 ${hiringCount} Hiring (CV in bot)`] : []),
    ...(externalCount > 0
      ? [`🔗 ${externalCount} Shared Job Links (External)`]
      : []),
  ].join(' · ');

  return [
    `💼 <b>${jobs.length} Open ${jobs.length === 1 ? 'Job' : 'Jobs'} on the Bot — Go Check Them Out!</b>`,
    ...(breakdown ? [breakdown] : []),
    '',
    ...lines,
    ...overflow,
    '',
    `🤖 <i>From ${escapeHtml(botRef)} — tap below to view all open jobs and apply!</i>`,
    `<b>${CHANNEL_MENTION}</b>`,
    '#TechVibe #jobs',
  ].join('\n');
}

export function formatChannelJobTeaser(job: JobRecord): string {
  const external = isExternalJob(job);
  const meta = [
    `📍 ${escapeHtml(job.location)}`,
    ...(job.compensation ? [`💰 ${escapeHtml(job.compensation)}`] : []),
  ].join(' · ');
  return [
    external
      ? '🔗 <b>New Job Link on the Bot — Go Check It Out!</b>'
      : '💼 <b>New Job on the Bot — Go Check It Out!</b>',
    '',
    `<b>${escapeHtml(job.title)}</b>`,
    meta,
    ...postedLineLive(job),
    '',
    external
      ? 'A new external job opportunity was shared on the bot. Tap below to view full details and get the application link!'
      : 'A new job opening is live on the bot. Tap below to view the full details and apply with your CV!',
    '',
    `<b>${CHANNEL_MENTION}</b>`,
    '#TechVibe #jobs',
  ].join('\n');
}

export function formatChannelJobClosed(
  job: JobRecord,
  expired = false,
): string {
  return [
    `🔒 <b>[CLOSED] ${escapeHtml(job.title)}</b>`,
    expired
      ? '<i>The deadline has passed, so applications are closed.</i>'
      : '<i>This position has been filled and is no longer accepting applications.</i>',
    '',
    `📍 <b>Location:</b> ${escapeHtml(job.location)}`,
    ...(job.compensation
      ? [`💰 <b>Compensation:</b> ${escapeHtml(job.compensation)}`]
      : []),
    ...(job.deadline
      ? [`🗓 <b>Deadline:</b> ${escapeHtml(job.deadline)}`]
      : []),
    ...postedLineLive(job),
    '',
    escapeHtml(job.details),
    '',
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
  const external = isExternalJob(job);
  const lines = [
    `${external ? '🔗' : '💼'} <b>${escapeHtml(job.title)}</b>`,
    job.status === 'closed'
      ? '<i>(Closed — no longer accepting applications)</i>'
      : external
        ? '<i>Shared job link — application handled externally</i>'
        : '<i>Direct hiring — apply with your CV in this bot</i>',
    '',
    `📍 <b>Location:</b> ${escapeHtml(job.location)}`,
    ...(job.compensation
      ? [`💰 <b>Compensation:</b> ${escapeHtml(job.compensation)}`]
      : []),
    ...(job.deadline
      ? [`🗓 <b>Deadline:</b> ${escapeHtml(job.deadline)}`]
      : []),
    ...postedLine(job),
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
      external
        ? `<i>Admin: Job #${job.id} · External link (/closejob ${job.id})</i>`
        : `<i>Admin: Job #${job.id} · ${opts.applicantCount ?? 0} applicants (/applicants ${job.id})</i>`,
    );
  } else if (opts.isPoster) {
    lines.push(
      '',
      external
        ? `<i>Your shared job: Job #${job.id} · External link (/closejob ${job.id})</i>`
        : `<i>Your job: Job #${job.id} · ${opts.applicantCount ?? 0} applicants (/applicants ${job.id})</i>`,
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

const { callback, url } = Markup.button;

export const MAX_MY_APPLICATIONS = 10;

/** For applicants nobody decided about before the job closed. */
export const formatNotChosen = (title: string) =>
  `🙏 Thank you for applying for <b>${escapeHtml(title)}</b>.\n\nThis job is now closed, and you were not chosen this time. That does not mean your work is not good, so please keep applying. New jobs are in the bot every week 💚`;

/** What the applicant sees, which is kinder than what the reviewer sees. */
const myStatus = (app: { status: string; job: JobRecord }) => {
  if (app.status === 'approved') return '✅ Approved';
  if (app.status === 'rejected') return '🔸 Not chosen this time';
  return app.job.status === 'closed'
    ? '🔒 The job closed, no answer yet'
    : '⏳ Waiting for an answer';
};

export function myApplicationsScreen(
  apps: {
    status: string;
    adminComment: string | null;
    createdAt: Date;
    job: JobRecord;
  }[],
): Screen {
  const jobs = [callback('💼 See the open jobs', 'job:home')];
  if (apps.length === 0) {
    return {
      text: '📄 <b>My applications</b>\n\nYou have not sent your CV for a job here yet.',
      buttons: [jobs],
    };
  }
  return {
    text: [
      '📄 <b>My applications</b>',
      ...apps.map((app) =>
        [
          '',
          `<b>${escapeHtml(app.job.title)}</b>`,
          `${myStatus(app)} · sent ${postedWhen(app.createdAt)}`,
          ...(app.adminComment
            ? [`💬 <i>${escapeHtml(app.adminComment.slice(0, 200))}</i>`]
            : []),
        ].join('\n'),
      ),
      '',
      '<i>Jobs you applied for on another website are not listed here.</i>',
    ].join('\n'),
    buttons: [
      ...apps.map(({ job }) => [callback(job.title, `job:view:${job.id}`)]),
      jobs,
    ],
  };
}

export function jobsHomeScreen(
  counts: { hiring: number; external: number },
  isAdmin: boolean,
): Screen {
  const total = counts.hiring + counts.external;
  return {
    text: [
      '💼 <b>Jobs Board</b>',
      '',
      'Jobs are split into two sections:',
      `• <b>Hiring Here (CV in Bot)</b> — ${counts.hiring} open (apply directly with your PDF/Word CV)`,
      `• <b>Shared Job Links (External)</b> — ${counts.external} open (apply off-bot via the employer link)`,
      ...(total === 0
        ? ['', 'No open positions right now — check back soon!']
        : []),
      ...(isAdmin
        ? ['', '<i>Admin: /postjob · /applicants · /closejob &lt;id&gt;</i>']
        : []),
    ].join('\n'),
    buttons: [
      [
        callback(
          `💼 Hiring Here — Apply with CV (${counts.hiring})`,
          'job:list:hiring:0',
        ),
      ],
      [
        callback(
          `🔗 Shared Job Links — External (${counts.external})`,
          'job:list:external:0',
        ),
      ],
      [
        callback(
          isAdmin ? '➕ Post Hiring Job (CVs)' : '💼 Submit Hiring Job (CVs)',
          'job:submit:hiring',
        ),
      ],
      [callback('🔗 Share a Job Link (External)', 'job:submit:external')],
      ...(isAdmin
        ? [[callback('📢 Tease open jobs on channel', 'job:tease_hub')]]
        : []),
      [
        callback('📄 My applications', 'app:mine'),
        callback('🔔 Job alerts', 'pref:open'),
      ],
      [
        callback('🔖 My Saved', 'bm:list'),
        url('📢 Open the channel', CHANNEL_URL),
      ],
    ],
  };
}

/** The day comes first, because phones cut long titles at the end. */
const jobLabel = (job: JobRecord) => {
  const at = postedAt(job);
  return `${at ? `${postedWhen(at)} · ` : ''}${job.title} (${job.location})`;
};

export function jobsListScreen(
  kind: JobKind,
  jobs: JobRecord[],
  page: number,
  isAdmin: boolean,
): Screen {
  const isExternal = kind === 'external';
  const title = isExternal
    ? '🔗 <b>Shared Job Links (External)</b>'
    : '💼 <b>Hiring Here (CV in Bot)</b>';
  const emptyText = isExternal
    ? 'No external job links shared right now. Found a good role? Share it below!'
    : 'No direct-hiring roles open right now. Check back soon!';
  const submitLabel = isExternal
    ? '🔗 Share a Job Link (External)'
    : isAdmin
      ? '➕ Post Hiring Job (CVs)'
      : '💼 Submit Hiring Job (CVs)';

  if (jobs.length === 0) {
    return {
      text: `${title}\n\n${emptyText}`,
      buttons: [
        [callback(submitLabel, `job:submit:${kind}`)],
        [callback('⬅️ All job sections', 'job:home')],
      ],
    };
  }

  const totalPages = Math.ceil(jobs.length / JOBS_PAGE_SIZE);
  const at = ((page % totalPages) + totalPages) % totalPages;
  const slice = jobs.slice(at * JOBS_PAGE_SIZE, (at + 1) * JOBS_PAGE_SIZE);

  const pager =
    totalPages > 1
      ? [
          [
            callback(
              '◀️',
              `job:list:${kind}:${(at + totalPages - 1) % totalPages}`,
            ),
            callback(`${at + 1} of ${totalPages}`, 'job:here'),
            callback('▶️', `job:list:${kind}:${(at + 1) % totalPages}`),
          ],
        ]
      : [];

  return {
    text: [
      title,
      '',
      isExternal
        ? 'Tap a role to view details and get the external application link:'
        : 'Tap a role to view details and apply directly with your CV:',
      ...(isAdmin && !isExternal
        ? ['', '<i>Admin: /applicants &lt;id&gt; · /closejob &lt;id&gt;</i>']
        : []),
    ].join('\n'),
    buttons: [
      ...slice.map((job) => [callback(jobLabel(job), `job:view:${job.id}`)]),
      ...pager,
      [callback(submitLabel, `job:submit:${kind}`)],
      [callback('⬅️ All job sections', 'job:home')],
    ],
  };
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
