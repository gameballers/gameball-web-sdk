import { defineConfig, type Options } from 'tsup';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
const environments = JSON.parse(readFileSync(new URL('./environments.json', import.meta.url), 'utf8')) as Record<
  string,
  { apiBaseUrl: string; widgetScriptUrl: string }
>;
const define = { __SDK_VERSION__: JSON.stringify(pkg.version) };

const hosted: Options = {
  entry: { 'gameball.min': 'src/iife.ts' },
  format: ['iife'],
  globalName: 'GameballBundle',
  minify: true,
  sourcemap: true,
  target: 'es2019',
  define,
  outExtension: () => ({ js: '.js' }),
};

// GB_ENV (set by scripts/build-env.mjs) builds only the hosted script, with that environment's addresses,
// into dist/<env>/. Without it: the npm package and the hosted script, both production.
const env = process.env.GB_ENV;

export default defineConfig(() => {
  if (env) {
    const target = environments[env];
    if (!target) throw new Error(`Unknown GB_ENV "${env}". Known: ${Object.keys(environments).join(', ')}`);
    return {
      ...hosted,
      outDir: `dist/${env}`,
      clean: true,
      define: {
        ...define,
        __GB_API_BASE_URL__: JSON.stringify(target.apiBaseUrl),
        __GB_WIDGET_SCRIPT_URL__: JSON.stringify(target.widgetScriptUrl),
      },
    };
  }
  return [
    {
      entry: { index: 'src/index.ts', capacitor: 'src/adapters/capacitor.ts' },
      format: ['esm', 'cjs'],
      dts: true,
      sourcemap: true,
      clean: true,
      target: 'es2019',
      define,
      outExtension: ({ format }) => ({ js: format === 'esm' ? '.mjs' : '.cjs' }),
    },
    hosted,
  ];
});
