// Records background job runs in job_runs, and gives each job a lock file so only one copy runs at a time.
const fs = require('node:fs');
const path = require('node:path');

const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');

async function recordJob(db, job, fn) {
  const { lastInsertRowid: id } = db.prepare('INSERT INTO job_runs (job, started_at) VALUES (?, ?)').run(job, now());
  try {
    const { result = 'ok', counts = null, note = null } = (await fn()) || {};
    db.prepare('UPDATE job_runs SET ended_at = ?, result = ?, counts = ?, note = ? WHERE id = ?')
      .run(now(), result, counts ? JSON.stringify(counts) : null, note, id);
    return { id, result, counts, note };
  } catch (err) {
    db.prepare("UPDATE job_runs SET ended_at = ?, result = 'failed', note = ? WHERE id = ?").run(now(), String(err.message).slice(0, 500), id);
    throw err;
  }
}

// → release() or null if another live process holds the lock. A lock left by a dead process is taken over.
function takeLock(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tryTake = () => {
    try {
      const fd = fs.openSync(file, 'wx');
      fs.writeSync(fd, String(process.pid));
      fs.closeSync(fd);
      return () => { try { fs.unlinkSync(file); } catch { /* gone */ } };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      return null;
    }
  };
  const release = tryTake();
  if (release) return release;
  // Someone holds it: is that process still alive?
  let pid = 0;
  try { pid = Number(fs.readFileSync(file, 'utf8')); } catch { /* unreadable */ }
  let alive = false;
  try { if (pid) { process.kill(pid, 0); alive = true; } } catch { alive = false; }
  if (alive) return null; // a live process holds it: never steal from it
  fs.unlinkSync(file);
  return tryTake();
}

module.exports = { recordJob, takeLock };
