# Route packs

One folder per country, one folder per route inside it.

```
routes/<country>/country.yml          official domains, currency, adviser register
routes/<country>/_shared/             data every route in the country uses
routes/<country>/<route>/route.yml    requirements, sources, fees, documents, timeline
routes/<country>/<route>/points.yml   points grids, if the route has them
routes/<country>/<route>/fixtures/    fictional test personas with results worked by hand
```

The first pack, Canada's Express Entry (Federal Skilled Worker), arrives with v0.1.0. Until then
[`engine/testdata/routes/zz/toy`](../engine/testdata/routes/zz/toy) shows a complete pack with
invented numbers.

Check every pack with `npm run validate`. It fails when a value has no official source or a test
persona gets a different result from the one worked by hand. The rules for contributors are in
[CONTRIBUTING.md](../CONTRIBUTING.md).
