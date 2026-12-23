import { DEFAULT_API_BASE_URL, DEFAULT_WIDGET_SCRIPT_URL } from '../src/environment';

describe('environment', () => {
  it('defaults to production when no environment is built in', () => {
    expect(DEFAULT_API_BASE_URL).toBe('https://api.gameball.co');
    expect(DEFAULT_WIDGET_SCRIPT_URL).toBe('https://assets.gameball.co/widget/js/gameball-init.min.js');
  });
});
