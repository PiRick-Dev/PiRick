// How PiRick moves on to a backup when its usual Ollama lets it down.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import { after, test } from 'node:test';

// Every host passed over is logged as a warning. Here it is caught, to see what it says.
const logged = [];
console.error = (line) => logged.push(line);
const { loadConfig } = await import('../src/config.js');
const { createOllama, createOllamaChain } = await import('../src/ollama.js');

const BUSY_MS = 200;
const TIMEOUT_MS = 5000;
const MINUTE = 60_000;
const ASK = { messages: [{ role: 'user', content: 'hello' }] };

const servers = [];
after(() => {
  for (const server of servers) {
    server.close();
    server.closeAllConnections();
  }
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const line = (message, done = false) => `${JSON.stringify({ message: { role: 'assistant', content: '', ...message }, done })}\n`;

// What a stand-in Ollama does when asked to chat.
const BEHAVIOUR = {
  answers: (res, host) => res.end(line({ content: `from ${host.name}` }) + line({}, true)),
  fails: (res) => res.writeHead(500).end(JSON.stringify({ error: 'llama-server process has terminated' })),
  lacksModel: (res) => res.writeHead(404).end(JSON.stringify({ error: 'model not found' })),
  saysNothing: () => {},
  thinksForever: (res) => res.write(line({ thinking: 'Hmm.' })),
  thinksAWhile: async (res, host) => {
    // Begins in time, and takes longer over the whole than it had to begin.
    for (let i = 0; i < 3; i++) {
      res.write(line({ thinking: 'Hmm.' }));
      await sleep(BUSY_MS / 2);
    }
    BEHAVIOUR.answers(res, host);
  },
  writesSlowly: async (res) => {
    res.write(line({ content: 'Once ' }));
    await sleep(BUSY_MS * 4);
    res.end(line({ content: 'upon a time.' }) + line({}, true));
  },
  breaksOff: (res) => {
    res.write(line({ content: 'Once ' }));
    setTimeout(() => res.destroy(), 20);
  },
};

/** A stand-in Ollama. Set `behaviour` to change what it does, and see what it was sent in `chats` and `pings`. */
async function standIn(name, behaviour, { pings = true } = {}) {
  const host = { name, behaviour, chats: [], pings: 0, dropped: 0 };
  const server = http.createServer(async (req, res) => {
    if (req.url === '/api/version') {
      host.pings += 1;
      if (pings) res.end('{"version":"0.0.0"}');
      return;
    }
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: `model-of-${name}:latest` }] }));
    let body = '';
    for await (const chunk of req) body += chunk;
    host.chats.push({ ...JSON.parse(body), authorization: req.headers.authorization });
    res.on('close', () => {
      if (!res.writableFinished) host.dropped += 1;
    });
    BEHAVIOUR[host.behaviour](res, host);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  servers.push(server);
  host.url = `http://127.0.0.1:${server.address().port}`;
  return host;
}

/** An address where nothing listens any more. */
async function nobody() {
  const server = http.createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return { name: 'nobody', url: `http://127.0.0.1:${port}` };
}

function chainOf(hosts, options) {
  const [usual, ...backups] = hosts.map((host) => ({ url: host.url, model: `model-of-${host.name}`, apiKey: host.apiKey, numCtx: 8192, think: host.think, timeoutMs: TIMEOUT_MS }));
  return createOllamaChain({ ...usual, busyMs: BUSY_MS, backups }, options);
}

test('with no backup, the one Ollama is asked just as it was before there could be any', async () => {
  const only = await standIn('only', 'answers');
  const chain = chainOf([only]);
  assert.deepEqual(chain.backups, []);
  let backup = false;
  const reply = await chain.chat({ ...ASK, avoid: new Set(), onBackup: () => (backup = true) });
  assert.deepEqual([reply, only.pings, backup], [{ role: 'assistant', content: 'from only' }, 0, false]);
  assert.deepEqual(only.chats, [{ model: 'model-of-only', messages: ASK.messages, stream: true, options: { num_ctx: 8192, temperature: 0.2 }, authorization: undefined }]);

  // It is given all the time there is, not just what a busy one gets.
  only.behaviour = 'writesSlowly';
  assert.equal((await chain.chat(ASK)).content, 'Once upon a time.');
  // And what is wrong with it is said as it always was, every time it is asked.
  only.behaviour = 'fails';
  for (let i = 0; i < 2; i++) await assert.rejects(chain.chat(ASK), { message: 'Ollama returned HTTP 500: llama-server process has terminated' });
  await assert.rejects(chainOf([await nobody()]).chat(ASK), /^UpstreamError: Cannot reach Ollama at http:\/\/127\.0\.0\.1:\d+ \(.+\)$/);
});

test('an Ollama that takes the request and never answers is told apart from one that is not there', async () => {
  const silent = await standIn('silent', 'saysNothing');
  const alone = createOllama({ url: silent.url, model: 'm', numCtx: 8192, timeoutMs: 1000 });
  await assert.rejects(alone.chat(ASK), { message: `Ollama at ${silent.url} took the request but had not begun to answer after 1 s` });
});

test('the backup answers when the usual one is closed, failing, without its model, silent or stuck', async () => {
  const cases = [
    [await nobody(), /Cannot reach Ollama/],
    [await standIn('usual', 'fails'), /HTTP 500/],
    [await standIn('usual', 'lacksModel'), /is not available/],
    [await standIn('usual', 'saysNothing'), /had not begun to answer/],
    [await standIn('usual', 'thinksForever'), /Lost the connection to Ollama mid-reply \(timed out/],
  ];
  await Promise.all(
    cases.map(async ([usual, reason]) => {
      const backup = await standIn('backup', 'answers');
      const chain = chainOf([usual, backup]);
      let told = 0;
      const started = Date.now();
      const reply = await chain.chat({ ...ASK, onBackup: () => (told += 1) });
      assert.equal(reply.content, 'from backup', String(reason));
      assert.equal(told, 1, 'the person is told once');
      assert.ok(Date.now() - started < TIMEOUT_MS / 2, `${reason} was waited for too long`);
      assert.equal(backup.chats[0].model, 'model-of-backup');
      // The last in the list is asked without a check first.
      assert.equal(backup.pings, 0);
      assert.ok(logged.some((entry) => entry.includes('ai host skipped') && entry.includes(usual.url) && reason.test(entry)), String(reason));
    }),
  );
  // The usual one is let go of, so its machine stops working on an answer nobody waits for.
  await sleep(50);
  assert.deepEqual([cases[3][0].dropped, cases[4][0].dropped], [1, 1]);
});

test('an Ollama that begins in time is given longer to finish', async () => {
  const [usual, backup] = [await standIn('usual', 'thinksAWhile'), await standIn('backup', 'answers')];
  assert.equal((await chainOf([usual, backup]).chat(ASK)).content, 'from usual');
  assert.equal(backup.chats.length, 0);
});

test('once the person is reading a reply, it is never started over by another', async () => {
  const [usual, backup] = [await standIn('usual', 'writesSlowly'), await standIn('backup', 'answers')];
  const chain = chainOf([usual, backup]);
  let shown = '';
  const reply = await chain.chat({ ...ASK, onDelta: (text) => (shown += text) });
  assert.deepEqual([reply.content, shown, backup.chats.length], ['Once upon a time.', 'Once upon a time.', 0]);

  usual.behaviour = 'breaksOff';
  shown = '';
  await assert.rejects(chain.chat({ ...ASK, onDelta: (text) => (shown += text) }), /Lost the connection to Ollama mid-reply/);
  assert.deepEqual([shown, backup.chats.length], ['Once ', 0]);

  // Where nothing has been shown, as when PiRick checks a reply first, there is nothing to repeat.
  const again = chainOf([usual, backup]);
  assert.equal((await again.chat(ASK)).content, 'from backup');
});

test('there can be any number of backups, asked in order', async () => {
  const hosts = [await nobody(), await standIn('second', 'fails'), await standIn('third', 'saysNothing'), await standIn('fourth', 'answers'), await standIn('fifth', 'answers')];
  assert.equal((await chainOf(hosts).chat(ASK)).content, 'from fourth');
  assert.deepEqual(hosts.slice(1).map((host) => host.chats.length), [1, 1, 1, 0]);
});

test('one that was busy is left alone for ten minutes, and one that was closed is back with the next message', async () => {
  const clock = { time: 1_000_000 };
  const [usual, backup] = [await standIn('usual', 'saysNothing'), await standIn('backup', 'answers')];
  const chain = chainOf([usual, backup], { now: () => clock.time });
  await chain.chat(ASK);
  usual.behaviour = 'answers';
  clock.time += 9 * MINUTE;
  let told = 0;
  assert.equal((await chain.chat({ ...ASK, onBackup: () => (told += 1) })).content, 'from backup');
  assert.deepEqual([usual.chats.length, told], [1, 1], 'not asked again, and the person is told of the wait');
  clock.time += 2 * MINUTE;
  assert.equal((await chain.chat(ASK)).content, 'from usual');

  // Closed: it is looked for with each message, and not again within one.
  const gone = await nobody();
  const other = chainOf([gone, backup], { now: () => clock.time });
  const avoid = new Set();
  await other.chat({ ...ASK, avoid });
  assert.equal(avoid.size, 1);
  const back = http.createServer((req, res) => (req.url === '/api/version' ? res.end('{}') : BEHAVIOUR.answers(res, { name: 'the one that came back' })));
  back.listen(Number(new URL(gone.url).port), '127.0.0.1');
  await once(back, 'listening');
  servers.push(back);
  assert.equal((await other.chat({ ...ASK, avoid })).content, 'from backup', 'the same message stays where it is');
  assert.equal((await other.chat({ ...ASK, avoid: new Set() })).content, 'from the one that came back');
});

test('an Ollama that does not even say it is there costs three seconds, not a whole wait', async () => {
  const [usual, backup] = [await standIn('usual', 'saysNothing', { pings: false }), await standIn('backup', 'answers')];
  const started = Date.now();
  assert.equal((await chainOf([usual, backup]).chat(ASK)).content, 'from backup');
  const took = Date.now() - started;
  assert.ok(took > 2500 && took < 4500, `took ${took} ms`);
  assert.equal(usual.chats.length, 0);
});

test('when none of them answers, an admin can read what was wrong with each', async () => {
  const [usual, backup] = [await standIn('usual', 'saysNothing'), await standIn('backup', 'fails')];
  const chain = chainOf([usual, backup]);
  await assert.rejects(chain.chat(ASK), (err) => {
    assert.equal(err.service, 'ollama');
    assert.match(err.message, /^None of the AI services answered\. Ollama at .+ had not begun to answer after .+\. Ollama returned HTTP 500: /);
    return true;
  });
  // Both failed a moment ago. With nothing better to ask, they are asked all the same.
  backup.behaviour = 'answers';
  assert.equal((await chain.chat(ASK)).content, 'from backup');
});

test('each one is checked by itself, and says when it was last passed over', async () => {
  const clock = { time: 1_000_000 };
  const [usual, backup] = [await standIn('usual', 'fails'), await standIn('backup', 'answers')];
  const chain = chainOf([usual, backup, await nobody()], { now: () => clock.time });
  assert.equal(await chain.check(), 'Model model-of-usual is ready');
  await chain.chat(ASK);
  assert.equal(await chain.check(), 'Model model-of-usual is ready. Passed over just now: Ollama returned HTTP 500: llama-server process has terminated');
  clock.time += 61 * MINUTE;
  assert.match(await chain.check(), /Passed over 1 hour ago: /);
  clock.time += 72 * 60 * MINUTE;
  assert.match(await chain.check(), /Passed over 3 days ago: /);
  assert.equal(await chain.backups[0].check(), 'Model model-of-backup is ready');
  await assert.rejects(chain.backups[1].check(), /Cannot reach Ollama/);
});

test('each has its own key and its own way of thinking, and no key is ever written down', async () => {
  const usual = Object.assign(await standIn('usual', 'fails'), { apiKey: 'usual-secret' });
  const backup = Object.assign(await standIn('backup', 'answers'), { apiKey: 'backup-secret', think: false });
  const chain = chainOf([usual, backup]);
  await chain.chat(ASK);
  assert.deepEqual([usual.chats[0].authorization, 'think' in usual.chats[0]], ['Bearer usual-secret', false]);
  assert.deepEqual([backup.chats[0].authorization, backup.chats[0].think], ['Bearer backup-secret', false]);
  assert.equal(/-secret/.test(logged.join('\n') + (await chain.check())), false);
});

test('backups are read from the settings in the order of their numbers', () => {
  const none = loadConfig({}).ollama;
  assert.deepEqual([none.backups, none.busyMs, none.model], [[], 30_000, 'gemma4:e4b']);
  // As .env.example has them: there, and empty.
  assert.deepEqual(loadConfig({ OLLAMA_BACKUP_URL: '', OLLAMA_BACKUP_MODEL: ' ', OLLAMA_BACKUP_THINK: '', OLLAMA_BACKUP_API_KEY: '' }).ollama.backups, []);

  const { backups, busyMs } = loadConfig({
    OLLAMA_MODEL: 'big',
    OLLAMA_API_KEY: 'mine',
    OLLAMA_NUM_CTX: '16384',
    OLLAMA_BUSY_SECONDS: '45',
    OLLAMA_BACKUP_10_URL: 'http://ten:11434',
    OLLAMA_BACKUP_2_URL: 'https://two.example/',
    OLLAMA_BACKUP_2_API_KEY: 'theirs',
    OLLAMA_BACKUP_URL: 'http://one:11434',
    OLLAMA_BACKUP_MODEL: 'small',
    OLLAMA_BACKUP_THINK: 'false',
  }).ollama;
  assert.equal(busyMs, 45_000);
  assert.deepEqual(
    backups.map(({ url, model, apiKey, think, numCtx }) => [url, model, apiKey, think, numCtx]),
    [
      ['http://one:11434', 'small', '', false, 16384],
      // The key for one address is never sent to another.
      ['https://two.example', 'big', 'theirs', undefined, 16384],
      ['http://ten:11434', 'big', '', undefined, 16384],
    ],
  );

  assert.throws(() => loadConfig({ OLLAMA_BACKUP_2_MODEL: 'small' }), /OLLAMA_BACKUP_2_URL is needed too/);
  assert.throws(() => loadConfig({ OLLAMA_BACKUP_URL: 'nas:11434' }), /OLLAMA_BACKUP_URL/);
  assert.throws(() => loadConfig({ OLLAMA_BACKUP_URL: 'http://one', OLLAMA_BACKUP_THINK: 'perhaps' }), /^Error: OLLAMA_BACKUP_THINK must be/);
  assert.throws(() => loadConfig({ OLLAMA_BUSY_SECONDS: '1' }), /OLLAMA_BUSY_SECONDS must be/);
});
