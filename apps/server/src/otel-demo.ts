// A sample universe on a real system: the OpenTelemetry Demo (the "Astronomy
// Shop", github.com/open-telemetry/opentelemetry-demo), running locally in
// Docker. Unlike the Larch Store demo it has no made-up history: every measured
// node is bound to the demo's own Prometheus, and the collector pulls its
// readings from the moment the seed runs. Its feature flags inject real faults,
// so an incident here is one you start, and the readings show it.
//
// Two kinds of requirement meet in one graph: the shop's, as a business would
// state them, and the project's own published requirements
// (opentelemetry.io/docs/demo/requirements), in our wording. Some of the latter
// have no metric yet; they stay unknown, never green.
//
// The PromQL was checked against a live demo (its main branch on 2026-12-16,
// image 3.2.0, with the full and observability layers). Every query collapses to
// one series, and an error ratio counts no errors as 0 rather than as an empty
// answer, which the collector would record as nothing.
import { PASS_FAIL_UNIT, type CommandInput, type SourceCatalog } from '@avrilfanomar/orrery-core';

/** The source id `examples/otel-demo/sources.json` configures: the demo's Prometheus. */
export const OTEL_SOURCE = 'otel-prometheus';
/** The repository id `examples/otel-demo/repos.json` configures. */
const REPO = 'opentelemetry-demo';
const PRODUCT = 'otel-demo';
/** Where the demo's Grafana answers, behind its own proxy. */
const GRAFANA = 'http://localhost:8080/grafana';
const REQS = 'https://opentelemetry.io/docs/demo/requirements';

type CreateData = Extract<CommandInput, { type: 'node.create' }>['data'];
type Measure = NonNullable<CreateData['measure']>;

/** Pulled every five minutes: two missed pulls and a bit make a reading stale. */
const STALE_HOURS = 0.25;
const m = (unit: string, direction: 'higher' | 'lower', target: number, warn: number): Measure => ({ unit, direction, target, warn, staleAfterHours: STALE_HOURS });
/** A check someone runs by hand and records; a fortnight later it is stale again. */
const check: Measure = { unit: PASS_FAIL_UNIT, direction: 'higher', target: 1, warn: 1, staleAfterHours: 24 * 14 };
const promql = (query: string) => ({ sourceId: OTEL_SOURCE, language: 'promql', query });

const code = (path: string, symbol?: string) => ({ kind: 'code', target: { repo: REPO, path, ...(symbol ? { symbol } : {}) } });
const test = (path: string) => ({ kind: 'test', target: { repo: REPO, path } });
const doc = (url: string, label: string) => ({ kind: 'doc', target: { url }, label });
const dashboard = (path: string, label: string) => ({ kind: 'dashboard', target: { url: `${GRAFANA}${path}` }, label });

const SPANS = 'traces_span_metrics_calls_total';
/** Percentage of the selected spans that ended in error over five minutes; 0 when none did. */
const errorRatio = (selector: string) =>
  `100 * (sum(rate(${SPANS}{${selector},status_code="STATUS_CODE_ERROR"}[5m])) or vector(0)) / sum(rate(${SPANS}{${selector}}[5m]))`;
/** A counter's pace over fifteen minutes, per hour: steadier than an hour's increase, and it answers sooner after a start. */
const perHour = (selector: string) => `3600 * sum(rate(${selector}[15m]))`;
const p95 = (selector: string) => `histogram_quantile(0.95, sum by (le) (rate(traces_span_metrics_duration_milliseconds_bucket{${selector}}[5m])))`;

const SPANMETRICS = dashboard('/d/W2gX2zHVk48/spanmetrics-demo-dashboard', 'Spanmetrics Demo Dashboard');

const node = (data: CreateData): CommandInput => ({ type: 'node.create', data });

const MODEL: readonly CreateData[] = [
  {
    id: PRODUCT, kind: 'product', title: 'OpenTelemetry Demo (Astronomy Shop)', priority: 'critical', owner: 'Demo maintainers',
    description: 'A telescope shop made of microservices in a dozen languages, instrumented with OpenTelemetry. It runs locally with Docker Compose; a load generator shops all day and feature flags inject faults.',
    refs: [doc(`${REQS}/`, 'Demo requirements'), { kind: 'doc', target: { repo: REPO, path: 'README.md' } }],
  },

  // --- the shop, as its business would put it -------------------------------
  {
    id: 'g-buy', kind: 'goal', parentId: PRODUCT, title: 'Shoppers find and buy what they want', priority: 'critical', dimensions: ['business', 'usable'], owner: 'Shop',
    rollup: { strategy: 'weighted', okAt: 0.9, warnAt: 0.6 },
    description: 'Rolled up by priority-weighted score: a critical input in breach still turns it red.',
  },
  {
    id: 'r-checkout', kind: 'requirement', parentId: 'g-buy', title: 'Placing an order succeeds', priority: 'critical', dimensions: ['reliable', 'suitable'], owner: 'Checkout',
    refs: [code('src/checkout/main.go', 'PlaceOrder')],
  },
  {
    id: 'k-checkout-errors', kind: 'kpi', parentId: 'r-checkout', title: 'Orders that fail at checkout', priority: 'critical', dimensions: ['reliable'],
    measure: m('%', 'lower', 1, 5), binding: promql(errorRatio('service_name="checkout",span_name="oteldemo.CheckoutService/PlaceOrder"')), dashboardUrl: `${GRAFANA}/d/W2gX2zHVk/demo-dashboard?var-service=checkout`,
    description: 'Share of PlaceOrder calls that end in error, over five minutes. The paymentFailure and paymentUnreachable flags push it up.',
    refs: [code('src/checkout/main.go', 'PlaceOrder'), SPANMETRICS],
  },
  {
    id: 'k-payment-errors', kind: 'kpi', parentId: 'r-checkout', title: 'Payment charge failures', priority: 'high', dimensions: ['reliable', 'business'],
    measure: m('%', 'lower', 1, 5), binding: promql(errorRatio('service_name="payment",span_name="oteldemo.PaymentService/Charge"')), dashboardUrl: `${GRAFANA}/d/W2gX2zHVk/demo-dashboard?var-service=payment`,
    description: 'Share of Charge calls that end in error, over five minutes. The paymentFailure flag sets the share of charges that fail.',
    refs: [code('src/payment/charge.js', 'charge'), SPANMETRICS],
  },
  {
    id: 's-place-order', kind: 'scenario', parentId: 'r-checkout', title: 'A shopper places an order end to end', priority: 'high', dimensions: ['suitable', 'usable'], measure: check,
    scenario: { stimulus: 'A visitor browses, adds two telescopes to the cart and checks out', environment: 'The frontend’s Cypress suite against a running demo', response: 'The order is confirmed and the confirmation page shows its id' },
    description: 'Recorded by hand after a Cypress run (a reading of 1 is a pass). Until someone does, it is unknown, not green.',
    refs: [test('src/frontend/cypress/')],
  },
  {
    id: 'r-cart', kind: 'requirement', parentId: 'g-buy', title: 'The cart keeps what shoppers put in it', priority: 'high', dimensions: ['reliable'], owner: 'Cart',
    refs: [code('src/cart/src/cartstore/ValkeyCartStore.cs')],
  },
  {
    id: 'k-cart-errors', kind: 'kpi', parentId: 'r-cart', title: 'Cart error rate', priority: 'high', dimensions: ['reliable'],
    measure: m('%', 'lower', 1, 5), binding: promql(errorRatio('service_name="cart",span_kind="SPAN_KIND_SERVER"')), dashboardUrl: `${GRAFANA}/d/W2gX2zHVk/demo-dashboard?var-service=cart`,
    description: 'Share of the cart service’s calls (add, get, empty) that end in error, over five minutes. The cartFailure and valkeyMemoryPressure flags push it up.',
    refs: [code('src/cart/src/cartstore/ValkeyCartStore.cs'), SPANMETRICS],
  },
  {
    id: 'r-fast', kind: 'requirement', parentId: 'g-buy', title: 'Pages feel fast', priority: 'medium', dimensions: ['efficient', 'usable'], owner: 'Frontend',
    refs: [code('src/frontend/')],
  },
  {
    id: 'k-frontend-p95', kind: 'kpi', parentId: 'r-fast', title: 'Storefront latency (p95)', priority: 'high', dimensions: ['efficient'],
    measure: m('ms', 'lower', 500, 1000), binding: promql(p95('service_name="frontend",span_kind="SPAN_KIND_SERVER"')), dashboardUrl: `${GRAFANA}/d/W2gX2zHVk/demo-dashboard?var-service=frontend`,
    description: 'p95 of the frontend’s server spans over five minutes.',
    refs: [code('src/frontend/'), SPANMETRICS],
  },
  {
    id: 'k-catalog-p95', kind: 'kpi', parentId: 'r-fast', title: 'Product catalog latency (p95)', priority: 'medium', dimensions: ['efficient'],
    measure: m('ms', 'lower', 150, 400), binding: promql(p95('service_name="product-catalog",span_kind="SPAN_KIND_SERVER"')), dashboardUrl: `${GRAFANA}/d/W2gX2zHVk/demo-dashboard?var-service=product-catalog`,
    description: 'p95 of the product catalog’s server spans over five minutes. The productCatalogLockContention flag slows it down.',
    refs: [code('src/product-catalog/'), SPANMETRICS],
  },
  {
    id: 'r-recommend', kind: 'requirement', parentId: 'g-buy', title: 'Recommendations are relevant', priority: 'low', dimensions: ['suitable', 'business'],
    description: 'Not yet refined. Candidate measures: click-through on recommended products, share of recommendations already in the cart.',
    refs: [code('src/recommendation/')],
  },

  {
    id: 'g-revenue', kind: 'goal', parentId: PRODUCT, title: 'The shop keeps selling', priority: 'high', dimensions: ['business'], owner: 'Shop',
    rollup: { strategy: 'weighted', okAt: 0.85, warnAt: 0.5 },
    description: 'Business KPIs from the demo’s own business metrics. The load generator sets the pace, so the targets describe its default five users: about 90 paid orders an hour, each worth a few thousand dollars.',
  },
  {
    id: 'k-orders', kind: 'kpi', parentId: 'g-revenue', links: ['r-checkout'], title: 'Orders paid per hour', priority: 'critical', dimensions: ['business'],
    measure: m('orders/h', 'higher', 60, 25), binding: promql(perHour('demo_payment_transactions_total')),
    description: 'Successful charges per hour, at the pace of the last fifteen minutes, from the payment service’s demo.payment.transactions counter. It counts toward checkout as well: no paid orders is a failing checkout. Shoppers retry, so half the charges failing barely moves it while checkout breaches; it falls when the shoppers stop coming, and reaches 0 when no charge gets through.',
    refs: [code('src/payment/charge.js', 'charge')],
  },
  {
    id: 'k-sales', kind: 'kpi', parentId: 'g-revenue', title: 'Sales per hour (USD)', priority: 'high', dimensions: ['business'],
    measure: m('USD/h', 'higher', 150_000, 50_000), binding: promql(perHour('demo_business_sales_total{currency="USD"}')),
    description: 'Value of ordered products per hour, at the pace of the last fifteen minutes, from fraud detection’s demo.business.sales counter. It needs the Kafka layer (compose.full.yaml); without it there is no answer and the node reads unknown.',
    refs: [code('src/fraud-detection/src/main/java/frauddetection/OrderMetrics.java', 'OrderMetrics')],
  },
  {
    id: 'k-confirmations', kind: 'kpi', parentId: 'g-revenue', title: 'Paid orders that get a confirmation email', priority: 'medium', dimensions: ['business', 'reliable'],
    measure: m('%', 'higher', 95, 80), binding: promql('100 * sum(rate(demo_notification_confirmations_total[15m])) / sum(rate(demo_payment_transactions_total[15m]))'),
    description: 'Confirmation emails sent per successful charge, over fifteen minutes.',
    refs: [code('src/email/email_server.rb')],
  },

  {
    id: 'g-open', kind: 'goal', parentId: PRODUCT, title: 'The shop stays open', priority: 'critical', dimensions: ['reliable', 'operable'], owner: 'Operations',
  },
  {
    id: 'k-frontend-up', kind: 'kpi', parentId: 'g-open', title: 'Storefront health checks passing', priority: 'critical', dimensions: ['reliable'],
    measure: m('%', 'higher', 99, 95), binding: promql('100 * avg_over_time(max(httpcheck_status{http_status_class="2xx"})[15m:1m])'),
    description: 'Share of the last fifteen minutes in which the collector’s HTTP check of the frontend proxy answered 2xx. The check reports each class as its own series, so the query takes the best of them minute by minute.',
    refs: [code('src/otel-collector/otelcol-config.yml')],
  },
  {
    id: 'k-order-backlog', kind: 'kpi', parentId: 'g-open', title: 'Orders waiting for fraud detection', priority: 'high', dimensions: ['reliable', 'operable'],
    measure: m('messages', 'lower', 10, 60), binding: promql('sum(kafka_consumer_group_lag_ratio{group="fraud-detection"})'),
    description: 'Consumer lag on the orders topic for the fraud-detection group, from the Collector’s Kafka receiver (the name ends in _ratio because the lag’s unit is 1). Healthy, it stays within a few messages; orders arrive about two a minute, so with the consumer gone (the kafkaConsumerDead flag) it warns within minutes and breaches within the hour. Needs compose.full.yaml.',
    refs: [code('src/fraud-detection/')],
  },

  // --- the project's own requirements ---------------------------------------
  {
    id: 'g-otel', kind: 'goal', parentId: PRODUCT, title: 'It shows OpenTelemetry done right', priority: 'high', dimensions: ['suitable', 'operable'], owner: 'Demo maintainers',
    rollup: { strategy: 'quorum', okShare: 0.75, warnShare: 0.5 },
    description: 'The project’s own published requirements (application, OpenTelemetry, architecture), in our wording. Rolled up by quorum: healthy when three in four hold.',
    refs: [doc(`${REQS}/opentelemetry/`, 'OpenTelemetry requirements'), doc(`${REQS}/architecture/`, 'Architecture requirements')],
  },
  {
    id: 'r-signals', kind: 'requirement', parentId: 'g-otel', title: 'Every service emits traces, metrics and logs', priority: 'critical', dimensions: ['operable'],
    description: 'OpenTelemetry requirement 1; architecture: “each service shall be instrumented”.',
    refs: [doc(`${REQS}/opentelemetry/`, 'OpenTelemetry requirement 1')],
  },
  {
    id: 'k-services-metrics', kind: 'kpi', parentId: 'r-signals', title: 'Services reporting metrics', priority: 'high', dimensions: ['operable'],
    measure: m('services', 'higher', 20, 16), binding: promql('count(count by (service_name) (target_info))'),
    description: 'Distinct service names with a target_info series in Prometheus.',
  },
  {
    id: 'k-services-traces', kind: 'kpi', parentId: 'r-signals', title: 'Services emitting spans', priority: 'high', dimensions: ['operable'],
    measure: m('services', 'higher', 18, 15), binding: promql(`count(count by (service_name) (rate(${SPANS}[5m]) > 0))`),
    description: 'Distinct service names with spans in the last five minutes, from the collector’s span metrics.',
    refs: [SPANMETRICS],
  },
  {
    id: 'r-collector', kind: 'requirement', parentId: 'g-otel', title: 'All telemetry goes through the Collector first', priority: 'high', dimensions: ['operable', 'flexible'],
    description: 'OpenTelemetry requirement 5.',
    refs: [doc(`${REQS}/opentelemetry/`, 'OpenTelemetry requirement 5'), code('src/otel-collector/otelcol-config.yml')],
  },
  {
    id: 'k-collector-refused', kind: 'kpi', parentId: 'r-collector', title: 'Spans the Collector failed to export', priority: 'high', dimensions: ['reliable', 'operable'],
    measure: m('spans/s', 'lower', 0, 1), binding: promql('sum(rate(otelcol_exporter_send_failed_spans_total[5m])) or vector(0)'),
    description: 'Spans per second any exporter failed to send, over five minutes. The Collector creates the counter at the first failure, so until then the answer is 0.',
    refs: [code('src/otel-collector/otelcol-config.yml')],
  },
  {
    id: 'r-load', kind: 'requirement', parentId: 'g-otel', title: 'A load generator simulates shoppers', priority: 'medium', dimensions: ['suitable'],
    description: 'Application requirement 5. Without it every business KPI above falls to zero.',
    refs: [doc(`${REQS}/application/`, 'Application requirement 5'), code('src/load-generator/locustfile.py')],
  },
  {
    id: 'k-load', kind: 'kpi', parentId: 'r-load', title: 'Load generator requests per second', priority: 'medium', dimensions: ['suitable'],
    measure: m('req/s', 'higher', 1, 0.2), binding: promql(`sum(rate(${SPANS}{service_name="load-generator"}[5m]))`),
    description: 'Spans per second the Locust load generator starts, over five minutes.',
    refs: [code('src/load-generator/locustfile.py')],
  },
  {
    id: 'r-faults', kind: 'requirement', parentId: 'g-otel', title: 'Faults can be switched on to teach diagnosis', priority: 'medium', dimensions: ['suitable', 'usable'],
    description: 'Architecture: “each service should be able to communicate with a feature flag service in order to enable/disable faults”.',
    refs: [doc(`${REQS}/architecture/`, 'Architecture requirements'), code('src/flagd/demo.flagd.json')],
  },
  {
    id: 's-fault-visible', kind: 'scenario', parentId: 'r-faults', title: 'A payment fault shows up in the telemetry', priority: 'medium', dimensions: ['suitable'], measure: check,
    scenario: { stimulus: 'paymentFailure is set to 50% in the flagd UI', environment: 'A running demo with the observability layer', response: 'Checkout and payment error rates breach within ten minutes, and recover within ten minutes of setting it back to off' },
    description: 'Recorded by hand (a reading of 1 is a pass). This universe is the instrument: watch k-payment-errors.',
  },
  {
    id: 'r-languages', kind: 'requirement', parentId: 'g-otel', title: 'Every language with a GA SDK has a service', priority: 'low', dimensions: ['suitable'],
    description: 'Application requirement 1. Not yet measured: today’s services are written in Go, Java, .NET, C++, JavaScript, TypeScript, Python, Ruby, PHP, Rust, Kotlin and Elixir.',
    refs: [doc(`${REQS}/application/`, 'Application requirement 1')],
  },
  {
    id: 'c-platforms', kind: 'constraint', parentId: PRODUCT, title: 'Runs on Linux, macOS and Windows with Docker', priority: 'medium', dimensions: ['flexible'],
    description: 'System requirements 1 and 2. Not yet measured.',
    refs: [doc(`${REQS}/system/`, 'System requirements')],
  },
];

/** The model, as commands. Refuses before deciding anything if the demo’s Prometheus is not configured. */
export function otelDemoCommands(sources: SourceCatalog): CommandInput[] {
  if (!sources.has(OTEL_SOURCE)) {
    throw new Error(
      `The otel-demo seed binds its metrics to a source “${OTEL_SOURCE}”, which is not configured. ` +
        'Set ORRERY_SOURCES_FILE to examples/otel-demo/sources.json (or a file with a Prometheus source of that id).',
    );
  }
  return MODEL.map(node);
}
