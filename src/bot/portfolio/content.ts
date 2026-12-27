/*
 * Everything the site says about Eyob, as plain data.
 *
 * The backend answers chat questions from an identical copy of this file, so it
 * must not import anything. After editing, run `npm run sync:content`.
 */

/** Where a project came from, which is how the site groups them. */
export type Group = "teams" | "community" | "products" | "tools" | "practice";

export interface Project {
  slug: string;
  title: string;
  summary: string;
  details: string[];
  group: Group;
  tags: string[];
  /** Paths under src/assets/projects, without the extension. */
  images: string[];
  /** For work without a screen to show: the path a request takes through it. */
  flow?: string[];
  source?: string;
  visit?: string;
  visitLabel?: string;
  /** Shown in place of links when the work cannot be shared. */
  privateNote?: string;
}

export interface Job {
  org: string;
  role: string;
  period: string;
  place: string;
  summary: string;
  result?: { figure: string; label: string };
}

export const profile = {
  name: "Eyob Simachew",
  role: "Full-stack engineer, backend focused",
  location: "Addis Ababa, Ethiopia",
  intro:
    "I build stuff for the Web, from Addis Ababa, with teams in London and Texas. Before that I fixed electronics and wired houses.",
  email: "eyobsmax@gmail.com",
  phone: "+251 98 026 3141",
  languages: ["Amharic (native)", "English (fluent)"],
  links: [
    { label: "GitHub", href: "https://github.com/Eyob-smax" },
    { label: "LinkedIn", href: "https://www.linkedin.com/in/eyob-simachew" },
    { label: "Telegram", href: "https://t.me/alnova19" },
    { label: "X", href: "https://x.com/eyoba_smax" },
    { label: "Instagram", href: "https://www.instagram.com/eyoba_smax" },
  ],
  channel: "https://t.me/devwitheyob",
  liveApps: { count: "16+", text: "live applications in production for companies and clients" },
};

export interface Chapter {
  id:
    | "maya"
    | "trade"
    | "bot"
    | "voice"
    | "graduates"
    | "voices"
    | "queue"
    | "career"
    | "crawler"
    | "viewing"
    | "passing-on";
  title: string;
  text: string[];
  /** Slug of the project this chapter led to. */
  project?: string;
}

/** The story on the home page, in order. Each id has a matching scene. */
export const story: Chapter[] = [
  {
    id: "maya",
    title: "Before I wrote code, I fixed electronics",
    text: [
      "In high school I started a small business called Maya Electronics. I repaired electronics, wired homes for electricity and installed satellite dishes.",
      "It is still running today, and a close friend manages it.",
    ],
  },
  {
    id: "trade",
    title: "Before I left for university, I taught others the trade",
    text: [
      "People made these skills look hard to learn, as if you had to know someone to get in. So I trained five or six people myself.",
      "They earned their own income and helped their families. Some went on to start their own services.",
    ],
  },
  {
    id: "bot",
    title: "I hired someone to build a bot, then learned to build it myself",
    text: [
      "In my first year I wanted to make a study platform for students, with a Telegram bot. I could not code, and a bot looked like magic. The person I hired was busy, and the work was not good.",
      "So I learned. I coded for up to ten hours at a time and read the whole NestJS documentation. The bot turned out to be much easier than I had thought.",
    ],
  },
  {
    id: "voice",
    title: "A friend sent me a voice message in the middle of class",
    text: [
      "I could not listen to it. My friend asked why I didn't just build a bot that turns voice messages into text.",
      "I sat down after class and started building it.",
    ],
    project: "voice-to-text-bot",
  },
  {
    id: "graduates",
    title: "7,000 graduates, and some might not have a CV",
    text: [
      "Dashen Breweries needed a platform to recruit graduates from different universities. I worked on the platform, including check-in by QR code.",
      "A fresh graduate may never have written a CV. So I extended an open-source CV builder and connected it to the platform. Anyone without a CV could make one there and apply with it.",
    ],
  },
  {
    id: "voices",
    title: "Collecting voices so AI can learn Ethiopian languages",
    text: [
      "An AI model needs thousands of voices before it can follow a language. ELDCP is the platform Addis Ababa University uses to collect them in Amharic, Afaan Oromo and Somali.",
      "Contributors open a personal link, read a sentence aloud and send it. I wrote most of the backend that takes in each recording, sends it for review and prepares the payment. It has received more than 10,000.",
    ],
    project: "eldcp",
  },
  {
    id: "queue",
    title: "A typo gave my project its name",
    text: [
      "Patients can lose hours waiting at a hospital. For a developer challenge I built AfriQueue. You join a clinic's queue from your phone, watch your place move, and leave home when your turn is close.",
      "While making the designs I typed ArifQueue by mistake, and kept reading it as AfriQueue. Someone I was pitching it to had to tell me. I liked the new name, so I kept it.",
    ],
    project: "arifqueue",
  },
  {
    id: "career",
    title: "A remote career that starts with one form",
    text: [
      "RemConnect trains people in Ethiopia for remote support jobs, certifies them and places them with companies abroad.",
      "I build its frontend, connected to more than 200 API endpoints. On the backend I set up Stripe payments and worked on the monitoring that shows whether someone is on shift and online. I also wrote most of the API for Rem Assist, where companies hire remote teams.",
    ],
    project: "remconnect",
  },
  {
    id: "crawler",
    title: "Google asked for directions and got our login page",
    text: [
      "RemConnect scored low on search, and the robots.txt file looked fine. The cause was our own login guard. It sent search engines to the sign-in page when they asked for that file.",
      "I fixed that, along with the page titles and descriptions, and the SEO score went from 83 to 100. Then I made the first screen load only what it needs, and mobile speed went from 61 to 96.",
    ],
  },
  {
    id: "viewing",
    title: "Twenty people want the same viewing",
    text: [
      "At Propily I built a viewing scheduler for London estate agencies. If two people are promised the same time, one of them travels for nothing.",
      "So the database decides, not the screen. I tested it with 20 bookings at the same moment: one goes through, and 19 are told the time is taken.",
    ],
    project: "propily-viewing-scheduler",
  },
  {
    id: "passing-on",
    title: "I still teach what I learn",
    text: [
      "I share what I learn on my Telegram channel, DevWithEyob. I mentored Node.js students at Google Developer Groups AAU, and I build free software with volunteers for the 6 Kilo Gibi Gubae student fellowship.",
      "It is what I did before I left home: show people that the work is something they can learn.",
    ],
    project: "gbi-gubae-portal",
  },
];

export const jobs: Job[] = [
  {
    org: "Propily",
    role: "Full-stack developer",
    period: "Oct 2026 – now",
    place: "Remote, London",
    summary:
      "A property viewing scheduler where agencies never see each other's data and no slot is ever booked twice, with a calendar that stays live on every open screen.",
    result: { figure: "20 at once", label: "end as 1 booking and 19 clean conflicts" },
  },
  {
    org: "Rem Assistance",
    role: "Full-stack engineer",
    period: "Jun 2026 – now",
    place: "Remote, Texas",
    summary:
      "I own the frontend of RemConnect, which trains Ethiopian professionals and connects them with US companies, and integrated more than 200 API endpoints. On the backend I set up Stripe payments and worked on the computer monitoring APIs.",
    result: { figure: "61 to 96", label: "mobile PageSpeed score, with SEO at 100" },
  },
  {
    org: "Addis Ababa University",
    role: "Backend engineer, contract",
    period: "Sep 2025 – Feb 2026",
    place: "Addis Ababa",
    summary:
      "The NestJS and Bun backend of a national voice data platform in Amharic, Afaan Oromo and Somali, with automatic and human review of every recording.",
    result: { figure: "10K+", label: "audio submissions collected" },
  },
  {
    org: "Certa Technologies",
    role: "Backend and AI automation engineer",
    period: "Jan 2024 – May 2026",
    place: "Addis Ababa",
    summary:
      "Backend, AI and automation work for 8+ clients in education, healthcare and marketing. I led a live AI service from PHP to Bun and mentored 5+ junior developers.",
    result: { figure: "40% faster", label: "AI service after the move to Bun" },
  },
  {
    org: "Eaglepoint AI",
    role: "Full-stack engineer, team lead",
    period: "Jun 2024 – Feb 2025",
    place: "Remote, New York",
    summary:
      "Infrastructure for collecting and reviewing AI training data, plus reference solutions and test suites used to train ByteDance's Seed model. I led a team of four.",
    result: { figure: "20+", label: "experts using the review system" },
  },
  {
    org: "Dashen Breweries",
    role: "Full-stack engineer, contract",
    period: "May – Aug 2023",
    place: "Addis Ababa",
    summary:
      "A recruitment platform covering courses, candidate screening and hiring, delivered in full within a four-month contract.",
    result: { figure: "7,000+", label: "graduates trained, certified and hired" },
  },
  {
    org: "Brana Technologies",
    role: "Backend engineer",
    period: "Apr 2021 – Jun 2022",
    place: "Addis Ababa",
    summary: "The REST API behind a tourist guiding platform for Ethiopia.",
  },
];

export const alongside = [
  {
    title: "Freelance automation",
    text: "Booking and reminders for 5 dental clinics, and a video pipeline that saves one client about 10 hours a week. Rated 5.0 on Upwork.",
  },
  {
    title: "Teaching and community",
    text: "I run the DevWithEyob channel on Telegram, mentored Node.js students at Google Developer Groups AAU, and lead the volunteers building free apps for GBI Gubae.",
  },
];

/** Grouped by how deep the experience goes, from the skill profile. */
export const skills = [
  {
    area: "Backend and APIs",
    items: [
      "TypeScript", "Node.js", "NestJS", "REST API design", "Bun", "Hono", "Express", "Fastify", "WebSockets",
      "OAuth and RBAC", "GraphQL", "tRPC", "Python", "FastAPI", "Go", "Java",
    ],
  },
  {
    area: "Data and queues",
    items: ["Prisma", "PostgreSQL", "Redis", "Drizzle", "MongoDB", "Supabase", "BullMQ"],
  },
  {
    area: "Frontend",
    items: ["React", "Next.js", "TanStack", "Tailwind CSS"],
  },
  {
    area: "AI, bots and automation",
    items: ["Telegram bots and Mini Apps", "LLM integration", "RAG", "MCP and AI agents", "n8n"],
  },
  {
    area: "Servers and testing",
    items: ["Docker", "Linux", "Nginx", "GitHub Actions", "AWS", "Vitest"],
  },
];

/** The skills above that Eyob knows in depth. */
export const strongest = ["TypeScript", "Node.js", "NestJS", "REST API design", "Prisma", "Telegram bots and Mini Apps"];

export const education = [
  "BSc in Information Systems, Addis Ababa University",
  "Software Design and Engineering, Frontend Masters",
  "Mentor certificate, Google Developer Groups",
];

export const projects: Project[] = [
  {
    slug: "remconnect",
    title: "RemConnect",
    summary:
      "Trains people in Ethiopia for remote support jobs, certifies them and places them with companies abroad.",
    details: [
      "Applicants confirm their email, then fill in a seven-step form with a photo and an introduction video. After that they get a portal with courses, assessments and certificates.",
      "Staff have their own console for applications, courses, clients and placements. A client can open a private shortlist from a link, and anyone can check that a certificate is real.",
      "While people work, the platform follows their shift: clock-in, connection checks, speed tests and uptime, with a browser extension that reports in. I worked on the APIs and screens for this monitoring.",
      "I own the frontend and integrated more than 200 API endpoints, and set up Stripe on the backend. I also raised the mobile PageSpeed score from 61 to 96 and SEO from 83 to 100.",
    ],
    group: "teams",
    tags: ["Next.js 16", "React 19", "TypeScript", "Stripe", "Vitest", "Playwright"],
    images: ["remconnect/home", "remconnect/apply"],
    visit: "https://remconnect.io/",
    privateNote: "The code belongs to the company and is private.",
  },
  {
    slug: "propily-viewing-scheduler",
    title: "Propily viewing scheduler",
    summary:
      "Property viewings for several agencies at once. The database itself refuses double bookings and keeps every agency's data apart.",
    details: [
      "Letting agencies share one system, but must never see each other's diaries. Row-level security in PostgreSQL enforces that for every query, so a bug in the app cannot leak another agency's data.",
      "Double bookings are blocked by the database too, for both the property and the agent. When 20 people go for the same slot, one gets it and 19 get a clear answer straight away.",
      "The calendar supports drag and drop, stays in sync across open windows, and handles the days when UK clocks change. The public repository runs with one command and made-up demo data.",
    ],
    group: "teams",
    tags: ["Next.js 15", "TypeScript", "PostgreSQL 16", "Row-level security", "Server-Sent Events", "MapLibre", "Docker"],
    images: ["propily/calendar", "propily/suggestions", "propily/properties"],
    source: "https://github.com/Eyob-smax/propily-viewing-scheduler",
  },
  {
    slug: "eldcp",
    title: "ELDCP, Ethiopian language data",
    summary:
      "The platform a university uses to collect and check voice recordings in Ethiopian languages, for training AI models.",
    details: [
      "Contributors receive a personal link with prompts and record themselves reading them. Each recording is checked automatically for clarity, then reviewed by people.",
      "If two reviewers disagree, the recording goes to a third to decide. Approved work turns into invoices for contributors and reviewers, and into clean datasets for export.",
      "I worked on the backend in a team of five: more than 65 endpoints and four roles, running in Docker behind Nginx.",
    ],
    group: "teams",
    tags: ["NestJS", "Bun", "Prisma", "PostgreSQL", "JWT", "Docker", "Nginx", "GitHub Actions"],
    images: ["ELDCP/submissions", "ELDCP/dashboard", "ELDCP/home"],
    privateNote: "The code and deployment are private under an NDA.",
  },
  {
    slug: "arifqueue",
    title: "ArifQueue",
    summary:
      "Clinic queues you can join from home, with live waiting times and a map of clinics nearby.",
    details: [
      "Patients find a clinic on the map, join the queue for the service they need, and watch their place move. They are told when their turn is close.",
      "Clinic staff run the queue from a live board: calling patients, pausing, and marking no-shows. They also see waiting times and busy hours.",
      "Administrators approve staff, manage clinics across several countries, and can trace every administrative action.",
    ],
    group: "products",
    tags: ["Next.js", "Drizzle", "Better Auth", "Socket.IO", "Maps", "AI"],
    images: ["arifQueue/landing", "arifQueue/map", "arifQueue/queue", "arifQueue/admin", "arifQueue/ai"],
    source: "https://github.com/Eyob-smax/AfriQueue",
    visit: "https://afri-queue-ts2g.vercel.app/",
  },
  {
    slug: "techvibe-bot",
    title: "TechVibe Bot",
    summary:
      "Looks after my Telegram channel: tags posts, saves articles to the journal on this site, and suggests grammar fixes.",
    details: [
      "When I publish a post, the bot adds the channel's footer and tags without disturbing links, code or formatting. Articles are saved with their topics, and the journal on this site shows them.",
      "On request it sends a post to Google Gemini and messages me the corrected version with a button. Nothing changes on the channel until I press it.",
      "An end-to-end test runs the real bot against a simulated Telegram server and a temporary database.",
    ],
    group: "tools",
    tags: ["NestJS", "TypeScript", "Telegraf", "Prisma", "PostgreSQL", "Google Gemini"],
    images: ["techvibe-bot/channel"],
    source: "https://github.com/Eyob-smax/TechVibe_bot",
    visit: "https://t.me/devwitheyob",
    visitLabel: "Open the channel",
  },
  {
    slug: "hasab-sdk",
    title: "Hasab AI SDK",
    summary:
      "A typed client for Hasab AI, whose speech and text models understand Ethiopian languages such as Amharic.",
    details: [
      "Hasab AI handles Amharic unusually well, but its API meant writing the same request code again and again. This package covers chat, transcription, translation and text to speech.",
      "It supports streaming replies, file uploads and typed errors, and is published on npm.",
    ],
    group: "tools",
    tags: ["TypeScript", "Node.js", "Streaming", "npm package"],
    images: ["hasab-sdk/main", "hasab-sdk/code", "hasab-sdk/downloads"],
    source: "https://github.com/Eyob-smax/hasab_sdk",
    visit: "https://www.npmjs.com/package/hasab-sdk",
    visitLabel: "View on npm",
  },
  {
    slug: "cod-stat",
    title: "Cod Stat",
    summary:
      "A command-line tool that shows what a codebase is made of: lines, density, function sizes and the largest files.",
    details: [
      "It reads more than 15 languages, skips what you tell it to, and prints a coloured table or JSON for use in CI.",
      "Published on npm.",
    ],
    group: "tools",
    tags: ["Node.js", "TypeScript", "Commander.js", "npm package"],
    images: ["cod-stat/code", "cod-stat/main", "cod-stat/condstat-downlods"],
    source: "https://github.com/Eyob-smax/cod-stat",
    visit: "https://www.npmjs.com/package/cod-stat",
    visitLabel: "View on npm",
  },
  {
    slug: "gbi-gubae-portal",
    title: "Gbi Gubae portal",
    summary:
      "Student registration and administration for the 6 Kilo Gibi Gubae fellowship at Addis Ababa University.",
    details: [
      "Students register online, and administrators manage the records from a dashboard with role-based access.",
      "I lead its development as a volunteer.",
    ],
    group: "community",
    tags: ["React", "TypeScript", "Express", "Prisma", "PostgreSQL", "Supabase"],
    images: ["gbigubaeProject/adminPage", "gbigubaeProject/map", "gbigubaeProject/responsibility"],
    source: "https://github.com/Eyob-smax/6kilogbigubae",
    visit: "https://6kilogbigubae.vercel.app/",
  },
  {
    slug: "develevate",
    title: "DevElevate",
    summary:
      "Practice questions, notes, tasks and a focus timer for developers, in one installable app.",
    details: [
      "Google Gemini writes programming questions with explanations and test cases. Notes, tasks and a Pomodoro timer sit beside them.",
      "It installs on a phone and its core features work offline.",
    ],
    group: "products",
    tags: ["TypeScript", "Node.js", "Express", "MongoDB", "Google Gemini", "PWA"],
    images: ["DevElevate/homePage", "DevElevate/AiSection", "DevElevate/Timer"],
    source: "https://github.com/Eyob-smax/DevElevate",
  },
  {
    slug: "spacecast",
    title: "SpaceCast",
    summary: "A podcast player for searching and listening to more than four million shows, also offline.",
    details: [
      "Search comes from the Podcast Index, through a small Express server that keeps the keys private.",
      "Written without a framework, and installable on a phone or computer.",
    ],
    group: "practice",
    tags: ["JavaScript", "Node.js", "Express", "PWA"],
    images: ["podcastPlayer/desktopHomePage", "podcastPlayer/searchResults", "podcastPlayer/listenPage"],
    source: "https://github.com/Eyob-smax/SpaceCast-podcastApp",
    visit: "https://spacecast-podcastapp.onrender.com/",
  },
  {
    slug: "expense-tracker",
    title: "Expense Tracker",
    summary: "Personal spending by category, with budgets and charts.",
    details: [
      "Record what you spend, sort it into categories, and see where the money goes on an analytics page.",
    ],
    group: "practice",
    tags: ["React", "TypeScript", "Supabase", "Redux", "Tailwind CSS"],
    images: ["expenseTracker/analytics", "expenseTracker/overviewPage", "expenseTracker/EditExpense", "expenseTracker/login"],
    source: "https://github.com/Eyob-smax/Expense-Tracker",
    visit: "https://expense-tracker-one-taupe.vercel.app/",
  },
  {
    slug: "voice-to-text-bot",
    title: "Voice to text bot",
    summary:
      "Turns Telegram voice messages into text. I built it after a friend sent me one in the middle of a lecture.",
    details: [
      "Forward a voice message and the bot replies with the words, transcribed by AssemblyAI. The audio is not stored.",
    ],
    group: "tools",
    tags: ["Node.js", "Telegraf", "AssemblyAI"],
    images: ["VoiceToText/transcribed1", "VoiceToText/startPage", "VoiceToText/transcribed2"],
    source: "https://github.com/Eyob-smax/Voice_To_Text-Bot",
    visit: "https://t.me/voice_T_text_bot/",
    visitLabel: "Open in Telegram",
  },
  {
    slug: "media-downloader-bot",
    title: "Media downloader bot",
    summary: "Saves videos or just their audio from a link, one at a time or in bulk.",
    details: [
      "Downloads run in parallel behind a queue, so a long list does not block everybody else.",
    ],
    group: "tools",
    tags: ["Node.js", "Telegraf", "yt-dlp"],
    images: ["youtubeVideoDowloader/downloader2", "youtubeVideoDowloader/downloader1", "youtubeVideoDowloader/downloader3"],
    source: "https://github.com/Eyob-smax/Media-Downloader-bot",
    visit: "https://t.me/yt_video_dowloader_bot/",
    visitLabel: "Open in Telegram",
  },
  {
    slug: "simple-shop",
    title: "Simple shop",
    summary: "An early storefront in plain HTML, CSS and JavaScript, with collections, product pages and a cart.",
    details: ["Built without a framework, to learn the fundamentals properly."],
    group: "practice",
    tags: ["HTML", "CSS", "JavaScript"],
    images: ["SimpleEcommerce/collectionsPage", "SimpleEcommerce/mainPage", "SimpleEcommerce/subscribe"],
    source: "https://github.com/Eyob-smax/United-parcel-service/tree/main/project",
    visit: "https://project-ards.vercel.app/",
  },
  {
    slug: "rem-assist",
    title: "Rem Assist",
    summary: "Where companies hire managed remote teams: a public site, with a CRM behind it.",
    details: [
      "The public site explains the service and takes bookings. Behind it, staff follow leads, deals, proposals, agreements and invoices.",
      "I wrote most of the API and work on the website with a teammate. Deployments back up the database first and roll back on their own if something fails.",
    ],
    group: "teams",
    tags: ["NestJS", "Drizzle", "PostgreSQL", "Next.js", "Docker"],
    images: ["remassist/home", "remassist/how"],
    visit: "https://remassistance.com/",
    privateNote: "The code belongs to the company and is private.",
  },
  {
    slug: "eskista",
    title: "Eskista Marketplace",
    summary: "Cameras, lights and creative talent for hire across Ethiopia, on the web and inside Telegram.",
    details: [
      "Vendors list equipment, customers request it, and the Eskista team follows each booking through delivery, inspection and return.",
      "I wrote most of the API: pricing, deposits and refunds, agreements, combined invoices and payouts to talent. It started from 26 tables worked out from the designs, screen by screen.",
    ],
    group: "teams",
    tags: ["NestJS", "Prisma", "PostgreSQL", "Redis", "BullMQ", "Telegram Mini App", "Next.js"],
    images: ["eskista/home"],
    visit: "https://eskista-marketplace-frontend.vercel.app/",
    privateNote: "The code belongs to the company and is private.",
  },
  {
    slug: "merchos",
    title: "MerchOS",
    summary: "Tells a cashier within seconds whether a mobile payment really reached the shop's account.",
    details: [
      "In Ethiopia a customer often pays by phone and shows the screen as proof. MerchOS reads the reference from a QR code, a photo or typed text, then checks it against the bank's own official receipt.",
      "It answers verified, failed, already used or needs a closer look. When anything is uncertain, it never shows green.",
      "My own product, still in development, in Amharic and English.",
    ],
    group: "products",
    tags: ["NestJS", "Next.js", "PostgreSQL", "Redis", "OCR", "Offline first"],
    images: ["merchos/screens"],
    privateNote: "In development. The code is private.",
  },
  {
    slug: "dashen-events",
    title: "Dashen event platform",
    summary: "Plans a festival from checklist to final numbers, with feedback collected by QR code.",
    details: [
      "A demo built for a brewery's marketing team. It covers event setup, checklists that flag blocked work, messages from the field, and reports on reach, sentiment and cost.",
      "Visitors answer a short form from a QR code. Names and phone numbers are stored encrypted, apart from the answers. The numbers in these pictures are sample data.",
    ],
    group: "teams",
    tags: ["Next.js 16", "Drizzle", "PostgreSQL", "Auth.js", "Recharts", "Docker"],
    images: ["dashen/analytics", "dashen/dashboard"],
    privateNote: "The code is private.",
  },
  {
    slug: "spotlight-ai",
    title: "Spotlight AI tutor",
    summary: "Answers students' questions from their own course module, and shows where each answer came from.",
    details: [
      "The learning platform runs on Laravel. This separate service reads a course module, splits it into passages and stores them so they can be searched by meaning.",
      "A question only searches the module the student is in. Modules that have not changed are never processed twice.",
    ],
    group: "teams",
    tags: ["NestJS", "Drizzle", "pgvector", "BullMQ", "Google Gemini", "Docker"],
    images: [],
    flow: ["Course module", "Queue", "Passages by meaning", "Student question", "Answer with sources"],
    privateNote: "The code is private.",
  },
  {
    slug: "certa-crm",
    title: "Certa booking CRM",
    summary: "Appointments, customers and reminders for service businesses, each kept apart in one system.",
    details: [
      "A request comes in through a business's own form, lands on its calendar and is confirmed by message. It syncs both ways with Google Calendar and Sheets.",
      "PostgreSQL itself keeps each business's data separate, so a mistake in the app cannot mix them. Built with a teammate.",
    ],
    group: "teams",
    tags: ["NestJS", "Next.js", "PostgreSQL", "Row-level security", "BullMQ", "Google Calendar"],
    images: [],
    flow: ["Booking form", "API checks the business", "Free slot", "Google Calendar", "Confirmation"],
    privateNote: "The code is private.",
  },
  {
    slug: "parcel-tracking",
    title: "Parcel tracking",
    summary:
      "Parcel management built for a client: create shipments, update their status and follow them on a map.",
    details: [
      "Staff create parcels and move them through each step of delivery. Customers follow progress on a map.",
      "Senders, couriers and administrators each see only what their role needs.",
    ],
    group: "teams",
    tags: ["React", "TypeScript", "Supabase", "Redux", "Tailwind CSS"],
    images: ["parcelTracking/homePage", "parcelTracking/map", "parcelTracking/tracker"],
    source: "https://github.com/Eyob-smax/United-parcel-service",
    visit: "https://united-parcel-service.vercel.app/",
  },
  {
    slug: "medan",
    title: "MEDAN",
    summary: "A prototype that matches people privately with licensed Ethiopian therapists, in their own language.",
    details: [
      "A few plain questions lead to a short list of therapists, each with the reason they fit. Booking, messages and session rooms follow, in Amharic and English.",
      "Matching looks at needs, language, price and free times, never at popularity. Help in a crisis can be reached from every page. The therapists shown are examples.",
    ],
    group: "products",
    tags: ["Next.js", "PostgreSQL", "Tailwind CSS", "Amharic and English"],
    images: ["medan/home", "medan/profile"],
    visit: "https://medan-lac.vercel.app/",
  },
  {
    slug: "digital-menu",
    title: "Allen Coffee menu",
    summary: "A digital menu for a small café. It opens without internet, and can take orders from the table.",
    details: [
      "The owner chooses between showing the menu and taking orders. Orders appear on a live staff screen and move from new to served.",
      "After one visit online, the menu keeps working with no connection.",
      "The pictures and the demo show sample dishes from a made-up restaurant.",
    ],
    group: "teams",
    tags: ["Next.js", "Drizzle", "PostgreSQL", "Better Auth", "Offline first"],
    images: ["digital-menu/phones"],
    source: "https://github.com/Eyob-smax/digital-menu",
    visit: "https://digital-menu-eight-phi.vercel.app/",
    visitLabel: "Open the demo",
  },
  {
    slug: "business-manager",
    title: "Business Manager",
    summary: "Records every sale in a family restaurant, even offline, and shows the owners what they earned.",
    details: [
      "Staff record sales on their phones, and the numbers reach the database when the connection returns.",
      "Owners see revenue, cost and profit by day, week, month and year, with a daily summary on Telegram.",
    ],
    group: "products",
    tags: ["Next.js 15", "Drizzle", "PostgreSQL", "PWA", "Telegram"],
    images: [],
    flow: ["Sale on a phone", "Saved offline", "Syncs when online", "Profit report", "Telegram summary"],
    source: "https://github.com/Eyob-smax/business-management",
  },
  {
    slug: "one-minute",
    title: "One-Minute",
    summary: "Turns a running web app into a narrated demo video, with captions, from one command.",
    details: [
      "It opens the app in a browser, follows a script, and records it with a moving cursor and a camera that zooms. It makes a wide video and a tall one for phones.",
      "Everything runs on your own computer, with no account. Coding assistants can use it too.",
    ],
    group: "tools",
    tags: ["TypeScript", "Playwright", "FFmpeg", "MCP", "Text to speech"],
    images: ["one-minute/wide", "one-minute/tall"],
    privateNote: "The code is private.",
  },
  {
    slug: "spotter-route",
    title: "Spotter Route",
    summary: "Compares three truck routes against the weather at the time the truck will get there.",
    details: [
      "It checks the forecast at points along each route, rates the risk for the load's weight, and recommends the safest one.",
      "Built as a technical assessment, with about 280 tests.",
    ],
    group: "practice",
    tags: ["Django", "Python", "Redis", "TomTom", "TypeScript"],
    images: ["spotter/map"],
    source: "https://github.com/Eyob-smax/spotter-backend",
    visit: "https://spotter-ai-navy.vercel.app/",
  },
  {
    slug: "ehr-search",
    title: "Health record search",
    summary: "Cleans messy hospital exports and lets a clinician search them by meaning.",
    details: [
      "Records from different systems are cleaned, matched to the right patient and converted to the FHIR standard, with a log of every change.",
      "Built as a technical assessment, with 132 tests. All the patients are made up.",
    ],
    group: "practice",
    tags: ["Python", "FastAPI", "FHIR", "Claude", "Semantic search"],
    images: ["ehr/search", "ehr/patient"],
    source: "https://github.com/Eyob-smax/ehr-media-intelligence",
  },
];
