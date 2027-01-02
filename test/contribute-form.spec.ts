import {
  checkAnswer,
  fillFromPage,
  type FormState,
  nextField,
  reviewScreen,
  toJob,
} from '../src/bot/utils/contribute-form.js';

const now = new Date('2027-01-02T09:00:00Z');
const link = 'https://example.com/job';

describe('contribute form', () => {
  it('asks only what the page did not say', () => {
    const state = fillFromPage(
      { form: 'external', data: { link } },
      {
        job: {
          title: 'Backend Engineer — Acme',
          details: 'Build APIs',
          deadline: '9 Feb 2027',
          postedAt: new Date('2027-01-01T09:00:00Z'),
        },
      },
      now,
    );
    expect(nextField(state)).toBe('place');
    const done = { ...state, data: { ...state.data, place: 'Remote' } };
    expect(nextField(done)).toBeUndefined();
    expect(reviewScreen(done, false, now).text).toContain('1 day ago');
    expect(toJob(done)).toMatchObject({
      ok: true,
      data: { location: 'Remote', deadline: '9 Feb 2027', applyUrl: link },
    });
  });

  it('asks everything when the page cannot be read', () => {
    const state: FormState = { form: 'external', data: { link } };
    expect(nextField(fillFromPage(state, undefined, now))).toBe('title');
  });

  it('keeps what the person typed', () => {
    const state: FormState = {
      form: 'resource',
      data: { link, title: 'Mine' },
    };
    expect(fillFromPage(state, { title: 'Theirs' }, now).data.title).toBe(
      'Mine',
    );
  });

  it('explains answers it cannot use', () => {
    const check = (field: 'link' | 'deadline' | 'title', text: string) =>
      checkAnswer('external', field, text, now);
    expect(check('link', 'my job')).toMatchObject({ ok: false });
    expect(check('link', 'www.example.com')).toEqual({
      ok: true,
      value: 'https://www.example.com',
    });
    expect(check('deadline', 'next week')).toMatchObject({ ok: false });
    expect(check('deadline', '1 Jan 2027')).toMatchObject({
      error: 'That day has already passed.',
    });
    expect(check('deadline', 'Feb 9')).toEqual({
      ok: true,
      value: '9 Feb 2027',
    });
    expect(check('title', 'x'.repeat(121))).toMatchObject({ ok: false });
  });
});
