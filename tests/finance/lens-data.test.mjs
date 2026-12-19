import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';

// Integrity of the curated value-chain data shown at /finance/lens/.
const root = new URL('../../assetdist/finance/lens/data/', import.meta.url);
const universe = JSON.parse(await readFile(new URL('universe.json', root), 'utf8'));
const { legend, profiles } = JSON.parse(await readFile(new URL('profiles.json', root), 'utf8'));
const nodes = new Map(universe.nodes.map(n => [n.id, n]));
const KINDS = new Set(Object.keys(legend.kinds));

test('universe ids are unique and every curated node has a profile', () => {
  assert.equal(nodes.size, universe.nodes.length, 'duplicate node id');
  for (const n of universe.nodes) if (n.curated) assert.ok(profiles[n.id], `${n.id} is marked curated but has no profile`);
  for (const id of Object.keys(profiles)) assert.ok(nodes.get(id)?.curated, `profile ${id} missing from universe or not marked curated`);
});

test('every edge points at a known node and states a kind, a period and a source', () => {
  for (const [id, p] of Object.entries(profiles)) {
    for (const e of [...p.up, ...p.down]) {
      const where = `${id} → ${e.id}`;
      assert.ok(nodes.has(e.id), `${where}: unknown node`);
      assert.ok(KINDS.has(e.kind), `${where}: unknown kind ${e.kind}`);
      assert.ok(e.role && e.basis, `${where}: role and basis are required`);
      if (e.share !== null && e.share !== undefined) {
        assert.ok(e.period, `${where}: a number needs the period it describes`);
        assert.ok(typeof e.share === 'number' && e.share > 0 && e.share <= 100, `${where}: share must be 0–100`);
        assert.ok(typeof e.shareText === 'string' && e.shareText.length, `${where}: shareText is shown next to the number`);
      }
      else assert.ok(typeof e.shareText === 'string' && e.shareText.length, `${where}: without a number, shareText must say why (비공개, 분산 …)`);
      // a shown figure, or any evidence kind other than a relationship-only link, must link to where it came from
      if (typeof e.share === 'number' || e.kind !== '관계만') assert.ok(Array.isArray(e.sources) && e.sources.length, `${where}: at least one source`);
      for (const s of e.sources || []) assert.match(s.url, /^https:\/\//, `${where}: source must be an https link`);
      if (e.reliance) assert.ok([1, 2, 3].includes(e.reliance.level), `${where}: reliance level 1–3`);
    }
  }
});

test('peers and segment mixes are consistent', () => {
  for (const [id, p] of Object.entries(profiles)) {
    for (const peer of p.peers || []) assert.ok(nodes.get(peer)?.symbol, `${id}: peer ${peer} needs a listed symbol`);
    for (const mix of [p.mix, p.mix2].filter(Boolean)) {
      const total = mix.items.reduce((s, i) => s + i.share, 0);
      assert.ok(Math.abs(total - 100) <= 1.5, `${id} ${mix.title}: shares add up to ${total}`);
      assert.match(mix.source.url, /^https:\/\//, `${id} ${mix.title}: source link`);
    }
    assert.equal(p.bull.length, 3, `${id}: three upside points`); assert.equal(p.bear.length, 3, `${id}: three risk points`);
  }
});

test('company logos referenced by the universe exist', async () => {
  const assetRoot = new URL('../../../', root); // assetdist/
  for (const n of universe.nodes) if (n.logo) await access(new URL(`.${n.logo}`, assetRoot));
});
