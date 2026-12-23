declare const __GB_API_BASE_URL__: string | undefined;
declare const __GB_WIDGET_SCRIPT_URL__: string | undefined;

// Production addresses. A hosted copy for another environment (`npm run build:env -- alpha`) gets that
// environment's addresses built in instead, from environments.json; the npm package is always production.
export const DEFAULT_API_BASE_URL: string =
  typeof __GB_API_BASE_URL__ === 'string' ? __GB_API_BASE_URL__ : 'https://api.gameball.co';
export const DEFAULT_WIDGET_SCRIPT_URL: string =
  typeof __GB_WIDGET_SCRIPT_URL__ === 'string'
    ? __GB_WIDGET_SCRIPT_URL__
    : 'https://assets.gameball.co/widget/js/gameball-init.min.js';
