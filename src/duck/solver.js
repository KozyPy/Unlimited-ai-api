import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { parseFragment, serialize } from 'parse5';
import { CHALLENGE_STUBS } from './stubs.js';

// SECURITY NOTE: the upstream challenge is JavaScript supplied by duck.ai and
// is executed with node:vm. node:vm is not a security sandbox, and this code
// only runs challenge code fetched from https://duck.ai over HTTPS. The
// timeout bounds synchronous execution; the outer Promise.race bounds a
// challenge that never resolves.

export function countHtmlElements(node) {
  if (!node || typeof node !== 'object') return 0;
  const own = node.nodeName && node.nodeName !== '#document-fragment' ? 1 : 0;
  let childCount = 0;
  for (const child of node.childNodes ?? []) childCount += countHtmlElements(child);
  return own + childCount;
}

export function buildHtmlLookup(js) {
  const lookup = {};
  const seen = new Set();
  const pattern = /(['"])(<[^'"]{1,400}?)\1/g;
  for (const match of js.matchAll(pattern)) {
    const html = match[2];
    if (seen.has(html)) continue;
    seen.add(html);
    const fragment = parseFragment(html);
    lookup[html] = {
      html: serialize(fragment),
      count: countHtmlElements(fragment),
    };
  }
  return lookup;
}

export function sha256Base64(value) {
  return createHash('sha256').update(String(value), 'utf8').digest('base64');
}

export function buildChallengeStack(origin, bundlePath) {
  const url = `${origin}${bundlePath}`;
  return `Error\nat l (${url}:2:1695625)\nat async ${url}:2:1519117`;
}

export async function solveChallenge(challengeBase64, userAgent, options = {}) {
  const {
    origin = 'https://duck.ai',
    bundlePath = '/dist/duckai-dist/entry.duckai.js',
    timeoutMs = 5000,
  } = options;

  const challengeJs = Buffer.from(String(challengeBase64 || ''), 'base64').toString('utf8');
  if (!challengeJs.trim()) throw new Error('Empty Duck.ai challenge');

  const stubs = CHALLENGE_STUBS
    .replace('__DDG_REAL_UA__', JSON.stringify(userAgent))
    .replace('__DDG_HTML_LOOKUP__', JSON.stringify(buildHtmlLookup(challengeJs)));

  const context = vm.createContext({});
  vm.runInContext(stubs, context, { timeout: timeoutMs });

  const startedAt = Date.now();
  let timer;
  try {
    const result = await Promise.race([
      Promise.resolve(vm.runInContext(challengeJs, context, { timeout: timeoutMs })),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Duck.ai challenge timed out')), timeoutMs + 1000);
        timer.unref?.();
      }),
    ]);
    const elapsedMs = Date.now() - startedAt;
    if (!result || !Array.isArray(result.client_hashes) || result.client_hashes.length === 0) {
      throw new Error('Duck.ai challenge returned no client_hashes');
    }

    const rawHashes = Array.from(result.client_hashes, (v) => String(v));
    rawHashes[0] = userAgent;
    const clientHashes = rawHashes.map(sha256Base64);
    const serverHashes = Array.from(result.server_hashes ?? [], (v) => String(v));
    const signals = result.signals && typeof result.signals === 'object' ? result.signals : {};
    const meta = {
      ...(result.meta && typeof result.meta === 'object' ? { ...result.meta } : {}),
      origin,
      stack: buildChallengeStack(origin, bundlePath),
      duration: String(elapsedMs),
    };

    // Round-trip through JSON so the proof contains only plain objects from
    // this realm (the challenge result comes from a node:vm context).
    const proofJson = JSON.stringify({
      server_hashes: serverHashes,
      client_hashes: clientHashes,
      signals,
      meta,
    });
    const proof = JSON.parse(proofJson);
    const proofBase64 = Buffer.from(proofJson, 'utf8').toString('base64');
    return { proof, proofBase64, rawHashes, elapsedMs };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
