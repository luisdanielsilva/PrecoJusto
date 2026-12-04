# PrecoJusto

**Preços**: a grocery price tracker for the supermarket aisle. Scan a barcode
on an iPhone and see today's online price at the chain you're in, what you
paid before, and how the price has moved.

- Live: <https://www.singleuseapps.com/precojusto/>
- The plan: [PLAN.md](PLAN.md)
- Picking up the work (state, decisions, how to deploy): [CLAUDE.md](CLAUDE.md)
- The work, step by step: [issues 001–124](https://github.com/luisdanielsilva/PrecoJusto/issues), grouped in milestones

## Run it

Needs Node 22.

```
npm ci
cp .env.example .env   # then adjust
npm start              # http://127.0.0.1:3210/health
```

## Test it

```
npm test
```

## Licence

[MIT](LICENSE) © Luís Daniel Silva
