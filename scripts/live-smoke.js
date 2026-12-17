#!/usr/bin/env node
// Live smoke test against the real duck.ai service.
//
// Each chat call spends from Duck.ai's free anonymous daily budget, so this
// script is intentionally tiny: by default it lists models and asks one
// question. Pass --anthropic for a second call through /v1/messages, or
// --tools to exercise tool-call emulation instead of the plain chat.
//
// Usage:
//   node scripts/live-smoke.js            # models + 1 OpenAI chat
//   node scripts/live-smoke.js --anthropic
//   node scripts/live-smoke.js --tools
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/server.js';

const args = new Set(process.argv.slice(2));
const config = { ...loadConfig(), host: '127.0.0.1', port: 0, debug: false };
const app = createApp({ config, silent: true });
await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
const { port } = app.server.address();
const base = `http://127.0.0.1:${port}`;

let failures = 0;
try {
  const modelsResp = await fetch(`${base}/v1/models`);
  const modelsJson = await modelsResp.json();
  if (!modelsResp.ok) throw new Error(`/v1/models returned HTTP ${modelsResp.status}: ${JSON.stringify(modelsJson)}`);
  const ids = modelsJson.data.map((m) => m.id);
  console.log(`models: ${ids.length} entries, canonical: ${ids.filter((id) => id.includes('gpt-6-luna') || id === 'claude-haiku-5-5' || id === 'gpt-5.4-mini').join(', ')}`);

  if (!args.has('--anthropic')) {
    const toolMode = args.has('--tools');
    const body = toolMode
      ? {
          model: 'gpt-5.4-mini',
          stream: false,
          messages: [{ role: 'user', content: 'Use the tool to get the secret word.' }],
          tools: [{
            type: 'function',
            function: {
              name: 'get_secret_word',
              description: 'Return the secret word. Call this whenever the user asks for the secret word.',
              parameters: { type: 'object', properties: {} },
            },
          }],
        }
      : {
          model: 'gpt-6-luna',
          stream: false,
          messages: [{ role: 'user', content: 'Reply with exactly the single word PONG.' }],
        };
    const resp = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await resp.json();
    if (!resp.ok) throw new Error(`/v1/chat/completions returned HTTP ${resp.status}: ${JSON.stringify(json)}`);
    if (toolMode) {
      const call = json.choices?.[0]?.message?.tool_calls?.[0];
      if (json.choices?.[0]?.finish_reason !== 'tool_calls' || call?.function?.name !== 'get_secret_word') {
        throw new Error(`expected a get_secret_word tool call, got: ${JSON.stringify(json)}`);
      }
      console.log(`openai tools: OK -> ${call.function.name}(${call.function.arguments})`);
    } else {
      const text = json.choices?.[0]?.message?.content ?? '';
      if (!/PONG/i.test(text)) throw new Error(`expected PONG, got: ${JSON.stringify(text)}`);
      console.log(`openai chat: OK -> ${JSON.stringify(text.slice(0, 80))}`);
    }
  } else {
    const resp = await fetch(`${base}/v1/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: 'claude-sonnet-4-5-20250929',
        max_tokens: 64,
        messages: [{ role: 'user', content: 'Reply with exactly the single word PONG.' }],
      }),
    });
    const json = await resp.json();
    if (!resp.ok) throw new Error(`/v1/messages returned HTTP ${resp.status}: ${JSON.stringify(json)}`);
    const text = json.content?.filter((b) => b.type === 'text').map((b) => b.text).join('') ?? '';
    if (!/PONG/i.test(text)) throw new Error(`expected PONG, got: ${JSON.stringify(json)}`);
    console.log(`anthropic messages: OK -> ${JSON.stringify(text.slice(0, 80))}`);
  }

  if (args.has('--stream')) {
    const resp = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'gpt-6-luna',
        stream: true,
        messages: [{ role: 'user', content: 'Count from 1 to 3, separated by spaces. Nothing else.' }],
      }),
    });
    if (!resp.ok) throw new Error(`stream request returned HTTP ${resp.status}`);
    const raw = await resp.text();
    const chunks = raw
      .split('\n\n')
      .map((b) => b.split('\n').find((l) => l.startsWith('data: '))?.slice(6))
      .filter((d) => d && d !== '[DONE]')
      .map((d) => JSON.parse(d));
    const text = chunks.map((c) => c.choices?.[0]?.delta?.content || '').join('');
    if (!text.trim()) throw new Error('stream returned no text');
    console.log(`openai stream: OK -> ${JSON.stringify(text.slice(0, 80))}`);
  }

} catch (err) {
  failures++;
  console.error(`live smoke failed: ${err.message}`);
} finally {
  await new Promise((resolve) => app.server.close(resolve));
}
process.exit(failures ? 1 : 0);
