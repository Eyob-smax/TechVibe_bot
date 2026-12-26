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
let pollError = null;
let editsFail = false;

const body = async (req) => {
  let raw = '';
  for await (const part of req) raw += part;
  return raw ? JSON.parse(raw) : {};
};

const server = createServer(async (req, res) => {
  const data = await body(req);
  const reply = (json, status = 200) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(json));
  };
  if (req.url.includes(':generateContent')) {
    const text = data.contents[0].parts[0].text.replace('teh', 'the');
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
    if (pollError) return fail(pollError, 'Conflict');
    if (!queue.length) await sleep(50);
    return ok(queue.splice(0));
  }
  if (method !== 'deleteWebhook') calls.push({ method, ...data });
  if (editsFail && method.startsWith('editMessage')) {
    return fail(400, "Bad Request: <b> can't be edited & so on");
  }
  return ok(method.startsWith('answer') ? true : { message_id: 999 });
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
const callback = (from, data) =>
  queue.push({
    update_id: updateId++,
    callback_query: { id: '1', from: { id: from }, chat_instance: '1', data },
  });
const message = (text) =>
  queue.push({
    update_id: updateId++,
    message: {
      message_id: 1,
      date: 1782000000,
      chat: { id: 5, type: 'private' },
      from: { id: 5 },
      text,
    },
  });

/** Lets the queued updates run, then returns the Telegram calls they caused. */
async function settle() {
  while (queue.length) await sleep(20);
  let seen = -1;
  while (seen !== calls.length) {
    seen = calls.length;
    await sleep(400);
  }
  return calls.splice(0);
}

let output = '';
function startBot(env) {
  output = '';
  const bot = spawn(process.execPath, ['dist/src/main.js'], {
    env: { PATH: process.env.PATH, ...env },
  });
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
    sleep(15000, null, { ref: false }).then(() => {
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
    GOOGLE_GEMINI_BASE_URL: fake,
    GOOGLE_AI_API_KEY: 'k',
    ADMIN_API_KEY: 'secret',
    PORT: '19500',
    // Set but empty, so the real values in .env are not picked up.
    NEWS_API_KEY: '',
    EMAIL_USER: '',
    EMAIL_PASS: '',
  };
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
      message('rust'); // No news key configured.
      assert.match((await settle())[0].text, /could not fetch the news/);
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
