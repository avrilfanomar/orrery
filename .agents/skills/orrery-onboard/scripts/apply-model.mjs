#!/usr/bin/env node
// Creates the nodes a model file describes in a running Orrery universe.
//
//   node apply-model.mjs --model <file> --api <url> [--dry-run] [--actor <name>]
//
// It only ever creates. A node that exists is skipped, and reported when it
// differs from the file: changing one is a reasoned change someone makes, and a
// sync would undo what people did in the console. Every rule about the model is
// the server's (`decide`); what is checked here is only what the server cannot
// see: a misspelt field, which it would ignore, and whether the whole file fits
// this universe, since commands are applied one at a time to a permanent log.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { httpApi } from './api.mjs';

/** The fields a node may carry. The API ignores others: `parent` for `parentId` would quietly make a second top level. */
export const NODE_FIELDS = ['id', 'kind', 'title', 'description', 'parentId', 'links', 'priority', 'dimensions', 'owner', 'measure', 'rollup', 'scenario', 'binding', 'dashboardUrl', 'refs', 'reason'];
export const NESTED_FIELDS = {
  measure: ['unit', 'direction', 'target', 'warn', 'staleAfterHours'],
  scenario: ['stimulus', 'environment', 'response'],
  binding: ['sourceId', 'language', 'query'],
  rollup: ['strategy', 'okAt', 'warnAt', 'okShare', 'warnShare'],
};

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const unknownKeys = (o, known) => Object.keys(o).filter((k) => !known.includes(k));

function fieldProblems(node) {
  const out = unknownKeys(node, NODE_FIELDS).map((k) => `unknown field “${k}”`);
  for (const [field, known] of Object.entries(NESTED_FIELDS)) {
    if (isObject(node[field])) out.push(...unknownKeys(node[field], known).map((k) => `unknown field “${field}.${k}”`));
  }
  if (node.measure && !node.reason?.trim()) out.push('has a measure but no reason: say where its target comes from');
  return out;
}

/** Parents and link targets first, whatever order the file is in. Nodes on a cycle are returned apart. */
function creationOrder(nodes) {
  const pending = new Map(nodes.map((n) => [n.id, n]));
  const order = [];
  for (let before = -1; before !== order.length; ) {
    before = order.length;
    for (const n of [...pending.values()]) {
      if ([n.parentId, ...(n.links ?? [])].some((t) => pending.has(t))) continue;
      order.push(n);
      pending.delete(n.id);
    }
  }
  return { order, cyclic: [...pending.keys()] };
}

function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (isObject(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}

/** The fields the file gives that the universe holds differently. A reason belongs to a change, so it is never compared. */
function differences(node, current) {
  const held = { ...current, ...current.definition, refs: (current.refs ?? []).filter((r) => !r.origin) };
  return Object.keys(node).filter((k) => k !== 'reason' && stable(node[k]) !== stable(held[k]));
}

function structureProblems(model, nodes) {
  const problems = [];
  const ids = new Set();
  model.forEach((n, i) => {
    if (!isObject(n)) return problems.push(`entry ${i}: is not an object`);
    const name = n.id ?? `entry ${i}`;
    if (typeof n.id !== 'string') problems.push(`${name}: needs an id, or a second run could not tell it exists`);
    else if (ids.has(n.id)) problems.push(`${name}: is in the file twice`);
    ids.add(n.id);
    problems.push(...fieldProblems(n).map((p) => `${name}: ${p}`));
  });
  if (problems.length) return problems;
  for (const n of model) {
    for (const t of [n.parentId, ...(n.links ?? [])]) if (t && !ids.has(t) && !nodes[t]) problems.push(`${n.id}: names “${t}”, which is neither in the file nor in the universe`);
  }
  return problems;
}

function rootProblems(model, rootIds) {
  const roots = model.filter((n) => !n.parentId).map((n) => n.id);
  const all = [...new Set([...rootIds, ...roots])];
  if (all.length === 0) return ['no node is the top level: exactly one leaves out parentId'];
  if (all.length === 1) return [];
  if (rootIds.length && !roots.some((r) => rootIds.includes(r))) return [`this universe already has a top level (${rootIds.join(', ')}) and the file brings another (${roots.join(', ')}): is this the right server?`];
  return [`one universe has one top level, and there would be ${all.length} (${all.join(', ')}): give the others a parentId`];
}

/** What applying `model` to this universe would do. Nothing is written while `problems` holds anything. */
export function planModel(model, { universe, sources, repos }) {
  const plan = { problems: [], warnings: [], create: [], existing: [] };
  if (!Array.isArray(model) || model.length === 0) return { ...plan, problems: ['the model file must hold a JSON array of nodes'] };
  plan.problems.push(...structureProblems(model, universe.nodes));
  if (plan.problems.length) return plan;
  plan.problems.push(...rootProblems(model, universe.rootIds));

  const missing = model.filter((n) => !universe.nodes[n.id]);
  const { order, cyclic } = creationOrder(missing);
  plan.create = order;
  if (cyclic.length) plan.problems.push(`these contribute to each other in a circle: ${cyclic.join(', ')}`);

  const sourceIds = sources.sources.map((s) => s.id);
  const repoIds = repos.repositories.map((r) => r.id);
  for (const n of missing) {
    const source = n.binding?.sourceId;
    if (source && !sourceIds.includes(source)) plan.problems.push(`${n.id}: is bound to source “${source}”, which this server does not have (ORRERY_SOURCES_FILE)`);
    if ((n.kind === 'kpi' || n.kind === 'scenario') && !n.measure) plan.warnings.push(`${n.id}: a ${n.kind} with no measure stays unknown until it gets one`);
    for (const repo of new Set((n.refs ?? []).map((r) => r.target?.repo).filter((r) => r && !repoIds.includes(r)))) plan.warnings.push(`${n.id}: references repository “${repo}”, which this server does not have (ORRERY_REPOS_FILE), so it links nowhere`);
  }
  for (const n of model.filter((x) => universe.nodes[x.id])) plan.existing.push({ id: n.id, differs: differences(n, universe.nodes[n.id]) });
  return plan;
}

/** Plans, then creates one node at a time, stopping at the first the server refuses. Running it again resumes. */
export async function applyModel(api, model, { dryRun = false, actor = 'onboarding' } = {}) {
  const [universe, sources, repos] = await Promise.all([api.get('/api/universe'), api.get('/api/sources'), api.get('/api/repos')]);
  const plan = planModel(model, { universe, sources, repos });
  const result = { ...plan, created: [], failed: null };
  if (dryRun || plan.problems.length) return result;
  for (const n of plan.create) {
    try {
      await api.post('/api/commands', { type: 'node.create', data: n }, actor);
    } catch (err) {
      result.failed = { id: n.id, message: err.message };
      break;
    }
    result.created.push(n.id);
  }
  return result;
}

function report(r, dryRun) {
  for (const p of r.problems) console.log(`✗ ${p}`);
  for (const w of r.warnings) console.log(`! ${w}`);
  for (const e of r.existing.filter((x) => x.differs.length)) console.log(`! ${e.id}: exists and differs from the file in ${e.differs.join(', ')}; left as it is`);
  if (r.failed) console.log(`✗ ${r.failed.id}: the server refused it: ${r.failed.message}`);
  if (r.problems.length) console.log('Nothing written.');
  else if (dryRun) console.log(`Dry run: ${r.create.length} to create, ${r.existing.length} already there. The server's own rules are checked only when applying.`);
  else console.log(`${r.created.length} created, ${r.existing.length} already there${r.failed ? `, ${r.create.length - r.created.length} left: fix the file and run it again` : ''}.`);
}

async function main() {
  const { values: a } = parseArgs({ options: { model: { type: 'string' }, api: { type: 'string' }, 'dry-run': { type: 'boolean', default: false }, actor: { type: 'string' } } });
  // The server is always named: a default would be the port the demo runs on.
  if (!a.model || !a.api) throw new Error('Usage: node apply-model.mjs --model <file> --api <url> [--dry-run] [--actor <name>]');
  const r = await applyModel(httpApi(a.api), JSON.parse(readFileSync(a.model, 'utf8')), { dryRun: a['dry-run'], ...(a.actor ? { actor: a.actor } : {}) });
  report(r, a['dry-run']);
  if (r.problems.length || r.failed) process.exitCode = 1;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
