import {
  hashInvitedUser,
  parseQuestionInput,
} from '../src/bot/utils/interview-question.js';

describe('interview questions', () => {
  it('parses a valid question with explanation', () => {
    expect(
      parseQuestionInput(
        [
          'Which HTTP method is NOT idempotent?',
          '- GET',
          '- PUT',
          '- POST *',
          '- DELETE',
          '> POST creates a new resource or side effect.',
        ].join('\n'),
      ),
    ).toEqual({
      ok: true,
      data: {
        question: 'Which HTTP method is NOT idempotent?',
        options: ['GET', 'PUT', 'POST', 'DELETE'],
        correctOptionId: 2,
        explanation: 'POST creates a new resource or side effect.',
      },
    });
  });

  it('rejects missing or multiple correct markers', () => {
    expect(parseQuestionInput('Q?\n- A\n- B').ok).toBe(false);
    expect(parseQuestionInput('Q?\n- A *\n- B *').ok).toBe(false);
  });

  it('rejects too few options or invalid limits', () => {
    expect(parseQuestionInput('Q?\n- A *').ok).toBe(false);
    expect(parseQuestionInput(`${'q'.repeat(301)}\n- A *\n- B`).ok).toBe(false);
    expect(parseQuestionInput(`Q?\n- ${'a'.repeat(101)} *\n- B`).ok).toBe(
      false,
    );
    expect(parseQuestionInput(`Q?\n- A *\n- B\n> ${'e'.repeat(201)}`).ok).toBe(
      false,
    );
  });

  it('hashes invited user ids deterministically without storing raw id', () => {
    const first = hashInvitedUser(123456);
    const second = hashInvitedUser(123456);
    expect(first).toBe(second);
    expect(first).toHaveLength(64);
    expect(first).not.toContain('123456');
    expect(hashInvitedUser(999)).not.toBe(first);
  });
});
