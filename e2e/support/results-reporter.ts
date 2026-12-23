import { mkdirSync, writeFileSync } from 'node:fs';
import type { FullResult, Reporter, TestCase, TestResult } from '@playwright/test/reporter';

/**
 * Writes e2e/results/web-results.json in the shape the in-app QA plan page bakes in:
 * `{ "<CASE-ID>": { "s": "pass" | "fail" | "blocked", "n": "<note>" } }`. A test maps to a case
 * through its title prefix `[R-01] …`; its evidence comes from `note` annotations
 * (`test.info().annotations.push({ type: 'note', description })`), a skip reason, or the failure.
 */
interface CaseResult { s: 'pass' | 'fail' | 'blocked'; n: string }
const RANK: Record<CaseResult['s'], number> = { pass: 0, blocked: 1, fail: 2 };

class ResultsReporter implements Reporter {
  private readonly results: Record<string, CaseResult> = {};

  onTestEnd(test: TestCase, result: TestResult): void {
    const match = /^\[([A-Z]+-\d+[a-z]?)\]/.exec(test.title);
    if (!match) return;
    const annotations = [...test.annotations, ...(result.annotations ?? [])];
    // The same annotation can surface on both the test and the result; keep each note once, in order.
    const notes = [...new Set(annotations.filter((a) => a.type === 'note').map((a) => a.description ?? '').filter(Boolean))];
    const skip = annotations.find((a) => a.type === 'skip' || a.type === 'fixme')?.description;
    // eslint-disable-next-line no-control-regex -- strips the ANSI colour codes Playwright puts in messages
    const error = result.error?.message?.replace(/\u001b\[[0-9;]*m/g, '').split('\n')[0];
    const s: CaseResult['s'] = result.status === 'passed' ? 'pass' : result.status === 'skipped' ? 'blocked' : 'fail';
    const parts = [...notes];
    if (s === 'blocked' && skip) parts.push(`Blocked: ${skip}`);
    if (s === 'fail' && error) parts.push(`Failed: ${error}`);
    const key = match[1]!;
    const project = test.parent.project()?.name ?? 'vanilla';
    const prev = this.results[key];
    // The baseline cases run in every sample project: the vanilla run owns the plain note, a later
    // project appends its own, and the case keeps the worst status any project produced.
    if (!prev) this.results[key] = { s, n: parts.join(' ') };
    else this.results[key] = { s: RANK[s] > RANK[prev.s] ? s : prev.s, n: `${prev.n} · ${project}: ${parts.join(' ') || s}` };
  }

  onEnd(_result: FullResult): void {
    mkdirSync('e2e/results', { recursive: true });
    const ordered = Object.fromEntries(Object.entries(this.results).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })));
    writeFileSync('e2e/results/web-results.json', JSON.stringify(ordered, null, 1));
    const counts = Object.values(ordered).reduce((acc, r) => ({ ...acc, [r.s]: (acc[r.s] ?? 0) + 1 }), {} as Record<string, number>);
    process.stdout.write(`web-results.json: ${Object.keys(ordered).length} case(s) — ${JSON.stringify(counts)}\n`);
  }
}

export default ResultsReporter;
