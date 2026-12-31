# From a project to a model

## Where the evidence is

| Look at | It usually gives |
|---|---|
| README, product pages, pitch | The product, its users, the goals |
| Architecture documents, arc42 §1 and §10, ADRs | Quality goals, scenarios, constraints |
| SLO files, alert rules, runbooks | KPIs with real targets and warning thresholds |
| Dashboards | What people already watch |
| CI configuration | Coverage floors, bundle budgets, checks that pass or fail |
| Integration and end-to-end tests | Scenarios with their stimulus and response |
| Contracts, security and privacy policies | Constraints, and who owns them |
| The issue tracker, incident reviews | What actually hurts, so what is critical |

A document says what someone intended once. When the code or an alert rule
disagrees with it, ask which one holds.

## The kinds

| Kind | It is | Written as |
|---|---|---|
| `product` | The one top node, the only one without a `parentId` | The project's name |
| `goal` | An outcome someone outside the team would care about | "Shops can book a parcel whenever they need to" |
| `requirement` | What must hold for the goal | "Booking works and answers quickly" |
| `constraint` | A limit the team didn't choose: law, contract, platform | "Recipient addresses are deleted after 90 days" |
| `kpi` | A number with a target | "Bookings that fail (5xx)" |
| `scenario` | A situation with an expected response, usually pass/fail | "A booking survives one carrier being down" |

Model outcomes, not the org chart or the service list. A node called "Payment
service" has no status anyone can argue with; "Customers are charged once" has.

A node that evidences two parents has one `parentId` and lists the other in
`links`. It then counts in both places. Don't create it twice.

## Fields

| Field | Notes |
|---|---|
| `id` | Lowercase letters, digits and dashes, up to 64. Permanent, and it goes in tags and URLs. A prefix by kind helps: `g-`, `r-`, `c-`, `k-`, `s-` |
| `title` | Up to 140 characters. A statement that can be true or false |
| `description` | What it means, and how it is counted if it is measured |
| `priority` | `critical`, `high`, `medium` (default) or `low` |
| `dimensions` | Any of `business`, `efficient`, `flexible`, `maintainable`, `operable`, `reliable`, `safe`, `secure`, `suitable`, `usable` |
| `owner` | A team or a role, which outlasts a person. A node without one shows its parent's, so set it on goals and below them only where it differs |
| `scenario` | `stimulus`, `environment`, `response` |
| `measure`, `binding` | See [metrics.md](metrics.md) |
| `refs` | `{ "kind", "target", "label" }`. The target is `{ "repo", "path", "symbol" }` or `{ "url" }`. `symbol` and `label` are optional; a path ending in `/` is a directory. Kinds: `code`, `test`, `doc`, `adr`, `ticket`, `dashboard`, `runbook`, `design`, or your own. Never a line number |
| `reason` | Why the node exists. For a measure, where the target comes from |

References change no status. Code that implements a requirement is not evidence
that the requirement holds.

## Priority and rollup

Priority is a weight, 8, 4, 2 and 1 from `critical` down, and `critical` is a
veto: under every rule, a critical input in breach puts its parent in breach.
Keep it for what would get someone called at night. If everything is critical,
the top level is red whenever anything is.

Each parent combines its inputs by its `rollup`:

| Rule | Use it when |
|---|---|
| `{ "strategy": "worst" }` (default) | Every input must hold. Start here |
| `{ "strategy": "weighted", "okAt": 0.9, "warnAt": 0.6 }` | A minor miss should not turn the parent red |
| `{ "strategy": "quorum", "okShare": 0.75, "warnShare": 0.5 }` | The inputs are alike and most of them holding is enough |

Under `worst` and `weighted`, any unknown input keeps the parent from reading
green. Under `quorum` only an unknown `critical` input does: once enough inputs
are on target, the parent is green with a lesser stub still beneath it. So mark
what a quorum must not miss as `critical`, and never pick a quorum to hide a
stub.

## Stubs

A node with a title and nothing beneath it is legitimate. It reads unknown,
sits in the *Not yet observable* backlog, and keeps what is above it from
reading green until someone refines it (a quorum can outvote it, as above). Say
in its description what might measure it. A new universe that is mostly unknown is an honest start.
