import { CHANNEL_MENTION } from './post-text.js';

/** On the bot's profile, and with links to it. At most 120 characters. */
export const BIO = `Community hub for jobs, interview prep, resources, tech news & Eyob's CV. Built by ${CHANNEL_MENTION}.`;

/** In the empty chat, above the Start button. At most 512 characters. */
export const DESCRIPTION = `Hi, I am the ${CHANNEL_MENTION} community collection center.

Here you can:
- Browse jobs, submit openings, and apply with your CV
- Practice interview quizzes and explore curated resources
- Save articles, resources, and jobs (/saved)
- Get the weekly recap (/recap) or type any topic for tech news
- Ask Eyob anything anonymously (/ask)
- Grab Eyob's CV, projects, and experience

Built by ${CHANNEL_MENTION} · Press Start below`;
