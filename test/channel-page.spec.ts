import { parseChannelPage } from '../src/bot/utils/channel-page.js';
import { FACTS } from '../src/bot/utils/facts.js';

const block = (id: number, inner: string) =>
  `<div class="tgme_widget_message_wrap js-widget_message_wrap"><div data-post="devwitheyob/${id}">${inner}<a><time datetime="2026-12-2${id}T07:00:00+00:00" class="time">07:00</time></a></div></div>`;
const words = (html: string) =>
  `<div class="tgme_widget_message_text js-message_text" dir="auto">${html}</div>`;

describe('parseChannelPage', () => {
  it('returns the newest posts first, without their footer', () => {
    const page =
      block(1, words('One')) +
      block(2, words('Two')) +
      block(
        3,
        words(
          'Tom &amp; <b>Jerry</b>&#39;s<br/>day<br/><br/><a href="x">@devwitheyob</a><br/>#TechVibe #ቴክ',
        ),
      );
    expect(parseChannelPage(page, 2)).toEqual([
      {
        link: 'https://t.me/devwitheyob/3',
        date: new Date('2026-12-23T07:00:00Z'),
        preview: "Tom & Jerry's day",
      },
      expect.objectContaining({ preview: 'Two' }),
    ]);
  });

  it('skips photos without words and service messages', () => {
    const page =
      block(1, words('Kept')) +
      block(2, '<a class="photo"></a>') +
      block(3, words('#TechVibe')) +
      block(4, `<i class="service_message"></i>${words('pinned a photo')}`);
    expect(parseChannelPage(page, 5).map((p) => p.preview)).toEqual(['Kept']);
  });

  it('reads the post, not the one it replies to, and polls', () => {
    const reply =
      '<div class="tgme_widget_message_text js-message_reply_text">Old</div>';
    const poll = '<div class="tgme_widget_message_poll_question">Go?</div>';
    const page = block(1, reply + words('New')) + block(2, poll);
    expect(parseChannelPage(page, 5).map((p) => p.preview)).toEqual([
      'Go?',
      'New',
    ]);
  });

  it('shortens a long post at a word, and survives an empty page', () => {
    const [post] = parseChannelPage(block(1, words('word '.repeat(80))), 5);
    expect(post.preview).toMatch(/ word…$/);
    expect(post.preview.length).toBeLessThanOrEqual(161);
    expect(parseChannelPage('<html></html>', 5)).toEqual([]);
  });
});

it('every kind of fact has several, each only once', () => {
  for (const facts of Object.values(FACTS)) {
    expect(facts.length).toBeGreaterThan(4);
    expect(new Set(facts.map((f) => f.text)).size).toBe(facts.length);
  }
});
