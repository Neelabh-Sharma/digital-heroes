/**
 * Minimal in-process background job runner.
 *
 * Heavy work (CSV merges, production file generation) is queued here so HTTP requests return
 * immediately. Job state is persisted on the domain documents (e.g. CSVJob.status), so a restart
 * can re-queue unfinished work via the `recover` hooks. Swap for BullMQ/Redis when scaling out.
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

const registry = new Map<string, Registered>();
const inflight = new Set<Promise<void>>();
let started = false;

export function registerJob(name: string, handler: Handler, opts: { concurrency?: number; recover?: () => Promise<void> } = {}) {
  registry.set(name, { handler, concurrency: opts.concurrency ?? 1, running: 0, queue: [], recover: opts.recover });
}

export function enqueue(name: string, payload: unknown) {
  const job = registry.get(name);
  if (!job) throw new Error(`Unknown job "${name}"`);
  job.queue.push(payload);
  pump(name);
}

function pump(name: string) {
  const job = registry.get(name)!;
  while (job.running < job.concurrency && job.queue.length) {
    const payload = job.queue.shift();
    job.running++;
    const p = job
      .handler(payload)
      .catch((err) => logger.error({ err, job: name }, 'Background job failed'))
      .finally(() => {
        job.running--;
        inflight.delete(p);
        pump(name);
      });
    inflight.add(p);
  }
}

/** Await all queued & running jobs (used by tests and graceful shutdown). */
export async function drainJobs(): Promise<void> {
  while (inflight.size || [...registry.values()].some((j) => j.queue.length)) {
    await Promise.allSettled([...inflight]);
    await new Promise((r) => setImmediate(r));
  }
}

export function startJobWorkers() {
  if (started) return;
  started = true;
  for (const [name, job] of registry) {
    job.recover?.().catch((err) => logger.error({ err, job: name }, 'Job recovery failed'));
  }
}

export async function stopJobWorkers() {
  await drainJobs();
}

// Job modules self-register on import.
import './csvWorker';
