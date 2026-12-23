// Copy to examples/config.local.js and fill in. config.local.js is gitignored.
window.GB_CONFIG = {
  apiKey: 'PASTE_ALPHA_API_KEY',
  apiBaseUrl: 'https://api.alpha.gameball.app',
  customerId: 'qa-web-1',
  lang: 'en',
  // Where the iOS simulator run collects the panel's log lines (see e2e/ios/README.md).
  reportUrl: 'http://localhost:4399',
  // Browsers report platform "web", which no campaign targets yet. Until the composer can target
  // Web, the samples masquerade as Android so the QA fixtures on alpha are returned.
  platform: 'android',
};
