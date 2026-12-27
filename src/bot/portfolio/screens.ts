import { Markup } from 'telegraf';
import type { InlineKeyboardButton } from 'telegraf/types';
import { escapeHtml } from '../utils/post-text.js';
import {
  alongside,
  education,
  type Group,
  jobs,
  profile,
  type Project,
  projects,
  skills,
} from './content.js';

export interface Screen {
  /** Telegram HTML. */
  text: string;
  buttons: InlineKeyboardButton[][];
}

export const SITE = 'https://eyobsimachew.vercel.app';
export const RESUME_URL = `${SITE}/Resume.pdf`;

/** Telegram's limit for the text under a picture, without the markup. */
const MAX_CAPTION = 1024;

const GROUPS: Record<Group, string> = {
  teams: '🏢 Companies and clients',
  products: '🚀 My own products',
  tools: '🤖 Bots and tools',
  community: '🤝 Community',
  practice: '🧪 Practice and assessments',
};

const { callback, url } = Markup.button;

const pairs = <T>(items: T[]): T[][] =>
  items.flatMap((_, i) => (i % 2 ? [] : [items.slice(i, i + 2)]));

/** ◀ 2 of 9 ▶, going round at both ends. Nothing when there is only one. */
const pager = (prefix: string, at: number, count: number) =>
  count < 2
    ? []
    : [
        [
          callback('◀️', `${prefix}:${(at + count - 1) % count}`),
          callback(`${at + 1} of ${count}`, 'pf:here'),
          callback('▶️', `${prefix}:${(at + 1) % count}`),
        ],
      ];

export const isGroup = (value: string): value is Group =>
  Object.hasOwn(GROUPS, value);

export const projectsIn = (group: Group): Project[] =>
  projects.filter((project) => project.group === group);

export function projectsHome(): Screen {
  const { count, text } = profile.liveApps;
  return {
    text: `🚀 <b>Projects</b>\n\n${projects.length} to look through, with pictures.\n<b>${count}</b> ${escapeHtml(text)}.\n\nPick a group:`,
    buttons: [
      ...(Object.keys(GROUPS) as Group[]).map((group) => [
        callback(
          `${GROUPS[group]} (${projectsIn(group).length})`,
          `pf:group:${group}`,
        ),
      ]),
      [url('See them on the website', SITE)],
    ],
  };
}

export function projectList(group: Group): Screen {
  return {
    text: `<b>${GROUPS[group]}</b>\n\nTap one to see it.`,
    buttons: [
      ...pairs(
        projectsIn(group).map(({ title }, i) =>
          callback(title, `pf:card:${group}:${i}`),
        ),
      ),
      [callback('⬅️ All groups', 'pf:projects')],
    ],
  };
}

export function projectCard(
  group: Group,
  index: number,
): Screen & { slug: string } {
  const all = projectsIn(group);
  const at = index % all.length;
  const project = all[at];
  const head = `${project.title}\n\n${project.summary}`;
  const built = `Built with: ${project.tags.join(', ')}`;
  const note = project.privateNote ? `🔒 ${project.privateNote}` : '';

  // As many whole paragraphs as fit; the rest is on the website.
  let room = MAX_CAPTION - `${head}\n\n${built}\n${note}\n`.length;
  const details: string[] = [];
  for (const paragraph of project.details) {
    room -= paragraph.length + 2;
    if (room < 0) break;
    details.push(paragraph);
  }

  const links = [
    ...(project.visit
      ? [url(`🌐 ${project.visitLabel ?? 'Open it'}`, project.visit)]
      : []),
    ...(project.source ? [url('💻 Code', project.source)] : []),
  ];
  return {
    slug: project.slug,
    text: [
      `<b>${escapeHtml(project.title)}</b>\n\n${escapeHtml(project.summary)}`,
      ...(details.length
        ? [
            `<blockquote expandable>${escapeHtml(details.join('\n\n'))}</blockquote>`,
          ]
        : []),
      `<i>${escapeHtml(built)}</i>${note && `\n${escapeHtml(note)}`}`,
    ].join('\n'),
    buttons: [
      ...pager(`pf:card:${group}`, at, all.length),
      ...(links.length ? [links] : []),
      [
        callback('⬅️ Back to the list', `pf:group:${group}`),
        url('Full page', `${SITE}/projects/${project.slug}`),
      ],
    ],
  };
}

/** The jobs, then the work next to them. */
const WORK = [
  ...jobs.map(({ org, role, place, summary, result }) => ({
    title: org,
    subtitle: `${role} · ${place}`,
    summary,
    result,
  })),
  ...alongside.map(({ title, text }) => ({
    title,
    subtitle: 'Alongside the jobs',
    summary: text,
    result: undefined,
  })),
];

export function experienceHome(): Screen {
  return {
    text: `💼 <b>${escapeHtml(profile.name)}</b>\n${escapeHtml(profile.role)}\n${escapeHtml(profile.location)}\n\n${escapeHtml(profile.intro)}\n\nLanguages: ${escapeHtml(profile.languages.join(', '))}`,
    buttons: [
      [callback('💼 Where I worked', 'pf:job:0')],
      [
        callback('🛠 Skills', 'pf:skills'),
        callback('🎓 Education', 'pf:education'),
      ],
      [
        callback('📄 Resume (PDF)', 'pf:resume'),
        callback('✉️ Contact', 'pf:contact'),
      ],
    ],
  };
}

const BACK = [callback('⬅️ Back', 'pf:experience')];

export function jobCard(index: number): Screen {
  const at = index % WORK.length;
  const { title, subtitle, summary, result } = WORK[at];
  return {
    text: [
      `💼 <b>${escapeHtml(title)}</b>\n<i>${escapeHtml(subtitle)}</i>`,
      escapeHtml(summary),
      ...(result
        ? [`📈 <b>${escapeHtml(result.figure)}</b> ${escapeHtml(result.label)}`]
        : []),
    ].join('\n\n'),
    buttons: [...pager('pf:job', at, WORK.length), BACK],
  };
}

export function skillsScreen(): Screen {
  return {
    text: `🛠 <b>Skills</b>\n\n${skills
      .map(
        ({ area, items }) =>
          `<b>${escapeHtml(area)}</b>\n${escapeHtml(items.join(' · '))}`,
      )
      .join('\n\n')}`,
    buttons: [[callback('🚀 See the projects', 'pf:projects')], BACK],
  };
}

export function educationScreen(): Screen {
  return {
    text: `🎓 <b>Education</b>\n\n${education.map((line) => `• ${escapeHtml(line)}`).join('\n')}`,
    buttons: [BACK],
  };
}

export function contactScreen(): Screen {
  return {
    text: `✉️ <b>Work with Eyob</b>\n\nEmail: ${escapeHtml(profile.email)}\n\nOr send a message here:`,
    buttons: [
      ...pairs(profile.links.map(({ label, href }) => url(label, href))),
      BACK,
    ],
  };
}
