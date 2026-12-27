export interface ChannelPost {
  link: string;
  date: Date;
  preview: string;
}

const MAX_PREVIEW = 160;

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

const decode = (html: string) =>
  html.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => {
    if (name) return NAMED[(name as string).toLowerCase()] ?? all;
    const code = dec
      ? parseInt(dec as string, 10)
      : parseInt(hex as string, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

/** The words of a post on one line, without the footer of tags and mentions. */
function previewOf(html: string): string {
  const lines = decode(
    html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''),
  )
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^(?:[@#][\p{L}\p{N}_]+\s*)+$/u.test(line));
  const text = lines.join(' ').replace(/\s+/g, ' ');
  const letters = [...text];
  if (letters.length <= MAX_PREVIEW) return text;
  const cut = letters.slice(0, MAX_PREVIEW).join('');
  return `${cut.replace(/\s+\S*$/, '')}…`;
}

/**
 * The newest posts with words in them, newest first, from the public page of a
 * channel (t.me/s/name). Bots cannot read a channel's history any other way.
 */
export function parseChannelPage(html: string, count: number): ChannelPost[] {
  const posts: ChannelPost[] = [];
  for (const block of html.split('tgme_widget_message_wrap').slice(1)) {
    if (block.includes('service_message')) continue;
    const id = /data-post="([\w/]+)"/.exec(block)?.[1];
    const date = /<time datetime="([^"]+)" class="time"/.exec(block)?.[1];
    // Not js-message_reply_text, which quotes another post.
    const text =
      /<div class="[^"]*\bjs-message_text\b[^>]*>([\s\S]*?)<\/div>/.exec(
        block,
      )?.[1] ??
      /tgme_widget_message_poll_question">([\s\S]*?)<\/div>/.exec(block)?.[1];
    const preview = text && previewOf(text);
    if (!id || !date || !preview) continue;
    posts.push({ link: `https://t.me/${id}`, date: new Date(date), preview });
  }
  return posts.slice(-count).reverse();
}
