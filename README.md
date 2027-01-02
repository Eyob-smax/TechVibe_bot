# TechVibe Bot

Looks after the [@devwitheyob](https://t.me/devwitheyob) Telegram channel. For each new post it:

- adds the `@devwitheyob #TechVibe` footer, keeping links and formatting in place
- saves articles to the database behind the portfolio's Dev Journal
- writes posts from the admin's voice notes
- suggests a grammar fix, which goes live only when the admin presses **Post it**

It also follows these rules, which `/rules` lists in Telegram:

- **Topics:** a post without topic tags gets up to three, picked from its text. A word counts when it is in the opening line or comes up more than once.
- **Articles:** a post that starts with "Article of the day" gets `#ArticleOfTheDay` and is saved. The same text is never saved twice.
- **Tidying:** misspelled channel tags are corrected; extra blank lines and trailing spaces go. Code blocks are left alone.
- **Edits:** editing a saved post on the channel updates the journal.
- **Secrets:** a post containing something like a token, private key or database password is not saved, changed or sent to Gemini. The admin gets a warning instead.

The topic words, spelling corrections and secret patterns are lists in `src/bot/utils/post-rules.ts`.

In a private chat, the bot is for subscribers of the channel. Everyone else gets a link to join, the last posts, and an **I joined** button. It asks Telegram who is subscribed and remembers a yes for ten minutes, only in memory. If Telegram does not answer, people are let in.

The bio and the text above the Start button are in `src/bot/utils/profile.ts`, and are set each time the bot starts. The picture there, `assets/welcome.png`, can only be changed by hand: in @BotFather, `/mybots`, Edit Bot, Edit Description Picture.

Subscribers can:

- **Use the buttons:** `/start` puts six buttons under the text field: jobs, daily questions, resources, Eyob's work and CV, Contribute and More, which opens the rest. The admin has one more, for the admin panel. Labels of older keyboards still work, and bring the new one. Below the welcome, and with `/about`, are the channel and facts about Eyob. The facts are in `src/bot/utils/facts.ts`. The last posts come from the channel's public page, because bots cannot read a channel's history.
- **Resources:** curated books, videos, links and tools, and interview prep items (`?start=resources` or `/resources`). Anyone can suggest one with `/addresource` or **➕ Suggest a resource** (it goes to the admin for approval before appearing); the admin adds directly and removes with `/delresource <id>`.
- **Daily interview questions (`/daily`, `?start=daily`):** three questions a day, the same for everyone, open until midnight in Addis Ababa. Finishing a day builds a streak, right or wrong; one missed day a week is forgiven. `/leaderboard` ranks people by right answers, this week and in total, and anyone can hide their name there. People choose when they are reminded; whoever has not played for a week is left alone. The questions are in `src/bot/daily/questions.ts`, each with a link to the published list it is asked in. To add more, append them there: the bot takes them over when it starts. Approved community questions come after those. The admin is told when 15, 6 and 0 are left.
- **Jobs & CV Applications (`/jobs`, `?start=jobs`, `?start=apply-<id>`):** the admin posts openings with `/postjob` (`title | location | details | compensation | deadline`) and publishes to the channel with an **Apply Now** button (or keeps it in the bot only). Applicants must join the channel first, then upload a PDF/Word CV (up to 10 MB) and optional note. The admin receives the CV with **Approve**, **Reject**, **Approve + Note**, **Reject + Note**, and **Send Comment** buttons, and the bot notifies applicants automatically (approving one applicant automatically rejects and notifies all other pending applicants for that role). Manage with `/applicants [jobId]` and `/closejob <id>`.
- **Thanks for contributing:** whoever sends a job, resource or interview question is thanked by name right away, and again when it is approved. The admin's review card links to the sender. If a try fails (wrong format, or a key in the text), the admin gets the sender's name and the reason, never the content, at most once an hour for each person. The sender's id is stored with the submission, to tell them when it goes live.
- **Forms, one question at a time:** jobs and resources are asked for step by step, with buttons to skip, change or cancel. When someone pastes a link, the bot reads the page and fills in what it says (`src/bot/page-reader.service.ts`); it only opens public web addresses. One line with `|` between the parts still works.
- **When it was posted:** jobs and resources say "today", "1 day ago" up to "3 days ago", and then the date. In channel posts Telegram keeps the time right by itself.
- **Deadlines:** a job closes by itself after its deadline, and people who saved it are reminded two days before. A job without a clear deadline is never closed on a guess: whoever posted it is asked once a month if it is still open.
- **Applications:** `/applications` shows people where their CVs stand. When a job closes, whoever manages it is asked whether to tell the people still waiting; nothing is sent without that.
- **Job alerts:** on the first `/start`, and with `/alerts`, people choose every new job, only the fields that fit them, or none. The matching is in `src/bot/utils/job-match.ts`; a job it cannot place goes to everyone.
- **Community (`/community`):** a table of how many people are here and what was shared. Top contributors are named only if they agreed, and can change that with `/thanks`. At the start of a month the admin gets a thank-you post for the channel to approve; `/thanks` shows the one for this month.
- **Inline mode (`@techvibe_zbot <topic>`):** in any Telegram group or DM, anyone can search and share `@devwitheyob` articles, open jobs, curated resources, and project cards with links back to the channel and bot. Turn it on once in `@BotFather` with `/setinline`.
- **Admin stats (`/stats`):** admin-only dashboard showing channel growth, referral unlocks, library counts, anonymous feature usage and content gaps (0-article searches), top community contributors (for approved resources and interview questions), and live bot performance/health.

- **Look through the portfolio:** projects by group, each a card with a picture, links and arrows; jobs, skills, education, contact and the resume. `?start=projects`, `?start=experience` and `?start=resume` open them from a link. `src/bot/portfolio/content.ts` is an exact copy of `src/content.ts` in the Portfolio repo, so copy it again after a change there. A new project also needs `assets/projects/<slug>.jpg`, 1280 by 800. The resume comes from the website.
- **Search:** send a topic, like `Redis`, to get up to five matching articles from the journal, then the latest news article about it. The admin also gets a button that posts the news on the channel, tagged `#articles` and without a link preview.
- **Ask anonymously:** send `/ask` and a question. `https://t.me/<bot username>?start=ask` opens the question box directly, for a link on the channel.

### Posting by voice

The admin sends the bot a voice note, and Gemini writes a post from it, in the language that was spoken. The bot shows the finished post, with the footer and topic tags; it goes live only with **Post it**. **Change** takes a typed or spoken instruction, like "make it shorter". Starting with "article of the day" also saves it to the journal. A question can be answered by voice as well.

This needs `GOOGLE_AI_API_KEY`. The recording is sent to Google. How the posts should sound is described in `src/ai/writer-prompts.ts`.

### Join links

`/links TikTok` makes an invite link called TikTok; `/links` shows how many people joined through each link, this week and in total. Only the admin can use it, and only the date and link of a join are stored, never who joined. Telegram keeps joins for 24 hours, so the ones made while the bot is off for longer are not counted.

### Answering questions

The admin gets each question as a message, without the sender. Press **Answer** under it (or use Telegram's Reply), type an answer, and the bot shows the finished post, with the question quoted above the answer and the `#sma` tag. It goes live only with **Post it**. **Change** under the preview starts the answer over.

Who asked is not stored or logged. The bot keeps the sender's id in memory for an hour, only to limit each person to five questions an hour and to know that the message after `/ask` is the question. The questions themselves exist only in the admin's chat.

## Tags that control the bot

| Tag in the post    | Effect                                  |
| ------------------ | --------------------------------------- |
| `#ArticleOfTheDay` | Save the post to the journal            |
| `#save`            | Save it even without `#ArticleOfTheDay` |
| `#skip`            | Do not save it                          |
| `#gupdate`         | Suggest a grammar fix                   |
| `#notag`           | Do not add the footer                   |

All of these except `#ArticleOfTheDay` are removed from the published post. Lines made only of tags move to the footer; tags inside a sentence stay where they are.

## Setup

```bash
npm ci
cp .env.example .env    # then fill it in
npm run start:dev
```

The bot must be an admin of the channel with permission to post messages, edit messages and add subscribers. Send it `/start` once so it can message you.

## Database changes

The live database also holds tables that are not in `schema.prisma`, and `prisma db push` would delete them. Apply the files in `prisma/sql` instead, each one once:

```bash
npx prisma db execute --file prisma/sql/2026-12-27-join-links.sql
npx prisma db execute --file prisma/sql/2026-12-27-resources-and-questions.sql
npx prisma db execute --file prisma/sql/2026-12-27-pending-submissions.sql
npx prisma db execute --file prisma/sql/2026-12-27-bot-stats.sql
npx prisma db execute --file prisma/sql/2026-12-27-jobs-and-applications.sql
npx prisma db execute --file prisma/sql/2027-01-02-jobs-alerts-and-thanks.sql
npx prisma db execute --file prisma/sql/2027-01-02-daily-questions.sql
```

## Start with the computer (Linux)

```bash
./deploy/install-service.sh
```

This builds the bot and installs it as a systemd user service. Run it again after changing the code.

```bash
systemctl --user status techvibe-bot      # is it running?
journalctl --user -u techvibe-bot -f      # logs
systemctl --user restart techvibe-bot     # after changing .env
systemctl --user disable --now techvibe-bot
```

The service starts the bot again when it crashes. When Telegram has not answered for three minutes, the bot ends itself, so a frozen connection is restarted too.

Run only one copy at a time: Telegram refuses a second one. Telegram keeps unread posts for 24 hours, so posts made while the computer is off for longer than that are missed.

## Run in Docker (server)

```bash
cp .env.example .env && chmod 600 .env   # then fill it in
docker compose up -d --build
docker compose logs -f
```

No open ports or TLS certificates are needed (the bot uses long polling only), and `restart: unless-stopped` keeps it running across SSH logouts and reboots. Run only one copy at a time. The bot DMs the admin whenever it starts or restarts.

`.github/workflows/ci-cd.yml` runs type-checking, lint, unit tests, end-to-end tests, and a Docker build on pull requests to `bot`, and automatically deploys merges to `bot` using the `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, and `DEPLOY_KNOWN_HOSTS` GitHub Actions secrets.

## Checks

```bash
npm run lint
npm test
npm run test:e2e   # needs Docker; contacts nothing real
```
