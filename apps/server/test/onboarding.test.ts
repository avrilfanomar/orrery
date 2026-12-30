// Onboarding a real project: an empty start, and the agent skill that fills it.
// The skill's example and its script run here against the real server, so a
// change to a command's shape fails a test instead of someone's onboarding.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BindingSchema, CommandSchema, MeasureSpecSchema, RollupRuleSchema, ScenarioSpecSchema, type CommandInput, type UniverseView } from '@avrilfanomar/orrery-core';
import { buildApp } from '../src/app.js';
import { generateDemo } from '../src/demo.js';
import { injectTransport, type Transport } from '../src/dogfood/runner.js';
import { repoRoot } from '../src/paths.js';
import { parseRepos } from '../src/repos.js';
import { seedEvents } from '../src/seeds.js';
import { Collector } from '../src/sources/collector.js';
import { parseSources } from '../src/sources/config.js';
import { EventStore } from '../src/store.js';

type NodeInput = Extract<CommandInput, { type: 'node.create' }>['data'];
interface Applied {
  problems: string[];
  warnings: string[];
  create: NodeInput[];
  existing: { id: string; differs: string[] }[];
  created: string[];
  failed: { id: string; message: string } | null;
}
interface Script {
  NODE_FIELDS: string[];
  NESTED_FIELDS: Record<string, string[]>;
  applyModel(api: Transport, model: unknown, opts?: { dryRun?: boolean }): Promise<Applied>;
}

const NOW = new Date('2026-12-30T12:00:00.000Z');
const SKILL = join(repoRoot, '.agents/skills/orrery-onboard');
const { NODE_FIELDS, NESTED_FIELDS, applyModel } = (await import(pathToFileURL(join(SKILL, 'scripts/apply-model.mjs')).href)) as Script;
const asset = (file: string): unknown => JSON.parse(readFileSync(join(SKILL, 'assets', file), 'utf8'));
const example = () => asset('model.example.json') as (NodeInput & { id: string })[];
const sources = parseSources(asset('sources.example.json'), {});
const repos = parseRepos(asset('repos.example.json'));

async function serve(events = seedEvents('empty', NOW), configured = sources) {
  const store = EventStore.open(null);
  store.replaceAll(events);
  const api = injectTransport(await buildApp({ store, clock: () => NOW, repos, collector: new Collector({ store, sources: configured }) }));
  return { api, store, view: () => api.get<UniverseView>('/api/universe') };
}

describe('onboarding a project', () => {
  it('starts an empty universe that answers, and takes its first node through the API', async () => {
    const { api, view } = await serve();
    expect(await view()).toMatchObject({ rootIds: [], nodes: {}, stats: { events: 0 } });
    await api.post('/api/commands', { type: 'node.create', data: { id: 'shop', kind: 'product', title: 'Shop' } });
    expect((await view()).rootIds).toEqual(['shop']);
  });

  it('knows exactly the fields a node may carry, so none is refused by mistake or dropped in silence', () => {
    const create = CommandSchema.options.find((o) => o.shape.type.value === 'node.create')!;
    expect([...NODE_FIELDS].sort()).toEqual(Object.keys(create.shape.data.shape).sort());
    const nested = {
      measure: Object.keys(MeasureSpecSchema.shape),
      scenario: Object.keys(ScenarioSpecSchema.shape),
      binding: Object.keys(BindingSchema.shape),
      rollup: [...new Set(RollupRuleSchema.options.flatMap((o) => Object.keys(o.shape)))],
    };
    expect(NESTED_FIELDS).toEqual(nested);
  });

  it('applies the example whole, in any order, and creates nothing the second time', async () => {
    const { api, view } = await serve();
    const first = await applyModel(api, example().reverse());
    expect(first).toMatchObject({ problems: [], warnings: [], failed: null });
    expect(first.created).toHaveLength(example().length);
    // Nothing has been measured, so nothing may read green.
    expect(Object.values((await view()).nodes).map((n) => n.evaluation.status)).toEqual(example().map(() => 'unknown'));
    const again = await applyModel(api, example());
    expect(again.created).toEqual([]);
    expect(again.existing.filter((e) => e.differs.length)).toEqual([]);
  });

  it('leaves a node that exists as it is, and says what differs', async () => {
    const { api, view } = await serve();
    await applyModel(api, example());
    const edited = example().map((n) => (n.id === 'g-book' ? { ...n, priority: 'low' as const } : n));
    expect((await applyModel(api, edited)).existing.find((e) => e.id === 'g-book')?.differs).toEqual(['priority']);
    expect((await view()).nodes['g-book']!.priority).toBe('critical');
  });

  it('writes nothing when the file does not fit, naming what to fix', async () => {
    const root = { id: 'shop', kind: 'product', title: 'Shop' };
    const measure = { unit: 'ms', direction: 'lower', target: 1, warn: 2, staleAfterHours: 1 };
    const bad: [unknown, RegExp][] = [
      [{ nodes: [] }, /JSON array/],
      [[root, { id: 'g', kind: 'goal', title: 'G', parent: 'shop' }], /g: unknown field “parent”/],
      [[root, { id: 'k', kind: 'kpi', title: 'K', parentId: 'shop', reason: 'why', measure: { ...measure, warning: 2 } }], /unknown field “measure.warning”/],
      [[root, { id: 'k', kind: 'kpi', title: 'K', parentId: 'shop', measure }], /where its target comes from/],
      [[root, { kind: 'goal', title: 'G', parentId: 'shop' }], /needs an id/],
      [[root, root], /twice/],
      [[root, { id: 'g', kind: 'goal', title: 'G' }], /one top level/],
      [[root, { id: 'g', kind: 'goal', title: 'G', parentId: 'nowhere' }], /“nowhere”/],
      [[root, { id: 'a', kind: 'goal', title: 'A', parentId: 'b' }, { id: 'b', kind: 'goal', title: 'B', parentId: 'a' }], /circle: a, b/],
      [[root, { id: 'k', kind: 'kpi', title: 'K', parentId: 'shop', reason: 'why', measure, binding: { sourceId: 'other', language: 'promql', query: 'up' } }], /source “other”/],
    ];
    const { api, store } = await serve();
    for (const [model, message] of bad) expect((await applyModel(api, model)).problems.join('\n'), JSON.stringify(model)).toMatch(message);
    expect(store.all()).toHaveLength(0);
  });

  it('refuses a universe that is already someone else’s, the demo above all', async () => {
    const { api, store } = await serve(generateDemo(NOW));
    const before = store.all().length;
    expect((await applyModel(api, example())).problems.join('\n')).toMatch(/already has a top level \(larch-store\)/);
    expect(store.all()).toHaveLength(before);
  });

  it('stops at the first node the server refuses, and resumes once the file is fixed', async () => {
    const { api } = await serve();
    const broken = example().map((n) => (n.id === 'k-book-errors' ? { ...n, measure: { ...n.measure!, warn: 0 } } : n));
    const first = await applyModel(api, broken);
    expect(first.failed).toMatchObject({ id: 'k-book-errors', message: expect.stringContaining('bad side of the target') as string });
    const second = await applyModel(api, example());
    expect(second.failed).toBeNull();
    expect(first.created.length + second.created.length).toBe(example().length);
  });
});
