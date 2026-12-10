# Notes for coding agents

This project's working notes are in [`CLAUDE.md`](CLAUDE.md). They apply to any agent or LLM, not only Claude: the
rules, the server facts, the deploy workflow and every decision made so far. Read it first, then
[`PLAN.md`](PLAN.md), which starts with the current status and ends with the open points.

The rules that matter most:
- Never commit `.env`, databases, photos, receipts, logs, real names, email addresses or server IPs. The repo is public.
- Everything a person sees is pt-PT.
- Test against a scratch database (`tools/devserver.sh`), never the live one.
- One branch per change, shipped with [`tools/ship.sh`](tools/ship.sh) `"<title>" <body-file> deploy`: it tests, commits,
  opens and squash-merges a pull request, and deploys (rolling back on failure). Read it before the first use.
- After a UI change, take a phone-width screenshot (`tools/ui-shot.js`) and look at it.
- Never scrape Continente (it answers with a bot challenge; getting past it was ruled out).
