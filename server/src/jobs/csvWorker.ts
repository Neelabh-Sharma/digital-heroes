/**
 * CSV variable-data worker: registerJob('csv.process', ...). The heavy lifting lives in
 * services/csv.service.ts (processCsvJob) so production generation can run the same code inline.
 * `recover` re-queues jobs that were queued/processing when the server stopped.
 */
import { CSVJob } from '../models/CSVJob';
import { logger } from '../utils/logger';
import { enqueue, registerJob } from './index';
import { CSV_JOB_NAME, processCsvJob } from '../services/csv.service';

let registered = false;

async function recover() {
  const stuck = await CSVJob.find({ status: { $in: ['queued', 'processing'] } }).select('_id').lean();
  for (const j of stuck) {
    await CSVJob.updateOne({ _id: j._id }, { $set: { status: 'queued', progress: 0 } });
    enqueue(CSV_JOB_NAME, { jobId: String(j._id) });
  }
  if (stuck.length) logger.info({ count: stuck.length }, 'Re-queued unfinished CSV jobs');
}

/** Idempotent; safe to call from services before enqueueing (import-cycle friendly). */
export function registerCsvWorker(force = false) {
  if (registered && !force) return;
  registerJob(
    CSV_JOB_NAME,
    async (payload: { jobId: string }) => {
      try {
        await processCsvJob(payload.jobId);
      } catch (err) {
        logger.warn({ err, jobId: payload.jobId }, 'CSV job failed');
      }
    },
    { recover },
  );
  registered = true;
}

// Self-register on import. During a circular import the job registry may not be initialised yet,
// in which case registration is retried on the next tick (and again lazily by csv.service).
try {
  registerCsvWorker();
} catch {
  setImmediate(() => {
    try {
      registerCsvWorker();
    } catch (err) {
      logger.error({ err }, 'CSV worker registration failed');
    }
  });
}
