import crypto from 'node:crypto';
import { UpstreamError, parseRetryAfterHeader } from '../errors.js';
import { sleep } from '../util.js';
import { solveChallenge } from './solver.js';

function base64Json(value) {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64');
}

function makeFeSignals() {
  const start = Date.now() - 3000;
  let delta = 80 + Math.floor(Math.random() * 101);
  const events = [{ name: 'onboarding_impression_1', delta }];
  delta += 120 + Math.floor(Math.random() * 141);
  events.push({ name: 'onboarding_impression_2', delta });
  delta += 200 + Math.floor(Math.random() * 301);
  events.push({ name: 'startNewChat', delta });
  const keyEvents = 6 + Math.floor(Math.random() * 13);
  for (let i = 0; i < keyEvents; i++) {
    delta += 40 + Math.floor(Math.random() * 141);
    events.push({ name: 'user_input', delta });
  }
  delta += 120 + Math.floor(Math.random() * 231);
  events.push({ name: 'user_submit', delta });
  return base64Json({
    start,
    events,
    end: Math.max(delta + 20 + Math.floor(Math.random() * 71), 3000),
  });
}

function textOfMessage(message) {
  if (typeof message.content === 'string') return message.content;
  if (Array.isArray(message.blocks)) {
    return message.blocks
      .filter((b) => b && b.type === 'text')
      .map((b) => String(b.text ?? ''))
      .join('');
  }
  if (Array.isArray(message.content)) {
    return message.content
      .map((p) => (typeof p === 'string' ? p : typeof p?.text === 'string' ? p.text : ''))
      .join('');
  }
  return '';
}

function toWireMessage(message) {
  if (message.role === 'assistant') {
    return { role: 'assistant', content: textOfMessage(message) };
  }
  if (Array.isArray(message.blocks) && message.blocks.length) {
    const blocks = message.blocks
      .map((b) => {
        if (b && b.type === 'image') {
          return { type: 'image', mimeType: b.mimeType || 'image/png', image: b.image };
        }
        return { type: 'text', text: String(b?.text ?? '') };
      })
      .filter((b) => b.type === 'image' || b.text !== '');
    if (blocks.length) return { role: 'user', content: blocks };
  }
  return { role: 'user', content: [{ type: 'text', text: textOfMessage(message) }] };
}

function addCitation(result, citation) {
  if (!citation || typeof citation.url !== 'string' || !citation.url) return;
  if (result.citations.length >= 128) return;
  result.citations.push({
    url: citation.url,
    title: typeof citation.title === 'string' ? citation.title : '',
  });
}

function collectCitations(result, data) {
  if (!data || typeof data !== 'object') return;
  const list = Array.isArray(data.citations)
    ? data.citations
    : Array.isArray(data.sources)
      ? data.sources
      : null;
  if (list) for (const item of list) addCitation(result, item);
}

export class DuckClient {
  constructor(config) {
    this.baseUrl = (config.baseUrl || 'https://duck.ai').replace(/\/+$/, '');
    this.userAgent = config.userAgent;
    this.timeoutMs = config.timeoutMs || 180000;
    this.maxRetries = config.maxRetries ?? 1;
    this._info = null;
    this._infoAt = 0;
    this._infoPromise = null;
    this._models = null;
    this._modelsAt = 0;
  }

  #baseHeaders() {
    return {
      'User-Agent': this.userAgent,
      'Accept-Language': 'en-US,en;q=0.9',
      Origin: this.baseUrl,
      Referer: `${this.baseUrl}/`,
      'sec-ch-ua': '"Chromium";v="145", "Google Chrome";v="145", "Not_A Brand";v="24"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"Linux"',
      'sec-fetch-dest': 'empty',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'same-origin',
    };
  }

  #makeSignal(externalSignal, timeoutMs = this.timeoutMs) {
    const timeout = AbortSignal.timeout(timeoutMs);
    return {
      signal: externalSignal ? AbortSignal.any([externalSignal, timeout]) : timeout,
      timeout,
      externalSignal,
    };
  }

  #classify(err, signalObj) {
    if (err instanceof UpstreamError) return err;
    if (signalObj?.externalSignal?.aborted) return err;
    if (signalObj?.timeout?.aborted || err?.name === 'TimeoutError') {
      return new UpstreamError(0, 'Request to duck.ai timed out', { timeout: true });
    }
    const cause = err?.cause?.code || err?.cause?.message || err?.message || String(err);
    return new UpstreamError(0, `Network error: ${cause}`, { network: true });
  }

  async #fetchText(url, options, externalSignal = null) {
    const signalObj = this.#makeSignal(externalSignal);
    try {
      const res = await fetch(url, { ...options, signal: signalObj.signal });
      const text = await res.text();
      return { res, text };
    } catch (err) {
      throw this.#classify(err, signalObj);
    }
  }

  async bootstrap(force = false) {
    const fresh = this._info && Date.now() - this._infoAt < 10 * 60 * 1000;
    if (!force && fresh) return this._info;
    if (!force && this._infoPromise) return this._infoPromise;

    this._infoPromise = (async () => {
      const { res, text } = await this.#fetchText(`${this.baseUrl}/`, {
        headers: {
          'User-Agent': this.userAgent,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          'sec-fetch-dest': 'document',
          'sec-fetch-mode': 'navigate',
          'sec-fetch-site': 'none',
        },
      });
      if (!res.ok) {
        throw new UpstreamError(res.status, `duck.ai homepage returned HTTP ${res.status}`, { body: text.slice(0, 300) });
      }
      const tag = /data-version-tag="([^"]+)"/.exec(text)?.[1];
      const sha = /data-version-sha="([^"]+)"/.exec(text)?.[1];
      const bundle = /entry\.duckai\.[a-f0-9]+\.js/.exec(text)?.[0] || 'entry.duckai.js';
      if (!tag || !sha) throw new UpstreamError(0, 'Could not read the Duck.ai front-end version from its homepage');
      const info = {
        tag,
        sha,
        bundle,
        feVersion: `${tag}-${sha}`,
        bundlePath: `/dist/duckai-dist/${bundle}`,
      };
      this._info = info;
      this._infoAt = Date.now();
      return info;
    })();

    try {
      return await this._infoPromise;
    } finally {
      this._infoPromise = null;
    }
  }

  async getModels(force = false) {
    if (!force && this._models && Date.now() - this._modelsAt < 10 * 60 * 1000) return this._models;
    const info = await this.bootstrap();
    const { res, text } = await this.#fetchText(`${this.baseUrl}/duckchat/v1/models`, {
      headers: {
        ...this.#baseHeaders(),
        Accept: 'application/json',
        'x-fe-version': info.feVersion,
      },
    });
    if (!res.ok) {
      throw new UpstreamError(res.status, `models endpoint returned HTTP ${res.status}`, { body: text.slice(0, 500) });
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new UpstreamError(502, 'Duck.ai models endpoint returned invalid JSON', { body: text.slice(0, 300) });
    }
    this._models = parsed;
    this._modelsAt = Date.now();
    return parsed;
  }

  async #prepareChallenge(externalSignal) {
    const info = await this.bootstrap();
    const journeyId = crypto.randomUUID();
    const signalObj = this.#makeSignal(externalSignal);
    let statusRes;
    let statusText;
    try {
      statusRes = await fetch(`${this.baseUrl}/duckchat/v1/status`, {
        method: 'GET',
        headers: {
          ...this.#baseHeaders(),
          Accept: '*/*',
          'x-vqd-accept': '1',
          'Cache-Control': 'no-store',
          'x-fe-version': info.feVersion,
          'x-ddg-journey-id': journeyId,
        },
        signal: signalObj.signal,
      });
      statusText = await statusRes.text();
    } catch (err) {
      throw this.#classify(err, signalObj);
    }
    if (statusRes.status !== 200) {
      throw new UpstreamError(statusRes.status, `status endpoint returned HTTP ${statusRes.status}`, {
        body: statusText.slice(0, 800),
        retryAfter: parseRetryAfterHeader(statusRes.headers.get('retry-after')),
      });
    }
    const rawChallenge = statusRes.headers.get('x-vqd-hash-1');
    if (!rawChallenge) throw new UpstreamError(418, 'Duck.ai status response did not include x-vqd-hash-1');
    let solved;
    try {
      solved = await solveChallenge(rawChallenge, this.userAgent, {
        origin: this.baseUrl,
        bundlePath: info.bundlePath,
      });
    } catch (err) {
      throw new UpstreamError(418, `Could not solve Duck.ai challenge: ${err.message}`, { body: err.message });
    }
    return {
      info,
      journeyId,
      hash: solved.proofBase64,
      vqd4: statusRes.headers.get('x-vqd-4') || '',
      signalObj,
    };
  }

  async #chatOnce(options) {
    const { model, messages } = options;
    const prep = await this.#prepareChallenge(options.signal);
    const { info, journeyId, hash, vqd4, signalObj } = prep;
    const canUseTools = options.canUseTools !== false;
    const headers = {
      ...this.#baseHeaders(),
      Accept: 'text/event-stream',
      'Content-Type': 'application/json',
      'x-fe-version': info.feVersion,
      'x-fe-signals': makeFeSignals(),
      'x-vqd-hash-1': hash,
      'x-duckai-response-id': crypto.randomUUID(),
      'x-ddg-journey-id': journeyId,
      'x-duckai-continuation': 'resubmit-context',
      'sec-fetch-dest': 'empty',
    };
    if (vqd4) headers['x-vqd-4'] = vqd4;
    if (canUseTools) {
      headers['x-duckai-tool-approval'] = 'web-search';
      headers['x-duckai-consent-purposes'] = 'user-location,image-generation,web-search';
    }
    const body = {
      model,
      messages: messages.map(toWireMessage),
      canUseTools,
      reasoningEffort: options.reasoningEffort || 'none',
      canUseApproxLocation: null,
      canDelegateImageGeneration: null,
      canShowGreeting: false,
      replySuggestionsVersion: 1,
    };

    try {
      const res = await fetch(`${this.baseUrl}/duckchat/v1/chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: signalObj.signal,
      });
      if (!res.ok) {
        let text = '';
        try {
          text = await res.text();
        } catch {
          // ignore body read failure for error responses
        }
        throw new UpstreamError(res.status, `chat endpoint returned HTTP ${res.status}`, {
          body: text.slice(0, 4000),
          retryAfter: parseRetryAfterHeader(res.headers.get('retry-after')),
        });
      }
      return await this.#readSse(res, options, signalObj);
    } catch (err) {
      throw this.#classify(err, signalObj);
    }
  }

  async #readSse(res, options, signalObj) {
    const result = { text: '', images: [], citations: [], builtins: [] };
    const decoder = new TextDecoder();
    let buffer = '';

    const handleLine = (rawLine) => {
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
      if (!line.startsWith('data:')) return;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]' || data.startsWith('[')) return;
      let obj;
      try {
        obj = JSON.parse(data);
      } catch {
        return;
      }
      if (!obj || typeof obj !== 'object') return;
      if (obj.error) {
        const detail = typeof obj.error === 'string' ? obj.error : JSON.stringify(obj.error);
        throw new UpstreamError(obj.status || 502, `Upstream stream error: ${detail}`, { body: data.slice(0, 2000) });
      }
      if (obj.action === 'error') {
        throw new UpstreamError(obj.status || 502, `Upstream stream error: ${obj.type || obj.message || data.slice(0, 300)}`, {
          body: data.slice(0, 2000),
        });
      }
      if (obj.role === 'tool-invocation') {
        if (obj.state === 'call' && typeof obj.toolName === 'string' && result.builtins.length < 16) {
          result.builtins.push(obj.toolName);
        } else if (obj.state === 'result') {
          collectCitations(result, obj.data || obj);
        }
      }
      if (obj.role === 'source' && obj.source && typeof obj.source.url === 'string') {
        addCitation(result, { url: obj.source.url, title: obj.source.title || '' });
      }
      if (obj.role === 'ui-component' && obj.name === 'generate-image') {
        const b64 = obj.data?.b64Image;
        if (typeof b64 === 'string' && b64 && result.images.length < 8 && b64.length <= 32 * 1024 * 1024) {
          result.images.push(b64);
          options.onImage?.(b64);
        }
      }
      let msg = '';
      if (typeof obj.message === 'string') msg = obj.message;
      else if (typeof obj.content === 'string') msg = obj.content;
      else if (Array.isArray(obj.content)) {
        msg = obj.content.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('');
      }
      if (msg) {
        if (result.text.length + msg.length > 16 * 1024 * 1024) {
          throw new UpstreamError(502, 'Upstream response exceeded the size limit');
        }
        result.text += msg;
        options.onDelta?.(msg);
      }
    };

    const reader = res.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 1);
          handleLine(line);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) handleLine(buffer);
    } catch (err) {
      if (err instanceof UpstreamError) throw err;
      if (signalObj?.externalSignal?.aborted) throw err;
      throw this.#classify(err, signalObj);
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // ignore
      }
    }
    return result;
  }

  #isRetryable(err) {
    if (!(err instanceof UpstreamError)) return false;
    if (err.timeout || err.network) return true;
    return [401, 403, 418, 500, 502, 503, 504].includes(err.upstreamStatus);
  }

  async chat(options) {
    const maxAttempts = 1 + Math.max(0, this.maxRetries ?? 1);
    let started = false;
    const wrapped = {
      ...options,
      onDelta: options.onDelta
        ? (delta) => {
            started = true;
            options.onDelta(delta);
          }
        : undefined,
      onImage: options.onImage
        ? (b64) => {
            started = true;
            options.onImage(b64);
          }
        : undefined,
    };
    let lastErr;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (options.signal?.aborted) throw options.signal.reason || new Error('Aborted');
      try {
        return await this.#chatOnce(wrapped);
      } catch (err) {
        lastErr = err;
        if (err instanceof UpstreamError && [401, 403, 418].includes(err.upstreamStatus)) {
          this._info = null;
          this._infoAt = 0;
        }
        if (options.signal?.aborted) throw err;
        if (started || !this.#isRetryable(err) || attempt >= maxAttempts - 1) throw err;
        await sleep(250 * (attempt + 1), options.signal);
      }
    }
    throw lastErr;
  }
}
