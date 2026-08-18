// test/pages.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAGES, findPage } from '../src/pages/index.mjs';

test('every page module satisfies the contract', () => {
  assert.ok(PAGES.length >= 1);
  for (const p of PAGES) {
    assert.equal(typeof p.route, 'string', 'route must be a string');
    assert.ok(p.route.startsWith('/'), `${p.route} must start with /`);
    assert.equal(typeof p.render, 'function');
    assert.ok(Array.isArray(p.params), `${p.route} must declare params`);
    for (const param of p.params) {
      assert.equal(typeof param.name, 'string');
      assert.equal(typeof param.desc, 'string');
    }
  }
});

test('routes resolve and unknown paths do not', () => {
  assert.equal(findPage('/').route, '/');
  assert.equal(findPage('/nope'), undefined);
});

test('the dashboard declares its documented params', () => {
  const names = findPage('/').params.map((p) => p.name);
  for (const expected of ['start', 'end', 'theme']) {
    assert.ok(names.includes(expected), `dashboard must document ?${expected}`);
  }
});
