#!/usr/bin/env node
// Prints a universe as a tree with each node's status and the reason for it,
// then what the collector could not pull. Reads only.
//
//   node show-universe.mjs --api <url>
import { parseArgs } from 'node:util';
import { httpApi } from './api.mjs';

const MARK = { ok: '●', warn: '▲', breach: '✗', unknown: '○' };

function printNode(nodes, id, depth) {
  const n = nodes[id];
  if (n.lifecycle !== 'active') return;
  const { status, reason, coverage } = n.evaluation;
  const measured = n.childIds.length ? ` [${coverage.measured}/${coverage.total} measured]` : '';
  console.log(`${'  '.repeat(depth)}${MARK[status]} ${n.kind} “${n.title}” (${n.id})${measured}: ${status}. ${reason}`);
  for (const c of n.childIds) printNode(nodes, c, depth + 1);
}

try {
  const { values: a } = parseArgs({ options: { api: { type: 'string' } } });
  if (!a.api) throw new Error('Usage: node show-universe.mjs --api <url>');
  const api = httpApi(a.api);
  const [view, sources] = await Promise.all([api.get('/api/universe'), api.get('/api/sources')]);
  if (view.rootIds.length === 0) console.log('The universe is empty.');
  for (const id of view.rootIds) printNode(view.nodes, id, 0);
  for (const s of sources.sources.filter((x) => x.problem)) console.log(`! source ${s.id}: ${s.problem}`);
  for (const b of sources.bindings.filter((x) => x.state !== 'ok')) console.log(`! ${b.nodeId} ← ${b.sourceId}: ${b.state}${b.category ? ` (${b.category}${b.detail ? `: ${b.detail}` : ''})` : ''}`);
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
