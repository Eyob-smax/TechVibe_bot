import { existsSync } from 'node:fs';
import { projects } from '../src/bot/portfolio/content.js';
import {
  contactScreen,
  educationScreen,
  experienceHome,
  isGroup,
  jobCard,
  projectCard,
  projectList,
  projectsHome,
  projectsIn,
  Screen,
  skillsScreen,
} from '../src/bot/portfolio/screens.js';

const visible = (html: string) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');

const cards = projects.map(({ slug, group }) =>
  projectCard(
    group,
    projectsIn(group).findIndex((p) => p.slug === slug),
  ),
);
const groups = [...new Set(projects.map((p) => p.group))];
const screens: Screen[] = [
  projectsHome(),
  ...groups.map(projectList),
  ...cards,
  experienceHome(),
  ...Array.from({ length: 9 }, (_, i) => jobCard(i)),
  skillsScreen(),
  educationScreen(),
  contactScreen(),
];

describe('portfolio screens', () => {
  it('every project has a card that fits under its picture', () => {
    expect(new Set(cards.map((c) => c.slug)).size).toBe(projects.length);
    for (const { slug, text } of cards) {
      expect(visible(text).length).toBeLessThanOrEqual(1024);
      expect(text).toContain('<blockquote expandable>');
      expect(existsSync(`assets/projects/${slug}.jpg`)).toBe(true);
    }
  });

  it('every button is one Telegram accepts', () => {
    for (const button of screens.flatMap((s) => s.buttons.flat())) {
      expect(button.text).not.toBe('');
      if ('callback_data' in button) {
        expect(Buffer.byteLength(button.callback_data)).toBeLessThan(65);
      } else if ('url' in button) expect(button.url).toMatch(/^https:\/\//);
    }
  });

  it('no screen gives job dates, or a phone number', () => {
    for (const { text } of screens.slice(-13)) {
      expect(text).not.toMatch(/\b20[12]\d\b|\+251/);
    }
  });

  it('goes round at both ends, and leaves out arrows for one project', () => {
    const arrows = (s: Screen) =>
      s.buttons[0].map((b) => ('callback_data' in b ? b.callback_data : ''));
    expect(arrows(jobCard(0))).toEqual(['pf:job:8', 'pf:here', 'pf:job:1']);
    expect(arrows(jobCard(8))[2]).toBe('pf:job:0');
    expect(arrows(projectCard('community', 0))).not.toContain('pf:here');
    expect(isGroup('toString')).toBe(false);
  });
});
