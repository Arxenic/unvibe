// Background jobs with step status; the UI polls them.
import crypto from 'node:crypto';

const jobs = new Map();
export const runningJobs = () => [...jobs.values()].filter((j) => j.status === 'running').length;
export function getJob(id) { return jobs.get(id) || null; }
export function newJob(kind, projectId, steps) {
  const id = crypto.randomBytes(6).toString('hex');
  const job = { id, kind, projectId, status: 'running', steps: steps.map((label) => ({ label, state: 'todo' })), startedAt: Date.now() };
  jobs.set(id, job);
  return job;
}
export const step = (job, i, state = 'doing', note) => { job.steps[i].state = state; if (note != null) job.steps[i].note = note; };
export function fail(job, e) {
  const i = job.steps.findIndex((s) => s.state === 'doing');
  if (i > -1) step(job, i, 'error');
  job.status = 'error'; job.error = String(e?.message || e);
}
