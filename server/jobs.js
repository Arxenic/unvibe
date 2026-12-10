// Background jobs with step status; the UI polls them.
import crypto from 'node:crypto';

const jobs = new Map();
export const runningJobs = () => [...jobs.values()].filter((j) => j.status === 'running').length;
// While an update is being installed and Unvibe restarts, nothing new may start (it would be cut off).
let updating = false;
export function beginUpdate() { if (updating || runningJobs()) return false; updating = true; return true; }
export const endUpdate = () => { updating = false; };
export function getJob(id) { return jobs.get(id) || null; }
export function newJob(kind, projectId, steps) {
  if (updating) throw Object.assign(new Error('Unvibe is installing an update and will be back in a moment. Try again then.'), { status: 409 });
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
