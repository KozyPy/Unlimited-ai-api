export class AppError extends Error {
  constructor(status, message, { type = 'invalid_request_error', code = null, param = null, retryAfter = null } = {}) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.type = type;
    this.code = code;
    this.param = param;
    this.retryAfter = retryAfter;
  }
}

export class InvalidRequestError extends AppError {
  constructor(message, param = null, code = null) {
    super(400, message, { type: 'invalid_request_error', code, param });
    this.name = 'InvalidRequestError';
  }
}

export class UpstreamError extends Error {
  constructor(status, message, { body = null, retryAfter = null, network = false, timeout = false, code = null } = {}) {
    super(message);
    this.name = 'UpstreamError';
    this.upstreamStatus = status;
    this.body = body;
    this.retryAfter = retryAfter;
    this.network = network;
    this.timeout = timeout;
    this.upstreamCode = code;
  }
}

export function secondsToMidnightUTC(now = Date.now()) {
  const d = new Date(now);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
  return Math.max(1, Math.ceil((next - now) / 1000));
}

function parseRetryAfter(value) {
  if (!value) return null;
  const n = Number(value);
  if (Number.isFinite(n) && n >= 0) return Math.ceil(n);
  const t = Date.parse(value);
  if (Number.isFinite(t)) return Math.max(1, Math.ceil((t - Date.now()) / 1000));
  return null;
}

export function mapUpstreamError(err) {
  if (err instanceof AppError) return err;
  if (!(err instanceof UpstreamError)) {
    return new AppError(500, err?.message || 'Internal server error', { type: 'api_error', code: 'internal_error' });
  }

  const status = err.upstreamStatus;
  if (status === 429) {
    const retryAfter = err.retryAfter || secondsToMidnightUTC();
    const reset = new Date(Date.now() + retryAfter * 1000).toISOString().slice(11, 16);
    return new AppError(
      429,
      `Duck.ai rate limit reached. The free anonymous daily budget resets at 00:00 UTC (in about ${Math.ceil(retryAfter / 3600)}h, ~${reset} UTC). Try again after the reset.`,
      { type: 'rate_limit_error', code: 'rate_limit_exceeded', retryAfter },
    );
  }
  if (status === 418) {
    return new AppError(502, 'Duck.ai rejected the anti-abuse challenge after retrying. Wait a moment and try again.', {
      type: 'upstream_error',
      code: 'challenge_failed',
    });
  }
  if (status === 451) {
    return new AppError(451, 'Duck.ai says this network or region is unavailable (HTTP 451).', {
      type: 'upstream_error',
      code: 'unavailable_region',
    });
  }
  if (status === 400) {
    const snippet = String(err.body || err.message || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    return new AppError(400, `Duck.ai rejected the request${snippet ? `: ${snippet}` : ''}`, {
      type: 'invalid_request_error',
      code: 'upstream_bad_request',
    });
  }
  if (err.timeout) {
    return new AppError(504, 'Duck.ai did not respond in time. Try again or increase DUCKLOCAL_TIMEOUT_MS.', {
      type: 'api_error',
      code: 'upstream_timeout',
    });
  }
  if (err.network || !status) {
    return new AppError(502, `Could not reach duck.ai: ${err.message}`, {
      type: 'api_error',
      code: 'upstream_unreachable',
    });
  }
  const detail = String(err.body || err.message || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  return new AppError(502, `Duck.ai returned HTTP ${status}${detail ? `: ${detail}` : ''}`, {
    type: 'upstream_error',
    code: 'upstream_error',
  });
}

export function openaiErrorBody(err) {
  const mapped = mapUpstreamError(err);
  return {
    error: {
      message: mapped.message,
      type: mapped.type,
      param: mapped.param ?? null,
      code: mapped.code ?? null,
    },
  };
}

export function anthropicErrorBody(err) {
  const mapped = mapUpstreamError(err);
  let type = mapped.type;
  if (type === 'invalid_request_error') type = 'invalid_request_error';
  else if (type === 'rate_limit_error') type = 'rate_limit_error';
  else if (mapped.status === 504 || mapped.status === 502) type = 'api_error';
  else if (type === 'upstream_error') type = 'api_error';
  return {
    type: 'error',
    error: {
      type,
      message: mapped.message,
    },
  };
}

export function parseRetryAfterHeader(value) {
  return parseRetryAfter(value);
}
