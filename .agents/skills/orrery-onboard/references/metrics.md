# Measures and readings

## The measure

```json
{ "unit": "ms", "direction": "lower", "target": 500, "warn": 800, "staleAfterHours": 0.5 }
```

- `direction` says which way is better. `warn` sits on the bad side of the
  target. Between the two reads *warning*, past `warn` reads *breach*.
- `target` is what the team promised, not what it does today. If the only
  number around is today's value, say so and ask.
- A check that passes or fails uses the unit `pass/fail`, `higher`, and a
  target and `warn` of 1. Its readings are 1 or 0.
- `staleAfterHours` follows how often readings arrive: two missed ones and some
  slack. Pulled every five minutes, 0.25 to 0.5. From a nightly job, 60. From a
  weekly one, 384. Too long hides a dead pipeline behind an old green.

Changing the unit, the direction or the query later makes older readings
incomparable, so the node reads unknown until a new one arrives. Settle those
three in the rehearsal. Changing a threshold is ordinary evolution.

## Which way a number gets in

| The number is in | Use |
|---|---|
| Prometheus, or a Prometheus datasource in Grafana | A binding: the server pulls it |
| CI, a script, SQL, any other monitoring | A push to the webhook |
| Someone's head after a manual check | *Record reading* in the console |

## Pulled: a binding

`sources.json` names the server; the node's `binding` holds the query.

```json
"binding": { "sourceId": "prometheus", "language": "promql", "query": "…" }
```

Through Grafana, add `"grafana": { "datasourceUid": "…" }` to the source, use
Grafana's URL, and name the variable holding a Viewer token in `tokenEnv`. Ask
the user to set that variable; don't handle the token.

Try each query against Prometheus before putting it in the model:

```bash
curl -s http://127.0.0.1:9090/api/v1/query --data-urlencode 'query=…'
```

- **It must return exactly one series**, in the measure's unit. Wrap it in
  `sum(…)`, `max(…)` or `avg(…)`.
- **An error ratio must return 0 when nothing failed.** A counter nobody has
  incremented has no series, and an empty answer records nothing:
  `100 * (sum(rate(errors[5m])) or vector(0)) / sum(rate(all[5m]))`.
- Don't put `or vector(0)` on the total, or on a number where silence is bad.
  It would turn missing data into a reading.
- Fractions and percentages are easily confused. Multiply by 100 for `%`.

A binding pulls only from the moment it takes effect, so the first reading
takes a step or two plus the settling time. `show-universe.mjs` prints each
binding that hasn't worked: `multi-series` and `empty` are about the query,
`unreachable` and `token-missing` about the source.

A query with `"sourceId": null` only documents where a number comes from. Use
it when something else pushes the readings.

## Pushed: the webhook

```bash
curl -X POST http://127.0.0.1:4720/api/readings -H 'content-type: application/json' \
  -d '{"readings":[{"nodeId":"s-carrier-down","value":1,"source":"ci"}]}'
```

- `source` names the sender. `pull:` is reserved for the server.
- `observedAt` is optional, ISO-8601 with a zone, and may be in the past, so
  real history can be back-filled. It can't be in the future.
- A batch is all or nothing.
- A job that couldn't measure sends nothing. Sending 0 or the last value would
  be a reading nobody took.
- With `ORRERY_INGEST_TOKEN` set on the server, senders add
  `Authorization: Bearer …`, and the console can no longer record by hand.

The server listens on loopback, so a hosted CI runner can't reach it. Offer the
user a job on the same machine that fetches CI's result, or a self-hosted
runner there. Setting `HOST` to open the server up lets anyone who reaches it
change the model, because commands have no authentication; the ingest token
guards readings only. With sources configured the server refuses without
`ORRERY_ALLOW_REMOTE=1`, for that reason. That decision is the user's.
