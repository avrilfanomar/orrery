// The OpenTelemetry Demo sample: a model of a real system, bound to its
// Prometheus, with no made-up readings. These pin that it seeds through
// `decide`, that it refuses to seed unbound, and that its example
// configuration matches what the model names.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluateUniverse, project } from '@avrilfanomar/orrery-core';
import { simulatorRefusal } from '../src/demo.js';
import { OTEL_SOURCE } from '../src/otel-demo.js';
import { repoRoot } from '../src/paths.js';
import { parseRepos } from '../src/repos.js';
import { generateOtelDemo, seedEvents, seedKindFrom } from '../src/seeds.js';
import { catalogOf, parseSources } from '../src/sources/config.js';

const NOW = new Date('2026-12-16T12:00:00.000Z');
const EXAMPLE = join(repoRoot, 'examples/otel-demo');
const json = (file: string): unknown => JSON.parse(readFileSync(join(EXAMPLE, file), 'utf8'));
const sources = parseSources(json('sources.json'), {}, 'examples/otel-demo/sources.json');
const repos = parseRepos(json('repos.json'), 'examples/otel-demo/repos.json');
const events = generateOtelDemo(NOW, catalogOf(sources));
const u = project(events);
const nodes = [...u.nodes.values()];

describe('the OpenTelemetry Demo sample', () => {
  it('is chosen by its own seed kind, and refuses to seed without the demo’s Prometheus configured', () => {
    expect(seedKindFrom('otel-demo')).toBe('otel-demo');
    expect(() => seedEvents('otel-demo', NOW)).toThrow(/ORRERY_SOURCES_FILE.*examples\/otel-demo\/sources\.json/);
  });

  it('seeds through decide as one universe of its own, with no readings, so the simulator never feeds it', () => {
    expect(events.every((e) => e.type !== 'reading.recorded')).toBe(true);
    const roots = nodes.filter((n) => n.parentId === null).map((n) => n.id);
    expect(roots).toEqual(['otel-demo']);
    expect(simulatorRefusal(roots)).toMatch(/not the demo/);
  });

  it('binds every measured node to the configured Prometheus, except the checks people record by hand', () => {
    const measured = nodes.filter((n) => n.definitions.at(-1)!.measure);
    const unbound = measured.filter((n) => !n.definitions.at(-1)!.binding).map((n) => n.id);
    expect(unbound.sort()).toEqual(['s-fault-visible', 's-place-order']);
    for (const n of measured.filter((x) => x.definitions.at(-1)!.binding)) {
      expect(n.definitions.at(-1)!.binding, n.id).toMatchObject({ sourceId: OTEL_SOURCE, language: 'promql' });
    }
    expect(sources.map((s) => s.id)).toContain(OTEL_SOURCE);
  });

  it('reads unknown everywhere until the collector has pulled, never green', () => {
    const ev = evaluateUniverse(u, NOW.toISOString());
    expect([...ev.values()].filter((e) => e.status !== 'unknown')).toEqual([]);
  });

  it('leads every code reference into the repository the example configures', () => {
    const inRepo = nodes.flatMap((n) => n.refs).flatMap((r) => ('repo' in r.target ? [r.target.repo] : []));
    expect(inRepo.length).toBeGreaterThan(10);
    expect([...new Set(inRepo)]).toEqual(repos.map((r) => r.id));
  });
});
