# Contributing

Use Node 24, the version the checks run on.

```bash
npm install
npm run check          # typecheck, lint, tests, build, size budget
npm run serve          # http://127.0.0.1:4310/examples/vanilla-site/?platform=web
npm run build:env -- alpha   # hosted script for alpha → dist/alpha/gameball.min.js
```

## Sample sites

Copy `examples/config.example.js` to `examples/config.local.js` (gitignored) and fill in the API key of a test account.

## Environments

The npm package and `dist/gameball.min.js` talk to production. `npm run build:env -- <name>`
builds the hosted script for another environment (alpha, staging, pirates, sigma, listed in `environments.json`), with
its API and widget addresses built in, so pages on that environment pass neither `apiBaseUrl` nor `scriptUrl`. Each
environment hosts its own copy. `npm run build` empties `dist/`, so run it first. `apiBaseUrl` and `scriptUrl` stay as
overrides for testing from npm.

## Pull requests

Pull requests need passing checks and one approval.

1. Create your branch from `main`.
2. To test on alpha, open a pull request to `alpha`. Merging it updates
   `https://assets.gameball.co/alpha/web-sdk/v1/gameball.min.js`.
3. When it works, open a pull request from the same branch to `main`. Merging it releases nothing: a release starts
   from a `v*` tag.

Never merge `alpha` into `main`: it can hold unfinished work. After a release, merge `main` into `alpha`.
