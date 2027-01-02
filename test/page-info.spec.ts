import { allowedUrl, isPublicAddress } from '../src/bot/page-reader.service.js';
import { parsePage } from '../src/bot/utils/page-info.js';

describe('reading a page', () => {
  it('reads the job a page describes', () => {
    const data = {
      '@graph': [
        {
          '@type': 'JobPosting',
          title: 'Backend Engineer',
          hiringOrganization: { name: 'Acme' },
          jobLocationType: 'TELECOMMUTE',
          description: '<p>Build &amp; run</p><ul><li>Node</li></ul>',
          validThrough: '2027-02-09T00:00:00Z',
          datePosted: '2027-01-01',
          baseSalary: {
            currency: 'USD',
            value: { minValue: 50000, maxValue: 60000, unitText: 'YEAR' },
          },
        },
      ],
    };
    const { job } = parsePage(
      `<script type="application/ld+json">{broken</script><script type="application/ld+json">${JSON.stringify(data)}</script>`,
    );
    expect(job).toMatchObject({
      title: 'Backend Engineer — Acme',
      place: 'Remote',
      pay: 'USD 50,000–60,000 per year',
      deadline: '9 Feb 2027',
    });
    expect(job?.details).toMatch(/^Build & run\s+• Node$/);
  });

  it('uses the title of other pages, but not of a page that says no', () => {
    expect(
      parsePage(
        '<title>x</title><meta property="og:title" content="MDN &amp; you"><meta name="description" content="Docs">',
      ),
    ).toEqual({ title: 'MDN & you', description: 'Docs' });
    expect(parsePage('<title>Just a moment...</title>')).toEqual({});
  });
});

describe('links the bot may open', () => {
  it.each([
    'http://localhost/',
    'http://127.0.0.1/',
    'http://2130706433/',
    'http://169.254.169.254/latest/meta-data',
    'http://10.0.0.5/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'https://example.com:5432/',
    'https://user:pass@example.com/',
    'file:///etc/passwd',
    'ftp://example.com/',
  ])('refuses %s', (link) => {
    expect(allowedUrl(link)).toBeUndefined();
  });

  it('opens ordinary pages', () => {
    expect(allowedUrl('https://example.com/jobs?id=1')?.hostname).toBe(
      'example.com',
    );
    expect(allowedUrl('/next', 'https://example.com/a')?.href).toBe(
      'https://example.com/next',
    );
  });

  it('knows which addresses are public', () => {
    expect(isPublicAddress('8.8.8.8')).toBe(true);
    expect(isPublicAddress('2606:4700::1111')).toBe(true);
    for (const one of ['192.168.1.1', '172.17.0.2', '100.64.0.1', 'fe80::1']) {
      expect(isPublicAddress(one)).toBe(false);
    }
  });
});
