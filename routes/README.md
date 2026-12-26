# Route packs

One folder per country, one folder per route inside it.

```
routes/<country>/country.yml          official domains, currency, adviser register, plain names for facts
routes/<country>/_shared/             data every route in the country uses
routes/<country>/<route>/route.yml    requirements, sources, fees, documents, timeline
routes/<country>/<route>/points.yml   points grids, if the route has them
routes/<country>/<route>/fixtures/    fictional test personas with results worked by hand
```

The first pack is [Canada's Express Entry, Federal Skilled Worker](ca/express-entry-fsw).
[`engine/testdata/routes/zz/toy`](../engine/testdata/routes/zz/toy) is a much smaller one with
invented numbers, and easier to learn the format from.

To add a route, follow [the guide](../docs/guides/adding-a-route.md). To check one against its
official pages, follow [this one](../docs/guides/verifying-a-rule.md).

Check every pack with `npm run validate`. It fails when a value has no official source or a test
persona gets a different result from the one worked by hand. The rules for contributors are in
[CONTRIBUTING.md](../CONTRIBUTING.md).
