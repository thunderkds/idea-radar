/**
 * GitHub REST client for the skill scan. Every request goes to https://api.github.com and nowhere else; the token
 * is sent only in the Authorization header and never appears in an error. One place limits the load: at most 10
 * requests at once, at most 30 Search calls a minute, a pause on any rate-limit answer, and a sticky stop when the
 * hourly budget falls to a reserve (the scan then ends as `partial`).
 */

const BASE = "https://api.github.com";
const USER_AGENT = "idea-radar-skillhub";
const MAX_CONCURRENT = 10;
const SEARCH_PER_WINDOW = 30;
const SEARCH_WINDOW_MS = 60_000;
/** Stop when the hourly budget left is this low or lower. */
export const DEFAULT_RESERVE = 100;
const MAX_RETRIES = 3;
/** A pause longer than this ends the scan instead (an hour-long wait is for the next run). */
const MAX_WAIT_MS = 5 * 60_000;
const SECONDARY_BACKOFF_MS = 60_000;
const MAX_REDIRECTS = 3;
const REQUEST_TIMEOUT_MS = 30_000;

/** A GitHub answer that is not a success and not a rate limit (404, 409, 5xx, ...). */
export class GithubError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "GithubError";
  }
}

/** The hourly budget is at the reserve, or a rate limit will not lift soon: stop the scan, keep what it has. */
export class BudgetExhaustedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BudgetExhaustedError";
  }
}

export interface GithubClientOptions {
  token: string;
  /** Injected in tests; defaults to the global `fetch`. */
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  reserve?: number;
}

const refuse = (what: string): Error => new Error(`refused: ${what} is not an api.github.com path`);

export class GithubClient {
  private readonly token: string;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly reserve: number;

  private active = 0;
  private readonly waiters: (() => void)[] = [];
  private searchStamps: number[] = [];
  private searchTurn: Promise<void> = Promise.resolve();
  private pausedUntil = 0;
  private remaining: number | null = null;
  private resetAtMs = 0;
  private exhausted: BudgetExhaustedError | null = null;

  constructor(options: GithubClientOptions) {
    this.token = options.token;
    this.fetchImpl = options.fetch ?? fetch;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.reserve = options.reserve ?? DEFAULT_RESERVE;
  }

  /** GET an API path such as `/repos/o/r` (must start with a single "/"); resolves to the parsed JSON body. */
  async get(path: string): Promise<unknown> {
    const url = this.resolve(path);
    await this.acquire();
    try {
      return await this.send(url);
    } finally {
      this.release();
    }
  }

  /** The URL of `target` (an API path, or a redirect location relative to `from`); refuses any other origin. */
  private resolve(target: string, from?: URL): URL {
    // An API path starts with exactly one "/": "//host/x" and "https://host/x" are never allowed as the first request.
    if (typeof target !== "string" || (from === undefined && (!target.startsWith("/") || target.startsWith("//")))) {
      throw refuse(String(target));
    }
    let url: URL;
    try {
      url = new URL(target, from ?? BASE);
    } catch {
      throw refuse(target);
    }
    if (url.origin !== BASE) throw refuse(target);
    return url;
  }

  private redact(text: string): string {
    return this.token ? text.split(this.token).join("[redacted]") : text;
  }

  private async acquire(): Promise<void> {
    if (this.active < MAX_CONCURRENT) {
      this.active += 1;
      return;
    }
    await new Promise<void>((resolve) => this.waiters.push(resolve));
  }

  private release(): void {
    const next = this.waiters.shift();
    if (next)
      next(); // hand the slot over: `active` stays the same
    else this.active -= 1;
  }

  /** Wait until fewer than 30 Search calls started in the last minute; callers keep their order. */
  private searchSlot(): Promise<void> {
    const turn = this.searchTurn.then(async () => {
      for (;;) {
        const t = this.now();
        this.searchStamps = this.searchStamps.filter((s) => t - s < SEARCH_WINDOW_MS);
        if (this.searchStamps.length < SEARCH_PER_WINDOW) {
          this.searchStamps.push(t);
          return;
        }
        await this.sleep(this.searchStamps[0] + SEARCH_WINDOW_MS - t);
      }
    });
    this.searchTurn = turn.catch(() => {});
    return turn;
  }

  private stop(reason: string): never {
    this.exhausted ??= new BudgetExhaustedError(reason);
    throw this.exhausted;
  }

  private async send(first: URL): Promise<unknown> {
    let url = first;
    let retries = 0;
    let redirects = 0;
    for (;;) {
      if (this.exhausted) throw this.exhausted;
      for (let wait = this.pausedUntil - this.now(); wait > 0; wait = this.pausedUntil - this.now()) {
        await this.sleep(wait);
      }
      if (this.exhausted) throw this.exhausted;
      if (this.remaining !== null && this.now() < this.resetAtMs && this.remaining <= this.reserve) {
        this.stop(`GitHub hourly budget is at the reserve (${this.remaining} left, reserve ${this.reserve})`);
      }
      const isSearch = url.pathname.startsWith("/search/");
      if (isSearch) await this.searchSlot();

      const res = await this.fetchOnce(url);
      if (!isSearch) this.noteBudget(res.headers);

      if (res.status >= 300 && res.status < 400 && res.headers.has("location")) {
        redirects += 1;
        if (redirects > MAX_REDIRECTS)
          throw new GithubError(res.status, `GitHub GET ${first.pathname}: too many redirects`);
        url = this.resolve(res.headers.get("location") ?? "", url);
        continue;
      }
      if (res.ok) {
        try {
          return await res.json();
        } catch {
          throw new GithubError(res.status, `GitHub GET ${url.pathname}: the answer is not JSON`);
        }
      }

      const wait = await this.rateLimitWait(res, retries);
      if (wait === null) throw new GithubError(res.status, `GitHub GET ${url.pathname} failed: HTTP ${res.status}`);
      if (retries >= MAX_RETRIES) this.stop(`GitHub still limits requests after ${MAX_RETRIES} retries`);
      if (wait > MAX_WAIT_MS) this.stop(`GitHub asks for a ${Math.ceil(wait / 1000)} s pause; stopping this scan`);
      retries += 1;
      this.pausedUntil = Math.max(this.pausedUntil, this.now() + wait);
    }
  }

  private async fetchOnce(url: URL): Promise<Response> {
    try {
      return await this.fetchImpl(url.href, {
        method: "GET",
        redirect: "manual",
        headers: {
          authorization: `Bearer ${this.token}`,
          accept: "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          "user-agent": USER_AGENT,
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      // No `cause`: the original error can carry the token in its message.
      // eslint-disable-next-line preserve-caught-error
      throw new Error(
        `GitHub GET ${url.pathname} failed: ${this.redact(err instanceof Error ? err.message : String(err))}`,
      );
    }
  }

  private noteBudget(headers: Headers): void {
    const remaining = Number(headers.get("x-ratelimit-remaining"));
    const reset = Number(headers.get("x-ratelimit-reset"));
    if (headers.has("x-ratelimit-remaining") && Number.isFinite(remaining)) {
      this.remaining = remaining;
      // No usable reset header: keep the earlier reset, else assume an hour, so the reserve stop stays armed.
      if (headers.has("x-ratelimit-reset") && Number.isFinite(reset)) this.resetAtMs = reset * 1000;
      else if (this.resetAtMs <= this.now()) this.resetAtMs = this.now() + 3_600_000;
    }
  }

  /** Milliseconds to wait when the answer is a rate limit; null when it is some other error. */
  private async rateLimitWait(res: Response, retries: number): Promise<number | null> {
    if (res.status !== 403 && res.status !== 429) return null;
    const retryAfter = Number(res.headers.get("retry-after"));
    if (res.headers.has("retry-after") && Number.isFinite(retryAfter) && retryAfter >= 0) return retryAfter * 1000;
    if (res.headers.get("x-ratelimit-remaining") === "0") {
      const reset = Number(res.headers.get("x-ratelimit-reset"));
      return Number.isFinite(reset) ? Math.max(0, reset * 1000 - this.now()) + 1000 : MAX_WAIT_MS + 1;
    }
    const body = await res.text().catch(() => "");
    if (res.status === 429 || /rate limit|abuse/i.test(body.slice(0, 2000))) return SECONDARY_BACKOFF_MS * 2 ** retries;
    return null;
  }
}
