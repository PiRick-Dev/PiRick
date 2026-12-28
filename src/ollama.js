import { UpstreamError, describeError } from './errors.js';
import { log } from './log.js';

// How long an Ollama with another to fall back on has to say that it is there at all.
const PING_MS = 3000;
// A whole reply may take this many times as long as its first word may.
const WHOLE_REPLY = 3;
// How long an Ollama that was too busy, or that failed, is left alone while there is another to ask.
const REST_MS = 10 * 60_000;

async function* ndjson(stream) {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of stream) {
    buffer += decoder.decode(chunk, { stream: true });
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) yield JSON.parse(line);
    }
  }
  if (buffer.trim()) yield JSON.parse(buffer);
}

async function errorText(res) {
  const body = await res.text().catch(() => '');
  try {
    return JSON.parse(body).error ?? body;
  } catch {
    return body;
  }
}

const toMs = (nanoseconds) => Math.round((nanoseconds ?? 0) / 1e6);
const inSeconds = (ms) => `${Math.round(ms / 1000)} s`;

/** Node also gives up on a silent server by itself, with a code of its own. */
const isTimeout = (err) => err?.name === 'TimeoutError' || /^UND_ERR_(?:HEADERS|BODY)_TIMEOUT$/.test(err?.cause?.code ?? '');

/** An abort signal whose time limit, counted from the start, can be moved while it runs. */
function timeLimit(ms) {
  const controller = new AbortController();
  const started = Date.now();
  let timer;
  const limit = {
    signal: controller.signal,
    set(total) {
      clearTimeout(timer);
      limit.ms = total;
      timer = setTimeout(() => controller.abort(new DOMException('Timed out', 'TimeoutError')), Math.max(0, total - (Date.now() - started)));
    },
    clear: () => clearTimeout(timer),
  };
  limit.set(ms);
  return limit;
}

/**
 * One Ollama and the model it runs.
 *
 * `config.think` and `config.seed` are passed to Ollama when set, and one
 * call may say for itself whether the model is to think. `onUsage`
 * is told what each reply cost: the token counts and timings Ollama reports.
 * `config.prefix` is what the names of its settings begin with.
 */
export function createOllama(config, { onUsage } = {}) {
  const prefix = config.prefix ?? 'OLLAMA';
  const headers = { 'Content-Type': 'application/json' };
  if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;

  async function call(path, init) {
    try {
      return await fetch(config.url + path, { ...init, headers });
    } catch (err) {
      const unreachable = new UpstreamError('ollama', `Cannot reach Ollama at ${config.url} (${describeError(err)})`);
      throw Object.assign(unreachable, { away: true, timedOut: isTimeout(err) });
    }
  }

  return {
    url: config.url,

    /**
     * Runs one model turn. Reply text is passed to `onDelta` as it arrives; the
     * resolved value is the complete assistant message, including any tool calls.
     *
     * `patienceMs` is given when there is another Ollama to ask instead: how
     * long this one has to begin. It has three times that to finish, unless
     * the person is already reading the reply.
     */
    async chat({ messages, tools, onDelta, think = config.think, patienceMs = Infinity }) {
      const options = { num_ctx: config.numCtx, temperature: 0.2 };
      if (config.seed != null) options.seed = config.seed;
      const body = { model: config.model, messages, stream: true, options };
      // Left out, a thinking model decides for itself, which usually means it thinks.
      if (think != null) body.think = think;
      if (tools?.length) body.tools = tools;
      if (config.keepAlive) body.keep_alive = config.keepAlive;

      const limit = timeLimit(Math.min(config.timeoutMs, patienceMs));
      let content = '';
      let thinking = '';
      let last = null;
      const toolCalls = [];
      try {
        const res = await call('/api/chat', { method: 'POST', body: JSON.stringify(body), signal: limit.signal }).catch((err) => {
          if (!err.timedOut) throw err;
          // It took the request, so it is there. Most often its machine is busy with something else.
          throw new UpstreamError('ollama', `Ollama at ${config.url} took the request but had not begun to answer after ${inSeconds(limit.ms)}`);
        });
        if (!res.ok) {
          const reason = await errorText(res);
          if (res.status === 404) {
            throw new UpstreamError('ollama', `Model "${config.model}" is not available: run "ollama pull ${config.model}"`);
          }
          if (/does not support tools/i.test(reason)) {
            throw new UpstreamError('ollama', `Model "${config.model}" cannot call tools; set ${prefix}_MODEL to one that can`);
          }
          if (/does not support thinking|think value/i.test(reason)) {
            throw new UpstreamError('ollama', `Model "${config.model}" does not accept ${prefix}_THINK=${think}; clear it or use a value the model supports`);
          }
          throw new UpstreamError('ollama', `Ollama returned HTTP ${res.status}: ${reason.slice(0, 300)}`);
        }

        let begun = false;
        for await (const chunk of ndjson(res.body)) {
          if (chunk.error) throw new UpstreamError('ollama', `Ollama failed: ${String(chunk.error).slice(0, 300)}`);
          if (!begun) {
            begun = true;
            limit.set(Math.min(config.timeoutMs, patienceMs * WHOLE_REPLY));
          }
          // Reasoning from thinking models is kept out of the reply; it is only logged.
          thinking += chunk.message?.thinking ?? '';
          const text = chunk.message?.content;
          if (text) {
            // What is being read cannot be started over elsewhere, so it is given all the time there is.
            if (onDelta && !content) limit.set(config.timeoutMs);
            content += text;
            onDelta?.(text);
          }
          if (chunk.message?.tool_calls) toolCalls.push(...chunk.message.tool_calls);
          if (chunk.done) last = chunk;
        }
      } catch (err) {
        if (err instanceof UpstreamError) throw err;
        throw new UpstreamError('ollama', `Lost the connection to Ollama mid-reply (${isTimeout(err) ? `timed out after ${inSeconds(limit.ms)}` : describeError(err)})`);
      } finally {
        limit.clear();
      }

      // LOG_LEVEL=debug shows what the model did at each step, for tuning prompts and models.
      log.debug('model reply', {
        content,
        tools: toolCalls.map((call) => `${call.function?.name}(${JSON.stringify(call.function?.arguments)})`),
        thinking: thinking.slice(-600),
      });
      onUsage?.({
        promptTokens: last?.prompt_eval_count ?? 0,
        outputTokens: last?.eval_count ?? 0,
        loadMs: toMs(last?.load_duration),
        promptMs: toMs(last?.prompt_eval_duration),
        outputMs: toMs(last?.eval_duration),
        thinkingChars: thinking.length,
        contentChars: content.length,
      });
      const message = { role: 'assistant', content };
      if (toolCalls.length) message.tool_calls = toolCalls;
      return message;
    },

    /** Resolves if anything answers at this address, which says nothing about the model. */
    async ping() {
      const res = await call('/api/version', { signal: AbortSignal.timeout(PING_MS) });
      await res.body?.cancel();
    },

    /** Confirms Ollama is reachable and the configured model is pulled. */
    async check() {
      const res = await call('/api/tags', { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new UpstreamError('ollama', `Ollama returned HTTP ${res.status}`);
      const { models = [] } = await res.json();
      const wanted = config.model.includes(':') ? config.model : `${config.model}:latest`;
      if (!models.some((model) => model.name === wanted || model.name === config.model)) {
        throw new UpstreamError('ollama', `Reachable, but model "${config.model}" is not pulled: run "ollama pull ${config.model}"`);
      }
      return `Model ${config.model} is ready`;
    },
  };
}

/** "just now", "4 minutes ago", "3 hours ago", "2 days ago". */
function ago(ms) {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'just now';
  const [n, unit] = minutes < 60 ? [minutes, 'minute'] : minutes < 48 * 60 ? [Math.floor(minutes / 60), 'hour'] : [Math.floor(minutes / 1440), 'day'];
  return `${n} ${unit}${n === 1 ? '' : 's'} ago`;
}

/**
 * The Ollama PiRick normally asks and the ones that stand in for it, tried in
 * order until one answers. With no `config.backups` it is just the one, asked
 * exactly as it would be alone.
 */
export function createOllamaChain(config, { now = Date.now } = {}) {
  const hosts = [config, ...(config.backups ?? [])].map((settings) => ({ client: createOllama(settings), restUntil: 0, passedOver: null }));

  /** Has a host's check also say when it was last passed over, and why. */
  const checkOf = (host) => async () => {
    const passed = host.passedOver && `Passed over ${ago(now() - host.passedOver.at)}: ${host.passedOver.reason}`;
    try {
      const detail = await host.client.check();
      return passed ? `${detail}. ${passed}` : detail;
    } catch (err) {
      if (passed && err instanceof UpstreamError) err.message += `. ${passed}`;
      throw err;
    }
  };

  return {
    /**
     * As for one Ollama, with two things more. `avoid` is a Set kept for the
     * length of one message: an Ollama that lets PiRick down goes into it and is
     * not asked again until the next. `onBackup` is called when the reply is
     * going to come from a stand-in, which can be a good deal slower.
     */
    async chat({ onDelta, onBackup, avoid = new Set(), ...request }) {
      const doubtful = (host) => avoid.has(host) || host.restUntil > now();
      // One that let PiRick down lately is still asked when nothing else is left.
      const order = [...hosts.filter((host) => !doubtful(host)), ...hosts.filter(doubtful)];
      const failures = [];
      for (const [i, host] of order.entries()) {
        const isLast = i === order.length - 1;
        if (host !== hosts[0]) onBackup?.();
        let shown = false;
        const started = now();
        try {
          // The last one is asked outright: there is nothing to be gained by finding out sooner.
          if (!isLast) await host.client.ping();
          return await host.client.chat({
            ...request,
            onDelta: onDelta && ((text) => {
              shown = true;
              onDelta(text);
            }),
            ...(!isLast && { patienceMs: config.busyMs }),
          });
        } catch (err) {
          if (hosts.length === 1 || !(err instanceof UpstreamError)) throw err;
          avoid.add(host);
          host.passedOver = { at: now(), reason: err.message };
          // One that is not there is found out in moments, so it is looked for again with every message.
          if (!err.away) host.restUntil = now() + REST_MS;
          log.warn('ai host skipped', { url: host.client.url, reason: err.message, afterMs: now() - started });
          // Half a reply is on the person's screen: starting another would say it twice.
          if (shown) throw err;
          failures.push(err.message);
        }
      }
      throw new UpstreamError('ollama', `None of the AI services answered. ${failures.join('. ')}`);
    },

    check: checkOf(hosts[0]),

    /** The stand-ins, in the order they are tried, each with a `check()` of its own. */
    backups: hosts.slice(1).map((host) => ({ check: checkOf(host) })),
  };
}
