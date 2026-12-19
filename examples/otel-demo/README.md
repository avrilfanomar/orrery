# Sample: the OpenTelemetry Demo

The [OpenTelemetry Demo](https://github.com/open-telemetry/opentelemetry-demo)
("Astronomy Shop") is a telescope shop built from microservices in a dozen
languages. It ships its own Prometheus, a load generator that shops all day,
and feature flags that inject real faults. This sample models it as an Orrery
universe. Unlike the Larch Store demo, nothing in it is made up: every measured
node is bound to the demo's Prometheus, and the server pulls the readings.

| Goal | What it holds |
|---|---|
| *Shoppers find and buy what they want* | Checkout, payment and cart error rates, storefront and catalog p95, a hand-recorded end-to-end scenario, and an unrefined stub (*Recommendations are relevant*) |
| *The shop keeps selling* | Orders paid per hour, sales per hour, and the share of paid orders that get a confirmation email. These come from the demo's own business counters |
| *The shop stays open* | Storefront health checks, and orders waiting for fraud detection (Kafka consumer lag) |
| *It shows OpenTelemetry done right* | The project's [published requirements](https://opentelemetry.io/docs/demo/requirements/) in our wording: every service emits signals, everything goes through the Collector, a load generator runs, faults can be injected. Some aren't measured yet, so they read **unknown**, never green |

Code references lead into the demo's repository on GitHub, so **Connections**
and a file's page work as they do in the Larch Store demo.

## Run it

You need Docker with about 8 GB of memory to spare, plus this repository.

```bash
# 1. The demo, with its Kafka services and its observability stack
git clone --depth 1 https://github.com/open-telemetry/opentelemetry-demo.git
cd opentelemetry-demo
docker compose --env-file .env --env-file .env.override \
  -f compose.yaml -f compose.full.yaml -f compose.observability.yaml up -d

# 2. Orrery, on a log of its own, seeded with this sample (from the root of this repository)
ORRERY_SEED=otel-demo \
ORRERY_DATA_FILE=data/otel-demo.jsonl \
ORRERY_SOURCES_FILE=examples/otel-demo/sources.json \
ORRERY_REPOS_FILE=examples/otel-demo/repos.json \
pnpm start
```

Open <http://localhost:4710>. The shop is on <http://localhost:8080>, its
Grafana on <http://localhost:8080/grafana/> and the flag UI on
<http://localhost:8080/feature/>. Prometheus is on <http://localhost:9090>.

- Everything reads **unknown** at first. A binding pulls only from the moment
  it takes effect, and the first readings land within about three minutes
  (`stepSeconds` 60 plus `settleSeconds` 120).
- Without `compose.full.yaml`, *Sales per hour (USD)* and *Orders waiting for
  fraud detection* get no answer and stay unknown. That is the honest reading.
- If port 8080 or 9090 is taken on your machine, map the demo's frontend proxy
  or Prometheus elsewhere (a Compose override with `ports: !override`), and
  change `url` in `sources.json` to match.
- With `ORRERY_SEED=otel-demo` and no `otel-prometheus` source configured, the
  server refuses to start rather than seed metrics that nothing would pull.
- Don't run the simulator against this universe. It refuses anyway, because
  its made-up readings would pass for real ones.
- `ORRERY_SEED` matters only for an empty log. To start this universe over,
  stop the server and run the same command with `pnpm reset` in place of
  `pnpm start`. The old log is kept beside it.

## Things to try

1. **Break checkout.** In the flag UI, set `paymentFailure` to 50%. Within a few
   minutes *Payment charge failures* and *Orders that fail at checkout* go red,
   and so do *Placing an order succeeds* and the top level. *Follow the signal*
   walks you down to the reading. *Orders paid per hour* barely moves, because
   the simulated shoppers retry: an error rate tells you more than a sales
   figure does. Set the flag back to `off` and watch it recover.
2. **Starve the business.** Stop the load generator
   (`docker compose stop load-generator`). *Load generator requests per second*
   falls within five minutes, and *Orders paid per hour* follows within
   fifteen.
3. **Stall the queue.** Turn on `kafkaConsumerDead`. *Orders waiting for fraud
   detection* climbs, while checkout stays green: the shop takes orders it no
   longer checks.
4. **Evolve a target.** On *Storefront latency (p95)*, use **Revise definition**
   to tighten the target, with a reason. Earlier readings keep the yardstick
   they were taken under. **Time travel** shows the change from the day it was
   made.
5. **Refine a stub.** Open *Recommendations are relevant* → **+ Refine** → add a
   KPI bound to `otel-prometheus`. For example, recommendation requests per
   second: `sum(rate(demo_recommendation_requests_total[5m]))`.
6. **Record a check by hand.** Run the frontend's Cypress suite, then record 1
   (pass) or 0 (fail) on *A shopper places an order end to end*.

## Files

| File | What it configures |
|---|---|
| `sources.json` | The demo's Prometheus as source `otel-prometheus`, pulled every minute |
| `repos.json` | The demo's repository on GitHub, for code references |
| [`apps/server/src/otel-demo.ts`](../../apps/server/src/otel-demo.ts) | The model: nodes, targets and PromQL |
