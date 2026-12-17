import fs from 'node:fs';

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const DEFAULT_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36';

function intEnv(value, fallback) {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function loadConfig(env = process.env) {
  const port = intEnv(env.DUCKLOCAL_PORT ?? env.PORT, 8787);
  const timeoutMs = intEnv(env.DUCKLOCAL_TIMEOUT_MS, 180000);
  const maxBodyMb = intEnv(env.DUCKLOCAL_MAX_BODY_MB, 30);
  return {
    version: pkg.version,
    host: env.DUCKLOCAL_HOST || env.HOST || '127.0.0.1',
    port,
    apiKey: env.DUCKLOCAL_API_KEY || '',
    defaultModel: env.DUCKLOCAL_DEFAULT_MODEL || env.DUCK_MODEL || 'gpt-6-luna',
    userAgent: env.DUCKLOCAL_USER_AGENT || env.DUCK_USER_AGENT || DEFAULT_UA,
    timeoutMs,
    maxBodyBytes: maxBodyMb * 1024 * 1024,
    maxBodyMb,
    debug: env.DUCKLOCAL_DEBUG === '1' || env.DUCKLOCAL_DEBUG === 'true',
    baseUrl: (env.DUCK_BASE_URL || 'https://duck.ai').replace(/\/+$/, ''),
    maxRetries: intEnv(env.DUCKLOCAL_MAX_RETRIES, 2),
  };
}
