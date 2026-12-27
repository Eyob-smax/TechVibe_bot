import { CHANNEL_MENTION } from './post-text.js';

/** On the bot's profile, and with links to it. At most 120 characters. */
export const BIO = `Eyob's projects, resume and articles, and anonymous questions. For subscribers of ${CHANNEL_MENTION}.`;

/** In the empty chat, above the Start button. At most 512 characters. */
export const DESCRIPTION = `👋 Hi, I am the bot of ${CHANNEL_MENTION}, Eyob's channel about tech, projects and jobs.

Here you can:
🚀 Look through Eyob's projects
💼 See the experience and get the resume
📰 Read the last 5 posts
📚 Find an article, like Docker or Redis
🎯 Practice interview questions & resources
💬 Ask Eyob anything, without your name

Join ${CHANNEL_MENTION} first, then press Start 👇`;
