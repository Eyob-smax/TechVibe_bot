/*
 * Runs the built bot against a fake Telegram, a fake Gemini and a throwaway
 * Postgres container. Nothing real is contacted. Needs Docker.
 *
 *   npm run test:e2e
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

const ADMIN = 42;
const CHANNEL = { id: -1001, type: 'channel', username: 'devWithEyob' };
const DB_CONTAINER = `techvibe-e2e-${process.pid}`;
const docker = (...args) => execFileSync('docker', args).toString().trim();

const calls = [];
const queue = [];
let updateId = 1;
let polls = 0;
let pollError = null;
let pollHangs = false;
/** What the fake news service finds. Without this, it is down. */
let news = null;
let editsFail = false;
/** Chat the fake Telegram refuses to deliver to, once or for a while. */
let unreachable = null;
/** What the fake Gemini answers; by default its first text, with a typo fixed. */
let geminiReply = null;
let fileFails = false;
let pageFails = false;
/** People the fake Telegram says are not in the channel. */
const outsiders = new Set();
let memberFails = false;
let documentFails = false;
/** What the fake Gemini was sent. */
const asked = [];

const body = async (req) => {
  let raw = '';
  for await (const part of req) raw += part;
  if (/^multipart/.test(req.headers['content-type'])) {
    // An upload: keep the fields, and note that a file came along.
    const fields = { uploaded: raw.includes('filename=') };
    for (const [, name, value] of raw.matchAll(
      /name="(\w+)"\r\n\r\n([^]*?)\r\n--/g,
    )) {
      fields[name] = /^[{[]/.test(value) ? JSON.parse(value) : value;
    }
    return fields;
  }
  return raw ? JSON.parse(raw) : {};
};

const server = createServer(async (req, res) => {
  const data = await body(req);
  const reply = (json, status = 200) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(json));
  };
  if (req.url.startsWith('/news')) {
    return news ? reply({ articles: news }) : reply({}, 500);
  }
  if (req.url === '/channel-page') {
    res.writeHead(pageFails ? 500 : 200);
    return res.end(
      [1, 2, 3, 4, 5, 6]
        .map(
          (n) =>
            `<div class="tgme_widget_message_wrap" data-post="devwitheyob/${n}"><div class="tgme_widget_message_text js-message_text">News ${n} &lt;3<br/>#TechVibe</div><time datetime="2026-12-0${n}T07:00:00+00:00" class="time"></time></div>`,
        )
        .join(''),
    );
  }
  if (req.url.startsWith('/file/')) {
    res.writeHead(fileFails ? 404 : 200);
    return res.end('sound');
  }
  if (req.url.includes(':generateContent')) {
    if (geminiReply === 'BAD_KEY') {
      const message = 'API key not valid. Please pass a valid API key.';
      return reply({ error: { code: 400, message, status: 'INVALID' } }, 400);
    }
    if (geminiReply === 'QUOTA') {
      const message = 'You exceeded your current quota.';
      return reply(
        { error: { code: 429, message, status: 'RESOURCE_EXHAUSTED' } },
        429,
      );
    }
    const { parts } = data.contents[0];
    asked.push({ parts, system: data.systemInstruction.parts[0].text });
    const text = geminiReply ?? parts[0].text.replace('teh', 'the');
    return reply({
      candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }],
    });
  }
  const method = req.url.split('/').pop();
  const ok = (result) => reply({ ok: true, result });
  const fail = (code, description) =>
    reply({ ok: false, error_code: code, description }, code);
  if (method === 'getMe') {
    if (req.url.includes('/botbad')) return fail(401, 'Unauthorized');
    return ok({ id: 7, is_bot: true, first_name: 'T', username: 'tv_bot' });
  }
  if (method === 'getUpdates') {
    polls += 1;
    if (pollHangs) return; // Never answered.
    if (pollError) return fail(pollError, 'Conflict');
    if (!queue.length) await sleep(50);
    return ok(queue.splice(0));
  }
  if (method === 'getChatMember') {
    if (memberFails) return fail(500, 'Internal');
    const status = outsiders.has(data.user_id) ? 'left' : 'member';
    return ok({ status, user: { id: data.user_id } });
  }
  if (method === 'getChatMembersCount') return ok(1222);
  if (method === 'getFile') {
    return ok({ file_id: data.file_id, file_path: 'voice/1.oga' });
  }
  if (!['deleteWebhook', 'sendChatAction'].includes(method))
    calls.push({ method, ...data });
  if (editsFail && method.startsWith('editMessage')) {
    return fail(400, "Bad Request: <b> can't be edited & so on");
  }
  if (
    (method === 'sendMessage' || method === 'sendDocument') &&
    data.chat_id === unreachable
  ) {
    return fail(403, 'Forbidden: bot was blocked by the user');
  }
  if (method === 'sendDocument' && documentFails) {
    return fail(400, 'Bad Request: failed to get HTTP URL content');
  }
  if (method === 'editMessageMedia') {
    const photo = [{ file_id: 'small' }, { file_id: 'kept' }];
    return ok({ message_id: 70, date: 1782000000, chat: CHANNEL, photo });
  }
  if (method === 'createChatInviteLink') {
    if (!data.name) return fail(400, 'Bad Request: no name');
    return ok({ invite_link: `https://t.me/+${data.name}`, name: data.name });
  }
  return ok(
    method.startsWith('answer')
      ? true
      : { message_id: 999, date: 1782000000, chat: CHANNEL, text: data.text },
  );
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const fake = `http://127.0.0.1:${server.address().port}`;

const post = (message_id, extra) =>
  queue.push({
    update_id: updateId++,
    channel_post: { message_id, date: 1782000000, chat: CHANNEL, ...extra },
  });
const edited = (message_id, text) =>
  queue.push({
    update_id: updateId++,
    edited_channel_post: { message_id, date: 1782000000, chat: CHANNEL, text },
  });
const callback = (from, data, message) =>
  queue.push({
    update_id: updateId++,
    callback_query: {
      id: '1',
      from: { id: from, first_name: 'Abebe', username: 'abebe_dev' },
      chat_instance: '1',
      data,
      message,
    },
  });
const message = (text, { from = 5, ...extra } = {}) =>
  queue.push({
    update_id: updateId++,
    message: {
      message_id: 1,
      date: 1782000000,
      chat: { id: from, type: 'private' },
      from: { id: from, first_name: 'Abebe', username: 'abebe_dev' },
      text,
      ...(text?.startsWith('/') && {
        entities: [
          {
            type: 'bot_command',
            offset: 0,
            length: text.split(/\s/)[0].length,
          },
        ],
      }),
      ...extra,
    },
  });
const member = (from, to, url, chat = CHANNEL, userId = 5) =>
  queue.push({
    update_id: updateId++,
    chat_member: {
      chat,
      from: { id: userId, first_name: 'Abebe' },
      date: Math.floor(Date.now() / 1000),
      old_chat_member: { status: from, user: { id: userId } },
      new_chat_member: { status: to, user: { id: userId } },
      ...(url && { invite_link: { invite_link: url } }),
    },
  });
const inlineQuery = (query, { from = 5 } = {}) =>
  queue.push({
    update_id: updateId++,
    inline_query: {
      id: `iq-${updateId}`,
      from: { id: from, is_bot: false, first_name: 'Abebe' },
      query,
      offset: '',
    },
  });
const speak = (extra) =>
  message(undefined, {
    from: ADMIN,
    voice: { file_id: 'v', file_size: 5, mime_type: 'audio/ogg' },
    ...extra,
  });
/** A message the bot sent earlier, as Telegram shows it in a reply or button. */
const sent = ({ chat_id, text, entities }, message_id = 70) => ({
  message_id,
  date: 1782000000,
  chat: { id: chat_id, type: 'private' },
  from: { id: 7, is_bot: true },
  text,
  entities,
});

/**
 * Lets the queued updates run, then returns the Telegram calls they caused.
 *
 * The bot asks for more updates only once it has handled the last ones, so the
 * next request means it is done, however slow the computer is.
 */
async function settle() {
  const finished = async () => {
    while (queue.length) await sleep(10);
    const delivered = polls;
    while (polls === delivered) await sleep(10);
  };
  await within(finished(), 'handling updates');
  return calls.splice(0);
}

let output = '';
function startBot(env) {
  output = '';
  // The news library has no setting for its address.
  const redirect = `const real = fetch;
    globalThis.fetch = (url, init) =>
      real(String(url).replace(/^https:\\/\\/gnews\\.io/, '${fake}/news'), init);`;
  const preload = `data:text/javascript,${encodeURIComponent(redirect)}`;
  const bot = spawn(
    process.execPath,
    ['--import', preload, 'dist/src/main.js'],
    {
      env: { PATH: process.env.PATH, ...env },
    },
  );
  bot.stdout.on('data', (d) => (output += d));
  bot.stderr.on('data', (d) => (output += d));
  bot.exited = new Promise((r) =>
    bot.on('exit', (code, sig) => r(code ?? sig)),
  );
  return bot;
}
const within = (promise, what) =>
  Promise.race([
    promise,
    sleep(60000, null, { ref: false }).then(() => {
      throw new Error(`Timed out: ${what}\n${output}`);
    }),
  ]);

let bot;
try {
  docker(
    'run',
    '-d',
    '--rm',
    '--name',
    DB_CONTAINER,
    '-e',
    'POSTGRES_PASSWORD=x',
    '-p',
    '127.0.0.1::5432',
    'postgres:17-alpine',
  );
  const port = docker('port', DB_CONTAINER, '5432').split(':').pop();
  const DATABASE_URL = `postgresql://postgres:x@127.0.0.1:${port}/postgres`;
  const sql = (q) =>
    docker('exec', DB_CONTAINER, 'psql', '-U', 'postgres', '-Atc', q);
  for (let i = 0; ; i++) {
    try {
      // Over TCP: during initdb the server only listens on its socket.
      docker('exec', DB_CONTAINER, 'pg_isready', '-h', '127.0.0.1');
      break;
    } catch (error) {
      if (i > 60) throw error;
      await sleep(500);
    }
  }
  execFileSync('npx', ['prisma', 'db', 'push'], {
    env: { ...process.env, DATABASE_URL },
  });

  const env = {
    BOT_TOKEN: 'good',
    BOT_ADMIN_ID: String(ADMIN),
    CHANNEL_ID: '@devwitheyob',
    DATABASE_URL,
    TELEGRAM_API_ROOT: fake,
    CHANNEL_PAGE_URL: `${fake}/channel-page`,
    GOOGLE_GEMINI_BASE_URL: fake,
    GOOGLE_AI_API_KEY: 'k',
    ADMIN_API_KEY: 'secret',
    PORT: '19500',
    REQUIRE_SUBSCRIPTION: 'true',
    // Set but empty, so the real values in .env are not picked up.
    NEWS_API_KEY: 'k',
    EMAIL_USER: '',
    EMAIL_PASS: '',
  };
  let menus;
  let profile;
  let startupDm;
  let question;
  let voiceDraft;
  const checks = {
    'an article is saved, dated and tagged': async () => {
      const text = 'Read this\n\n#ArticleOfTheDay #Rust';
      const entities = [
        { type: 'text_link', offset: 5, length: 4, url: 'https://x.dev' },
      ];
      post(10, { text, entities });
      const edit = (await settle()).find((c) => c.method === 'editMessageText');
      assert.equal(
        edit.text,
        'Read this\n\n@devwitheyob\n#TechVibe #ArticleOfTheDay #Rust',
      );
      assert.deepEqual(edit.entities[0], entities[0]);
      assert.equal(
        sql('SELECT post, extract(year FROM date) FROM "Post"'),
        'Read this|2026',
      );
      assert.equal(sql('SELECT count(*) FROM "PostTag"'), '2');
      assert.equal(
        sql('SELECT post_link FROM "Post"'),
        'https://t.me/devwitheyob/10',
      );
    },
    'a redelivered post is not saved twice': async () => {
      post(10, { text: 'Read this\n\n#ArticleOfTheDay #Rust' });
      await settle();
      assert.equal(sql('SELECT count(*) FROM "Post"'), '1');
    },
    'the same article under a new link is not saved again': async () => {
      post(11, { text: 'Read this\n\n#ArticleOfTheDay #Rust' });
      const calls = await settle();
      assert.ok(calls.some((c) => /already in your journal/.test(c.text)));
      assert.equal(sql('SELECT count(*) FROM "Post"'), '1');
    },
    'editing a saved post updates the journal, not the channel': async () => {
      edited(10, 'Read that\n\n@devwitheyob\n#TechVibe #ArticleOfTheDay #Go');
      const calls = await settle();
      assert.deepEqual(
        calls.map((c) => c.method),
        ['sendMessage'],
      );
      assert.equal(sql('SELECT post FROM "Post"'), 'Read that');
      assert.equal(
        sql(
          'SELECT string_agg(tag, \' \' ORDER BY tag) FROM "PostTag" JOIN "Tag" ON id = "tagId"',
        ),
        '#ArticleOfTheDay #Go',
      );
      // The same text again, and a post that was never saved, change nothing.
      edited(10, 'Read that\n\n@devwitheyob\n#TechVibe #ArticleOfTheDay #Go');
      edited(99, 'Never saved');
      assert.deepEqual(await settle(), []);
    },
    'topics are picked, and the admin is told which': async () => {
      post(12, { text: 'Redis is fast' });
      const calls = await settle();
      assert.equal(
        calls[0].text,
        'Redis is fast\n\n@devwitheyob\n#TechVibe #Redis',
      );
      assert.match(calls[1].text, /Topics I picked: #Redis/);
    },
    'picked topics give way when the caption is nearly full': async () => {
      const caption = 'Redis '.padEnd(1024 - 26, 'x');
      post(13, { photo: [], caption });
      const calls = await settle();
      assert.equal(calls[0].caption, `${caption}\n\n@devwitheyob\n#TechVibe`);
    },
    'a post with a key is held back and reported without the key': async () => {
      const key = 'ghp_' + 'a1'.repeat(18);
      post(14, { text: `Article of the day\n${key}\n#gupdate` });
      const calls = await settle();
      assert.equal(calls.length, 1);
      assert.equal(calls[0].chat_id, ADMIN);
      assert.match(calls[0].text, /a GitHub token/);
      assert.ok(!calls[0].text.includes(key));
      assert.equal(sql('SELECT count(*) FROM "Post"'), '1');
    },
    '/rules explains the rules': async () => {
      queue.push({
        update_id: updateId++,
        message: {
          message_id: 2,
          date: 1782000000,
          chat: { id: 5, type: 'private' },
          from: { id: 5 },
          text: '/rules',
          entities: [{ type: 'bot_command', offset: 0, length: 6 }],
        },
      });
      assert.match((await settle())[0].text, /#gupdate/);
    },
    'other channels, albums, polls and forwards are not edited': async () => {
      post(20, { text: 'x', chat: { id: -9, type: 'channel', username: 'z' } });
      post(21, { photo: [], media_group_id: 'a' });
      post(22, { poll: {} });
      post(23, { text: 'x', forward_origin: { type: 'user' } });
      assert.deepEqual(await settle(), []);
    },
    'a photo without a caption is tagged': async () => {
      post(30, { photo: [] });
      const calls = await settle();
      assert.equal(calls[0].method, 'editMessageCaption');
      assert.equal(calls[0].caption, '@devwitheyob\n#TechVibe');
    },
    'a post saying "hi" is tagged, not answered': async () => {
      post(31, { text: 'hi' });
      assert.equal((await settle())[0].method, 'editMessageText');
    },
    'a grammar fix is suggested, then posted by the admin only': async () => {
      post(40, { text: 'teh cat\n#gupdate' });
      const calls = await settle();
      assert.equal(calls[0].text, 'teh cat\n\n@devwitheyob\n#TechVibe');
      const offer = calls.find((c) => c.reply_markup);
      assert.equal(offer.text, 'the cat\n\n@devwitheyob\n#TechVibe');
      callback(666, 'post_grammar:40');
      assert.deepEqual(
        (await settle()).map((c) => c.method),
        ['answerCallbackQuery'],
      );
      callback(ADMIN, 'post_grammar:40');
      const edit = (await settle()).find((c) => c.method === 'editMessageText');
      assert.equal(edit.text, 'the cat\n\n@devwitheyob\n#TechVibe');
    },
    'failures reach the admin and the bot survives': async () => {
      editsFail = true;
      post(50, { text: 'x <b> & y' });
      const calls = await settle();
      editsFail = false;
      assert.match(calls.at(-1).text, /Failed while tagging/);
      message('rust');
      assert.match((await settle())[0].text, /could not fetch the news/);
    },
    'the menu is short, with /links only for the admin': async () => {
      const has = (menu, name) => menu.commands.some((c) => c.command === name);
      const [everyone, admin] = menus;
      assert.ok(has(everyone, 'start') && !has(everyone, 'links'));
      assert.equal(everyone.commands.length, 4);
      assert.match(profile[0].short_description, /Built by @devwitheyob/);
      assert.match(profile[1].description, /Press Start/);
      assert.equal(everyone.scope, undefined);
      assert.ok(has(admin, 'links'));
      assert.equal(admin.scope.chat_id, ADMIN);
    },
    'the admin is messaged on startup': async () => {
      assert.equal(startupDm?.chat_id, ADMIN);
      assert.match(startupDm?.text ?? '', /@tv_bot is up and running/);
    },
    'a question reaches the admin without the sender': async () => {
      message('/ask How did you learn Redis?');
      const [inbox, thanks, ...rest] = await settle();
      assert.deepEqual(rest, []);
      assert.equal(inbox.chat_id, ADMIN);
      assert.match(inbox.text, /How did you learn Redis\?/);
      assert.doesNotMatch(JSON.stringify(inbox), /abebe|from|"5"|:5[,}]/i);
      assert.equal(thanks.chat_id, 5);
      assert.match(thanks.text, /without your name/);
      question = inbox;
    },
    '/ask alone, or the channel link, asks for the question': async () => {
      message('/start ask');
      const [prompt] = await settle();
      assert.equal(prompt.reply_markup.force_reply, true);
      message('/ask');
      assert.equal((await settle())[0].text, prompt.text);
      message('Why Go?', { reply_to_message: sent(prompt) });
      const calls = await settle();
      assert.equal(calls[0].chat_id, ADMIN);
      assert.match(calls[0].text, /Why Go\?/);
      message(undefined, { photo: [], reply_to_message: sent(prompt) });
      assert.match((await settle())[0].text, /only pass on text/);
    },
    'the answer is previewed, and only the admin can post it': async () => {
      message('By reading *the docs*', {
        from: ADMIN,
        reply_to_message: sent(question),
        entities: [{ type: 'bold', offset: 11, length: 10 }],
      });
      const [draft, ...rest] = await settle();
      assert.deepEqual(rest, []);
      assert.equal(draft.chat_id, ADMIN);
      assert.equal(
        draft.text,
        '❓ How did you learn Redis?\n\nBy reading *the docs*\n\n@devwitheyob\n#TechVibe #sma',
      );
      callback(5, 'answer:post', sent(draft));
      assert.deepEqual(
        (await settle()).map((c) => c.method),
        ['answerCallbackQuery'],
      );
      // Tapped twice before the first tap is handled.
      callback(ADMIN, 'answer:post', sent(draft));
      callback(ADMIN, 'answer:post', sent(draft));
      const posted = (await settle()).filter(
        (c) => c.method === 'sendMessage' && c.chat_id === '@devwitheyob',
      );
      assert.equal(posted.length, 1);
      assert.equal(posted[0].text, draft.text);
      assert.doesNotMatch(posted[0].text, /Join my TechVibe community bot/);
      assert.equal(
        posted[0].reply_markup.inline_keyboard[0][0].url,
        'https://t.me/tv_bot',
      );
      assert.deepEqual(posted[0].entities, draft.entities);
    },
    'the Answer button works without using Reply': async () => {
      const [button] = question.reply_markup.inline_keyboard[0];
      assert.equal(button.text, 'Answer');
      callback(5, button.callback_data, sent(question));
      assert.deepEqual(
        (await settle()).map((c) => c.method),
        ['answerCallbackQuery'],
      );
      callback(ADMIN, button.callback_data, sent(question));
      const prompt = (await settle()).find((c) => c.method === 'sendMessage');
      assert.equal(prompt.reply_markup.force_reply, true);
      assert.match(prompt.text, /Type your answer to\n\nHow did you learn/);
      // An answer that is refused can be typed again.
      message('ghp_' + 'a1'.repeat(18), { from: ADMIN });
      assert.match((await settle())[0].text, /a GitHub token/);
      message('read is good', { from: ADMIN });
      const [draft, ...rest] = await settle();
      assert.deepEqual(rest, []);
      assert.match(draft.text, /^❓ How did you learn Redis\?\n\nread is good/);
      // Change starts over from the draft.
      const change = draft.reply_markup.inline_keyboard[0][1];
      assert.equal(change.text, 'Change');
      callback(ADMIN, change.callback_data, sent(draft));
      await settle();
      message('Practice', { from: ADMIN });
      assert.match((await settle())[0].text, /Redis\?\n\nPractice\n/);
      // After that, typing is a search again.
      message('zzz', { from: ADMIN });
      assert.match((await settle())[0].text, /no article about that/);
    },
    'a voice note becomes a draft, and nothing is posted yet': async () => {
      asked.length = 0;
      geminiReply = 'Guys, Redis is fast.\n\nUse it for caching.';
      speak();
      const [draft, ...rest] = await settle();
      assert.deepEqual(rest, []);
      assert.equal(draft.chat_id, ADMIN);
      assert.equal(
        draft.text,
        `${geminiReply}\n\n@devwitheyob\n#TechVibe #Redis`,
      );
      assert.deepEqual(asked[0].parts[0].inlineData, {
        data: Buffer.from('sound').toString('base64'),
        mimeType: 'audio/ogg',
      });
      voiceDraft = draft;
    },
    'a voice draft can be changed by typing or speaking': async () => {
      const change = voiceDraft.reply_markup.inline_keyboard[0][1];
      callback(5, change.callback_data, sent(voiceDraft));
      assert.equal((await settle()).length, 1);
      callback(ADMIN, change.callback_data, sent(voiceDraft));
      await settle();
      asked.length = 0;
      geminiReply = 'Redis is fast. Docker is not a cache.';
      message('make it shorter', { from: ADMIN });
      const [typed] = await settle();
      assert.match(asked[0].parts[0].text, /Use it for caching\.$/);
      assert.match(asked[0].parts[1].text, /make it shorter/);
      // The tags stay as they were.
      assert.ok(typed.text.endsWith('\n#TechVibe #Redis'), typed.text);
      callback(ADMIN, change.callback_data, sent(typed));
      await settle();
      asked.length = 0;
      speak();
      assert.equal((await settle())[0].reply_markup.inline_keyboard.length, 1);
      assert.match(asked[0].parts[0].text, /The current post/);
      assert.ok(asked[0].parts[1].inlineData);
      // Once changed, a voice note is a new post again.
      asked.length = 0;
      speak();
      await settle();
      assert.ok(asked[0].parts[0].inlineData);
    },
    'a spoken article is posted and saved to the journal': async () => {
      geminiReply = 'Article of the day: Spoken\n\nIt works.';
      speak();
      const [draft] = await settle();
      assert.match(draft.text, /#ArticleOfTheDay/);
      callback(ADMIN, 'answer:post', sent(draft, 80));
      const calls = await settle();
      assert.ok(calls.some((c) => c.chat_id === '@devwitheyob'));
      assert.ok(calls.some((c) => /Saved to your journal/.test(c.text)));
      const saved = `FROM "Post" WHERE post LIKE '%Spoken%'`;
      assert.equal(sql(`SELECT count(*) ${saved}`), '1');
      sql(`DELETE ${saved}`);
    },
    'a question can be answered with a voice note': async () => {
      const [button] = question.reply_markup.inline_keyboard[0];
      callback(ADMIN, button.callback_data, sent(question));
      await settle();
      asked.length = 0;
      geminiReply = 'By building things.';
      speak();
      const [draft] = await settle();
      assert.match(draft.text, /^❓ How did you learn Redis\?\n\nBy building/);
      assert.match(asked[0].parts[0].text, /How did you learn Redis/);
      // The same with Reply on the question.
      speak({ reply_to_message: sent(question) });
      assert.match((await settle())[0].text, /^❓ How did you learn Redis\?/);
    },
    'voice problems are explained, and followers are ignored': async () => {
      const say = async (extra) => {
        speak(extra);
        const calls = await settle();
        assert.ok(calls.every((c) => !c.reply_markup));
        return calls[0]?.text;
      };
      geminiReply = 'NO_SPEECH';
      assert.match(await say(), /could not hear any words/);
      geminiReply = 'ghp_' + 'a1'.repeat(18);
      assert.match(await say(), /a GitHub token/);
      geminiReply = 'BAD_KEY';
      assert.match(await say(), /does not accept the GOOGLE_AI_API_KEY/);
      geminiReply = 'QUOTA';
      assert.match(await say(), /Wait a minute and send it again/);
      geminiReply = 'Fine';
      assert.match(
        await say({ voice: { file_id: 'v', file_size: 15 * 1024 * 1024 } }),
        /too long for me/,
      );
      fileFails = true;
      assert.match(await say(), /could not get the recording/);
      fileFails = false;
      asked.length = 0;
      assert.equal(await say({ from: 5 }), undefined);
      assert.equal(asked.length, 0);
      geminiReply = null;
      assert.doesNotMatch(output, /botgood|\/file\//);
    },
    'a question can be typed after /ask, without using Reply': async () => {
      message('/ask', { from: 9 });
      await settle();
      message('Is Go hard?', { from: 9 });
      const calls = await settle();
      assert.equal(calls[0].chat_id, ADMIN);
      assert.match(calls[0].text, /Is Go hard\?/);
      message('zzz', { from: 9 });
      assert.ok((await settle()).every((c) => c.chat_id === 9));
    },
    'a follower cannot answer, and a failed post can be retried': async () => {
      message('Fake answer', { reply_to_message: sent(question) });
      assert.ok((await settle()).every((c) => !c.reply_markup));
      const draft = sent({ ...question, text: '❓ Q\n\nA' }, 71);
      unreachable = '@devwitheyob';
      callback(ADMIN, 'answer:post', draft);
      assert.match((await settle()).at(-1).text, /Failed to post/);
      unreachable = null;
      callback(ADMIN, 'answer:post', draft);
      assert.ok((await settle()).some((c) => /Posted: .*999/.test(c.text)));
      callback(ADMIN, 'answer:discard', sent(question, 72));
      assert.equal((await settle())[0].method, 'deleteMessage');
      callback(ADMIN, 'answer:post', { message_id: 73, date: 0 });
      assert.match((await settle())[0].text, /too old/);
    },
    'an answer with a key is not turned into a post': async () => {
      message('ghp_' + 'a1'.repeat(18), {
        from: ADMIN,
        reply_to_message: sent(question),
      });
      const calls = await settle();
      assert.equal(calls.length, 1);
      assert.match(calls[0].text, /a GitHub token/);
      assert.equal(calls[0].reply_markup, undefined);
    },
    'failed, long and too many questions are explained': async () => {
      unreachable = ADMIN;
      message('/ask Secret question?', { from: 8 });
      assert.match((await settle()).at(-1).text, /could not deliver/);
      unreachable = null;
      assert.doesNotMatch(output, /Secret question/);
      message(`/ask ${'x'.repeat(1001)}`, { from: 8 });
      assert.match((await settle())[0].text, /too long/);
      for (let i = 0; i < 6; i++) message(`/ask Number ${i}?`, { from: 8 });
      const calls = await settle();
      assert.equal(calls.filter((c) => c.chat_id === ADMIN).length, 5);
      assert.ok(calls.some((c) => /5 questions an hour/.test(c.text)));
    },
    'a topic finds journal articles': async () => {
      message('what about go');
      const calls = await settle();
      assert.equal(calls.length, 1); // The news is down, which stays quiet.
      assert.match(
        calls[0].text,
        /From @devwitheyob:\n\n• <a href="https:\/\/t\.me\/devwitheyob\/10">Read that<\/a> \(21 Jun 2026\)/,
      );
    },
    'the admin makes one join link per place': async () => {
      message('/links', { from: ADMIN });
      assert.match((await settle())[0].text, /no join links yet/);
      message('/links TikTok', { from: ADMIN });
      const [made, reply] = await settle();
      assert.equal(made.method, 'createChatInviteLink');
      assert.equal(made.chat_id, '@devwitheyob');
      assert.match(reply.text, /https:\/\/t\.me\/\+TikTok/);
      // The same name again must not split the count over two links.
      message('/links tiktok', { from: ADMIN });
      const again = await settle();
      assert.equal(again.length, 1);
      assert.match(again[0].text, /Your TikTok link/);
      message('/links My portfolio', { from: ADMIN });
      message(`/links ${'x'.repeat(33)}`, { from: ADMIN });
      assert.ok((await settle()).some((c) => /too long/.test(c.text)));
      assert.equal(sql('SELECT count(*) FROM "JoinLink"'), '2');
    },
    'joins are counted per link, and nobody is recorded': async () => {
      const tiktok = 'https://t.me/+TikTok';
      member('left', 'member', tiktok);
      member('kicked', 'member', tiktok);
      member('left', 'member');
      member('left', 'member', 'https://t.me/+made…');
      // None of these is a new follower of this channel.
      member('member', 'left');
      member('member', 'administrator');
      member('left', 'member', tiktok, { id: -9, type: 'channel' });
      assert.deepEqual(await settle(), []);
      sql(
        `INSERT INTO "ChannelJoin" (date, "linkId") SELECT now() - interval '8 days', id FROM "JoinLink" WHERE name = 'TikTok'`,
      );
      message('/links', { from: ADMIN });
      const [{ text }] = await settle();
      assert.match(text, /TikTok: 2 this week, 3 in total\n.*\+TikTok/);
      assert.match(text, /My portfolio: 0 this week, 0 in total/);
      assert.match(text, /Without one of these links: 2 this week, 2 in total/);
      assert.equal(
        sql(
          `SELECT string_agg(column_name, ',' ORDER BY column_name) FROM information_schema.columns WHERE table_name = 'ChannelJoin'`,
        ),
        'date,id,linkId',
      );
    },
    'without joining the channel, nothing works': async () => {
      outsiders.add(20);
      const from = 20;
      message('go', { from });
      const [gate, ...rest] = await settle();
      assert.deepEqual(rest, []);
      assert.match(gate.text, /for subscribers of @devwitheyob/);
      assert.match(gate.text, /• News 6 &lt;3\n• News 5/);
      const [[join], [joined]] = gate.reply_markup.inline_keyboard;
      assert.equal(join.url, 'https://t.me/devwitheyob');
      message('Last 5 Posts', { from });
      message('/ask Hello?', { from });
      message(undefined, { from, photo: [] });
      const calls = await settle();
      assert.equal(calls.length, 3);
      assert.ok(calls.every((c) => /for subscribers/.test(c.text)));
      callback(from, 'fact:eyob:0', sent(gate));
      assert.match((await settle()).at(-1).text, /for subscribers/);
      callback(from, joined.callback_data, sent(gate));
      const [alert, ...none] = await settle();
      assert.deepEqual(none, []);
      assert.equal(alert.show_alert, true);
      // Now they join.
      outsiders.delete(20);
      callback(from, joined.callback_data, sent(gate));
      const welcome = (await settle()).filter(
        (c) => c.method === 'sendMessage',
      );
      assert.match(welcome[0].text, /Welcome/);
      assert.match(welcome[0].text, /Built by @devwitheyob/);
      assert.equal(welcome[0].reply_markup.keyboard.flat().length, 6);
      assert.equal(welcome[0].reply_markup.is_persistent, undefined);
      assert.ok(welcome[1].reply_markup.inline_keyboard.length);
    },
    'leaving stops the bot at once, and a question survives joining':
      async () => {
        const from = 5;
        outsiders.add(from);
        member('member', 'left');
        message('/start ask', { from });
        const [gate] = await settle();
        const joined = gate.reply_markup.inline_keyboard[1][0];
        outsiders.delete(from);
        callback(from, joined.callback_data, sent(gate));
        assert.equal((await settle()).at(-1).reply_markup.force_reply, true);
        message('Ask Eyob', { from });
        await settle();
        message('Projects', { from });
        const calls = await settle();
        // The button was not taken as a question, and the old keyboard it is
        // on is replaced.
        assert.equal(calls.length, 2);
        assert.equal(calls[0].reply_markup.keyboard.flat().length, 6);
        assert.match(calls[1].text, /Pick a group/);
      },
    'a Telegram problem does not lock subscribers out': async () => {
      memberFails = true;
      message('/projects', { from: 21 });
      const [screen] = await settle();
      memberFails = false;
      assert.match(screen.text, /Pick a group/);
    },
    'More and the old buttons open every screen': async () => {
      // Every inline button under the two new screens leads somewhere.
      for (const [label, count] of [
        ['☰ More', 11],
        ["👤 Eyob's Work & CV", 3],
      ]) {
        message(label);
        const [screen] = await settle();
        const buttons = screen.reply_markup.inline_keyboard.flat();
        assert.equal(buttons.length, count);
        for (const { text, callback_data } of buttons) {
          callback(5, callback_data, sent(screen));
          const calls = await settle();
          assert.ok(
            calls.some((c) => /^(send|edit)/.test(c.method)),
            text,
          );
        }
      }
      // Phones that still show the long keyboard get the short one, once.
      for (const label of [
        'Jobs',
        'Resources',
        'Interview Questions',
        '🔖 My Saved',
        '🗓 Weekly Recap',
        'Find an Article',
        'Last 5 Posts',
        'Projects',
        'Experience & Resume',
        'Ask Eyob',
        'ℹ️ About',
      ]) {
        message(label);
        const calls = await settle();
        assert.equal(calls.length, 2, label);
        assert.equal(calls[0].reply_markup.keyboard.flat().length, 6, label);
      }
      message('/menu');
      await settle();
    },
    'every bottom button answers, and facts change in place': async () => {
      message('/start');
      const [{ reply_markup }] = await settle();
      for (const label of reply_markup.keyboard.flat()) {
        message(label);
        const calls = await settle();
        assert.equal(calls.length, 1, label);
        assert.ok(calls[0].reply_markup, label);
      }
      message('/about');
      const [about] = await settle();
      assert.match(about.text, /Subscribers: 1,222/);
      const love = about.reply_markup.inline_keyboard[0][1];
      callback(5, love.callback_data, sent(about));
      const first = (await settle()).at(-1);
      callback(5, 'menu:about', sent(about));
      assert.equal((await settle()).at(-1).text, about.text);
      const seen = new Set([first.text]);
      let next = first.reply_markup.inline_keyboard[0][0].callback_data;
      for (let i = 0; i < 4; i++) {
        callback(5, next, sent(first));
        const edit = (await settle()).find(
          (c) => c.method === 'editMessageText',
        );
        seen.add(edit.text);
        next = edit.reply_markup.inline_keyboard[0][0].callback_data;
      }
      assert.equal(seen.size, 5);
    },
    'contribute menu, back button, and admin panel work from bottom buttons':
      async () => {
        // Regular user opens Contribute sub-menu and returns with Back.
        message('➕ Contribute', { from: 5 });
        const [contrib] = await settle();
        assert.match(contrib.text, /Contribute to @devwitheyob/);
        const contribBtns = contrib.reply_markup.keyboard.flat();
        assert.ok(contribBtns.includes('💼 Submit a Job'));
        assert.ok(contribBtns.includes('📚 Add a Resource'));
        assert.ok(contribBtns.includes('🧠 Add a Quiz'));
        assert.ok(contribBtns.includes('⬅️ Back'));

        message('⬅️ Back', { from: 5 });
        const [back] = await settle();
        assert.match(back.text, /Built by @devwitheyob/);
        assert.equal(back.reply_markup.keyboard.flat().length, 6);

        // User can hide the bottom keyboard and bring it back with /menu.
        callback(5, 'menu:go:hide', sent({ chat_id: 5, text: 'x' }));
        const hidden = (await settle()).at(-1);
        assert.equal(hidden.reply_markup.remove_keyboard, true);
        assert.match(hidden.text, /\/menu/);
        message('/menu', { from: 5 });
        const [reopened] = await settle();
        assert.equal(reopened.reply_markup.keyboard.flat().length, 6);

        // Non-admin cannot access /admin or admin bottom buttons.
        message('/admin', { from: 5 });
        assert.match((await settle())[0].text, /do not know that command/);
        message('📋 Pending Queue', { from: 5 });
        assert.deepEqual(await settle(), []);

        // Admin is identified on /start and gets Admin Panel + Back.
        message('/start', { from: ADMIN });
        const [adminWelcome, adminPanel] = await settle();
        assert.match(adminWelcome.text, /Eyob \(Admin\)/);
        assert.ok(
          adminWelcome.reply_markup.keyboard.flat().includes('🛡️ Admin Panel'),
        );
        assert.match(adminPanel.text, /Admin Panel/);
        assert.ok(adminPanel.reply_markup.keyboard.flat().includes('⬅️ Back'));

        message('⬅️ Back', { from: ADMIN });
        const [adminBack] = await settle();
        assert.ok(
          adminBack.reply_markup.keyboard.flat().includes('🛡️ Admin Panel'),
        );

        // Non-admin cannot toggle activity alerts; admin toggles PAUSED -> ON.
        message('🔔 Activity Alerts', { from: 5 });
        assert.deepEqual(await settle(), []);
        message('🔔 Activity Alerts', { from: ADMIN });
        assert.match((await settle())[0].text, /PAUSED/);
        message('🔔 Activity Alerts', { from: ADMIN });
        assert.match((await settle())[0].text, /now ON/);

        // Admin /menu restores admin keyboard too.
        message('/menu', { from: ADMIN });
        const [adminMenu] = await settle();
        assert.ok(
          adminMenu.reply_markup.keyboard.flat().includes('🛡️ Admin Panel'),
        );
      },
    'projects open as cards with a picture, uploaded once': async () => {
      message('/start projects');
      const [home] = await settle();
      const press = async (data, on) => {
        callback(5, data, on);
        const calls = await settle();
        assert.equal(calls[0].method, 'answerCallbackQuery');
        return calls.slice(1);
      };
      const data = ({ reply_markup }, row, i = 0) =>
        reply_markup.inline_keyboard[row][i].callback_data;
      const [list] = await press(data(home, 0), sent(home));
      assert.equal(list.method, 'editMessageText');
      const [card] = await press(data(list, 0), sent(home));
      assert.equal(card.method, 'editMessageMedia');
      assert.equal(card.uploaded, true);
      assert.match(card.media.caption, /<b>RemConnect<\/b>/);
      const shown = { ...sent(home), text: undefined, photo: [] };
      const [next] = await press(data(card, 0, 2), shown);
      assert.match(next.media.caption, /<b>Propily/);
      const [again] = await press(data(next, 0, 0), shown);
      assert.equal(again.media.media, 'kept');
      const back = await press(data(again, 2), shown);
      assert.deepEqual(
        back.map((c) => c.method),
        ['sendMessage', 'deleteMessage'],
      );
      assert.deepEqual(await press('pf:here', shown), []);
    },
    'experience, skills and contact share one message': async () => {
      message('/experience');
      const [home] = await settle();
      const buttons = home.reply_markup.inline_keyboard.flat();
      for (const { text, callback_data } of buttons) {
        callback(5, callback_data, sent(home));
        const [, screen] = await settle();
        const expected = /Resume/.test(text)
          ? 'sendDocument'
          : 'editMessageText';
        assert.equal(screen.method, expected, text);
      }
    },
    'the resume is sent, or linked when that fails': async () => {
      message('/resume');
      assert.match((await settle())[0].document, /Resume\.pdf$/);
      documentFails = true;
      message('/resume');
      const link = (await settle()).at(-1);
      documentFails = false;
      assert.match(link.reply_markup.inline_keyboard[0][0].url, /Resume\.pdf$/);
    },
    'news can be posted with one tap, by the admin only': async () => {
      news = [{ title: 'A & B', description: 'New', url: 'https://x.dev/a' }];
      message('zig');
      const [plain] = await settle();
      assert.equal(plain.reply_markup, undefined);
      message('zig', { from: ADMIN });
      const [found] = await settle();
      news = null;
      assert.match(
        found.text,
        /A &amp; B[^]*@devwitheyob<\/b>\n#TechVibe #articles$/,
      );
      assert.equal(found.link_preview_options.is_disabled, true);
      const [[button]] = found.reply_markup.inline_keyboard;
      const shown = {
        ...sent({ chat_id: ADMIN, text: 'A & B', entities: [] }, 180),
        link_preview_options: { is_disabled: true },
      };
      callback(5, button.callback_data, shown);
      assert.equal((await settle()).length, 1);
      callback(ADMIN, button.callback_data, shown);
      callback(ADMIN, button.callback_data, shown);
      const posted = (await settle()).filter(
        (c) => c.chat_id === '@devwitheyob',
      );
      assert.equal(posted.length, 1);
      assert.equal(posted[0].text, 'A & B');
      assert.doesNotMatch(posted[0].text, /Join my TechVibe community bot/);
      assert.equal(
        posted[0].reply_markup.inline_keyboard[0][0].url,
        'https://t.me/tv_bot',
      );
      assert.equal(posted[0].link_preview_options.is_disabled, true);
    },
    'the last 5 posts and the topics are real': async () => {
      message('/posts');
      const [{ text }] = await settle();
      assert.match(text, /last 5 posts/);
      assert.match(
        text,
        /1\. News 6 &lt;3\n<a href="https:\/\/t\.me\/devwitheyob\/6"/,
      );
      assert.doesNotMatch(text, /News 1|TechVibe/);
      message('/menu');
      await settle();
      callback(5, 'menu:go:articles', sent({ chat_id: 5, text: 'x' }));
      const [, { reply_markup }] = await settle();
      const topics = reply_markup.inline_keyboard.flat();
      const topic = topics.find((t) => t.text === 'Go');
      callback(5, topic.callback_data, sent({ chat_id: 5, text: 'x' }));
      assert.match((await settle()).at(-1).text, /From @devwitheyob/);
    },
    'nobody else can use /links': async () => {
      message('/links');
      message('/links Mine');
      const calls = await settle();
      assert.equal(calls.length, 2);
      assert.ok(calls.every((c) => /do not know that command/.test(c.text)));
    },
    'resources can be added, browsed and deleted': async () => {
      message('/delresource 1');
      message('/teaseresource 1');
      message('/pending');
      assert.ok(
        (await settle()).every((c) => /do not know that command/.test(c.text)),
      );
      message(
        '/addresource books | DDIA | https://dataintensive.net | Best backend book',
        { from: ADMIN },
      );
      const [savedRes1] = await settle();
      assert.match(savedRes1.text, /Saved resource #1/);
      assert.equal(
        savedRes1.reply_markup.inline_keyboard[0][0].callback_data,
        'res:tease:1',
      );
      message('/addresource', { from: ADMIN });
      assert.match((await settle())[0].text, /Paste the link/);
      message('videos | Event Loop | https://youtu.be/abc', { from: ADMIN });
      assert.match((await settle())[0].text, /Saved resource #2/);
      message('/resources');
      const [home] = await settle();
      assert.match(home.text, /2 curated resources/);
      callback(5, 'res:cat:books:0', sent(home));
      const books = (await settle()).find(
        (c) => c.method === 'editMessageText',
      );
      assert.match(books.text, /https:\/\/dataintensive\.net/);
      assert.match(books.text, /Best backend book/);
      assert.doesNotMatch(books.text, /\[#1\]/);

      // Non-admin cannot tease resources or the hub.
      callback(5, 'res:tease:1', sent(savedRes1));
      callback(5, 'res:tease_pick:0', sent(home));
      callback(5, 'res:tease_hub', sent(home));
      const blockedTease = await settle();
      assert.deepEqual(
        blockedTease.map((c) => c.method),
        ['answerCallbackQuery', 'answerCallbackQuery', 'answerCallbackQuery'],
      );

      // Admin teases resource #1 -> single button leading into bot without raw URL.
      callback(ADMIN, 'res:tease:1', sent(savedRes1));
      const teaseResCalls = await settle();
      const chResTease = teaseResCalls.find(
        (c) => c.method === 'sendMessage' && c.chat_id === '@devwitheyob',
      );
      assert.ok(chResTease);
      assert.match(chResTease.text, /New Resource on the Bot/);
      assert.match(chResTease.text, /DDIA/);
      assert.match(chResTease.text, /📚 Books/);
      assert.doesNotMatch(chResTease.text, /dataintensive\.net/);
      assert.equal(chResTease.reply_markup.inline_keyboard.length, 1);
      assert.equal(
        chResTease.reply_markup.inline_keyboard[0][0].text,
        '📚 Check Resource on Bot',
      );
      assert.equal(
        chResTease.reply_markup.inline_keyboard[0][0].url,
        'https://t.me/tv_bot?start=res-1',
      );

      // Opening ?start=res-1 shows the resource card with Open Resource & Save buttons.
      message('/start res-1', { from: 5 });
      const [resCard] = await settle();
      assert.match(resCard.text, /DDIA/);
      const cardBtns = resCard.reply_markup.inline_keyboard.flat();
      assert.ok(
        cardBtns.some(
          (b) =>
            b.text === '🔗 Open Resource' &&
            b.url === 'https://dataintensive.net',
        ),
      );
      assert.ok(
        cardBtns.some((b) => b.callback_data === 'bm:toggle:resource:1'),
      );

      // Admin opens picker from Resources and teases the full hub.
      callback(ADMIN, 'res:tease_pick:0', sent(home));
      const pickerEdit = (await settle()).find(
        (c) => c.method === 'editMessageText',
      );
      assert.ok(pickerEdit);
      assert.match(pickerEdit.text, /Tease a resource on channel/);
      callback(ADMIN, 'res:tease_hub', sent(pickerEdit));
      const hubCalls = await settle();
      const chHub = hubCalls.find(
        (c) => c.method === 'sendMessage' && c.chat_id === '@devwitheyob',
      );
      assert.ok(chHub);
      assert.match(chHub.text, /Curated Dev Resources on the Bot/);
      assert.equal(chHub.reply_markup.inline_keyboard.length, 1);
      assert.equal(
        chHub.reply_markup.inline_keyboard[0][0].url,
        'https://t.me/tv_bot?start=resources',
      );

      // Admin command /teaseresource 1 posts directly.
      message('/teaseresource 1', { from: ADMIN });
      const cmdTease = (await settle()).find(
        (c) => c.method === 'sendMessage' && c.chat_id === '@devwitheyob',
      );
      assert.ok(cmdTease);
      assert.match(cmdTease.text, /DDIA/);

      // Admin category view shows Tease & Delete buttons directly on existing resources.
      callback(ADMIN, 'res:cat:books:0', sent(home));
      const adminBooks = (await settle()).find(
        (c) => c.method === 'editMessageText',
      );
      const adminBookBtns = adminBooks.reply_markup.inline_keyboard.flat();
      assert.ok(adminBookBtns.some((b) => b.callback_data === 'res:tease:1'));
      assert.ok(
        adminBookBtns.some((b) => b.callback_data === 'res:del_ask:1:books:0'),
      );
      assert.equal(
        books.reply_markup.inline_keyboard
          .flat()
          .some((b) => b.callback_data?.startsWith('res:del_ask:')),
        false,
      );

      // Non-admin cannot open delete confirmation or delete a resource.
      callback(5, 'res:del_ask:2:videos:0', sent(adminBooks));
      callback(5, 'res:del:2:videos:0', sent(adminBooks));
      assert.deepEqual(
        (await settle()).map((c) => c.method),
        ['answerCallbackQuery', 'answerCallbackQuery'],
      );
      assert.equal(sql('SELECT count(*) FROM "Resource" WHERE id = 2'), '1');

      // Admin confirms deleting Resource #2 via button -> removed and refreshed in place.
      callback(ADMIN, 'res:del_ask:2:videos:0', sent(adminBooks));
      const delAskEdit = (await settle()).find(
        (c) => c.method === 'editMessageText',
      );
      assert.match(delAskEdit.text, /Delete resource #2\?/);
      const delAskBtns = delAskEdit.reply_markup.inline_keyboard.flat();
      assert.ok(
        delAskBtns.some((b) => b.callback_data === 'res:del:2:videos:0'),
      );
      assert.ok(delAskBtns.some((b) => b.callback_data === 'res:cat:videos:0'));
      callback(ADMIN, 'res:del:2:videos:0', sent(delAskEdit));
      const afterDelEdit = (await settle()).find(
        (c) => c.method === 'editMessageText',
      );
      assert.match(afterDelEdit.text, /Nothing here yet/);
      assert.equal(sql('SELECT count(*) FROM "Resource" WHERE id = 2'), '0');

      // /delresource CLI still handles missing ids cleanly.
      message('/delresource 2', { from: ADMIN });
      assert.match((await settle())[0].text, /found no resource #2/);
    },
    'the admin adds and removes interview questions': async () => {
      message('/delquestion 1');
      assert.ok(
        (await settle()).every((c) => /do not know that command/.test(c.text)),
      );
      for (let i = 1; i <= 4; i++) {
        message(
          `/addquestion Question ${i}?\n- Wrong\n- Right ${i} *\n> Because ${i}`,
          { from: ADMIN },
        );
        assert.match((await settle())[0].text, new RegExp(`#${90 + i} `));
      }
      // 5th question added by sending a native Telegram Quiz Poll directly.
      message(undefined, {
        from: ADMIN,
        poll: {
          type: 'quiz',
          question: 'Question 5?',
          options: [{ text: 'No' }, { text: 'Yes' }],
          correct_option_id: 1,
          explanation: 'Because 5',
        },
      });
      assert.match((await settle())[0].text, /#95 \(95 total\)/);
      // Admin can always delete a question.
      message('/delquestion 95', { from: ADMIN });
      assert.match((await settle())[0].text, /Deleted interview question #95/);
    },
    'community submissions require admin verification and approval':
      async () => {
        // 1. Non-admin /addresource queues a pending submission, not a live Resource.
        message(
          '/addresource links | MDN Web Docs | https://developer.mozilla.org | Great docs',
          { from: 5 },
        );
        const resCalls = await settle();
        const reviewCard = resCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === ADMIN,
        );
        const userConfirm = resCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === 5,
        );
        assert.match(reviewCard.text, /Resource submission #1/);
        assert.match(reviewCard.text, /MDN Web Docs/);
        assert.match(userConfirm.text, /Sent to Eyob for review/);
        assert.match(
          userConfirm.text,
          /Thank you, Abebe! You are helping someone/,
        );
        assert.match(
          reviewCard.text,
          /From:<\/b> <a href="tg:\/\/user\?id=5">@abebe_dev<\/a>/,
        );
        assert.equal(sql('SELECT count(*) FROM "Resource"'), '1');
        assert.equal(sql('SELECT count(*) FROM "PendingSubmission"'), '1');

        // 2. Non-admin cannot approve.
        callback(5, 'sub:approve:1', sent(reviewCard));
        assert.deepEqual(
          (await settle()).map((c) => c.method),
          ['answerCallbackQuery'],
        );
        assert.equal(sql('SELECT count(*) FROM "Resource"'), '1');

        // 3. Admin double-tapping Approve inserts exactly once.
        callback(ADMIN, 'sub:approve:1', sent(reviewCard));
        callback(ADMIN, 'sub:approve:1', sent(reviewCard));
        const approveCalls = await settle();
        assert.equal(sql('SELECT count(*) FROM "Resource"'), '2');
        const approvedResEdit = approveCalls.find(
          (c) => c.method === 'editMessageText' && /Approved/.test(c.text),
        );
        assert.ok(approvedResEdit);
        // The sender is thanked once, even after a double tap.
        assert.equal(
          approveCalls.filter(
            (c) => c.chat_id === 5 && /is now live in Resources/.test(c.text),
          ).length,
          1,
        );
        assert.equal(
          approvedResEdit.reply_markup.inline_keyboard[0][0].callback_data,
          'res:tease:3',
        );
        assert.ok(
          approveCalls.some(
            (c) => c.method === 'answerCallbackQuery' && /Already/.test(c.text),
          ),
        );

        // Approved resource is now visible under Resources -> Links.
        message('📚 Resources', { from: 5 });
        const [resHome] = await settle();
        callback(5, 'res:cat:links:0', sent(resHome));
        const linksScreen = (await settle()).find(
          (c) => c.method === 'editMessageText',
        );
        assert.match(linksScreen.text, /MDN Web Docs/);

        // 4. Non-admin using Suggest button -> Admin Reject does NOT publish.
        callback(5, 'res:add', sent(resHome));
        assert.match((await settle()).at(-1).text, /Paste the link/);
        message('books | Bad Book | https://bad.example | Skip me', {
          from: 5,
        });
        const badCalls = await settle();
        const badCard = badCalls.find((c) => c.chat_id === ADMIN);
        assert.match(badCard.text, /Resource submission #2/);
        callback(ADMIN, 'sub:reject:2', sent(badCard));
        const rejEdit = (await settle()).find(
          (c) => c.method === 'editMessageText',
        );
        assert.match(rejEdit.text, /Rejected/);
        assert.equal(sql('SELECT count(*) FROM "Resource"'), '2');
        assert.equal(
          sql('SELECT status FROM "PendingSubmission" WHERE id = 2'),
          'rejected',
        );

        // 5. Non-admin /addquestion text and native Quiz Poll go to review.
        message(
          '/addquestion Community Q?\n- Nope\n- Yep *\n> Community explanation',
          { from: 5 },
        );
        const qCalls = await settle();
        const qCard = qCalls.find((c) => c.chat_id === ADMIN);
        assert.match(qCard.text, /Interview question submission #3/);
        assert.match(qCard.text, /✅ Yep/);
        assert.equal(
          sql(
            'SELECT count(*) FROM "InterviewQuestion" WHERE position IS NULL',
          ),
          '4',
        );

        // Non-admin regular (non-quiz) poll gets corrected without bothering admin.
        message(undefined, {
          from: 5,
          poll: {
            type: 'regular',
            question: 'Pick one',
            options: [{ text: 'A' }, { text: 'B' }],
          },
        });
        const regCalls = await settle();
        assert.equal(regCalls.length, 1);
        assert.match(regCalls[0].text, /Switch the poll to Quiz mode/);

        // Non-admin native Quiz Poll goes to review queue.
        message(undefined, {
          from: 5,
          poll: {
            type: 'quiz',
            question: 'Poll Q?',
            options: [{ text: 'Wrong' }, { text: 'Right' }],
            correct_option_id: 1,
            explanation: 'Poll explanation',
          },
        });
        const pollCalls = await settle();
        const pollCard = pollCalls.find((c) => c.chat_id === ADMIN);
        assert.match(pollCard.text, /Interview question submission #4/);

        // 6. /pending lists the 2 waiting submissions for admin.
        message('/pending', { from: ADMIN });
        const pendCalls = await settle();
        assert.match(pendCalls[0].text, /2 pending submissions/);
        assert.equal(pendCalls.length, 3);

        // Admin approves submission #3 (text question).
        callback(ADMIN, 'sub:approve:3', sent(qCard));
        await settle();
        assert.equal(
          sql(
            'SELECT count(*) FROM "InterviewQuestion" WHERE position IS NULL',
          ),
          '5',
        );

        // 7. Submission with a secret is rejected immediately without notifying admin.
        const secret = 'ghp_' + 'a1'.repeat(18);
        message(
          `/addresource links | Secret | https://example.com | ${secret}`,
          { from: 5 },
        );
        const secCalls = await settle();
        assert.equal(secCalls.length, 2);
        assert.match(secCalls[0].text, /GitHub token/);
        // Eyob hears who tried, never what was in it.
        assert.equal(secCalls[1].chat_id, ADMIN);
        assert.match(
          secCalls[1].text,
          /@abebe_dev<\/a> tried to send a resource/,
        );
        assert.ok(!JSON.stringify(secCalls).includes(secret));

        // A second failed try within the hour is not reported again.
        message('/addresource nonsense', { from: 5 });
        assert.deepEqual(
          (await settle()).map((c) => c.chat_id),
          [5],
        );

        // 8. Rate limit: 5 submissions/hour per user (separate user 9).
        for (let i = 1; i <= 6; i++) {
          message(`/addresource links | Item ${i} | https://example.com/${i}`, {
            from: 9,
          });
        }
        const rateCalls = await settle();
        assert.equal(rateCalls.filter((c) => c.chat_id === ADMIN).length, 5);
        assert.ok(
          rateCalls.some(
            (c) => c.chat_id === 9 && /5 submissions an hour/.test(c.text),
          ),
        );
      },
    'admin /stats shows contributors, usage and performance': async () => {
      message('/stats', { from: 5 });
      assert.match((await settle())[0].text, /do not know that command/);
      callback(5, 'stats:all', sent({ chat_id: 5, text: 'x' }));
      assert.deepEqual(
        (await settle()).map((c) => c.method),
        ['answerCallbackQuery'],
      );

      message('/stats', { from: ADMIN });
      const [statsMsg] = await settle();
      assert.match(statsMsg.text, /Bot Stats \(Last 7 days\)/);
      assert.match(statsMsg.text, /Subscribers: <b>1,222<\/b>/);
      assert.match(statsMsg.text, /<b>@abebe_dev<\/b> — 2 approved/);
      assert.match(statsMsg.text, /Performance &amp; Health/);
      assert.match(statsMsg.text, /DB ping:/);
      assert.match(statsMsg.text, /Updates:/);

      callback(ADMIN, 'stats:all', sent(statsMsg));
      const allEdit = (await settle()).find(
        (c) => c.method === 'editMessageText',
      );
      assert.match(allEdit.text, /Bot Stats \(All time\)/);
    },
    'jobs can be posted, gated by channel subscription, applied with CV, and reviewed with comments':
      async () => {
        // 1. Non-admin cannot use admin job management commands.
        message('/closejob 1');
        message('/applicants 1');
        assert.ok(
          (await settle()).every((c) =>
            /do not know that command/.test(c.text),
          ),
        );

        // 2. Admin posts a job -> previews -> publishes to channel with Apply Now link.
        message(
          '/postjob Backend Intern | Remote | Build NestJS APIs | Paid | Jan 30',
          { from: ADMIN },
        );
        const [preview] = await settle();
        assert.match(preview.text, /Preview \(Job #1\)/);
        callback(ADMIN, 'job:publish:1', sent(preview));
        const pubCalls = await settle();
        const chPost = pubCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === '@devwitheyob',
        );
        assert.match(chPost.text, /Hiring: Backend Intern/);
        assert.doesNotMatch(chPost.text, /Join my TechVibe community bot/);
        assert.equal(chPost.reply_markup.inline_keyboard.length, 1);
        assert.equal(
          chPost.reply_markup.inline_keyboard[0][0].text,
          '📄 Apply Now',
        );
        assert.equal(
          chPost.reply_markup.inline_keyboard[0][0].url,
          'https://t.me/tv_bot?start=apply-1',
        );

        // 3. Non-subscriber opening ?start=apply-1 must join the channel first.
        outsiders.add(30);
        message('/start apply-1', { from: 30 });
        const [gate] = await settle();
        assert.match(gate.text, /for subscribers of @devwitheyob/);
        const joinBtn = gate.reply_markup.inline_keyboard[1][0].callback_data;
        assert.equal(joinBtn, 'gate:joined:apply-1');

        // 4. After joining, tapping I joined sends welcome + opens Job #1.
        outsiders.delete(30);
        callback(30, joinBtn, sent(gate));
        const afterJoin = (await settle()).filter(
          (c) => c.method === 'sendMessage' && c.chat_id === 30,
        );
        const jobCard = afterJoin.find((c) => /Backend Intern/.test(c.text));
        assert.ok(jobCard, 'job card should open after joining');

        // 5. Applicant sends wrong file type (rejected), then valid PDF + note.
        callback(30, 'job:apply:1', sent(jobCard));
        assert.match((await settle()).at(-1).text, /Send your CV/);
        message(undefined, {
          from: 30,
          document: {
            file_id: 'bad',
            file_name: 'image.png',
            mime_type: 'image/png',
            file_size: 1000,
          },
        });
        assert.match((await settle())[0].text, /Only PDF or Word/);
        message(undefined, {
          from: 30,
          document: {
            file_id: 'cv30',
            file_name: 'abebe_cv.pdf',
            mime_type: 'application/pdf',
            file_size: 50000,
          },
        });
        assert.match((await settle())[0].text, /CV received/);
        message('My GitHub: https://github.com/abebe', { from: 30 });
        const appCalls = await settle();
        assert.equal(
          appCalls.filter((c) => c.method === 'sendDocument').length,
          1,
        );
        const adminDoc = appCalls.find(
          (c) => c.method === 'sendDocument' && c.chat_id === ADMIN,
        );
        assert.equal(adminDoc.document, 'cv30');
        assert.match(adminDoc.caption, /Application #1/);
        assert.match(adminDoc.caption, /abebe_cv\.pdf/);
        assert.ok(
          appCalls.some(
            (c) => c.chat_id === 30 && /Application submitted/.test(c.text),
          ),
        );

        // 6. Duplicate application is blocked.
        callback(30, 'job:apply:1', sent(jobCard));
        assert.ok((await settle()).some((c) => /already applied/.test(c.text)));

        // 7. Non-admin cannot approve an application.
        callback(30, 'app:approve:1', sent(adminDoc));
        assert.deepEqual(
          (await settle()).map((c) => c.method),
          ['answerCallbackQuery'],
        );

        // 8. Second and third subscribers apply while all three are pending.
        callback(5, 'job:apply:1', sent(jobCard));
        await settle();
        message(undefined, {
          from: 5,
          document: {
            file_id: 'cv5',
            file_name: 'cv5.docx',
            file_size: 20000,
          },
        });
        const [cvAck5] = await settle();
        callback(5, 'job:skipnote:1', sent(cvAck5));
        await settle();

        callback(31, 'job:apply:1', sent(jobCard));
        await settle();
        message(undefined, {
          from: 31,
          document: {
            file_id: 'cv31',
            file_name: 'cv31.pdf',
            mime_type: 'application/pdf',
            file_size: 18000,
          },
        });
        const [cvAck31] = await settle();
        callback(31, 'job:skipnote:1', sent(cvAck31));
        const app3Calls = await settle();
        const adminDoc3 = app3Calls.find(
          (c) => c.method === 'sendDocument' && c.chat_id === ADMIN,
        );

        // Manually reject applicant #3 (user 31) before approving #1.
        callback(ADMIN, 'app:reject:3', sent(adminDoc3));
        const rejCalls = await settle();
        const rejDm31 = rejCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === 31,
        );
        assert.match(rejDm31.text, /not selected this time/);
        assert.equal(
          sql('SELECT status FROM "JobApplication" WHERE id = 3'),
          'rejected',
        );

        // 9. Admin approves applicant #1 (user 30) with a comment:
        //    - user 30 gets approval + comment
        //    - pending user 5 is auto-rejected with "position filled" DM
        //    - already-rejected user 31 gets NO duplicate DM
        callback(ADMIN, 'app:approve_msg:1', sent(adminDoc));
        assert.match((await settle()).at(-1).text, /approval message/);
        message('Great CV! Let us talk Monday at 3pm.', { from: ADMIN });
        const apprCalls = await settle();
        const apprDm = apprCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === 30,
        );
        assert.match(apprDm.text, /approved/);
        assert.match(apprDm.text, /Monday at 3pm/);
        const autoRejDm5 = apprCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === 5,
        );
        assert.match(autoRejDm5.text, /position has now been filled/);
        assert.equal(
          apprCalls.some((c) => c.chat_id === 31),
          false,
        );
        assert.equal(
          sql('SELECT status FROM "JobApplication" WHERE id = 1'),
          'approved',
        );
        assert.equal(
          sql('SELECT status FROM "JobApplication" WHERE id = 2'),
          'rejected',
        );
        const adminConfirm = apprCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === ADMIN,
        );
        assert.match(adminConfirm.text, /auto-rejected 1 other pending/);
        const chPrompt = apprCalls.find(
          (c) =>
            c.method === 'sendMessage' &&
            c.chat_id === ADMIN &&
            /Update or remove the channel post/.test(c.text),
        );
        assert.ok(chPrompt, 'admin should be prompted about channel post');
        const chPromptBtns = chPrompt.reply_markup.inline_keyboard.flat();
        assert.ok(
          chPromptBtns.some((b) => b.callback_data === 'job:ch_closed:1'),
        );
        assert.ok(
          chPromptBtns.some((b) => b.callback_data === 'job:ch_delete:1'),
        );

        // 10. Admin checks /applicants 1 and closes job 1 with channel post choices.
        message('/applicants 1', { from: ADMIN });
        const [listMsg] = await settle();
        assert.match(listMsg.text, /Applicants for Job #1/);
        assert.match(listMsg.text, /Approved/);
        assert.match(listMsg.text, /Rejected/);
        message('/closejob 1', { from: ADMIN });
        const closeReply = (await settle()).at(-1);
        assert.match(closeReply.text, /Closed job #1/);
        const closeBtns = closeReply.reply_markup.inline_keyboard.flat();
        assert.ok(closeBtns.some((b) => b.callback_data === 'job:ch_closed:1'));
        assert.ok(closeBtns.some((b) => b.callback_data === 'job:ch_delete:1'));

        // Non-admin cannot edit or delete the channel post.
        callback(5, 'job:ch_closed:1', sent(closeReply));
        callback(5, 'job:ch_delete:1', sent(closeReply));
        assert.deepEqual(
          (await settle()).map((c) => c.method),
          ['answerCallbackQuery', 'answerCallbackQuery'],
        );

        // Admin edits channel post to mark it CLOSED.
        callback(ADMIN, 'job:ch_closed:1', sent(closeReply));
        const closedEditCalls = await settle();
        const chClosedEdit = closedEditCalls.find(
          (c) => c.method === 'editMessageText' && c.chat_id === '@devwitheyob',
        );
        assert.ok(chClosedEdit);
        assert.equal(chClosedEdit.message_id, 999);
        assert.match(chClosedEdit.text, /\[CLOSED\]/);
        assert.match(chClosedEdit.text, /This position has been filled/);
        assert.equal(chClosedEdit.reply_markup, undefined);

        // Admin deletes the channel post and clears channelMessageId in DB.
        callback(ADMIN, 'job:ch_delete:1', sent(chPrompt));
        const delCalls = await settle();
        const chDel = delCalls.find(
          (c) => c.method === 'deleteMessage' && c.chat_id === '@devwitheyob',
        );
        assert.ok(chDel);
        assert.equal(chDel.message_id, 999);
        assert.equal(
          sql(
            'SELECT coalesce("channelMessageId"::text, \'\') FROM "Job" WHERE id = 1',
          ),
          '',
        );

        // 11. Non-admin can submit a job for admin approval; approving posts it to the channel.
        message('/postjob Frontend Dev | Remote | Build React UI', { from: 5 });
        const subJobCalls = await settle();
        const jobReview = subJobCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === ADMIN,
        );
        assert.ok(jobReview);
        assert.match(jobReview.text, /Job submission #/);
        assert.match(jobReview.text, /Frontend Dev/);
        const approveJobBtn = jobReview.reply_markup.inline_keyboard
          .flat()
          .find((b) => b.callback_data.startsWith('sub:approve:'));
        assert.ok(approveJobBtn);
        callback(ADMIN, approveJobBtn.callback_data, sent(jobReview));
        const approveJobCalls = await settle();
        // Approving a job does NOT auto-post to the channel — it asks for confirmation first.
        assert.equal(
          approveJobCalls.some(
            (c) => c.method === 'sendMessage' && c.chat_id === '@devwitheyob',
          ),
          false,
        );
        const frontendJobId = Number(
          sql('SELECT id FROM "Job" WHERE title = \'Frontend Dev\''),
        );
        assert.equal(
          sql(
            `SELECT coalesce("channelMessageId"::text, '') FROM "Job" WHERE id = ${frontendJobId}`,
          ),
          '',
        );
        const approveConfirmEdit = approveJobCalls.find(
          (c) => c.method === 'editMessageText' && c.chat_id === ADMIN,
        );
        assert.ok(approveConfirmEdit);
        assert.match(
          approveConfirmEdit.text,
          /Would you like to post this job to @devwitheyob\?/,
        );
        const confirmBtns =
          approveConfirmEdit.reply_markup.inline_keyboard.flat();
        assert.ok(
          confirmBtns.some(
            (b) => b.callback_data === `job:publish:${frontendJobId}`,
          ),
        );
        assert.ok(
          confirmBtns.some(
            (b) => b.callback_data === `job:tease:${frontendJobId}`,
          ),
        );
        assert.ok(
          confirmBtns.some(
            (b) => b.callback_data === `job:ch_keep:${frontendJobId}`,
          ),
        );
        assert.equal(
          sql('SELECT status FROM "Job" WHERE title = \'Frontend Dev\''),
          'open',
        );
        assert.equal(
          sql('SELECT "postedById" FROM "Job" WHERE title = \'Frontend Dev\''),
          '5',
        );
        const posterLiveDm = approveJobCalls.find(
          (c) =>
            c.method === 'sendMessage' &&
            c.chat_id === 5 &&
            /approved and is now live/.test(c.text),
        );
        assert.ok(posterLiveDm, 'job poster should be notified when live');

        // Admin confirms publishing Job #2 to the channel -> single "Apply Now" button.
        callback(
          ADMIN,
          `job:publish:${frontendJobId}`,
          sent(approveConfirmEdit),
        );
        const chConfirmCalls = await settle();
        const chJob2 = chConfirmCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === '@devwitheyob',
        );
        assert.ok(chJob2);
        assert.match(chJob2.text, /Hiring: Frontend Dev/);
        assert.equal(chJob2.reply_markup.inline_keyboard.length, 1);
        assert.equal(
          chJob2.reply_markup.inline_keyboard[0][0].text,
          '📄 Apply Now',
        );
        assert.equal(
          chJob2.reply_markup.inline_keyboard[0][0].url,
          `https://t.me/tv_bot?start=apply-${frontendJobId}`,
        );
        assert.equal(
          sql(
            `SELECT "channelMessageId" FROM "Job" WHERE id = ${frontendJobId}`,
          ),
          '999',
        );

        // 12. Applicant 30 applies to community job #2 -> BOTH poster (5) and admin (42) receive the CV.
        message(`/start apply-${frontendJobId}`, { from: 30 });
        const [feCard] = await settle();
        callback(30, `job:apply:${frontendJobId}`, sent(feCard));
        await settle();
        message(undefined, {
          from: 30,
          document: {
            file_id: 'cv30_job2',
            file_name: 'frontend_cv.pdf',
            mime_type: 'application/pdf',
            file_size: 42000,
          },
        });
        assert.match((await settle())[0].text, /CV received/);
        message('React portfolio ready', { from: 30 });
        const feAppCalls = await settle();
        const feDocs = feAppCalls.filter((c) => c.method === 'sendDocument');
        assert.equal(feDocs.length, 2);
        const adminFeDoc = feDocs.find((c) => c.chat_id === ADMIN);
        const posterFeDoc = feDocs.find((c) => c.chat_id === 5);
        assert.ok(adminFeDoc && adminFeDoc.document === 'cv30_job2');
        assert.ok(posterFeDoc && posterFeDoc.document === 'cv30_job2');
        assert.match(adminFeDoc.caption, /Application #4/);
        assert.match(posterFeDoc.caption, /Application #4/);
        assert.ok(
          feAppCalls.some(
            (c) =>
              c.chat_id === 30 &&
              /Both the job poster and Eyob have received your CV/.test(c.text),
          ),
        );

        // 13. Unrelated user 31 cannot manage Job #2 or approve Application #4.
        message(`/applicants ${frontendJobId}`, { from: 31 });
        message(`/closejob ${frontendJobId}`, { from: 31 });
        assert.ok(
          (await settle()).every((c) =>
            /do not know that command/.test(c.text),
          ),
        );
        callback(31, 'app:approve:4', sent(posterFeDoc));
        assert.deepEqual(
          (await settle()).map((c) => c.method),
          ['answerCallbackQuery'],
        );

        // 14. Job poster (5) CAN view /applicants for their job and approve with note; admin gets sync DM.
        message(`/applicants ${frontendJobId}`, { from: 5 });
        const [posterList] = await settle();
        assert.match(posterList.text, /Applicants for Job #2/);
        assert.match(posterList.text, /#4/);
        callback(5, 'app:approve_msg:4', sent(posterFeDoc));
        assert.match((await settle()).at(-1).text, /approval message/);
        message('Great React projects!', { from: 5 });
        const posterApprCalls = await settle();
        const feApprDm = posterApprCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === 30,
        );
        assert.match(feApprDm.text, /Note from the job poster:/);
        assert.match(feApprDm.text, /Great React projects!/);
        const adminSyncDm = posterApprCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === ADMIN,
        );
        assert.ok(adminSyncDm);
        assert.match(adminSyncDm.text, /Job poster.*approved Application #4/);
        const syncBtns = adminSyncDm.reply_markup.inline_keyboard.flat();
        assert.ok(syncBtns.some((b) => b.callback_data === 'job:ch_closed:2'));
        assert.ok(syncBtns.some((b) => b.callback_data === 'job:ch_delete:2'));

        // 15. Admin tapping Reject on stale card sees Already approved and does NOT overwrite or DM user 30.
        callback(ADMIN, 'app:reject:4', sent(adminFeDoc));
        const staleCalls = await settle();
        assert.ok(
          staleCalls.some(
            (c) =>
              c.method === 'answerCallbackQuery' &&
              /Already approved/.test(c.text),
          ),
        );
        assert.equal(
          staleCalls.some((c) => c.chat_id === 30),
          false,
        );
        assert.equal(
          sql('SELECT status FROM "JobApplication" WHERE id = 4'),
          'approved',
        );

        // 16. Delivery resilience: if job poster (5) blocks the bot, admin STILL gets the CV.
        unreachable = 5;
        message(`/start apply-${frontendJobId}`, { from: 31 });
        const [feCard31] = await settle();
        callback(31, `job:apply:${frontendJobId}`, sent(feCard31));
        await settle();
        message(undefined, {
          from: 31,
          document: {
            file_id: 'cv31_job2',
            file_name: 'cv31_fe.pdf',
            mime_type: 'application/pdf',
            file_size: 25000,
          },
        });
        const [cvAck31Fe] = await settle();
        callback(31, 'job:skipnote:2', sent(cvAck31Fe));
        const resilientCalls = await settle();
        unreachable = null;
        assert.ok(
          resilientCalls.some(
            (c) =>
              c.method === 'sendDocument' &&
              c.chat_id === ADMIN &&
              c.document === 'cv31_job2',
          ),
        );
        assert.ok(
          resilientCalls.some(
            (c) =>
              c.method === 'sendMessage' &&
              c.chat_id === 31 &&
              /Application submitted/.test(c.text),
          ),
        );

        assert.equal(sql('SELECT status FROM "Job" WHERE id = 1'), 'closed');
        callback(30, 'job:apply:1', sent(jobCard));
        assert.match((await settle())[0].text, /no longer accepting/);
      },
    'inline mode shares articles, resources, jobs and projects in any chat':
      async () => {
        // Empty query returns a mix of articles, resources, and projects.
        inlineQuery('');
        const [empty] = await settle();
        assert.equal(empty.method, 'answerInlineQuery');
        assert.ok(empty.results.length >= 3);
        assert.equal(empty.button.start_parameter, 'start');

        // Article search
        inlineQuery('go');
        const [art] = await settle();
        const foundArt = art.results.find((r) => r.id.startsWith('art:'));
        assert.ok(foundArt, 'should include matching article');
        assert.equal(
          foundArt.reply_markup.inline_keyboard[0][0].url,
          'https://t.me/devwitheyob/10',
        );

        // Resource search
        inlineQuery('DDIA');
        const [res] = await settle();
        const foundRes = res.results.find((r) => r.id.startsWith('res:'));
        assert.ok(foundRes, 'should include matching resource');
        assert.match(foundRes.title, /DDIA/);
        assert.equal(
          foundRes.reply_markup.inline_keyboard[1][0].url,
          'https://t.me/tv_bot?start=resources',
        );

        // Project search
        inlineQuery('RemConnect');
        const [proj] = await settle();
        const foundProj = proj.results.find((r) => r.id.startsWith('proj:'));
        assert.ok(foundProj, 'should include matching project');
        assert.match(foundProj.title, /RemConnect/);

        // No-match query answers cleanly with empty results.
        inlineQuery('zzzznomatch');
        const [none] = await settle();
        assert.equal(none.method, 'answerInlineQuery');
        assert.deepEqual(none.results, []);
      },
    'personal bookmarks save, toggle, isolate users, and skip deleted items':
      async () => {
        // 1. Empty /saved state for user 5.
        message('/saved', { from: 5 });
        const [empty] = await settle();
        assert.match(empty.text, /Nothing saved yet!/);
        assert.ok(
          empty.reply_markup.inline_keyboard
            .flat()
            .some((b) => b.callback_data === 'res:home'),
        );

        // 2. Search an article and toggle save -> unsave -> save.
        message('what about go', { from: 5 });
        const [articleMsg] = await settle();
        const postBtn = articleMsg.reply_markup.inline_keyboard
          .flat()
          .find((b) => b.callback_data.startsWith('bm:toggle:post:'));
        assert.ok(postBtn);
        const articleCbMsg = {
          ...sent(articleMsg, 201),
          reply_markup: articleMsg.reply_markup,
        };
        callback(5, postBtn.callback_data, articleCbMsg);
        const savePostCalls = await settle();
        const savedEdit = savePostCalls.find(
          (c) => c.method === 'editMessageReplyMarkup',
        );
        assert.ok(savedEdit);
        assert.match(savedEdit.reply_markup.inline_keyboard[0][0].text, /^✅ /);

        // Unsave flips back to 🔖.
        const savedStateMsg = {
          ...articleCbMsg,
          reply_markup: savedEdit.reply_markup,
        };
        callback(5, postBtn.callback_data, savedStateMsg);
        const unsavedEdit = (await settle()).find(
          (c) => c.method === 'editMessageReplyMarkup',
        );
        assert.match(
          unsavedEdit.reply_markup.inline_keyboard[0][0].text,
          /^🔖 /,
        );

        // Save again so it appears in /saved.
        callback(5, postBtn.callback_data, {
          ...articleCbMsg,
          reply_markup: unsavedEdit.reply_markup,
        });
        await settle();

        // 3. Save a resource (DDIA in books) from category view.
        message('📚 Resources', { from: 5 });
        const [resHome] = await settle();
        callback(5, 'res:cat:books:0', sent(resHome, 202));
        const resCatMsg = (await settle()).find(
          (c) => c.method === 'editMessageText',
        );
        const resBtn = resCatMsg.reply_markup.inline_keyboard
          .flat()
          .find((b) => b.callback_data.startsWith('bm:toggle:resource:'));
        assert.ok(resBtn);
        callback(5, resBtn.callback_data, {
          ...sent(resCatMsg, 202),
          reply_markup: resCatMsg.reply_markup,
        });
        const resEdit = (await settle()).find(
          (c) => c.method === 'editMessageReplyMarkup',
        );
        assert.ok(resEdit);
        assert.ok(
          resEdit.reply_markup.inline_keyboard
            .flat()
            .some(
              (b) =>
                b.callback_data === resBtn.callback_data &&
                b.text.startsWith('✅ '),
            ),
        );

        // 4. Save a job from its card (/start apply-1).
        message('/start apply-1', { from: 5 });
        const [jobMsg] = await settle();
        const jobBtn = jobMsg.reply_markup.inline_keyboard
          .flat()
          .find((b) => b.callback_data === 'bm:toggle:job:1');
        assert.ok(jobBtn);
        assert.equal(jobBtn.text, '🔖 Save job');
        callback(5, 'bm:toggle:job:1', {
          ...sent(jobMsg, 203),
          reply_markup: jobMsg.reply_markup,
        });
        const jobEdit = (await settle()).find(
          (c) => c.method === 'editMessageReplyMarkup',
        );
        assert.ok(
          jobEdit.reply_markup.inline_keyboard
            .flat()
            .some(
              (b) =>
                b.callback_data === 'bm:toggle:job:1' &&
                b.text === '✅ Saved job',
            ),
        );

        // 5. User 5 sees all 3 saved items; User 99 sees an empty list.
        message('/saved', { from: 5 });
        const [savedList] = await settle();
        assert.match(savedList.text, /Your Saved List<\/b> \(3\)/);
        assert.match(savedList.text, /Read that/);
        assert.match(savedList.text, /DDIA/);
        assert.match(savedList.text, /Closed/);

        message('/saved', { from: 99 });
        const [otherList] = await settle();
        assert.match(otherList.text, /Nothing saved yet!/);

        // 6. User 99 cannot delete User 5's bookmark; User 5 can.
        const removeJobBtn = savedList.reply_markup.inline_keyboard
          .flat()
          .find(
            (b) =>
              b.text === '🗑️ Remove' && b.callback_data.startsWith('bm:del:'),
          );
        assert.ok(removeJobBtn);
        callback(99, removeJobBtn.callback_data, sent(otherList, 204));
        await settle();
        assert.equal(sql('SELECT count(*) FROM "Bookmark"'), '3');

        callback(5, removeJobBtn.callback_data, sent(savedList, 205));
        const afterRemove = (await settle()).find(
          (c) => c.method === 'editMessageText',
        );
        assert.match(afterRemove.text, /Your Saved List<\/b> \(2\)/);
        assert.doesNotMatch(afterRemove.text, /Closed/);

        // 7. Deleting the underlying resource does not break /saved.
        const savedResId = Number(resBtn.callback_data.split(':').pop());
        sql(`DELETE FROM "Resource" WHERE id = ${savedResId}`);
        message('/saved', { from: 5 });
        const [afterDbDelete] = await settle();
        assert.match(afterDbDelete.text, /Your Saved List<\/b> \(1\)/);
        assert.match(afterDbDelete.text, /Read that/);
        assert.doesNotMatch(afterDbDelete.text, /DDIA/);
      },
    'weekly recap generates once with AI, caches for everyone, and posts once':
      async () => {
        // Add a fresh resource so the last-7-days recap has content without changing Post count.
        message(
          '/addresource videos | Weekly Demo | https://youtu.be/demo | Great talk',
          { from: ADMIN },
        );
        await settle();

        asked.length = 0;
        geminiReply = 'This week covered Weekly Demo and fresh quizzes.';

        // 1. Admin runs /recap -> generates once with Gemini and caches it.
        message('/recap', { from: ADMIN });
        const [adminRecap] = await settle();
        assert.equal(asked.length, 1);
        assert.match(adminRecap.text, /This week on @devwitheyob/);
        assert.match(
          adminRecap.text,
          /This week covered Weekly Demo and fresh quizzes\./,
        );
        assert.match(adminRecap.text, /Weekly Demo/);
        const postBtn = adminRecap.reply_markup.inline_keyboard
          .flat()
          .find((b) => b.callback_data.startsWith('recap:post:'));
        assert.ok(postBtn);
        assert.equal(sql('SELECT count(*) FROM "WeeklyRecap"'), '1');

        // 2. Two subscribers run /recap -> zero extra Gemini calls, identical cached message.
        message('/recap', { from: 5 });
        const [sub1] = await settle();
        message('/recap', { from: 99 });
        const [sub2] = await settle();
        assert.equal(asked.length, 1);
        assert.equal(sub1.text, adminRecap.text);
        assert.equal(sub2.text, adminRecap.text);

        // 3. Non-admin cannot post/regenerate/discard via recap buttons.
        const previewMsg = sent(adminRecap, 301);
        callback(5, postBtn.callback_data, previewMsg);
        const blockedCalls = await settle();
        assert.equal(
          blockedCalls.filter((c) => c.chat_id === '@devwitheyob').length,
          0,
        );

        // 4. Regenerating when AI fails falls back cleanly to a deterministic 1-sentence summary.
        const regenBtn = adminRecap.reply_markup.inline_keyboard
          .flat()
          .find((b) => b.callback_data.startsWith('recap:regen:'));
        assert.ok(regenBtn);
        geminiReply = 'QUOTA';
        callback(ADMIN, regenBtn.callback_data, previewMsg);
        const regenEdit = (await settle()).find(
          (c) => c.method === 'editMessageText',
        );
        assert.ok(regenEdit);
        assert.match(regenEdit.text, /This week on @devwitheyob:/);
        assert.match(
          regenEdit.text,
          /1 open job, 2 resources, and 5 new interview quizzes/,
        );

        // 5. Admin posts to channel; double-tap does not post twice.
        callback(ADMIN, postBtn.callback_data, previewMsg);
        const postCalls = await settle();
        const channelPosts = postCalls.filter(
          (c) => c.method === 'sendMessage' && c.chat_id === '@devwitheyob',
        );
        assert.equal(channelPosts.length, 1);
        assert.doesNotMatch(
          channelPosts[0].text,
          /Join my TechVibe community bot/,
        );
        assert.equal(
          channelPosts[0].reply_markup.inline_keyboard[0][0].url,
          'https://t.me/tv_bot',
        );

        callback(ADMIN, postBtn.callback_data, previewMsg);
        const secondCalls = await settle();
        assert.equal(
          secondCalls.filter((c) => c.chat_id === '@devwitheyob').length,
          0,
        );

        // 6. Discard button deletes a preview message.
        const discardBtn = adminRecap.reply_markup.inline_keyboard
          .flat()
          .find((b) => b.callback_data.startsWith('recap:discard:'));
        assert.ok(discardBtn);
        callback(ADMIN, discardBtn.callback_data, previewMsg);
        assert.ok((await settle()).some((c) => c.method === 'deleteMessage'));

        geminiReply = null;
      },
    'bot users are alerted on new resources and jobs, with mute and auto-disable':
      async () => {
        // Ensure users 5 and 99 are known subscribers (and user 77 is blocked).
        message('/saved', { from: 5 });
        message('/saved', { from: 99 });
        message('/saved', { from: 77 });
        await settle();

        // 1. Adding a resource notifies users 5, 99; blocked user 77 is auto-muted.
        unreachable = 77;
        message(
          '/addresource links | Alert Test Resource | https://example.com/r',
          { from: ADMIN },
        );
        const resAlerts = await settle();
        unreachable = null;
        const resAlert5 = resAlerts.find(
          (c) => c.method === 'sendMessage' && c.chat_id === 5,
        );
        assert.ok(resAlert5);
        assert.match(resAlert5.text, /New Resource Added/);
        assert.match(resAlert5.text, /Alert Test Resource/);
        assert.equal(
          sql(
            'SELECT "alertsEnabled" FROM "BotSubscriber" WHERE "userId" = 77',
          ),
          'f',
        );

        // 2. Posting a job on the channel alerts users with direct channel post URL.
        message('/postjob Cloud Engineer | Remote | AWS & Docker', {
          from: ADMIN,
        });
        const [jobPrev1] = await settle();
        callback(
          ADMIN,
          jobPrev1.reply_markup.inline_keyboard[0][0].callback_data,
          sent(jobPrev1),
        );
        const chJobAlerts = await settle();
        const chAlert5 = chJobAlerts.find(
          (c) => c.method === 'sendMessage' && c.chat_id === 5,
        );
        assert.ok(chAlert5);
        assert.match(chAlert5.text, /New Job Posted on @devwitheyob/);
        assert.equal(
          chAlert5.reply_markup.inline_keyboard[0][0].url,
          'https://t.me/devwitheyob/999',
        );

        // 3. Keeping a job in bot only alerts users with details + Check @devwitheyob button.
        message('/postjob QA Engineer | Addis | Manual & automated tests', {
          from: ADMIN,
        });
        const [jobPrev2] = await settle();
        callback(
          ADMIN,
          jobPrev2.reply_markup.inline_keyboard[1][0].callback_data,
          sent(jobPrev2),
        );
        const botJobAlerts = await settle();
        const botAlert5 = botJobAlerts.find(
          (c) => c.method === 'sendMessage' && c.chat_id === 5,
        );
        assert.ok(botAlert5);
        assert.match(botAlert5.text, /Manual &amp; automated tests/);
        assert.equal(
          botAlert5.reply_markup.inline_keyboard[0][1].url,
          'https://t.me/devwitheyob',
        );

        // 4. User 5 mutes alerts -> stops future alerts while user 99 still gets them.
        callback(5, 'alert:mute', {
          ...sent(botAlert5, 401),
          reply_markup: botAlert5.reply_markup,
        });
        await settle();
        message('/addresource books | Muted Check | https://example.com/b', {
          from: ADMIN,
        });
        const afterMute = await settle();
        assert.equal(
          afterMute.some((c) => c.method === 'sendMessage' && c.chat_id === 5),
          false,
        );
        assert.equal(
          afterMute.some((c) => c.method === 'sendMessage' && c.chat_id === 99),
          true,
        );

        // 5. Already-created bot-only job (QA Engineer) can be teased OR posted to channel later.
        const qaId = Number(
          sql('SELECT id FROM "Job" WHERE title = \'QA Engineer\''),
        );
        message(`/start apply-${qaId}`, { from: ADMIN });
        const [qaCard] = await settle();
        const qaBtns = qaCard.reply_markup.inline_keyboard.flat();
        assert.ok(
          qaBtns.some((b) => b.callback_data === `job:publish:${qaId}`),
        );
        assert.ok(qaBtns.some((b) => b.callback_data === `job:tease:${qaId}`));

        // Non-admin cannot trigger tease.
        callback(5, `job:tease:${qaId}`, sent(qaCard));
        assert.deepEqual(
          (await settle()).map((c) => c.method),
          ['answerCallbackQuery'],
        );

        // Admin sends teaser to channel.
        callback(ADMIN, `job:tease:${qaId}`, sent(qaCard));
        const teaseCalls = await settle();
        const chTease = teaseCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === '@devwitheyob',
        );
        assert.ok(chTease);
        assert.match(chTease.text, /New Job on the Bot — Go Check It Out!/);
        assert.doesNotMatch(chTease.text, /Join my TechVibe community bot/);
        assert.equal(chTease.reply_markup.inline_keyboard.length, 1);
        assert.equal(
          chTease.reply_markup.inline_keyboard[0][0].text,
          '📄 Check Job & Apply on Bot',
        );
        assert.equal(
          chTease.reply_markup.inline_keyboard[0][0].url,
          `https://t.me/tv_bot?start=apply-${qaId}`,
        );

        // Admin creates a bot-only job, then posts the FULL job to the channel later.
        message('/postjob Go Engineer | Remote | Build distributed APIs', {
          from: ADMIN,
        });
        const [goPrev] = await settle();
        callback(
          ADMIN,
          goPrev.reply_markup.inline_keyboard[1][0].callback_data,
          sent(goPrev),
        );
        await settle();
        const goId = Number(
          sql('SELECT id FROM "Job" WHERE title = \'Go Engineer\''),
        );
        message(`/start apply-${goId}`, { from: ADMIN });
        const [goCard] = await settle();
        callback(ADMIN, `job:publish:${goId}`, sent(goCard));
        const laterPub = await settle();
        const chGo = laterPub.find(
          (c) => c.method === 'sendMessage' && c.chat_id === '@devwitheyob',
        );
        assert.ok(chGo);
        assert.match(chGo.text, /Hiring: Go Engineer/);
        assert.equal(chGo.reply_markup.inline_keyboard.length, 1);
        assert.equal(
          sql(`SELECT "channelMessageId" FROM "Job" WHERE id = ${goId}`),
          '999',
        );

        // /closejob <id> edit marks the channel post CLOSED; delete removes it.
        message(`/closejob ${goId} edit`, { from: ADMIN });
        const goEditCalls = await settle();
        const goChEdit = goEditCalls.find(
          (c) => c.method === 'editMessageText' && c.chat_id === '@devwitheyob',
        );
        assert.ok(goChEdit);
        assert.match(goChEdit.text, /\[CLOSED\]/);
        assert.equal(
          sql(`SELECT status FROM "Job" WHERE id = ${goId}`),
          'closed',
        );

        message(`/closejob ${goId} delete`, { from: ADMIN });
        const goDelCalls = await settle();
        assert.ok(
          goDelCalls.some(
            (c) =>
              c.method === 'deleteMessage' &&
              c.chat_id === '@devwitheyob' &&
              c.message_id === 999,
          ),
        );
        assert.equal(
          sql(
            `SELECT coalesce("channelMessageId"::text, '') FROM "Job" WHERE id = ${goId}`,
          ),
          '',
        );
      },
    'in a group it answers only /ask, by pointing to private': async () => {
      const chat = { id: -5, type: 'supergroup' };
      message('go', { chat });
      message(undefined, { chat, photo: [] });
      assert.deepEqual(await settle(), []);
      message('/ask Who?', { chat });
      const calls = await settle();
      assert.equal(calls.length, 1);
      assert.match(calls[0].text, /t\.me\/tv_bot\?start=ask/);
    },
    'health endpoint, security headers, and secret-free job drafts work':
      async () => {
        const res = await fetch('http://127.0.0.1:19500/bot/health');
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
        assert.equal(res.headers.get('x-frame-options'), 'DENY');
        assert.equal(res.headers.get('x-powered-by'), null);
        const health = await res.json();
        assert.equal(health.status, 'ok');
        assert.ok(health.updatesHandled > 0);
        assert.ok(health.dbPingMs >= 0);

        const jobsBefore = sql('SELECT count(*) FROM "Job"');
        message(`/postjob Dev | Remote | Key ghp_${'a1'.repeat(18)}`, {
          from: ADMIN,
        });
        const [rejected] = await settle();
        assert.match(rejected.text, /a GitHub token/);
        assert.equal(sql('SELECT count(*) FROM "Job"'), jobsBefore);
      },
    'private API routes need the key': async () => {
      const call = async (path, init) =>
        (await fetch(`http://127.0.0.1:19500${path}`, init)).status;
      const key = { headers: { 'x-admin-key': 'secret' } };
      assert.equal(await call('/posts'), 200);
      assert.equal(await call('/posts', { method: 'DELETE' }), 401);
      assert.equal(await call('/message'), 401);
      assert.equal(await call('/message/1', { method: 'PATCH' }), 401);
      assert.equal(await call('/message/1', { method: 'DELETE' }), 401);
      assert.equal(
        await call('/message', { headers: { 'x-admin-key': 'no' } }),
        401,
      );
      assert.equal(await call('/message', key), 200);
      assert.equal(sql('SELECT count(*) FROM "Post"'), '1');
    },
    'jobs HTTP API creates external-apply jobs, asks confirmation before posting, closes and deletes':
      async () => {
        const base = 'http://127.0.0.1:19500';
        const auth = {
          'content-type': 'application/json',
          'x-admin-key': 'secret',
        };

        // Public list returns serialized jobs without raw postedById.
        const listRes = await fetch(`${base}/jobs`);
        assert.equal(listRes.status, 200);
        const listData = await listRes.json();
        assert.ok(Array.isArray(listData));
        assert.ok(listData.every((j) => !('postedById' in j)));

        // Unauthenticated POST is rejected.
        const noAuthPost = await fetch(`${base}/jobs`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            title: 'Rust Dev',
            location: 'Remote',
            details: 'Build services',
          }),
        });
        assert.equal(noAuthPost.status, 401);

        // Invalid applyUrl is rejected.
        const badUrlRes = await fetch(`${base}/jobs`, {
          method: 'POST',
          headers: auth,
          body: JSON.stringify({
            title: 'Rust Dev',
            location: 'Remote',
            details: 'Build services',
            applyUrl: 'javascript:alert(1)',
          }),
        });
        assert.equal(badUrlRes.status, 400);

        // Secret in details is rejected.
        const secretRes = await fetch(`${base}/jobs`, {
          method: 'POST',
          headers: auth,
          body: JSON.stringify({
            title: 'Rust Dev',
            location: 'Remote',
            details: `Token ghp_${'a1'.repeat(18)}`,
          }),
        });
        assert.equal(secretRes.status, 400);

        // Valid POST creates open job, does NOT auto-post to channel, and DMs admin for confirmation.
        const createRes = await fetch(`${base}/jobs`, {
          method: 'POST',
          headers: auth,
          body: JSON.stringify({
            title: 'Rust Dev',
            location: 'Remote',
            details: 'Build fast APIs',
            compensation: '$2000',
            deadline: 'Feb 15',
            applyUrl: 'https://jobs.example.com/rust-dev',
          }),
        });
        assert.equal(createRes.status, 201);
        const created = await createRes.json();
        assert.equal(created.applyUrl, 'https://jobs.example.com/rust-dev');
        assert.equal(created.status, 'open');
        assert.equal(created.channelMessageId, null);
        assert.equal(
          created.botApplyLink,
          `https://t.me/tv_bot?start=apply-${created.id}`,
        );
        assert.equal('postedById' in created, false);

        const apiCreateCalls = await settle();
        assert.equal(
          apiCreateCalls.some(
            (c) => c.method === 'sendMessage' && c.chat_id === '@devwitheyob',
          ),
          false,
        );
        const adminConfirmDm = apiCreateCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === ADMIN,
        );
        assert.ok(adminConfirmDm);
        assert.match(adminConfirmDm.text, /New job added via API/);
        const apiBtns = adminConfirmDm.reply_markup.inline_keyboard.flat();
        assert.ok(
          apiBtns.some((b) => b.callback_data === `job:publish:${created.id}`),
        );
        assert.ok(
          apiBtns.some((b) => b.callback_data === `job:tease:${created.id}`),
        );
        assert.ok(
          apiBtns.some((b) => b.callback_data === `job:ch_keep:${created.id}`),
        );

        // Admin confirms publishing -> single "Apply Now" button pointing to bot.
        callback(ADMIN, `job:publish:${created.id}`, sent(adminConfirmDm));
        const pubApiCalls = await settle();
        const chRust = pubApiCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === '@devwitheyob',
        );
        assert.ok(chRust);
        assert.equal(chRust.reply_markup.inline_keyboard.length, 1);
        assert.equal(
          chRust.reply_markup.inline_keyboard[0][0].text,
          '📄 Apply Now',
        );
        assert.equal(
          chRust.reply_markup.inline_keyboard[0][0].url,
          `https://t.me/tv_bot?start=apply-${created.id}`,
        );

        // Subscriber opening the bot sees the external apply link button (NOT Send CV).
        message(`/start apply-${created.id}`, { from: 30 });
        const [rustCard] = await settle();
        assert.match(rustCard.text, /External application:/);
        const rustBtns = rustCard.reply_markup.inline_keyboard.flat();
        assert.ok(
          rustBtns.some((b) => b.url === 'https://jobs.example.com/rust-dev'),
        );
        assert.equal(
          rustBtns.some((b) => b.callback_data === `job:apply:${created.id}`),
          false,
        );

        // GET /jobs/:id returns channel info.
        const getRes = await fetch(`${base}/jobs/${created.id}`);
        assert.equal(getRes.status, 200);
        const fetched = await getRes.json();
        assert.equal(fetched.channelMessageId, 999);
        assert.equal(fetched.channelPostLink, 'https://t.me/devwitheyob/999');

        // PATCH /jobs/:id/close requires key, closes and edits channel post to [CLOSED].
        assert.equal(
          (
            await fetch(`${base}/jobs/${created.id}/close`, {
              method: 'PATCH',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ channelAction: 'edit' }),
            })
          ).status,
          401,
        );
        const closeRes = await fetch(`${base}/jobs/${created.id}/close`, {
          method: 'PATCH',
          headers: auth,
          body: JSON.stringify({ channelAction: 'edit' }),
        });
        assert.equal(closeRes.status, 200);
        const closedJob = await closeRes.json();
        assert.equal(closedJob.status, 'closed');
        const closeApiCalls = await settle();
        assert.ok(
          closeApiCalls.some(
            (c) =>
              c.method === 'editMessageText' &&
              c.chat_id === '@devwitheyob' &&
              /\[CLOSED\]/.test(c.text),
          ),
        );

        // DELETE /jobs/:id requires key, deletes channel post and removes DB row.
        assert.equal(
          (await fetch(`${base}/jobs/${created.id}`, { method: 'DELETE' }))
            .status,
          401,
        );
        const delRes = await fetch(`${base}/jobs/${created.id}`, {
          method: 'DELETE',
          headers: auth,
        });
        assert.equal(delRes.status, 200);
        const delApiCalls = await settle();
        assert.ok(
          delApiCalls.some(
            (c) =>
              c.method === 'deleteMessage' &&
              c.chat_id === '@devwitheyob' &&
              c.message_id === 999,
          ),
        );
        assert.equal((await fetch(`${base}/jobs/${created.id}`)).status, 404);
      },
    'separated job tracks (hiring CV vs shared external links), sharing, and lifecycle audit':
      async () => {
        const base = 'http://127.0.0.1:19500';
        const auth = {
          'content-type': 'application/json',
          'x-admin-key': 'secret',
        };

        // 1. Whitespace-only title is rejected by POST /jobs (audit fix #8).
        const emptyTitleRes = await fetch(`${base}/jobs`, {
          method: 'POST',
          headers: auth,
          body: JSON.stringify({
            title: '   ',
            location: 'Remote',
            details: 'Build things',
          }),
        });
        assert.equal(emptyTitleRes.status, 400);

        // 2. Non-admin (fresh user 12) taps Share a Job Link (External): missing link is rejected, valid link queues for approval.
        message('💼 Jobs', { from: 12 });
        const [jobsHome] = await settle();
        assert.match(jobsHome.text, /Hiring Here \(CV in Bot\)/);
        assert.match(jobsHome.text, /Shared Job Links \(External\)/);
        callback(12, 'job:submit:external', sent(jobsHome));
        assert.match((await settle()).at(-1).text, /Share a job link/);
        message('Staff SRE | Remote | Own Kubernetes infra', { from: 12 });
        assert.match(
          (await settle())[0].text,
          /include a valid http:\/\/ or https:\/\/ application link/,
        );
        message(
          'Staff SRE | Remote | Own Kubernetes infra | https://jobs.example.com/sre',
          { from: 12 },
        );
        const subExtCalls = await settle();
        const extReview = subExtCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === ADMIN,
        );
        assert.ok(extReview);
        assert.match(extReview.text, /Job submission #/);
        assert.match(extReview.text, /🔗 External link/);
        assert.match(extReview.text, /https:\/\/jobs\.example\.com\/sre/);

        // 3. Admin approves -> does NOT auto-post; confirms publish -> single Apply Now button & Job Opportunity header.
        const approveExtBtn = extReview.reply_markup.inline_keyboard
          .flat()
          .find((b) => b.callback_data.startsWith('sub:approve:'));
        callback(ADMIN, approveExtBtn.callback_data, sent(extReview));
        const approveExtCalls = await settle();
        assert.equal(
          approveExtCalls.some(
            (c) => c.method === 'sendMessage' && c.chat_id === '@devwitheyob',
          ),
          false,
        );
        const sreId = Number(
          sql('SELECT id FROM "Job" WHERE title = \'Staff SRE\''),
        );
        const confirmExtEdit = approveExtCalls.find(
          (c) => c.method === 'editMessageText' && c.chat_id === ADMIN,
        );
        assert.ok(
          confirmExtEdit.reply_markup.inline_keyboard
            .flat()
            .some((b) => b.callback_data === `job:publish_link:${sreId}`),
        );

        // Non-admin cannot post open-jobs teaser or full job with external link.
        callback(12, 'job:tease_hub', sent(jobsHome));
        callback(12, `job:publish_link:${sreId}`, sent(confirmExtEdit));
        assert.deepEqual(
          (await settle()).map((c) => c.method),
          ['answerCallbackQuery', 'answerCallbackQuery'],
        );

        callback(ADMIN, `job:publish:${sreId}`, sent(confirmExtEdit));
        const pubExtCalls = await settle();
        const chSre = pubExtCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === '@devwitheyob',
        );
        assert.ok(chSre);
        assert.match(chSre.text, /🔗 <b>Job Opportunity: Staff SRE<\/b>/);
        assert.equal(chSre.reply_markup.inline_keyboard.length, 1);
        assert.equal(
          chSre.reply_markup.inline_keyboard[0][0].text,
          '📄 Apply Now',
        );

        // Admin posts Open Jobs hub teaser to @devwitheyob (single button -> ?start=jobs).
        callback(ADMIN, 'job:tease_hub', sent(jobsHome));
        const hubJobCalls = await settle();
        const chJobsHub = hubJobCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === '@devwitheyob',
        );
        assert.ok(chJobsHub);
        assert.match(chJobsHub.text, /Open Jobs? on the Bot/);
        assert.match(chJobsHub.text, /From @tv_bot/);
        assert.doesNotMatch(chJobsHub.text, /Join my TechVibe community bot/);
        assert.equal(chJobsHub.reply_markup.inline_keyboard.length, 1);
        assert.equal(
          chJobsHub.reply_markup.inline_keyboard[0][0].url,
          'https://t.me/tv_bot?start=jobs',
        );

        // Admin posts an external job WITH its full link + bot attribution directly to @devwitheyob.
        const dataJobRes = await fetch(`${base}/jobs`, {
          method: 'POST',
          headers: auth,
          body: JSON.stringify({
            title: 'Data Engineer',
            location: 'Remote',
            details: 'Python & Airflow pipelines',
            applyUrl: 'https://jobs.example.com/data',
          }),
        });
        assert.equal(dataJobRes.status, 201);
        const dataJob = await dataJobRes.json();
        const dataDm = (await settle()).find(
          (c) => c.method === 'sendMessage' && c.chat_id === ADMIN,
        );
        assert.ok(
          dataDm.reply_markup.inline_keyboard
            .flat()
            .some((b) => b.callback_data === `job:publish_link:${dataJob.id}`),
        );
        callback(ADMIN, `job:publish_link:${dataJob.id}`, sent(dataDm));
        const dataPubCalls = await settle();
        const chData = dataPubCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === '@devwitheyob',
        );
        assert.ok(chData);
        assert.match(chData.text, /https:\/\/jobs\.example\.com\/data/);
        assert.match(chData.text, /Shared from @tv_bot/);
        assert.doesNotMatch(chData.text, /Join my TechVibe community bot/);
        assert.equal(chData.reply_markup.inline_keyboard.length, 1);
        assert.equal(
          chData.reply_markup.inline_keyboard[0][0].text,
          '🔗 Apply Now',
        );
        assert.equal(
          chData.reply_markup.inline_keyboard[0][0].url,
          'https://jobs.example.com/data',
        );

        // Admin teases the external API job on the channel -> button says Get Application Link.
        callback(ADMIN, `job:tease:${dataJob.id}`, sent(dataDm));
        const dataTeaseCalls = await settle();
        const chDataTease = dataTeaseCalls.find(
          (c) => c.method === 'sendMessage' && c.chat_id === '@devwitheyob',
        );
        assert.ok(chDataTease);
        assert.match(
          chDataTease.text,
          /New Job Link on the Bot — Go Check It Out!/,
        );
        assert.doesNotMatch(chDataTease.text, /Join my TechVibe community bot/);
        assert.equal(chDataTease.reply_markup.inline_keyboard.length, 1);
        assert.equal(
          chDataTease.reply_markup.inline_keyboard[0][0].text,
          '🔗 Get Application Link',
        );
        assert.equal(
          chDataTease.reply_markup.inline_keyboard[0][0].url,
          `https://t.me/tv_bot?start=apply-${dataJob.id}`,
        );
        assert.equal(
          (
            await fetch(`${base}/jobs/${dataJob.id}`, {
              method: 'DELETE',
              headers: auth,
            })
          ).status,
          200,
        );
        await settle();

        // 4. Jobs lists separate hiring vs external accurately.
        callback(5, 'job:list:external:0', sent(jobsHome));
        const extListEdit = (await settle()).find(
          (c) => c.method === 'editMessageText',
        );
        assert.match(extListEdit.text, /Shared Job Links \(External\)/);
        assert.ok(
          extListEdit.reply_markup.inline_keyboard
            .flat()
            .some((b) => b.callback_data === `job:view:${sreId}`),
        );
        callback(5, 'job:list:hiring:0', sent(jobsHome));
        const hireListEdit = (await settle()).find(
          (c) => c.method === 'editMessageText',
        );
        assert.match(hireListEdit.text, /Hiring Here \(CV in Bot\)/);
        assert.equal(
          hireListEdit.reply_markup.inline_keyboard
            .flat()
            .some((b) => b.callback_data === `job:view:${sreId}`),
          false,
        );

        // 5. Subscriber card shows external Apply Now + Share button, and NO Send CV button.
        message(`/start apply-${sreId}`, { from: 30 });
        const [sreCard] = await settle();
        const sreBtns = sreCard.reply_markup.inline_keyboard.flat();
        assert.ok(
          sreBtns.some((b) => b.url === 'https://jobs.example.com/sre'),
        );
        assert.ok(
          sreBtns.some(
            (b) =>
              b.text === '📤 Share this job' &&
              b.url?.startsWith('https://t.me/share/url?url='),
          ),
        );
        assert.equal(
          sreBtns.some((b) => b.callback_data === `job:apply:${sreId}`),
          false,
        );

        // 6. Audit guards: job:apply on external job redirects to link (0 apps), /applicants explains external.
        callback(30, `job:apply:${sreId}`, sent(sreCard));
        const redirCalls = await settle();
        assert.ok(
          redirCalls.some((c) =>
            c.reply_markup?.inline_keyboard
              ?.flat()
              .some((b) => b.url === 'https://jobs.example.com/sre'),
          ),
        );
        assert.equal(
          sql(`SELECT count(*) FROM "JobApplication" WHERE "jobId" = ${sreId}`),
          '0',
        );
        message(`/applicants ${sreId}`, { from: ADMIN });
        assert.match((await settle())[0].text, /external application link/);

        // 7. HTTP API ?kind=hiring / ?kind=external filters strictly by track.
        const hiringApi = await (
          await fetch(`${base}/jobs?kind=hiring`)
        ).json();
        const externalApi = await (
          await fetch(`${base}/jobs?kind=external`)
        ).json();
        assert.ok(hiringApi.every((j) => j.kind === 'hiring'));
        assert.ok(externalApi.every((j) => j.kind === 'external'));
        assert.ok(externalApi.some((j) => j.id === sreId));
        assert.equal(
          hiringApi.some((j) => j.id === sreId),
          false,
        );

        // 8. Direct hiring mode rejects external URLs and guides user to Share a Job Link.
        callback(5, 'job:submit:hiring', sent(jobsHome));
        assert.match(
          (await settle()).at(-1).text,
          /Post a job, and get CVs here/,
        );
        message('Backend Go | Remote | APIs | https://jobs.example.com/go', {
          from: 5,
        });
        assert.match(
          (await settle())[0].text,
          /Use "🔗 Share a Job Link \(External\)"/,
        );

        // 9. Closing external job edits channel post to [CLOSED] and removes it from open external list.
        message(`/closejob ${sreId} edit`, { from: ADMIN });
        const closeSreCalls = await settle();
        assert.ok(
          closeSreCalls.some(
            (c) =>
              c.method === 'editMessageText' &&
              c.chat_id === '@devwitheyob' &&
              /\[CLOSED\]/.test(c.text),
          ),
        );
        callback(5, 'job:list:external:0', sent(jobsHome));
        const extAfterClose = (await settle()).find(
          (c) => c.method === 'editMessageText',
        );
        assert.equal(
          extAfterClose.reply_markup.inline_keyboard
            .flat()
            .some((b) => b.callback_data === `job:view:${sreId}`),
          false,
        );
      },
    'a job is shared one question at a time, and sent once': async () => {
      const press = async (data, on) => {
        callback(31, data, on);
        return (await settle()).filter((c) => c.method === 'sendMessage');
      };
      const type = async (text) => {
        message(text, { from: 31 });
        return settle();
      };
      let [screen] = await press(
        'job:submit:external',
        sent({ chat_id: 31, text: 'x' }),
      );
      assert.match(screen.text, /1 of 6/);
      assert.match((await type('no link'))[0].text, /does not look like/);
      // A name that does not exist, so nothing real is opened.
      [screen] = await type('https://jobs.invalid/1');
      assert.match(screen.text, /could not read that page/);
      await type('Go Developer');
      [screen] = await press('form:set:Remote', sent(screen));
      assert.match(screen.text, /4 of 6/);
      await type('Build <fast> APIs');
      await press('form:skip', sent(screen));
      assert.match((await type('someday'))[0].text, /could not read that date/);
      [screen] = await press('form:skip', sent(screen));
      assert.match(screen.text, /Is this right\?/);
      assert.match(screen.text, /Build &lt;fast&gt; APIs/);
      await press('form:edit:title', sent(screen));
      [screen] = await type('Senior Go Developer');
      assert.match(screen.text, /Senior Go Developer/);

      callback(31, 'form:send', sent(screen));
      callback(31, 'form:send', sent(screen));
      const calls = await settle();
      const reviews = calls.filter(
        (c) => c.method === 'sendMessage' && c.chat_id === ADMIN,
      );
      assert.equal(reviews.length, 1);
      assert.match(reviews[0].text, /Senior Go Developer/);
      assert.ok(
        calls.some((c) => c.chat_id === 31 && /helping someone/.test(c.text)),
      );

      // Approved, so they are asked once if their name may be shown.
      const approve = reviews[0].reply_markup.inline_keyboard
        .flat()
        .find((b) => b.callback_data.startsWith('sub:approve:'));
      callback(ADMIN, approve.callback_data, sent(reviews[0]));
      const consent = (await settle()).find(
        (c) => c.chat_id === 31 && /thank you by name/.test(c.text),
      );
      assert.ok(consent);
    },
    'the community table names only people who agreed': async () => {
      const table = async () => {
        message('/community', { from: 31 });
        return (await settle())[0].text;
      };
      let text = await table();
      assert.match(text, /Channel subscribers +1,222/);
      assert.match(text, /People who contributed +\d/);
      assert.doesNotMatch(text, /Top contributors|abebe_dev/);

      callback(31, 'thanks:yes', sent({ chat_id: 31, text: 'x' }));
      await settle();
      text = await table();
      assert.match(text, /🥇 .*abebe_dev.*: 1 job/);
      message('/thanks', { from: ADMIN });
      const [draft] = await settle();
      assert.match(draft.text, /Thank you to everyone/);
      assert.equal(draft.reply_markup.inline_keyboard[0][0].text, 'Post it');

      callback(31, 'thanks:no', sent({ chat_id: 31, text: 'x' }));
      await settle();
      assert.doesNotMatch(await table(), /abebe_dev/);
    },
    'new people choose their jobs, and get only those': async () => {
      const asks = (calls) =>
        calls.find((c) => /Which new jobs/.test(c.text ?? ''));
      for (const id of [32, 33]) {
        message('/start', { from: id });
        assert.ok(asks(await settle()));
      }
      message('/start', { from: 32 });
      assert.equal(asks(await settle()), undefined);

      const on = sent({ chat_id: 32, text: 'x' });
      callback(32, 'pref:match', on);
      callback(32, 'pref:t:design', on);
      // Tapped quickly, one after the other: none is lost.
      callback(32, 'pref:t:testing', on);
      callback(32, 'pref:t:nonsense', on);
      callback(32, 'pref:done', on);
      assert.match(
        (await settle()).findLast((c) => c.method === 'editMessageText').text,
        /You will hear about: <b>✏️ Design, 🧪 Testing &amp; QA<\/b>/,
      );
      callback(33, 'pref:none', sent({ chat_id: 33, text: 'x' }));
      await settle();

      const announce = async (title) => {
        message(`/postjob ${title} | Remote | Good work here`, { from: ADMIN });
        const calls = await settle();
        const id = sql(`SELECT max(id) FROM "Job"`);
        callback(
          ADMIN,
          `job:publish:${id}`,
          sent({ chat_id: ADMIN, text: 'x' }),
        );
        // Alerts go out after the button is answered.
        await sleep(1500);
        const all = [...calls, ...(await settle())];
        const post = all.find(
          (c) => c.method === 'sendMessage' && c.chat_id === '@devwitheyob',
        );
        assert.match(post.text, /Posted:<\/b> <tg-time unix="\d+" format="r">/);
        return all
          .filter((c) => /New Job/.test(c.text ?? ''))
          .map((c) => c.chat_id);
      };
      const backend = await announce('Backend Developer');
      assert.ok(!backend.includes(32) && !backend.includes(33));
      const design = await announce('Product Designer');
      assert.ok(design.includes(32) && !design.includes(33));
    },
    'people still waiting are answered only when the admin says so':
      async () => {
        message('/postjob Waiting Job | Remote | Good work', { from: ADMIN });
        await settle();
        const id = sql(`SELECT id FROM "Job" WHERE title = 'Waiting Job'`);
        sql(
          `INSERT INTO "JobApplication" ("jobId", "applicantId", "applicantName", "cvFileId", "cvFileName") VALUES (${id}, 34, 'A', 'f', 'cv.pdf'), (${id}, 35, 'B', 'f', 'cv.pdf')`,
        );
        message('/applications', { from: 34 });
        assert.match((await settle())[0].text, /Waiting for an answer/);

        message(`/closejob ${id}`, { from: ADMIN });
        const closed = await settle();
        assert.ok(!closed.some((c) => [34, 35].includes(c.chat_id)));
        const offer = closed.find((c) => /2 people still waiting/.test(c.text));
        assert.ok(offer);

        // Nobody else can send it, and a second tap sends nothing.
        callback(5, `job:answer:${id}`, sent(offer));
        assert.ok(!(await settle()).some((c) => [34, 35].includes(c.chat_id)));
        unreachable = 35;
        callback(ADMIN, `job:answer:${id}`, sent(offer));
        callback(ADMIN, `job:answer:${id}`, sent(offer));
        const told = await settle();
        unreachable = null;
        assert.equal(told.filter((c) => c.chat_id === 34).length, 1);
        assert.ok(
          told.some((c) => /Told 1 applicant.*1 could not/.test(c.text)),
        );
        message('/applications', { from: 34 });
        assert.match((await settle())[0].text, /Not chosen this time/);
      },
    'three questions a day, once each, with a streak and a leaderboard':
      async () => {
        const press = (from, data, text = 'x') =>
          callback(from, data, sent({ chat_id: from, text }));
        message('/start daily', { from: 41 });
        const [home] = await settle();
        assert.match(home.text, /3 real interview questions a day/);
        assert.doesNotMatch(home.text, /Admin/);

        /** Answers all three, the first `right` of them correctly. */
        const play = async (from, right) => {
          press(from, 'dq:go');
          let [, screen] = await settle();
          const last = [];
          for (let i = 0; i < 3; i++) {
            assert.match(screen.text, new RegExp(`Question ${i + 1} of 3`));
            const buttons = screen.reply_markup.inline_keyboard.flat();
            assert.equal(buttons.length, 4);
            const id = buttons[0].callback_data.split(':')[2];
            const answer = Number(
              sql(
                `SELECT "correctOptionId" FROM "InterviewQuestion" WHERE id = ${id}`,
              ),
            );
            const choice = i < right ? answer : (answer + 1) % 4;
            press(from, `dq:a:${id}:${choice}`);
            // A second tap, here even on another answer, changes nothing.
            press(from, `dq:a:${id}:${answer}`);
            const calls = await settle();
            const edit = calls.find((c) => c.method === 'editMessageText');
            assert.match(edit.text, i < right ? /Right!/ : /Not this time/);
            assert.match(edit.text, /✅ <b>/);
            assert.match(edit.text, /💡 .*list of interview questions/s);
            assert.ok(calls.some((c) => /already answered/.test(c.text)));
            last.push(...calls);
            if (i < 2) {
              press(from, 'dq:go');
              [, screen] = await settle();
            }
          }
          const results = last.filter((c) => /🏁/.test(c.text));
          assert.equal(results.length, 1);
          return results[0];
        };
        const perfect = await play(41, 3);
        assert.match(perfect.text, /3 of 3 right/);
        assert.match(perfect.text, /Streak: <b>1 day<\/b>/);
        assert.ok(perfect.message_effect_id);
        const first = sql(
          `SELECT string_agg("questionId"::text, ',' ORDER BY "questionId") FROM "QuizAnswer" WHERE "userId" = 41`,
        );
        const worse = await play(42 + 100, 1);
        assert.match(worse.text, /1 of 3 right/);
        assert.match(worse.text, /Streak: <b>1 day<\/b>/);
        assert.equal(worse.message_effect_id, undefined);
        // The same questions for everyone, and nothing more today.
        assert.equal(
          sql(
            `SELECT string_agg("questionId"::text, ',' ORDER BY "questionId") FROM "QuizAnswer" WHERE "userId" = 142`,
          ),
          first,
        );
        press(41, 'dq:go');
        assert.match((await settle()).at(-1).text, /You finished today/);
        press(41, 'dq:a:90:0');
        assert.match((await settle())[0].text, /has closed/);

        message('/leaderboard', { from: 142 });
        const [board] = await settle();
        assert.match(board.text, /🥇 Abebe: 3 of 3 right\n<b>🥈 Abebe: 1 of 3/);
        press(41, 'dq:name:week', '🏆 Leaderboard');
        await settle();
        message('/leaderboard', { from: 142 });
        assert.match((await settle())[0].text, /🥇 🙈 Hidden: 3 of 3/);

        // Nobody can read the answers of today from outside.
        const open = await (
          await fetch('http://127.0.0.1:19500/interview-questions')
        ).json();
        assert.deepEqual(open, []);

        // Yesterday's finished day makes it two in a row today.
        sql(
          `UPDATE "QuizPlayer" SET "lastDay" = to_char(now() at time zone 'Africa/Addis_Ababa' - interval '1 day', 'YYYY-MM-DD') WHERE "userId" = 142`,
        );
        sql(`DELETE FROM "QuizAnswer" WHERE "userId" = 142`);
        assert.match((await play(142, 0)).text, /Streak: <b>2 days<\/b>/);

        // Three days' play by two people, second taps not counted.
        message('/stats', { from: ADMIN });
        assert.match(
          (await settle())[0].text,
          /Daily questions answered: <b>9<\/b>/,
        );
      },
    'only the admin can invite people to the daily questions': async () => {
      const on = (from) => sent({ chat_id: from, text: 'x' });
      callback(5, 'dq:send:invite', on(5));
      callback(5, 'dq:send:channel', on(5));
      assert.deepEqual(
        (await settle()).map((c) => c.method),
        ['answerCallbackQuery', 'answerCallbackQuery'],
      );
      message('/daily', { from: ADMIN });
      assert.match((await settle())[0].text, /Admin: \d+ questions left/);
      callback(ADMIN, 'dq:ask:invite', on(ADMIN));
      const asked = (await settle()).at(-1);
      assert.match(asked.text, /Send this to \d+ people/);
      callback(ADMIN, 'dq:send:invite', on(ADMIN));
      callback(ADMIN, 'dq:send:invite', on(ADMIN));
      const calls = await settle();
      const invited = calls
        .filter((c) => c.method === 'sendMessage' && /New: 3/.test(c.text))
        .map((c) => c.chat_id);
      assert.ok(invited.length > 0);
      assert.equal(new Set(invited).size, invited.length);
      // Not the people who already play.
      assert.ok(!invited.includes(41) && !invited.includes(142));
    },
    'it stops cleanly': async () => {
      bot.kill('SIGTERM');
      await within(bot.exited, 'shutdown');
      assert.doesNotMatch(output, /Unhandled|not running!/);
    },
    'a second copy elsewhere means retry': async () => {
      pollError = 409;
      bot = startBot(env);
      assert.equal(await within(bot.exited, '409 exit'), 1);
      assert.match(output, /Another copy/);
      pollError = null;
    },
    'a frozen connection means restart, a quiet channel does not': async () => {
      bot = startBot({ ...env, FROZEN_AFTER_S: '6' });
      const ended = bot.exited.then((code) => ({ code }));
      const running = async () => {
        while (!output.includes('is running')) await sleep(50);
      };
      await within(Promise.race([running(), ended]), 'startup');
      assert.equal(await Promise.race([ended, sleep(9000)]), undefined);
      pollHangs = true;
      assert.deepEqual(await within(ended, 'freeze exit'), { code: 1 });
      assert.match(output, /No answer from Telegram for 6 seconds/);
      pollHangs = false;
      calls.length = 0;
    },
    'a bad token or incomplete .env means stop': async () => {
      bot = startBot({ ...env, BOT_TOKEN: 'bad' });
      assert.equal(await within(bot.exited, '401 exit'), 78);
      bot = startBot({ ...env, BOT_TOKEN: '', BOT_ADMIN_ID: '@eyob' });
      assert.equal(await within(bot.exited, 'config exit'), 78);
      assert.match(output, /BOT_TOKEN is missing[^]*must be a number/);
    },
  };

  bot = startBot(env);
  await within(
    (async () => {
      while (!output.includes('is running')) await sleep(50);
    })(),
    'startup',
  );
  const menuSet = async () => {
    do {
      await sleep(20);
      menus = calls.filter((c) => c.method === 'setMyCommands');
      profile = calls.filter((c) => /Description$/.test(c.method));
      startupDm = calls.find(
        (c) => c.method === 'sendMessage' && c.chat_id === ADMIN,
      );
    } while (menus.length < 2);
  };
  await within(menuSet(), 'the menu');
  calls.length = 0;
  for (const [name, check] of Object.entries(checks)) {
    await check();
    console.log(`✓ ${name}`);
  }
} catch (error) {
  console.error(error, `\n--- bot output ---\n${output.slice(-3000)}`);
  process.exitCode = 1;
} finally {
  bot?.kill('SIGKILL');
  server.closeAllConnections();
  server.close();
  try {
    docker('rm', '-f', DB_CONTAINER);
  } catch {
    // Never started.
  }
}
