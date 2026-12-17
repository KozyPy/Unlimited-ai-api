# Unlimited AI API (`ducklocal`)

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/Node.js-%3E%3D20-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![OpenAI API compatible](https://img.shields.io/badge/OpenAI-API%20compatible-412991?logo=openai&logoColor=white)](#openai-endpoint-post-v1chatcompletions)
[![Anthropic API compatible](https://img.shields.io/badge/Anthropic-API%20compatible-D97757)](#anthropic-endpoint-post-v1messages)
[![Tests: 43 passing](https://img.shields.io/badge/tests-43%20passing-brightgreen)](./test)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](#contributing)
[![GitHub stars](https://img.shields.io/github/stars/KozyPy/Unlimited-ai-api?style=social)](https://github.com/KozyPy/Unlimited-ai-api)

**Free local OpenAI-compatible and Anthropic-compatible API gateway for [DuckDuckGo AI Chat](https://duck.ai) (`duck.ai`).** Run **GPT-6 Luna**, **Claude Haiku 5.5**, **GPT-5.4 mini**, **Mistral Small**, **gpt-oss 120B**, and **Gemma 4** from **OpenCode**, **Claude Code**, or any OpenAI/Anthropic SDK client — with streaming, tool calling, vision input, and web-search citations. No paid API keys, no billing, no accounts.

Requests are proxied to Duck.ai's free anonymous chat service from a small Node.js server on your machine.

> **About the name:** "Unlimited" refers to not needing a paid API key or paid quota. Duck.ai's free anonymous usage has a daily budget that resets at midnight UTC. When it runs out, this gateway returns HTTP 429 with a `Retry-After` header. This project does **not** rotate accounts, bypass limits, or unlock paid models. Use it for personal experiments and respect Duck.ai's terms of service.

## Table of contents

- [Why use this?](#why-use-this)
- [Features](#features)
- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Use with OpenCode](#use-with-opencode)
- [Use with Claude Code](#use-with-claude-code)
- [Models](#models)
- [How it works](#how-it-works)
- [Tool calling](#tool-calling)
- [Images and attachments](#images-and-attachments)
- [API behavior and compatibility notes](#api-behavior-and-compatibility-notes)
- [Configuration](#configuration)
- [Daily limits and fair use](#daily-limits-and-fair-use)
- [Security and privacy](#security-and-privacy)
- [Project structure](#project-structure)
- [Development and testing](#development-and-testing)
- [Known limitations](#known-limitations)
- [FAQ](#faq)
- [Contributing](#contributing)
- [Credits](#credits)
- [License](#license)

## Why use this?

- **Zero cost, zero API keys** — uses Duck.ai's free anonymous tier; no OpenAI or Anthropic billing account is needed.
- **Works with the tools you already use** — OpenAI-compatible `/v1/chat/completions` for OpenCode and OpenAI SDKs, plus Anthropic-compatible `/v1/messages` for Claude Code.
- **Real streaming** — upstream text deltas are streamed as OpenAI `chat.completion.chunk` events or Anthropic `content_block_delta` events.
- **Agent-ready tool calling** — OpenCode and Claude Code tool schemas work through a JSON contract emulation layer with automatic retries and nudges.
- **Six free models with aliases** — GPT-6 Luna (default), GPT-5.4 mini, Claude Haiku 5.5, Mistral Small, gpt-oss 120B, and Gemma 4.
- **Vision, citations, and generated images** — image parts are forwarded inline; Duck.ai web-search sources and image tool output are surfaced in the reply.
- **Tiny footprint** — one runtime dependency (`parse5`), solves Duck.ai's anti-abuse challenge in-process in ~10–30 ms, no browser or headless Chromium.
- **Self-hosted and private by default** — binds to `127.0.0.1`, keeps no conversation storage, and supports an optional API key.

---

## Features

- **OpenAI-compatible API**
  - `POST /v1/chat/completions` (streaming and non-streaming)
  - `GET /v1/models`, `GET /v1/models/{id}`
- **Anthropic-compatible API** (for Claude Code)
  - `POST /v1/messages` (streaming and non-streaming)
  - `POST /v1/messages/count_tokens`
- **Models** served by Duck.ai's free tier (discovered live from Duck.ai, with aliases):
  - `gpt-6-luna` (default), `gpt-5.4-mini`, `claude-haiku-5-5`, `mistral-small-2603`, `tinfoil/gpt-oss-120b`, `tinfoil/gemma4-31b`
- **Streaming** with real upstream text deltas (SSE)
- **Tool / function calling** (emulated — see [Tool calling](#tool-calling))
- **Vision input** (base64 `data:` URIs or remote image URLs; PNG/WebP for best results)
- **Web-search citations and generated images** when Duck.ai's built-in tools fire
- **Automatic anti-abuse challenge solving** per request, with fresh challenge retries on 418/5xx/network errors
- **Optional API key** protection for `/v1/*`
- **Zero runtime dependencies beyond [`parse5`](https://www.npmjs.com/package/parse5)**

---

## Requirements

- Node.js **20 or newer**
- Network access to `https://duck.ai`

---

## Quick start

```bash
git clone https://github.com/KozyPy/Unlimited-ai-api.git
cd Unlimited-ai-api
npm install
cp .env.example .env    # optional
npm start
```

The server listens on `http://127.0.0.1:8787` by default.

```bash
curl http://127.0.0.1:8787/health
curl http://127.0.0.1:8787/v1/models
```

### OpenAI-style test

```bash
curl http://127.0.0.1:8787/v1/chat/completions \
  -H 'Content-Type: application/json' \
  -d '{
    "model": "gpt-6-luna",
    "messages": [
      {"role": "system", "content": "You are concise."},
      {"role": "user", "content": "Reply with exactly the single word PONG."}
    ]
  }'
```

### Streaming test

```bash
curl -N http://127.0.0.1:8787/v1/chat/completions \
  -H 'Content-Type: application/json' \
  -d '{
    "model": "gpt-6-luna",
    "stream": true,
    "messages": [{"role": "user", "content": "Count from 1 to 5."}]
  }'
```

### Anthropic-style test

```bash
curl http://127.0.0.1:8787/v1/messages \
  -H 'Content-Type: application/json' \
  -H 'anthropic-version: 2023-06-01' \
  -d '{
    "model": "claude-haiku-5-5",
    "max_tokens": 128,
    "messages": [{"role": "user", "content": "Reply with exactly the single word PONG."}]
  }'
```

---

## Use with OpenCode

Add a custom provider to your `opencode.json` (project file or `~/.config/opencode/opencode.json`):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "provider": {
    "ducklocal": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "Unlimited AI API (Duck.ai)",
      "options": {
        "baseURL": "http://127.0.0.1:8787/v1",
        "apiKey": "local"
      },
      "models": {
        "gpt-6-luna": { "name": "GPT-6 Luna (Duck.ai)" },
        "gpt-5.4-mini": { "name": "GPT-5.4 mini (Duck.ai)" },
        "claude-haiku-5-5": { "name": "Claude Haiku 5.5 (Duck.ai)" }
      }
    }
  },
  "model": "ducklocal/gpt-6-luna"
}
```

- `apiKey` can be any non-empty value when `DUCKLOCAL_API_KEY` is not set.
- If you set `DUCKLOCAL_API_KEY`, put the same value in `options.apiKey`.
- Tool calling works: OpenCode's tool schemas are sent as `tools` and converted to OpenAI `tool_calls` by the gateway.

Alternatively, any OpenAI-compatible client works with:

- **Base URL:** `http://127.0.0.1:8787/v1`
- **API key:** anything (or your `DUCKLOCAL_API_KEY`)
- **Model:** `gpt-6-luna`, `gpt-5.4-mini`, `claude-haiku-5-5`, ... or an alias like `gpt`, `haiku`, `mini`

---

## Use with Claude Code

Claude Code speaks the Anthropic Messages API, which this gateway implements at `/v1/messages`.

```bash
export ANTHROPIC_BASE_URL=http://127.0.0.1:8787
export ANTHROPIC_AUTH_TOKEN=local
# Optional: pick a specific model or alias
export ANTHROPIC_MODEL=claude-haiku-5-5
# Optional: faster model for small tasks
export ANTHROPIC_SMALL_FAST_MODEL=claude-haiku-5-5

claude
```

Or put the variables in `~/.claude/settings.json`:

```json
{
  "env": {
    "ANTHROPIC_BASE_URL": "http://127.0.0.1:8787",
    "ANTHROPIC_AUTH_TOKEN": "local",
    "ANTHROPIC_MODEL": "claude-haiku-5-5"
  }
}
```

Notes:

- If `DUCKLOCAL_API_KEY` is set, `ANTHROPIC_AUTH_TOKEN` (or `ANTHROPIC_API_KEY`) must equal it.
- Any Claude model name on the Anthropic endpoint (for example `claude-sonnet-4-5-20250929`) is mapped to the free **`claude-haiku-5-5`** model, so Claude Code's defaults work without extra configuration.
- Thinking blocks in requests are accepted and ignored; `thinking` enables low reasoning effort on models that support it.

---

## Models

Duck.ai's model list is fetched live from `https://duck.ai/duckchat/v1/models` and cached for a few minutes. Only models marked accessible on the free tier are exposed.

| Model ID | Aliases | Vision | Reasoning effort |
| --- | --- | --- | --- |
| `gpt-6-luna` (default) | `duck`, `gpt`, `luna`, `gpt-6` | Yes | `none`, `low` |
| `gpt-5.4-mini` | `gpt-5`, `gpt-5-mini`, `gpt-5.4`, `mini` | Yes | `none`, `low` |
| `claude-haiku-5-5` | `claude`, `haiku`, `claude-haiku` | Yes | `none`, `low` |
| `mistral-small-2603` | `mistral`, `mistral-small` | No | none |
| `tinfoil/gpt-oss-120b` | `gpt-oss`, `gpt-oss-120b`, `oss` | No | `low` |
| `tinfoil/gemma4-31b` | `gemma`, `gemma-4`, `gemma4` | Yes | `none`, `low` |

- Model IDs may be prefixed with `ducklocal/` or `duck.ai/` and are stripped.
- Unknown models return HTTP 400 with the list of available IDs.
- Restricted models (`gpt-6.1-terra`, `gpt-6.2-sol`, `claude-sonnet-5-5`, `claude-opus-5-5`) are rejected on the OpenAI endpoint. On the Anthropic endpoint, Claude names are mapped to `claude-haiku-5-5`.
- Reasoning effort mapping: `none`/empty → `none`; `minimal`/`low`/`medium`/`high`/`xhigh` → `low` on models that support it. For `tinfoil/gpt-oss-120b`, `none` becomes `low` because it only supports `low`. `mistral-small-2603` always uses `none`.
- The `model` field in responses echoes what the client requested (for compatibility); the resolved Duck.ai model is used upstream.

---

## How it works

```text
Client (OpenCode / Claude Code / curl)
        │  OpenAI or Anthropic JSON / SSE
        ▼
ducklocal (127.0.0.1:8787)
  ├─ validates request, folds system prompt into user message
  ├─ converts tools to a JSON contract prompt (if tools present)
  ├─ GET https://duck.ai/ → version tag + JS bundle hash
  ├─ GET https://duck.ai/duckchat/v1/status → fresh x-vqd-hash-1 challenge
  ├─ solves challenge in-process (node:vm + parse5 + browser stubs)
  └─ POST https://duck.ai/duckchat/v1/chat → SSE stream
        │
        ▼
Client receives OpenAI chat.completion chunks or Anthropic message events
```

Key implementation details:

1. **Fresh challenge per request.** Every chat request fetches a new `/status` challenge and solves it. Reusing the `x-vqd-hash-1` response header from a previous chat fails with HTTP 418 because that header is itself an unsolved challenge script.
2. **In-process challenge solver.** The upstream JavaScript challenge is executed in `node:vm` with browser-like DOM/JS stubs (`src/duck/stubs.js`, adapted from OmniRoute's MIT-licensed solver) and `parse5` for HTML parsing. Typical solve time is ~10–30 ms. The solver is validated in tests against eight captured real challenges and their recorded Chromium probe outputs.
3. **System prompt folding.** Duck.ai rejects `system`/`tool` roles. System/developer text is prepended into the first user message's text block; tool results are converted into user text blocks.
4. **Retries.** On `418`, `401`, `403`, `5xx`, timeouts, or network errors before any output is streamed, the gateway re-bootstraps if needed and retries with a fresh challenge (default: 2 retries). A 429 is never retried; it is surfaced with `Retry-After`.
5. **Streaming.** Upstream SSE text deltas are re-emitted as OpenAI `chat.completion.chunk` events or Anthropic `content_block_delta` events. Errors are mapped to each protocol's error format.

---

## Tool calling

Duck.ai does not accept OpenAI/Anthropic tool schemas, so function calling is **emulated at the gateway**:

1. Tool definitions are serialized into a system instruction that describes each function, its JSON Schema, and an exact reply contract:
   ```json
   {"tool_calls": [{"name": "<tool name>", "arguments": { ... }}]}
   ```
2. The request is sent upstream with `canUseTools: false` and the reminder appended to the latest user message.
3. The response text is parsed into structured calls:
   - OpenAI: `message.tool_calls` + `finish_reason: "tool_calls"`
   - Anthropic: `content: [{"type": "tool_use", ...}]` + `stop_reason: "tool_use"`
4. If the model refuses, says a tool is unavailable, or fires Duck.ai's built-in web search / image generation instead of following the contract, the gateway retries (up to 3 attempts) with a correction nudge.
5. Tool results sent back by the client (`role: "tool"` / `tool_result` blocks) are serialized as conversation text for the next turn. Assistant `tool_calls` / `tool_use` blocks from history are serialized as `[Called tool name with arguments {...}]`.

Supported:

- OpenAI `tools` (`type: "function"`), legacy `functions` / `function_call`
- `tool_choice`: `auto`, `none`, `required`, `{"type":"function","function":{"name":"..."}}`
- Multiple parallel tool calls; `parallel_tool_calls: false` truncates to one call
- Anthropic `tools` with `input_schema`, `tool_choice`: `auto`, `none`, `any`, `{type:"tool", name}`, `disable_parallel_tool_use`
- Streaming tool calls

Limitations:

- The gateway does **not** execute tools; the client does.
- Math/parameter accuracy inside arguments depends on the upstream model.
- When streaming with tools, the gateway buffers the upstream reply to parse the JSON contract, then emits the tool call as a single chunk.
- Built-in tool declarations like `{"type":"web_search"}` are ignored (Duck.ai already has built-in web search); they are not emulated as function tools.

---

## Images and attachments

- OpenAI: `image_url` content parts with a `data:image/...;base64,...` URI or a public `http(s)` URL (downloaded by the gateway, max 10 MB).
- Anthropic: `image` blocks with `source.type: "base64"` or `source.type: "url"`.
- Duck.ai free limits: at most **3 images per turn** and **5 images per conversation**; the gateway rejects conversations with more than 5 images. Images are sent inline as `{type:"image", mimeType, image}` content blocks.
- PNG and WebP are accepted upstream as-is. JPEG/GIF conversion is not implemented in this version; convert to PNG/WebP if the upstream rejects the image.
- Audio, arbitrary file parts, and PDF/document blocks are not supported and return HTTP 400 (Anthropic `document` blocks are ignored).
- Generated images from Duck.ai's built-in image tool are appended to the reply as Markdown data-URI images.

---

## API behavior and compatibility notes

### OpenAI endpoint: `POST /v1/chat/completions`

- Supports `messages` with roles `system`, `developer`, `user`, `assistant`, `tool`, `function`.
- Content parts: `text`, `input_text`, `image_url`, `refusal`. Unsupported part types return 400.
- Supports `stream`, `stream_options.include_usage`, `tools`, `tool_choice`, `functions`, `function_call`, `parallel_tool_calls`, `reasoning_effort`, `model`.
- `n` other than 1, `logprobs`, `response_format`, `presence_penalty`, etc. are ignored.
- Non-streaming response: standard `chat.completion` object with `usage` (estimated token counts).
- Streaming response: `chat.completion.chunk` events ending with `data: [DONE]`. When `stream_options.include_usage` is true, a final usage chunk with `choices: []` is sent before `[DONE]`.

### Anthropic endpoint: `POST /v1/messages`

- Request fields: `model`, `max_tokens`, `messages`, `system` (string or text blocks), `stream`, `tools`, `tool_choice`, `thinking`, `reasoning_effort`, `output_config.effort`.
- Message content: `text`, `image` (`base64` or `url`), `tool_use` (assistant), `tool_result` (user, text and image content). `thinking` / `redacted_thinking` blocks in history are ignored.
- Non-streaming response: standard `message` object with `content`, `stop_reason` (`end_turn` or `tool_use`), and estimated `usage`.
- Streaming response events: `message_start`, `content_block_start`, `content_block_delta` (`text_delta` or `input_json_delta`), `content_block_stop`, `message_delta` (with `stop_reason` and `usage`), `message_stop`. Mid-stream errors emit an `error` event.
- `POST /v1/messages/count_tokens` returns `{ "input_tokens": <estimate> }` and requires no upstream call.

### Aliases and convenience routes

Every route is also available without the `/v1` prefix (`/chat/completions`, `/messages`, `/messages/count_tokens`, `/models`). `GET /health` (and `GET /`) returns service info without auth.

### Token usage

Upstream does not report token counts; `usage` values are local estimates and are not suitable for billing or exact accounting.

### Errors

Errors use the native envelope for each endpoint:

- OpenAI: `{ "error": { "message", "type", "param", "code" } }`
- Anthropic: `{ "type": "error", "error": { "type", "message" } }`

| Upstream / condition | HTTP status | Code (OpenAI) | Notes |
| --- | --- | --- | --- |
| Daily free limit (429) | 429 | `rate_limit_exceeded` | `Retry-After` set to seconds until next 00:00 UTC (or upstream value) |
| Challenge rejected after retries (418) | 502 | `challenge_failed` | Duck.ai changed its challenge or anti-abuse check |
| Network blocked / region unavailable (451) | 451 | `unavailable_region` | Returned as-is with explanation |
| Upstream 400 | 400 | `upstream_bad_request` | Includes upstream detail snippet |
| Upstream 5xx / other | 502 | `upstream_error` | |
| Timeout | 504 | `upstream_timeout` | |
| Network failure | 502 | `upstream_unreachable` | |
| Unknown model | 400 | `model_not_found` | Lists available models |
| Restricted model | 400 | `model_not_available` | Free tier restriction |
| Invalid request | 400 | `invalid_request_error` variants | |
| Missing/invalid API key | 401 | `invalid_api_key` | Only when `DUCKLOCAL_API_KEY` is set |
| Body too large | 413 | `body_too_large` | Default limit 30 MB |

When `stream: true` and the failure happens before any bytes are sent, the gateway returns a normal JSON error with the HTTP status. If it happens mid-stream, the gateway emits a protocol-appropriate error event and closes the stream.

---

## Configuration

Environment variables (`.env` is loaded automatically if present; existing environment variables win):

| Variable | Default | Description |
| --- | --- | --- |
| `DUCKLOCAL_HOST` / `HOST` | `127.0.0.1` | Bind address. Keep loopback unless you put auth in front. |
| `DUCKLOCAL_PORT` / `PORT` | `8787` | Listen port |
| `DUCKLOCAL_API_KEY` | empty | When set, `/v1/*` requires `Authorization: Bearer <key>` or `x-api-key: <key>` |
| `DUCKLOCAL_DEFAULT_MODEL` | `gpt-6-luna` | Model used when a request omits `model` |
| `DUCKLOCAL_TIMEOUT_MS` | `180000` | Upstream request timeout in ms |
| `DUCKLOCAL_MAX_BODY_MB` | `30` | Max request body size |
| `DUCKLOCAL_MAX_RETRIES` | `2` | Retries per chat request with fresh challenge |
| `DUCKLOCAL_DEBUG` | `0` | Set to `1` for verbose logs |
| `DUCKLOCAL_USER_AGENT` | Chrome 145 on Linux | User-Agent sent to Duck.ai (also hashed into the challenge proof) |
| `DUCK_BASE_URL` | `https://duck.ai` | Override upstream base URL (primarily for testing) |

Example with an API key:

```bash
DUCKLOCAL_API_KEY=my-secret npm start
```

---

## Daily limits and fair use

- Duck.ai gives anonymous chats a **daily budget that resets at midnight UTC**. All chats through this gateway spend from that same budget.
- When the budget is exhausted, Duck.ai responds with a rate limit. The gateway returns **HTTP 429** with `Retry-After` set to the seconds until the next midnight UTC, and a message explaining the reset.
- Models labelled "uses limits faster" (e.g. `gpt-5.4-mini`, `claude-haiku-5-5`) consume the budget differently than the default model.
- The gateway only retries errors that are safe to retry (challenge/network/5xx) and never retries 429. It does not rotate IPs, accounts, cookies, or bypass anything. Please do not hammer the service or use it commercially.
- Duck.ai is a third-party service and its protocol can change without notice. If you get HTTP 502 `challenge_failed`, the upstream challenge probably changed and the solver stubs need updating.

---

## Security and privacy

- **Local by default:** binds `127.0.0.1`. If you expose it on a LAN or the internet, set `DUCKLOCAL_API_KEY` and use TLS/reverse proxy; there is no other access control and CORS is open (`*`) for local browser clients.
- **No storage:** the gateway keeps requests in memory only, does not log message contents by default, and stores no conversations. Requests (including any images you send) go directly to `duck.ai`.
- **Challenge execution:** Duck.ai's anti-abuse challenge is JavaScript fetched from `https://duck.ai` and run in `node:vm` with browser stubs. `node:vm` is **not** a security sandbox; only run this software against the real `https://duck.ai` origin (or a source you trust). The `DUCK_BASE_URL` override exists for testing with mock servers.
- **API key comparison** uses constant-time comparison.

---

## Project structure

```text
CONTRIBUTING.md       Contribution workflow and guidelines
src/
  index.js            CLI entry point (loads .env, starts HTTP server)
  server.js           HTTP routing, CORS, auth, body parsing, error envelopes
  config.js           Environment configuration
  models.js           Live model list normalization, aliases, reasoning mapping
  messages.js         System folding, message helpers, token estimation helpers
  tools.js            Tool prompt contract, parsing, refusal/hijack detection
  gateway.js          Model resolution + tool-call retry loop
  openai.js           /v1/chat/completions handler (stream + non-stream)
  anthropic.js        /v1/messages and /v1/messages/count_tokens handlers
  sse.js              SSE write helpers
  util.js             IDs, retry-after helpers, token estimate, image download
  errors.js           Error classes, upstream status mapping, envelopes
  duck/
    client.js         Duck.ai bootstrap, /status challenge, /chat SSE client, retries
    solver.js         Challenge solver (vm + parse5)
    stubs.js          Browser-fidelity DOM/JS stubs for the challenge script
test/
  solver.test.js      All 8 captured challenge variants vs Chromium probes
  tools.test.js       Tool parsing, models, utilities
  server.test.js      OpenAI + Anthropic endpoint tests against a fake client
  fixtures/challenge-variants.json
scripts/
  live-smoke.js       Tiny live test against duck.ai (spends 1–2 free chats)
```

---

## Development and testing

```bash
npm test              # offline unit + integration tests (no network, no quota used)
npm run test:live     # live smoke: models + one PONG chat against duck.ai
node scripts/live-smoke.js --anthropic   # extra: one /v1/messages call
node scripts/live-smoke.js --tools       # extra: one tool-call emulation call
```

`npm test` runs 43 tests with Node's built-in test runner. They cover:

- All 8 captured challenge variants solved with outputs matching recorded Chromium probes, and proof shape/hash checks
- Tool contract parsing (code fences, prose wrapping, double-encoded args, shorthand arrays/objects, unknown tool rejection)
- Model aliases, restricted models, reasoning mapping, model listing
- OpenAI and Anthropic request conversion, streaming and non-streaming SSE shapes, tool_use/tool_calls, tool result history, nudge retries, built-in hijack stripping
- Error mapping (429 `Retry-After`, 418, 451, network, 400/502/504), mid-stream errors, auth, image parts

When running against Duck.ai directly via `npm start`, set `DUCKLOCAL_DEBUG=1` to see request timings.

---

## Known limitations

- **Not truly unlimited:** free anonymous daily budget applies.
- **Tool calling is emulated via prompt + JSON contract**, not native upstream function calling. It works well in live testing with `gpt-5.4-mini`, but very complex tool schemas or many tools may confuse smaller models; the gateway adds retries and nudges.
- **Single completion only:** `n > 1` rejected. No `/v1/embeddings`, `/v1/images/generations`, `/v1/responses`, `/v1/completions`, or audio endpoints.
- **Text streaming only upstream:** reasoning deltas (`role: "reasoning"`) from Duck.ai are not separately exposed; only final answer text is streamed. (Duck.ai's reasoning/thinking output is not forwarded.)
- **Upstream system role unsupported:** system prompts are folded into the first user message and may be treated with slightly less authority by models than a native system role.
- **No JPEG/GIF image conversion** (PNG/WebP recommended); no file/document uploads.
- **Usage numbers are estimates**, not exact tokens.
- **Protocol fragility:** Duck.ai can change its front-end, challenge, or SSE format at any time; fixes may require updating `src/duck/stubs.js` or `src/duck/client.js`.
- **No conversation persistence** on the gateway; multi-turn works because clients resend message history.

---

## FAQ

### Is this a free DuckDuckGo AI API / Duck.ai API?

Yes. It is an unofficial, local API wrapper around [DuckDuckGo AI Chat](https://duck.ai) that exposes Duck.ai's free models through standard OpenAI and Anthropic HTTP interfaces. You do not need an OpenAI or Anthropic API key.

### Does it bypass Duck.ai's daily limit?

No. Duck.ai enforces a free anonymous daily budget on its servers, resetting at midnight UTC. When the budget is spent, the gateway returns HTTP 429 with a `Retry-After` header. The project does not rotate accounts or IPs, spoof sessions, or otherwise evade upstream limits.

### Is it really "unlimited"?

"Unlimited" means no paid API key or paid quota. Duck.ai's free anonymous daily budget still applies. See [Daily limits and fair use](#daily-limits-and-fair-use).

### How do I use it with OpenCode?

Add a custom `@ai-sdk/openai-compatible` provider with `baseURL: "http://127.0.0.1:8787/v1"` in `opencode.json`. Full config: [Use with OpenCode](#use-with-opencode).

### How do I use it with Claude Code?

Set `ANTHROPIC_BASE_URL=http://127.0.0.1:8787` and `ANTHROPIC_AUTH_TOKEN=local`, then run `claude`. Full config: [Use with Claude Code](#use-with-claude-code).

### Which models are available for free?

`gpt-6-luna` (default), `gpt-5.4-mini`, `claude-haiku-5-5`, `mistral-small-2603`, `tinfoil/gpt-oss-120b`, and `tinfoil/gemma4-31b`, plus short aliases like `gpt`, `mini`, `haiku`, `mistral`, `gpt-oss`, and `gemma`. See [Models](#models).

### Does it support OpenAI function calling and Anthropic tool use?

Yes. Tool calls are emulated through a JSON prompt contract and returned in native OpenAI `tool_calls` / Anthropic `tool_use` shapes, for both streaming and non-streaming requests. See [Tool calling](#tool-calling).

### Can I use the official OpenAI or Anthropic SDKs with it?

Yes. Point the OpenAI SDK's `baseURL` at `http://127.0.0.1:8787/v1` (any non-empty API key works unless `DUCKLOCAL_API_KEY` is set), or the Anthropic SDK's `baseURL` at `http://127.0.0.1:8787`. The wire formats follow each provider's API structure.

### Why am I getting HTTP 429 or HTTP 502?

- **429:** Duck.ai's daily free budget is spent; read `Retry-After` for seconds until the UTC midnight reset.
- **502 `challenge_failed`:** Duck.ai changed its anti-abuse challenge or is rate-limiting your network; wait a bit or update the solver stubs.

### Is my data stored?

No. The gateway keeps requests in memory only, does not log message contents by default, and stores no conversation history. Requests are forwarded to `duck.ai`.

### Can I run it on another port or expose it to my LAN?

Yes. Set `DUCKLOCAL_PORT`, `DUCKLOCAL_HOST=0.0.0.0`, and a strong `DUCKLOCAL_API_KEY`. Put it behind TLS/reverse proxy if exposed beyond your machine. See [Configuration](#configuration).

---

## Contributing

Contributions, bug reports, and protocol fixes are welcome!

1. Fork the repository and create a branch (`git checkout -b feature/my-change`).
2. Install dependencies (`npm install`) and run the offline test suite (`npm test`).
3. For parser, model, or endpoint changes, add or update tests under `test/`.
4. Keep live-network tests out of `npm test`; use `scripts/live-smoke.js` sparingly so you do not burn Duck.ai's daily budget.
5. Open a pull request describing what changed and why.

Good places to help:

- Updating browser stubs when Duck.ai changes its challenge (see `src/duck/stubs.js` and `test/fixtures/challenge-variants.json`).
- Adding tests for OpenAI/Anthropic compatibility edge cases.
- Improving tool-call parsing and retry heuristics.
- Documentation fixes and client setup guides (OpenCode, Claude Code, SDK examples).

If this project saves you an API bill, consider giving it a ⭐ on [GitHub](https://github.com/KozyPy/Unlimited-ai-api) — it helps other developers find it.

---

## Credits

- Challenge-solving approach and browser stubs adapted from [OmniRoute](https://github.com/cheaper-inference/OmniRoute) (`open-sse/executors/duckduckgo-web/challenge.ts`, MIT license).
- HTML parsing by [`parse5`](https://github.com/inikulin/parse5).
- Protocol behavior cross-checked against the Vauth Duck.ai gateway reference and live Duck.ai traffic.

## License

[MIT](./LICENSE)
