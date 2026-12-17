import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';
import { buildChallengeStack, buildHtmlLookup, countHtmlElements, sha256Base64, solveChallenge } from '../src/duck/solver.js';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36';
const variants = JSON.parse(fs.readFileSync(new URL('./fixtures/challenge-variants.json', import.meta.url), 'utf8'));

test('HTML lookup uses serialized parse5 fragments with element counts', () => {
  const js = `const a = '<div id=x><span>hi</span></div>'; const b = "<p class=y>ok</p>";`;
  const lookup = buildHtmlLookup(js);
  assert.deepEqual(Object.keys(lookup).sort(), ['<div id=x><span>hi</span></div>', '<p class=y>ok</p>'].sort());
  assert.equal(lookup['<div id=x><span>hi</span></div>'].count, 3);
  assert.match(lookup['<div id=x><span>hi</span></div>'].html, /<div id="x"><span>hi<\/span><\/div>/);
  assert.equal(lookup['<p class=y>ok</p>'].html, '<p class="y">ok</p>');
});

test('countHtmlElements ignores the document fragment wrapper', () => {
  assert.equal(countHtmlElements(null), 0);
  assert.equal(countHtmlElements({ nodeName: '#document-fragment', childNodes: [{ nodeName: 'p', childNodes: [] }] }), 1);
});

test('sha256Base64 matches known vector', () => {
  assert.equal(sha256Base64('abc'), 'ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=');
});

test('challenge stack points at the bundle URL', () => {
  const stack = buildChallengeStack('https://duck.ai', '/dist/duckai-dist/entry.duckai.js');
  assert.match(stack, /^Error\nat l \(https:\/\/duck\.ai\/dist\/duckai-dist\/entry\.duckai\.js:2:1695625\)/);
});

for (const [name, variant] of Object.entries(variants)) {
  test(`solves captured challenge ${name} like Chromium`, async () => {
    const { proof, proofBase64, rawHashes } = await solveChallenge(variant.challengeBase64, UA, {
      origin: 'https://duck.ai',
      bundlePath: '/dist/duckai-dist/entry.duckai.js',
    });

    // The browser probes are the two numeric values the real page produced.
    assert.deepEqual(rawHashes.slice(1), variant.browserProbes);
    assert.equal(rawHashes[0], UA);

    // Proof is the base64 of the JSON document sent as x-vqd-hash-1.
    assert.deepEqual(JSON.parse(Buffer.from(proofBase64, 'base64').toString('utf8')), proof);

    assert.ok(Array.isArray(proof.server_hashes));
    assert.equal(proof.client_hashes.length, 3);
    for (const hash of proof.client_hashes) {
      assert.match(hash, /^[A-Za-z0-9+/]{43}=$/);
      assert.equal(Buffer.from(hash, 'base64').length, 32);
    }
    assert.equal(proof.client_hashes[0], sha256Base64(UA));
    assert.equal(proof.client_hashes[1], sha256Base64(String(variant.browserProbes[0])));
    assert.equal(proof.client_hashes[2], sha256Base64(String(variant.browserProbes[1])));

    assert.ok(proof.signals && typeof proof.signals === 'object' && !Array.isArray(proof.signals));
    assert.ok(proof.meta && typeof proof.meta === 'object');
    assert.equal(String(proof.meta.v), '4');
    assert.equal(proof.meta.origin, 'https://duck.ai');
    assert.match(proof.meta.stack, /entry\.duckai\.js:2:1695625/);
    assert.match(proof.meta.duration, /^\d+$/);
    assert.equal(typeof proof.meta.challenge_id, 'string');
    assert.ok(String(proof.meta.timestamp).length > 0);
    assert.equal(typeof proof.meta.debug, 'string');
  });
}

test('empty challenge is rejected', async () => {
  await assert.rejects(() => solveChallenge('', UA), /Empty Duck\.ai challenge/);
  await assert.rejects(() => solveChallenge(Buffer.from('   ').toString('base64'), UA), /Empty Duck\.ai challenge/);
});

test('proof client hashes are deterministic for the same challenge and UA', async () => {
  const [name, variant] = Object.entries(variants)[0];
  const a = await solveChallenge(variant.challengeBase64, UA);
  const b = await solveChallenge(variant.challengeBase64, UA);
  assert.deepEqual(a.proof.client_hashes, b.proof.client_hashes);
  assert.equal(
    a.proof.client_hashes[0],
    createHash('sha256').update(UA).digest('base64'),
  );
  assert.ok(name);
});
