import { jobFits } from '../src/bot/utils/job-match.js';

const job = (title: string, location = 'Remote', details = '') => ({
  title,
  location,
  details,
});

describe('jobs that fit', () => {
  it('matches the chosen fields', () => {
    expect(jobFits(job('Senior React Developer'), ['frontend'])).toBe(true);
    expect(jobFits(job('Senior React Developer'), ['backend'])).toBe(false);
    expect(jobFits(job('Full Stack Engineer'), ['backend'])).toBe(true);
    expect(jobFits(job('React Native Developer'), ['frontend'])).toBe(false);
    expect(jobFits(job('React Native Developer'), ['mobile'])).toBe(true);
  });

  it('can be limited to remote or junior jobs', () => {
    const office = job('Backend Intern', 'Addis Ababa');
    expect(jobFits(office, ['backend', 'junior'])).toBe(true);
    expect(jobFits(office, ['backend', 'remote'])).toBe(false);
    expect(jobFits(job('Backend Lead'), ['junior'])).toBe(false);
  });

  it('sends a job it cannot place to everyone, rather than hide it', () => {
    expect(jobFits(job('Software Engineer'), ['design'])).toBe(true);
  });
});
