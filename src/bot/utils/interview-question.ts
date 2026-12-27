import { createHash } from 'node:crypto';

export const FREE_PREVIEW_COUNT = 3;
export const REQUIRED_INVITES = 2;

const MAX_QUESTION_LENGTH = 300;
const MAX_OPTION_LENGTH = 100;
const MAX_EXPLANATION_LENGTH = 200;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 10;

export interface InterviewQuestionInput {
  question: string;
  options: string[];
  correctOptionId: number;
  explanation?: string;
}

export function validateQuestion(
  input: InterviewQuestionInput,
): { ok: true; data: InterviewQuestionInput } | { ok: false; error: string } {
  const question = input.question.trim();
  if (!question) {
    return { ok: false, error: 'Question cannot be empty.' };
  }
  if (question.length > MAX_QUESTION_LENGTH) {
    return {
      ok: false,
      error: `Question is too long (${question.length}/${MAX_QUESTION_LENGTH} chars).`,
    };
  }

  const options = input.options.map((opt) => opt.trim());
  if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) {
    return {
      ok: false,
      error: `Provide between ${MIN_OPTIONS} and ${MAX_OPTIONS} options.`,
    };
  }
  for (const [index, option] of options.entries()) {
    if (!option) {
      return { ok: false, error: `Option ${index + 1} cannot be empty.` };
    }
    if (option.length > MAX_OPTION_LENGTH) {
      return {
        ok: false,
        error: `Option ${index + 1} is too long (${option.length}/${MAX_OPTION_LENGTH} chars).`,
      };
    }
  }

  if (
    !Number.isInteger(input.correctOptionId) ||
    input.correctOptionId < 0 ||
    input.correctOptionId >= options.length
  ) {
    return {
      ok: false,
      error: 'Pick one valid correct option.',
    };
  }

  const explanation = input.explanation?.trim() || undefined;
  if (explanation && explanation.length > MAX_EXPLANATION_LENGTH) {
    return {
      ok: false,
      error: `Explanation is too long (${explanation.length}/${MAX_EXPLANATION_LENGTH} chars).`,
    };
  }

  return {
    ok: true,
    data: {
      question,
      options,
      correctOptionId: input.correctOptionId,
      ...(explanation ? { explanation } : {}),
    },
  };
}

/**
 * Parses:
 *   Question text
 *   - Option A
 *   - Option B *
 *   > Optional explanation
 */
export function parseQuestionInput(
  raw: string,
): { ok: true; data: InterviewQuestionInput } | { ok: false; error: string } {
  const lines = raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 3) {
    return {
      ok: false,
      error:
        'Use:\nQuestion text\n- Option A\n- Option B *\n> Optional explanation',
    };
  }

  const question = lines[0];
  const options: string[] = [];
  const correctIndices: number[] = [];
  const explanationParts: string[] = [];

  for (const line of lines.slice(1)) {
    if (line.startsWith('>')) {
      explanationParts.push(line.replace(/^>\s*/, ''));
      continue;
    }
    const match = /^(?:[-*]|\d+[.)])\s+(.+)$/.exec(line);
    if (!match) {
      return {
        ok: false,
        error: `Expected an option line starting with "- ", got: "${line}"`,
      };
    }
    let text = match[1].trim();
    if (/\*$/.test(text)) {
      text = text.replace(/\s*\*$/, '').trim();
      correctIndices.push(options.length);
    }
    options.push(text);
  }

  if (correctIndices.length !== 1) {
    return {
      ok: false,
      error:
        correctIndices.length === 0
          ? 'Mark the right option with * at the end.'
          : 'Mark only one option with * at the end.',
    };
  }

  return validateQuestion({
    question,
    options,
    correctOptionId: correctIndices[0],
    explanation: explanationParts.join(' '),
  });
}

export function hashInvitedUser(userId: number): string {
  return createHash('sha256').update(String(userId)).digest('hex');
}
