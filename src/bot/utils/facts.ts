/**
 * What the bot tells people about Eyob and the channel. Only things Eyob has
 * already said in public, on the portfolio or on the channel.
 */
export interface Fact {
  text: string;
  /** The channel post it comes from. */
  postId?: number;
}

export type FactKind = 'eyob' | 'love' | 'channel';

export const FACTS: Record<FactKind, readonly Fact[]> = {
  eyob: [
    {
      text: 'In high school I started a small business called Maya Electronics. I repaired electronics, wired homes and installed satellite dishes. It is still running today.',
    },
    {
      text: 'Before I left for university, I taught five or six people to wire houses and fix electronics, so they could earn their own income.',
    },
    {
      text: 'I once hired someone to build a Telegram bot, because I could not code and a bot looked like magic. Then I learned to build it myself.',
    },
    {
      text: 'When I was learning, I coded for up to ten hours at a time and read the whole NestJS documentation.',
    },
    {
      text: 'A friend sent me a voice message in the middle of class and I could not listen to it. After class I started building a bot that turns voice messages into text.',
    },
    {
      text: 'My project ArifQueue got its name from a typo. It was meant to be AfriQueue, but I liked the mistake, so I kept it.',
    },
    {
      text: 'I wrote most of the backend for a platform where Addis Ababa University collects voices, so AI can learn Amharic, Afaan Oromo and Somali.',
    },
    {
      text: 'I mentored Node.js students at Google Developer Groups AAU.',
    },
  ],
  love: [
    {
      text: 'This channel. It is one of the best things I have ever started: I get jobs because of it, and I have met amazing people and fellow devs.',
      postId: 2107,
    },
    { text: 'TypeScript ❤️', postId: 1198 },
    {
      text: 'That everyone in tech tries to help, and there is not much negative competition.',
      postId: 823,
    },
    {
      text: 'That tech is really dynamic. One day everyone recommends MongoDB, and then most projects are back on Postgres.',
      postId: 1559,
    },
    {
      text: 'That working in tech lets you explore so many different industries with the same core engineering skills.',
      postId: 3484,
    },
  ],
  channel: [
    { text: 'The channel was created on 4 May 2024.', postId: 1 },
    {
      text: 'It started as a channel to help students ace their freshman year. The tech came later.',
      postId: 2441,
    },
    {
      text: 'On 1 August 2025 it became what it is now: tech, building projects and much more.',
      postId: 745,
    },
    {
      text: 'It had 600 subscribers in September 2025 and 900 in April 2026.',
      postId: 2534,
    },
    {
      text: 'When it reached 1,000 subscribers in May 2026, there was a giveaway.',
      postId: 2740,
    },
    {
      text: 'By February 2026, Eyob had posted every single day for more than six months.',
      postId: 2107,
    },
    {
      text: 'Full articles are marked "Article of the day", and they are also saved on the portfolio.',
    },
  ],
};
