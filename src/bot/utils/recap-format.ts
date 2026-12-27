import { articleTitle } from '../../posts/article-search.js';
import { findSecret } from './post-rules.js';
import { CHANNEL_MENTION, escapeHtml } from './post-text.js';
import { communityBotTag } from './menu-buttons.js';

export const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;
export const RECAP_SUNDAY_HOUR_EAT = 18;
export const MAX_SUMMARY_LENGTH = 220;
const MAX_PROMPT_INPUT_LENGTH = 1500;
const MAX_ITEM_TITLE_LENGTH = 80;
const MAX_LOCATION_LENGTH = 35;

const clampText = (text: string, max = MAX_ITEM_TITLE_LENGTH): string => {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
};

export interface RecapArticle {
  post: string;
  post_link: string | null;
}

export interface RecapJob {
  id: number;
  title: string;
  location: string;
}

export interface RecapResource {
  title: string;
  url: string | null;
  category: string;
}

export interface RecapInput {
  articles: RecapArticle[];
  jobs: RecapJob[];
  resources: RecapResource[];
  newQuestionsCount: number;
  botUsername?: string;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** YYYY-MM-DD of the most recent Sunday in EAT (today if it is Sunday in EAT). */
export function eatSundayWeekKey(now: Date): string {
  const shifted = new Date(now.getTime() + EAT_OFFSET_MS);
  const day = shifted.getUTCDay();
  const sunday = new Date(shifted.getTime() - day * 24 * 60 * 60 * 1000);
  return `${sunday.getUTCFullYear()}-${pad2(sunday.getUTCMonth() + 1)}-${pad2(sunday.getUTCDate())}`;
}

/** True on Sunday at or after 18:00 EAT (15:00 UTC). */
export function isSundayRecapWindow(now: Date): boolean {
  const shifted = new Date(now.getTime() + EAT_OFFSET_MS);
  return (
    shifted.getUTCDay() === 0 && shifted.getUTCHours() >= RECAP_SUNDAY_HOUR_EAT
  );
}

export function recapItemCount(input: RecapInput): number {
  return (
    input.articles.length +
    input.jobs.length +
    input.resources.length +
    input.newQuestionsCount
  );
}

export function buildSummaryPromptInput(input: RecapInput): string {
  const lines: string[] = [];
  if (input.articles.length > 0) {
    lines.push('Articles:');
    for (const a of input.articles) {
      lines.push(`- ${articleTitle(a.post)}`);
    }
  }
  if (input.jobs.length > 0) {
    lines.push('Open jobs:');
    for (const j of input.jobs) {
      lines.push(`- ${j.title} (${j.location})`);
    }
  }
  if (input.resources.length > 0) {
    lines.push('New resources:');
    for (const r of input.resources) {
      lines.push(`- ${r.title}`);
    }
  }
  if (input.newQuestionsCount > 0) {
    lines.push(
      `Interview quizzes added: ${input.newQuestionsCount} new ${input.newQuestionsCount === 1 ? 'question' : 'questions'}`,
    );
  }
  return lines.join('\n').slice(0, MAX_PROMPT_INPUT_LENGTH);
}

export function sanitizeAiSummary(raw: string): string | undefined {
  let clean = raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'“”]+|["'“”]+$/g, '')
    .trim();
  if (!clean || findSecret(clean)) return undefined;
  if (clean.length > MAX_SUMMARY_LENGTH) {
    clean = `${clean.slice(0, MAX_SUMMARY_LENGTH - 1).trimEnd()}…`;
  }
  return clean;
}

const joinParts = (parts: string[]): string => {
  if (parts.length <= 1) return parts[0] ?? '';
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`;
};

export function fallbackOneSentence(input: RecapInput): string {
  const parts: string[] = [];
  if (input.articles.length > 0) {
    parts.push(
      `${input.articles.length} ${input.articles.length === 1 ? 'article' : 'articles'}`,
    );
  }
  if (input.jobs.length > 0) {
    parts.push(
      `${input.jobs.length} open ${input.jobs.length === 1 ? 'job' : 'jobs'}`,
    );
  }
  if (input.resources.length > 0) {
    parts.push(
      `${input.resources.length} ${input.resources.length === 1 ? 'resource' : 'resources'}`,
    );
  }
  if (input.newQuestionsCount > 0) {
    parts.push(
      `${input.newQuestionsCount} new interview ${input.newQuestionsCount === 1 ? 'quiz' : 'quizzes'}`,
    );
  }
  if (parts.length === 0) {
    return `A quiet week on ${CHANNEL_MENTION}.`;
  }
  return `This week on ${CHANNEL_MENTION}: ${joinParts(parts)}.`;
}

export function formatWeeklyRecap(input: RecapInput, summary?: string): string {
  const lead = summary?.trim() || fallbackOneSentence(input);
  const sections: string[] = [
    `🗓 <b>This week on ${CHANNEL_MENTION}</b>`,
    `<i>${escapeHtml(lead)}</i>`,
  ];

  if (input.articles.length > 0) {
    const lines = input.articles.map((a) => {
      const title = escapeHtml(clampText(articleTitle(a.post)));
      return a.post_link
        ? `• <a href="${escapeHtml(a.post_link)}">${title}</a>`
        : `• <b>${title}</b>`;
    });
    sections.push(`📚 <b>Articles</b>\n${lines.join('\n')}`);
  }

  if (input.jobs.length > 0) {
    const lines = input.jobs.map((j) => {
      const title = escapeHtml(clampText(j.title));
      const loc = escapeHtml(clampText(j.location, MAX_LOCATION_LENGTH));
      return input.botUsername
        ? `• <a href="https://t.me/${escapeHtml(input.botUsername)}?start=apply-${j.id}">${title}</a> (${loc})`
        : `• <b>${title}</b> (${loc})`;
    });
    sections.push(`💼 <b>Open Jobs</b>\n${lines.join('\n')}`);
  }

  if (input.resources.length > 0) {
    const lines = input.resources.map((r) => {
      const title = escapeHtml(clampText(r.title));
      return r.url
        ? `• <a href="${escapeHtml(r.url)}">${title}</a>`
        : `• ${title}`;
    });
    sections.push(`📌 <b>New Resources</b>\n${lines.join('\n')}`);
  }

  if (input.newQuestionsCount > 0) {
    const n = input.newQuestionsCount;
    const noun = n === 1 ? 'question' : 'questions';
    const text = `${n} new interview ${noun} added — practice in the bot!`;
    sections.push(
      `🧠 <b>Interview Quizzes</b>\n• ${
        input.botUsername
          ? `<a href="https://t.me/${escapeHtml(input.botUsername)}?start=questions">${escapeHtml(text)}</a>`
          : escapeHtml(text)
      }`,
    );
  }

  sections.push(
    `${communityBotTag(input.botUsername)}\n<b>${CHANNEL_MENTION}</b>\n#TechVibe #WeeklyRecap`,
  );
  return sections.join('\n\n');
}
