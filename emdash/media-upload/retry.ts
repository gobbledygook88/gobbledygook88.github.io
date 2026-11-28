/**
 * Retrying requests to the site: transient failures (network errors, timeouts,
 * rate limits, Cloudflare 5xx such as error 1102 "exceeded CPU") are retried
 * with exponential backoff; anything else fails straight away.
 */

/** Worth trying again: the site was busy, unreachable or over a limit */
export class TransientError extends Error {
	readonly retryAfterMs?: number;
	constructor(message: string, retryAfterMs?: number) {
		super(message);
		this.retryAfterMs = retryAfterMs;
	}
}

/** Signed out, or the sign-in can't be refreshed: stop the whole run */
export class SignInError extends Error {}

export interface RetryPolicy {
	attempts: number;
	baseDelayMs: number;
	maxDelayMs: number;
}

export interface RetryNotice {
	error: TransientError;
	attempt: number;
	attempts: number;
	delayMs: number;
}

/**
 * Shared by all uploads in a run, so that when the site says "slow down"
 * (429 with Retry-After) every upload waits, not only the one that was told.
 */
export class Cooldown {
	private until = 0;

	pauseFor(ms: number) {
		this.until = Math.max(this.until, Date.now() + ms);
	}

	async wait() {
		while (Date.now() < this.until) await sleep(this.until - Date.now());
	}
}

export async function withRetries<T>(
	attempt: () => Promise<T>,
	policy: RetryPolicy,
	cooldown: Cooldown,
	onRetry: (notice: RetryNotice) => void,
): Promise<T> {
	for (let attemptNumber = 1; ; attemptNumber++) {
		await cooldown.wait();
		try {
			return await attempt();
		} catch (error) {
			if (!(error instanceof TransientError) || attemptNumber >= policy.attempts) throw error;
			const delayMs = error.retryAfterMs ?? backoff(attemptNumber, policy);
			if (error.retryAfterMs !== undefined) cooldown.pauseFor(delayMs);
			onRetry({ error, attempt: attemptNumber, attempts: policy.attempts, delayMs });
			await sleep(delayMs);
		}
	}
}

/** Doubling delay with jitter, so parallel uploads don't retry in lockstep */
function backoff(attemptNumber: number, { baseDelayMs, maxDelayMs }: RetryPolicy) {
	const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** (attemptNumber - 1));
	return Math.round(delay / 2 + Math.random() * (delay / 2));
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
