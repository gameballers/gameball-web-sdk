import { defineConfig, devices } from '@playwright/test';

// Only the projects a run selects need their sample servers (and their gitignored installs):
// `npm run e2e -- --project=vanilla` works on a fresh clone; the React/Angular samples need
// `npm run e2e:setup` once. No --project means every project, as Playwright does.
const selected = process.argv.flatMap((arg, i, all) =>
  arg === '--project' ? [all[i + 1] ?? ''] : arg.startsWith('--project=') ? [arg.slice('--project='.length)] : []);
const wants = (project: string): boolean => selected.length === 0 || selected.includes(project);

/**
 * Drives the vanilla sample's QA panel against the alpha backend. One worker, serial: the
 * account's 10 s cooldown and the per-customer frequency history make parallel pages step on
 * each other. Each test clears the SDK's localStorage keys so it starts with a clean history.
 */
export default defineConfig({
  testDir: 'e2e',
  testMatch: /.*\.spec\.ts/,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  globalSetup: './e2e/support/global-setup.ts',
  reporter: [['list'], ['./e2e/support/results-reporter.ts']],
  use: {
    baseURL: 'http://localhost:4310',
    testIdAttribute: 'data-qa',
    viewport: { width: 1280, height: 800 },
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node scripts/serve.mjs',
      url: 'http://localhost:4310/examples/vanilla-site/',
      reuseExistingServer: true,
      timeout: 30_000,
    },
    ...(wants('react') ? [{
      // The React sample consumes the npm package; build then preview so the run sees production output.
      command: 'npm --prefix examples/react-site run build && npm --prefix examples/react-site run preview',
      url: 'http://localhost:4311/',
      reuseExistingServer: true,
      timeout: 120_000,
    }] : []),
    ...(wants('angular') ? [{
      // The Angular sample runs on its dev server (ng serve copies the shared config into src/ first).
      command: 'npm --prefix examples/angular-site start',
      url: 'http://localhost:4312/',
      reuseExistingServer: true,
      timeout: 180_000,
    }] : []),
  ],
  projects: [
    { name: 'vanilla', use: { ...devices['Desktop Chrome'] }, metadata: { panelPath: '/examples/vanilla-site/' } },
    {
      // The same panel as a React component: the baseline subset proves the npm build and the page object hold there.
      name: 'react',
      use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:4311' },
      metadata: { panelPath: '/' },
      grep: /\[(R-01|R-20|R-50|D-04|A-01)\]/,
    },
    {
      name: 'angular',
      use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:4312' },
      metadata: { panelPath: '/' },
      grep: /\[(R-01|R-20|R-50|D-04|A-01)\]/,
    },
  ],
});
