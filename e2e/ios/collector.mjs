import { createServer } from 'node:http';

/**
 * The Ionic sample posts every QA-panel log line here (see examples/ionic-app/src/app/qa-command.service.ts).
 * A simulator cannot be scripted through the DOM, so the log is the run's only read channel.
 */
export function startCollector(port = 4399) {
  /** @type {{ t: number, line: string }[]} */
  const entries = [];
  /** Commands waiting for the app to pick them up. */
  const queue = [];
  const server = createServer((req, res) => {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'content-type',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    // The app polls for commands: a simulator WebView cannot be scripted, and a gbqa:// deep link
    // only reaches a cold launch (Capacitor 8's SceneDelegate does not forward openURLContexts to JS).
    if (req.method === 'GET') {
      const next = queue.shift();
      if (!next) { res.writeHead(204, cors); res.end(); return; }
      res.writeHead(200, { ...cors, 'content-type': 'application/json' });
      res.end(JSON.stringify(next));
      return;
    }
    if (req.method !== 'POST') { res.writeHead(405, cors); res.end(); return; }
    let body = '';
    req.on('data', (chunk) => { body += chunk; if (body.length > 1_000_000) req.destroy(); });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body);
        if (typeof parsed?.line === 'string') entries.push({ t: Number(parsed.t) || Date.now(), line: parsed.line });
      } catch {
        // A malformed post is a driver bug, not a case failure; keep collecting.
      }
      res.writeHead(204, cors);
      res.end();
    });
  });

  const ready = new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', () => resolve(undefined));
  });

  /** Log lines with the panel's `HH:mm:ss.mmm ` stamp removed. */
  const lines = (from = 0) => entries.slice(from).map((e) => e.line.replace(/^\d\d:\d\d:\d\d\.\d{3} /, ''));

  return {
    ready,
    /** Queues a command for the app's next poll. */
    enqueue: (name, params = {}) => { queue.push({ name, query: new URLSearchParams(params).toString() }); },
    get pending() { return queue.length; },
    get length() { return entries.length; },
    lines,
    has: (pattern, from = 0) => lines(from).some((l) => pattern.test(l)),
    /**
     * The app's own clock for the first line matching `pattern`, or null.
     *
     * Timing measured from the driver's side includes however long the app took to hand the line
     * over — seconds, when it is busy drawing. Two of the app's own stamps subtract that out.
     */
    stampOf: (pattern, from = 0) => {
      const hit = entries.slice(from).find((e) => pattern.test(e.line.replace(/^\d\d:\d\d:\d\d\.\d{3} /, '')));
      return hit ? hit.t : null;
    },
    /** Lines with the app's own emission time, for timing evidence. */
    stamped: (from = 0) => entries.slice(from).map((e) => `${new Date(e.t).toISOString().slice(11, 23)} ${e.line.replace(/^\d\d:\d\d:\d\d\.\d{3} /, '')}`),
    /** Resolves with the matching line, or rejects when it never arrives. */
    async waitFor(pattern, timeoutMs = 20_000, from = 0) {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const hit = lines(from).find((l) => pattern.test(l));
        if (hit) return hit;
        if (Date.now() > deadline) throw new Error(`timed out after ${timeoutMs}ms waiting for ${pattern}`);
        await new Promise((r) => setTimeout(r, 250));
      }
    },
    /** Fails when a line DOES arrive inside the window (used for "nothing displays" cases). */
    async waitAbsent(pattern, windowMs, from = 0) {
      const deadline = Date.now() + windowMs;
      while (Date.now() < deadline) {
        const hit = lines(from).find((l) => pattern.test(l));
        if (hit) throw new Error(`expected no ${pattern} but got "${hit}"`);
        await new Promise((r) => setTimeout(r, 250));
      }
    },
    close: () => new Promise((resolve) => server.close(() => resolve(undefined))),
  };
}
