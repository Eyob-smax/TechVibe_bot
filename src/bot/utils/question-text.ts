import {
  FormattedText,
  parsePost,
  TextEntity,
  withFooter,
} from './post-text.js';

/** The tag the channel already uses for answers to anonymous questions. */
export const QUESTION_TAG = '#sma';
export const MAX_QUESTION_LENGTH = 1000;

export const ASK_PROMPT =
  'What do you want to ask? Type your question.\n\nEyob gets the question without your name or username.';

const INBOX_HEADER = '📩 Anonymous question';
const ANSWER_HEADER = '✍️ Type your answer to';
const QUOTE_MARK = '❓ ';

const quoting = (
  header: string,
  question: string,
  end: string,
): FormattedText => {
  const start = `${header}\n\n`;
  return {
    text: `${start}${question}${end}`,
    entities: [
      { type: 'blockquote', offset: start.length, length: question.length },
    ],
  };
};

/** What the admin receives. Holds the question and nothing about who sent it. */
export const inboxMessage = (question: string): FormattedText =>
  quoting(
    INBOX_HEADER,
    question,
    '\n\nPress Answer, then type your answer or send a voice note. You will see the post before it goes live.',
  );

/** What the admin sees after pressing Answer. */
export const answerPrompt = (question: string): FormattedText =>
  quoting(ANSWER_HEADER, question, '');

/**
 * Reads the question back out of an inbox message, an answer prompt or a draft.
 *
 * Nothing is stored: the messages in the admin's chat are the only copy, so
 * questions survive a restart and can be answered at any time.
 */
export function questionIn(message: {
  text?: string;
  entities?: TextEntity[];
}): string | undefined {
  const { text = '', entities = [] } = message;
  const starts = [INBOX_HEADER, ANSWER_HEADER, QUOTE_MARK];
  if (!starts.some((start) => text.startsWith(start))) return;
  const quote = entities.find((e) => e.type === 'blockquote');
  if (!quote) return;
  const quoted = text.slice(quote.offset, quote.offset + quote.length);
  return quoted.startsWith(QUOTE_MARK)
    ? quoted.slice(QUOTE_MARK.length)
    : quoted;
}

/** The channel post for an answered question, or nothing for an empty answer. */
export function answerPost(
  question: string,
  answer: string,
  entities: TextEntity[] = [],
): FormattedText | undefined {
  const { body, footerTags } = parsePost(answer, entities);
  const text = body.text.trimEnd();
  if (!text) return;

  const quote = `${QUOTE_MARK}${question}`;
  const start = `${quote}\n\n`;
  return withFooter(
    {
      text: start + text,
      entities: [
        { type: 'blockquote', offset: 0, length: quote.length },
        ...body.entities.map((e) => ({
          ...e,
          offset: e.offset + start.length,
        })),
      ],
    },
    [QUESTION_TAG, ...footerTags],
  );
}
