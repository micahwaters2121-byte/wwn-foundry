/**
 * One change at a time per chat card. Cards keep their state in a message flag,
 * so two quick clicks must not both start from the same old copy.
 */
const last = new Map();

/**
 * Run a job after every earlier job for the same message. Read the flag inside
 * the job, and never queue a card from its own job: it would wait for itself.
 */
export function queueCard(message, job) {
  const run = (last.get(message.id) ?? Promise.resolve()).then(job);
  const settled = run.catch(() => {}).then(() => {
    if (last.get(message.id) === settled) last.delete(message.id);
  });
  last.set(message.id, settled);
  return run;
}
