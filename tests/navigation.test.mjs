import assert from 'node:assert/strict';
import test from 'node:test';
import {hubs, relatedTools, hubFor} from '../src/data/navigation.ts';
import {tools, toolUrl} from '../src/data/tools.ts';
import {relatedPaths} from '../src/data/related-tools.ts';

test('each tool appears in one nonempty section of its canonical hub', () => {
  const seen = new Set();
  for (const hub of hubs) {
    assert.equal(hubFor(hub.slug).url, '/en/' + hub.slug + '/');
    assert.ok(hub.description && hub.guidance);
    assert.deepEqual(new Set(hub.neighbors).size, hub.neighbors.length);
    for (const neighbor of hub.neighbors) assert.notEqual(hubFor(neighbor).url, hub.url);
    for (const section of hub.sections) {
      assert.ok(section.tools.length);
      for (const tool of section.tools) {
        assert.equal(tool.category, hub.slug);
        assert.ok(!seen.has(toolUrl(tool)), 'Duplicate hub listing for ' + toolUrl(tool));
        seen.add(toolUrl(tool));
      }
    }
  }
  assert.deepEqual(seen, new Set(tools.map(toolUrl)));
});

test('curated tasks provide real, distinct incoming and outgoing links for every tool', () => {
  const graph = new Map(tools.map(tool => [tool, relatedTools(tool)]));
  assert.equal(Object.keys(relatedPaths).length, tools.length);
  for (const [tool, related] of graph) {
    assert.ok(related.length >= 2, tool.name);
    assert.equal(new Set(related).size, related.length, tool.name);
    assert.ok(!related.includes(tool), tool.name);
    const seen = new Set();
    const pending = [tool];
    while (pending.length) {
      const current = pending.pop();
      if (seen.has(current)) continue;
      seen.add(current);
      pending.push(...graph.get(current));
    }
    assert.equal(seen.size, tools.length, 'Disconnected workflow graph from ' + tool.name);
  }
});

