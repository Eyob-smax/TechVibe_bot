import {
  applicationRecipientIds,
  formatApplicantDecision,
  formatApplicationCaption,
  formatChannelJobClosed,
  formatChannelJobPost,
  formatChannelJobPostWithLink,
  formatChannelJobTeaser,
  formatChannelOpenJobsTeaser,
  formatJobCard,
  formatPositionFilled,
  isExternalJob,
  jobKindOf,
  JOBS_PAGE_SIZE,
  jobShareUrl,
  jobsHomeScreen,
  jobsListScreen,
  parseJobInput,
  validateApplyUrl,
  validateCvDocument,
} from '../src/bot/utils/jobs-format.js';

const cbData = (btn: object) =>
  'callback_data' in btn
    ? (btn as { callback_data: string }).callback_data
    : undefined;

describe('jobs format and validation', () => {
  it('parses job input with 3, 4, or 5 parts', () => {
    expect(parseJobInput('Backend Intern | Remote | Build APIs')).toEqual({
      ok: true,
      data: {
        title: 'Backend Intern',
        location: 'Remote',
        details: 'Build APIs',
        compensation: undefined,
        deadline: undefined,
      },
    });
    expect(
      parseJobInput('Backend Intern | Remote | Build APIs | Paid | Jan 30'),
    ).toEqual({
      ok: true,
      data: {
        title: 'Backend Intern',
        location: 'Remote',
        details: 'Build APIs',
        compensation: 'Paid',
        deadline: 'Jan 30',
      },
    });
  });

  it('rejects invalid job input', () => {
    expect(parseJobInput('Only title | Remote').ok).toBe(false);
    expect(parseJobInput(' | Remote | Details').ok).toBe(false);
    expect(parseJobInput('Title |  | Details').ok).toBe(false);
    expect(parseJobInput('Title | Remote | ').ok).toBe(false);
  });

  it('validates optional external apply URLs', () => {
    expect(validateApplyUrl(undefined)).toEqual({ ok: true, url: undefined });
    expect(validateApplyUrl('   ')).toEqual({ ok: true, url: undefined });
    expect(validateApplyUrl('https://jobs.example.com/role')).toEqual({
      ok: true,
      url: 'https://jobs.example.com/role',
    });
    expect(validateApplyUrl('http://jobs.example.com/role')).toEqual({
      ok: true,
      url: 'http://jobs.example.com/role',
    });
    expect(validateApplyUrl('javascript:alert(1)').ok).toBe(false);
    expect(validateApplyUrl('ftp://example.com/apply').ok).toBe(false);
    expect(validateApplyUrl('not-a-url').ok).toBe(false);
    expect(validateApplyUrl(`https://example.com/${'a'.repeat(500)}`).ok).toBe(
      false,
    );
  });

  it('parses shorthand and full job input with external apply URL', () => {
    expect(
      parseJobInput(
        'Frontend Dev | Remote | React apps | https://jobs.example.com/fe',
      ),
    ).toEqual({
      ok: true,
      data: {
        title: 'Frontend Dev',
        location: 'Remote',
        details: 'React apps',
        compensation: undefined,
        deadline: undefined,
        applyUrl: 'https://jobs.example.com/fe',
      },
    });
    expect(
      parseJobInput(
        'Frontend Dev | Remote | React apps | Paid | https://jobs.example.com/fe',
      ),
    ).toEqual({
      ok: true,
      data: {
        title: 'Frontend Dev',
        location: 'Remote',
        details: 'React apps',
        compensation: 'Paid',
        deadline: undefined,
        applyUrl: 'https://jobs.example.com/fe',
      },
    });
    expect(
      parseJobInput(
        'Frontend Dev | Remote | React apps | Paid | Jan 30 | https://jobs.example.com/fe',
      ),
    ).toEqual({
      ok: true,
      data: {
        title: 'Frontend Dev',
        location: 'Remote',
        details: 'React apps',
        compensation: 'Paid',
        deadline: 'Jan 30',
        applyUrl: 'https://jobs.example.com/fe',
      },
    });
    expect(
      parseJobInput(
        'Frontend Dev | Remote | React apps | Paid | Jan 30 | javascript:alert(1)',
      ).ok,
    ).toBe(false);
  });

  it('validates CV documents (PDF/Word up to 10 MB)', () => {
    expect(
      validateCvDocument({
        file_id: 'doc1',
        file_name: 'resume.pdf',
        mime_type: 'application/pdf',
        file_size: 50_000,
      }),
    ).toEqual({ ok: true, fileId: 'doc1', fileName: 'resume.pdf' });

    expect(
      validateCvDocument({
        file_id: 'doc2',
        file_name: 'cv.docx',
        file_size: 50_000,
      }).ok,
    ).toBe(true);

    expect(
      validateCvDocument({
        file_id: 'img1',
        file_name: 'photo.png',
        mime_type: 'image/png',
        file_size: 10_000,
      }).ok,
    ).toBe(false);

    expect(
      validateCvDocument({
        file_id: 'big1',
        file_name: 'huge.pdf',
        mime_type: 'application/pdf',
        file_size: 11 * 1024 * 1024,
      }).ok,
    ).toBe(false);
  });

  it('formats channel job post with escaping and footer', () => {
    const html = formatChannelJobPost(
      {
        id: 1,
        title: 'Backend <Dev>',
        location: 'Addis / Remote',
        compensation: '$1000',
        details: 'Node & Postgres',
        deadline: 'Jan 30',
        status: 'open',
      },
      'techvibe_zbot',
    );
    expect(html).toContain('Hiring: Backend &lt;Dev&gt;');
    expect(html).toContain('Node &amp; Postgres');
    expect(html).toContain('Join my TechVibe community bot: @techvibe_zbot');
    expect(html).toContain('#TechVibe #jobs');
  });

  it('formats channel job teaser post with escaping and bot CTA', () => {
    const html = formatChannelJobTeaser(
      {
        id: 2,
        title: 'Cloud & <SRE>',
        location: 'Remote',
        compensation: 'Paid',
        details: 'Kubernetes',
        deadline: null,
        status: 'open',
      },
      'techvibe_zbot',
    );
    expect(html).toContain('New Job on the Bot — Go Check It Out!');
    expect(html).toContain('Cloud &amp; &lt;SRE&gt;');
    expect(html).toContain('Join my TechVibe community bot: @techvibe_zbot');
    expect(html).toContain('#TechVibe #jobs');
  });

  it('formats closed channel job post with escaping and closed notice', () => {
    const html = formatChannelJobClosed(
      {
        id: 3,
        title: 'Backend <Dev>',
        location: 'Remote',
        compensation: 'Paid',
        details: 'Node & Postgres',
        deadline: 'Jan 30',
        status: 'closed',
      },
      'techvibe_zbot',
    );
    expect(html).toContain('🔒 <b>[CLOSED] Backend &lt;Dev&gt;</b>');
    expect(html).toContain('This position has been filled');
    expect(html).toContain('Node &amp; Postgres');
    expect(html).toContain('Join my TechVibe community bot: @techvibe_zbot');
    expect(html).toContain('#TechVibe #jobs #closed');
  });

  it('formats and clamps application captions safely', () => {
    const html = formatApplicationCaption(
      {
        id: 2,
        jobId: 1,
        applicantName: 'Abebe <K>',
        applicantUsername: 'abebe_dev',
        cvFileName: 'abebe_cv.pdf',
        note: 'N'.repeat(1500),
        status: 'pending',
        adminComment: null,
      },
      'Backend Intern',
    );
    expect(html.length).toBeLessThanOrEqual(1000);
    expect(html).toContain('Abebe &lt;K&gt; (@abebe_dev)');
    expect(html.endsWith('…')).toBe(true);
  });

  it('formats applicant decision DMs', () => {
    expect(
      formatApplicantDecision('Backend Intern', 'approved', 'Call Monday 3pm'),
    ).toContain('Call Monday 3pm');
    expect(formatApplicantDecision('Backend Intern', 'rejected')).toContain(
      'not selected this time',
    );
    expect(
      formatApplicantDecision('Backend Intern', 'comment', 'Send GitHub link'),
    ).toContain('Update on your application');
    expect(
      formatApplicantDecision('Backend Intern', 'approved', 'Welcome!'),
    ).toContain('Note from Eyob:');
    expect(
      formatApplicantDecision(
        'Backend Intern',
        'approved',
        'Let us chat',
        'the job poster',
      ),
    ).toContain('Note from the job poster:');
    const filled = formatPositionFilled('Backend <Intern>');
    expect(filled).toContain('Backend &lt;Intern&gt;');
    expect(filled).toContain('position has now been filled');
    expect(filled).toContain('@devwitheyob');
  });

  it('deduplicates application recipients and includes distinct poster', () => {
    expect(applicationRecipientIds(42, null)).toEqual([42]);
    expect(applicationRecipientIds(42, undefined)).toEqual([42]);
    expect(applicationRecipientIds(42, 42n)).toEqual([42]);
    expect(applicationRecipientIds(42, 5n)).toEqual([42, 5]);
    expect(applicationRecipientIds(42, 5)).toEqual([42, 5]);
    expect(applicationRecipientIds(42, 0n)).toEqual([42]);
    expect(applicationRecipientIds(42, -1n)).toEqual([42]);
  });

  it('renders poster management line on job card without admin label', () => {
    const html = formatJobCard(
      {
        id: 7,
        title: 'Frontend Dev',
        location: 'Remote',
        details: 'React & TS',
        status: 'open',
      },
      { isAdmin: false, isPoster: true, applicantCount: 3 },
    );
    expect(html).toContain('Your job: Job #7 · 3 applicants (/applicants 7)');
    expect(html).not.toContain('Admin: Job #7');
  });

  it('notes external application link on job card when applyUrl is set', () => {
    const html = formatJobCard(
      {
        id: 8,
        title: 'Rust Engineer',
        location: 'Remote',
        details: 'Systems APIs',
        applyUrl: 'https://jobs.example.com/rust',
        status: 'open',
      },
      { isAdmin: false },
    );
    expect(html).toContain('External application:');
    expect(html).toContain("apply on the employer's site");
  });

  it('classifies hiring vs external jobs and supports slot-4 URL with pay/deadline', () => {
    expect(jobKindOf({ applyUrl: null })).toBe('hiring');
    expect(isExternalJob({ applyUrl: undefined })).toBe(false);
    expect(jobKindOf({ applyUrl: 'https://example.com/apply' })).toBe(
      'external',
    );
    expect(isExternalJob({ applyUrl: 'https://example.com/apply' })).toBe(true);

    expect(
      parseJobInput(
        'Frontend Dev | Remote | React apps | https://jobs.example.com/fe | Paid | Jan 30',
      ),
    ).toEqual({
      ok: true,
      data: {
        title: 'Frontend Dev',
        location: 'Remote',
        details: 'React apps',
        compensation: 'Paid',
        deadline: 'Jan 30',
        applyUrl: 'https://jobs.example.com/fe',
      },
    });
  });

  it('formats distinct copy for external vs hiring channel posts, teasers, and cards', () => {
    const extJob = {
      id: 9,
      title: 'Platform Engineer',
      location: 'Remote',
      compensation: '$3k',
      details: 'Kubernetes & Go',
      applyUrl: 'https://careers.example.com/platform',
      status: 'open',
    };
    const chPost = formatChannelJobPost(extJob, 'techvibe_zbot');
    expect(chPost).toContain('🔗 <b>Job Opportunity: Platform Engineer</b>');
    expect(chPost).toContain('External application');

    const chTeaser = formatChannelJobTeaser(extJob, 'techvibe_zbot');
    expect(chTeaser).toContain('New Job Link on the Bot');
    expect(chTeaser).not.toContain('apply with your CV');

    const adminCard = formatJobCard(extJob, { isAdmin: true });
    expect(adminCard).toContain(
      'Shared job link — application handled externally',
    );
    expect(adminCard).toContain('Admin: Job #9 · External link (/closejob 9)');
    expect(adminCard).not.toContain('/applicants');

    const posterCard = formatJobCard(extJob, {
      isAdmin: false,
      isPoster: true,
    });
    expect(posterCard).toContain(
      'Your shared job: Job #9 · External link (/closejob 9)',
    );
    expect(posterCard).not.toContain('/applicants');

    const share = jobShareUrl(extJob, 'techvibe_zbot');
    expect(share).toContain('https://t.me/share/url?url=');
    expect(decodeURIComponent(share)).toContain(
      'https://t.me/techvibe_zbot?start=apply-9',
    );
  });

  it('renders separated jobs home screen and paginated list screens', () => {
    const home = jobsHomeScreen({ hiring: 2, external: 3 }, false);
    expect(home.text).toContain('Hiring Here (CV in Bot)');
    expect(home.text).toContain('Shared Job Links (External)');
    const flat = home.buttons.flat();
    expect(flat.some((b) => cbData(b) === 'job:list:hiring:0')).toBe(true);
    expect(flat.some((b) => cbData(b) === 'job:list:external:0')).toBe(true);
    expect(flat.some((b) => cbData(b) === 'job:submit:hiring')).toBe(true);
    expect(flat.some((b) => cbData(b) === 'job:submit:external')).toBe(true);

    const many = Array.from({ length: JOBS_PAGE_SIZE + 2 }, (_, i) => ({
      id: i + 1,
      title: `Role ${i + 1}`,
      location: 'Remote',
      details: 'Details',
      applyUrl: 'https://example.com/apply',
      status: 'open',
    }));
    const list0 = jobsListScreen('external', many, 0, false);
    expect(list0.text).toContain('Shared Job Links (External)');
    const listBtns = list0.buttons.flat();
    expect(listBtns.some((b) => cbData(b) === 'job:list:external:1')).toBe(
      true,
    );
    expect(listBtns.some((b) => cbData(b) === 'job:submit:external')).toBe(
      true,
    );
    expect(listBtns.some((b) => cbData(b) === 'job:home')).toBe(true);

    const empty = jobsListScreen('hiring', [], 0, true);
    expect(empty.text).toContain('No direct-hiring roles open');

    const adminHome = jobsHomeScreen({ hiring: 1, external: 1 }, true);
    expect(
      adminHome.buttons.flat().some((b) => cbData(b) === 'job:tease_hub'),
    ).toBe(true);
    expect(home.buttons.flat().some((b) => cbData(b) === 'job:tease_hub')).toBe(
      false,
    );
  });

  it('formats full channel job post with external link and open jobs teaser with bot attribution', () => {
    const ext = {
      id: 11,
      title: 'Data Engineer',
      location: 'Remote',
      compensation: '$2.5k',
      details: 'Python & Airflow',
      deadline: 'Feb 20',
      applyUrl: 'https://jobs.example.com/data?ref=tv',
      status: 'open',
    };
    const fullLink = formatChannelJobPostWithLink(ext, 'techvibe_zbot');
    expect(fullLink).toContain(
      '<a href="https://jobs.example.com/data?ref=tv">https://jobs.example.com/data?ref=tv</a>',
    );
    expect(fullLink).toContain('Shared from @techvibe_zbot');
    expect(fullLink).toContain(
      'Join my TechVibe community bot: @techvibe_zbot',
    );

    const hire = {
      id: 12,
      title: 'Node Dev',
      location: 'Addis',
      details: 'NestJS',
      status: 'open',
    };
    const hub = formatChannelOpenJobsTeaser([hire, ext], 'techvibe_zbot');
    expect(hub).toContain('2 Open Jobs on the Bot');
    expect(hub).toContain('1 Hiring (CV in bot)');
    expect(hub).toContain('1 Shared Job Links (External)');
    expect(hub).toContain('Node Dev');
    expect(hub).toContain('Data Engineer');
    expect(hub).toContain('From @techvibe_zbot');
  });
});
