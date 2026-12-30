// What an empty log starts as. The choice is explicit, so pointing ORRERY_DATA_FILE
// at the dogfood log can never plant the Larch Store demo in it (ADR 0003).
import { applyEvent, decide, emptyUniverse, parseCommand, type CommandInput, type OrreryEvent, type SourceCatalog } from '@avrilfanomar/orrery-core';
import { generateDemo } from './demo.js';
import { DOGFOOD_MODEL } from './dogfood/model.js';
import { PROBE_SPECS } from './dogfood/probes.js';
import { planSync, resolveReasons } from './dogfood/sync.js';
import { otelDemoCommands } from './otel-demo.js';
import type { SeedKind } from './settings.js';

export { SEED_KINDS, seedKindFrom, type SeedKind } from './settings.js';

/** Commands decided one after another at one instant, through the real `decide`. */
function decideAll(commands: readonly CommandInput[], now: Date, actor: string, sources: SourceCatalog): OrreryEvent[] {
  const at = now.toISOString();
  const u = emptyUniverse();
  const events: OrreryEvent[] = [];
  for (const cmd of commands) {
    for (const e of decide(u, parseCommand(cmd), { now: at, actor, sources })) {
      const ev = { ...e, seq: events.length + 1 } as OrreryEvent;
      events.push(ev);
      applyEvent(u, ev);
    }
  }
  return events;
}

/** The dogfood model as of now, created through the real `decide` — the same plan `pnpm dogfood` syncs. */
export function generateDogfood(now: Date): OrreryEvent[] {
  return decideAll(resolveReasons(planSync(DOGFOOD_MODEL, new Map(), PROBE_SPECS), {}), now, 'dogfood', new Map());
}

/**
 * The OpenTelemetry Demo's model as of now, with its metrics bound to the
 * configured Prometheus. No readings: the collector pulls them from the running
 * demo, from the moment the bindings take effect.
 */
export function generateOtelDemo(now: Date, sources: SourceCatalog): OrreryEvent[] {
  return decideAll(otelDemoCommands(sources), now, 'otel-demo', sources);
}

/** `sources` is the server's configured catalog; only a seed that binds metrics to a source reads it. */
export function seedEvents(kind: SeedKind, now: Date, sources: SourceCatalog = new Map()): OrreryEvent[] {
  if (kind === 'dogfood') return generateDogfood(now);
  if (kind === 'otel-demo') return generateOtelDemo(now, sources);
  if (kind === 'empty') return []; // a real project's own universe: its model arrives through the API
  return generateDemo(now);
}
