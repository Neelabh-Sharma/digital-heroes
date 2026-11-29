/**
 * Minimal in-process background job runner.
 *
 * Heavy work (CSV merges, production file generation, post-payment fulfilment) is queued here so
 * HTTP requests return immediately. Job state is persisted on the domain documents (e.g.
 * CSVJob.status), so a restart can re-queue unfinished work via the `recover` hooks.
 * Swap for BullMQ/Redis when scaling out - the registerJob/enqueue interface stays the same.
 *
 * Import-cycle safety: services register their jobs at module load, and modules may be loaded in
 * any order (CommonJS hoists requires above top-level declarations). The runner's state is
 * therefore created lazily inside a function instead of in top-level `const`s, so a register or
 * enqueue call can never hit an uninitialised binding.
 */
import { logger } from '../utils/logger';

type Handler = (payload: any) => Promise<void>;
interface Registered {
  handler: Handler;
  concurrency: number;
  running: number;
  queue: any[];
  recover?: () => Promise<void>;
}
interface RunnerState {
  registry: Map<string, Registered>;
  /** payloads enqueued before their job was registered (drained on registration) */
  pending: Map<string, any[]>;
  inflight: Set<Promise<void>>;
  started: boolean;
}

let runner: RunnerState | undefined;
function state(): RunnerState {
  if (!runner) runner = { registry: new Map(), pending: new Map(), inflight: new Set(), started: false };
  return runner;
}

export function registerJob(name: string, handler: Handler, opts: { concurrency?: number; recover?: () => Promise<void> } = {}) {
  const s = state();
  const existing = s.registry.get(name);
  const queued = [...(existing?.queue ?? []), ...(s.pending.get(name) ?? [])];
  s.pending.delete(name);
  s.registry.set(name, { handler, concurrency: opts.concurrency ?? 1, running: existing?.running ?? 0, queue: queued, recover: opts.recover });
  if (queued.length) pump(name);
}

export function enqueue(name: string, payload: unknown) {
  const s = state();
  const job = s.registry.get(name);
  if (!job) {
    // Registration may still be in flight (module load order); hold the payload until it arrives.
    s.pending.set(name, [...(s.pending.get(name) ?? []), payload]);
    logger.debug({ job: name }, 'Job enqueued before registration; holding');
    return;
  }
  job.queue.push(payload);
  pump(name);
}

export function isRegistered(name: string) {
  return state().registry.has(name);
}

function pump(name: string) {
  const s = state();
  const job = s.registry.get(name)!;
  while (job.running < job.concurrency && job.queue.length) {
    const payload = job.queue.shift();
    job.running++;
    const p: Promise<void> = job
      .handler(payload)
      .catch((err) => logger.error({ err, job: name }, 'Background job failed'))
      .finally(() => {
        job.running--;
        s.inflight.delete(p);
        pump(name);
      });
    s.inflight.add(p);
  }
}

/** Await all queued & running jobs (used by tests and graceful shutdown). */
export async function drainJobs(): Promise<void> {
  const s = state();
  while (s.inflight.size || [...s.registry.values()].some((j) => j.queue.length)) {
    await Promise.allSettled([...s.inflight]);
    await new Promise((r) => setImmediate(r));
  }
  if (s.pending.size) logger.warn({ jobs: [...s.pending.keys()] }, 'Jobs enqueued but never registered');
}

export function startJobWorkers() {
  const s = state();
  if (s.started) return;
  s.started = true;
  for (const [name, job] of s.registry) {
    job.recover?.().catch((err) => logger.error({ err, job: name }, 'Job recovery failed'));
  }
}

export async function stopJobWorkers() {
  await drainJobs();
}
