# TopicVisualizer

Technical subjects taught through step-by-step animated visuals. The plan is in [ROADMAP.md](ROADMAP.md).

```bash
pnpm install
pnpm dev      # http://localhost:3000
pnpm check    # lint, types, tests, production build and browser tests

# once, for the browser tests (also needs Google Chrome)
pnpm exec playwright install webkit firefox
```

Accounts need the local database, which runs in Docker. It starts the site too, so stop `pnpm dev` first. Without it every lesson is open and nothing is recorded.

```bash
aws amplifygen3 local run    # site on http://localhost:3000, emails on http://localhost:8025
pnpm e2e:accounts            # browser tests for accounts, in a second terminal
```

`aws` must be a version that knows `amplifygen3`.
