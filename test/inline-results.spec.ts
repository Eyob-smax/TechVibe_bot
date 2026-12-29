import {
  articleInlineResult,
  jobInlineResult,
  matchJobs,
  matchProjects,
  matchResources,
  projectInlineResult,
  resourceInlineResult,
} from '../src/bot/utils/inline-results.js';

describe('inline results helpers', () => {
  it('builds an article inline result with channel & bot CTA buttons', () => {
    const result = articleInlineResult(
      {
        post: 'Article of the day\n\nRedis & Caching <101>\n\nFast in-memory store.',
        post_link: 'https://t.me/devwitheyob/42',
        date: new Date('2026-12-01'),
        tags: ['#Redis'],
      },
      'techvibe_zbot',
    );
    expect(result.type).toBe('article');
    expect(Buffer.byteLength(result.id, 'utf8')).toBeLessThanOrEqual(64);
    expect(result.title).toContain('Redis & Caching <101>');
    const text = (result.input_message_content as { message_text: string })
      .message_text;
    expect(text).toContain('Redis &amp; Caching &lt;101&gt;');
    expect(text).toContain('@devwitheyob');
    expect(result.reply_markup?.inline_keyboard[0][0]).toMatchObject({
      text: '📖 Read on @devwitheyob',
      url: 'https://t.me/devwitheyob/42',
    });
    expect(result.reply_markup?.inline_keyboard[1][0]).toMatchObject({
      text: '🤖 Open bot',
      url: 'https://t.me/techvibe_zbot',
    });
  });

  it('hashes very long article keys so result id stays <= 64 bytes', () => {
    const result = articleInlineResult(
      {
        post: 'Title\n\nBody',
        post_link: `https://t.me/devwitheyob/${'9'.repeat(120)}`,
        date: new Date('2026-12-01'),
        tags: [],
      },
      'techvibe_zbot',
    );
    expect(Buffer.byteLength(result.id, 'utf8')).toBeLessThanOrEqual(64);
  });

  it('builds resource, job, and project inline results', () => {
    const res = resourceInlineResult(
      {
        id: 1,
        category: 'books',
        title: 'DDIA',
        url: 'https://dataintensive.net',
        note: 'Best backend book',
      },
      'techvibe_zbot',
    );
    expect(res.id).toBe('res:1');
    expect(res.reply_markup?.inline_keyboard[0][0]).toMatchObject({
      text: '🔗 Open resource',
      url: 'https://dataintensive.net',
    });
    expect(res.reply_markup?.inline_keyboard[1][0]).toMatchObject({
      text: '📚 More resources',
      url: 'https://t.me/techvibe_zbot?start=resources',
    });

    const job = jobInlineResult(
      {
        id: 7,
        title: 'Backend Intern',
        location: 'Remote',
        compensation: 'Paid',
        details: 'NestJS & Postgres',
        status: 'open',
      },
      'techvibe_zbot',
    );
    expect(job.id).toBe('job:7');
    expect(job.reply_markup?.inline_keyboard[0][0]).toMatchObject({
      text: '📄 Apply Now',
      url: 'https://t.me/techvibe_zbot?start=apply-7',
    });

    const extJob = jobInlineResult(
      {
        id: 8,
        title: 'External Role',
        location: 'Remote',
        details: 'Apply off-bot',
        applyUrl: 'https://jobs.example.com/ext',
        status: 'open',
      },
      'techvibe_zbot',
    );
    expect(extJob.title).toBe('🔗 Job Link: External Role');

    const [rem] = matchProjects('RemConnect', 3);
    expect(rem).toBeDefined();
    const proj = projectInlineResult(rem, 'techvibe_zbot');
    expect(proj.id).toBe(`proj:${rem.slug}`);
    expect(proj.title).toContain(rem.title);
  });

  it('matches projects, resources, and jobs by keyword and empty query', () => {
    expect(matchProjects('', 2)).toHaveLength(2);
    expect(matchProjects('projects', 3)).toHaveLength(3);
    expect(matchProjects('zzzznomatch', 3)).toEqual([]);

    const resources = [
      {
        id: 1,
        category: 'books',
        title: 'DDIA',
        url: null,
        note: 'Data systems',
      },
      {
        id: 2,
        category: 'videos',
        title: 'Event Loop',
        url: null,
        note: 'Node',
      },
    ];
    expect(matchResources(resources, '', 2)).toHaveLength(2);
    expect(matchResources(resources, 'ddia', 2).map((r) => r.id)).toEqual([1]);
    expect(matchResources(resources, 'videos', 2).map((r) => r.id)).toEqual([
      2,
    ]);

    const jobs = [
      {
        id: 1,
        title: 'Backend Intern',
        location: 'Remote',
        details: 'NestJS',
        status: 'open',
      },
      {
        id: 2,
        title: 'Frontend Dev',
        location: 'Addis',
        details: 'React',
        applyUrl: 'https://jobs.example.com/fe',
        status: 'open',
      },
    ];
    expect(matchJobs(jobs, 'jobs', 2)).toHaveLength(2);
    expect(matchJobs(jobs, 'nestjs', 2).map((j) => j.id)).toEqual([1]);
    expect(matchJobs(jobs, 'external', 2).map((j) => j.id)).toEqual([2]);
    expect(matchJobs(jobs, 'cv', 2).map((j) => j.id)).toEqual([1]);
    expect(matchJobs(jobs, 'hiring', 2)).toHaveLength(2);
  });
});
