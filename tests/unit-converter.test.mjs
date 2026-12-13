import assert from 'node:assert/strict';
import test from 'node:test';
import { convertUnit, measurements } from '../src/lib/unit-converter.ts';

test('converts exact reference values across all six measurement types', () => {
  const examples = [
    ['length', 'mi', 'km', '1', '1.609344'],
    ['length', 'in', 'cm', '1', '2.54'],
    ['length', 'yd', 'ft', '1', '3'],
    ['mass', 'lb', 'kg', '1', '0.45359237'],
    ['mass', 'oz', 'g', '1', '28.349523125'],
    ['area', 'ft2', 'm2', '1', '0.09290304'],
    ['area', 'acre', 'ft2', '1', '43560'],
    ['area', 'km2', 'ha', '1', '100'],
    ['volume', 'us-gal', 'l', '1', '3.785411784'],
    ['volume', 'imp-gal', 'l', '1', '4.54609'],
    ['volume', 'us-floz', 'us-gal', '128', '1'],
    ['volume', 'm3', 'l', '1', '1000'],
    ['time', 'd', 'h', '1', '24'],
    ['time', 'min', 'ms', '.5', '30000'],
    ['temperature', 'c', 'f', '0', '32'],
    ['temperature', 'f', 'c', '-40', '-40'],
  ];
  for (const [category, from, to, input, expected] of examples) {
    assert.equal(convertUnit(input, category, from, to), expected, [input, from, to].join(' '));
  }
});

test('uses exact affine temperature offsets at and near absolute zero', () => {
  assert.equal(convertUnit('-273.15', 'temperature', 'c', 'k'), '0');
  assert.equal(convertUnit('-459.67', 'temperature', 'f', 'k'), '0');
  assert.equal(convertUnit('0', 'temperature', 'k', 'f'), '-459.67');
  assert.equal(convertUnit('-273.14999999999999999999', 'temperature', 'c', 'k'), '1e-20');
  for (const [from, value] of [['k', '-1e-900'], ['c', '-273.15000000000000001'], ['f', '-460']]) {
    assert.throws(() => convertUnit(value, 'temperature', from, 'k'), /absolute zero/);
  }
});

test('rounds the final result to 12 significant digits without overflow or underflow', () => {
  assert.equal(convertUnit('1', 'time', 's', 'min'), '0.0166666666667');
  assert.equal(convertUnit('999999999999.5', 'mass', 'g', 'g'), '1e12');
  assert.equal(convertUnit('1e1000', 'length', 'km', 'm'), '1e1003');
  assert.equal(convertUnit('-1e-1000', 'length', 'm', 'km'), '-1e-1003');
  assert.equal(convertUnit(' -0e999 ', 'time', 'd', 's'), '0');
  assert.equal(convertUnit('+1.20E+2', 'time', 'min', 'h'), '2');
  assert.equal(convertUnit('1e-6', 'length', 'm', 'm'), '0.000001');
});

test('rejects malformed values and incompatible or unknown units', () => {
  for (const input of ['', '  ', '1,234', '12px', 'Infinity', 'NaN', '0xff', '12e', '--2', '1'.repeat(201), '1e1001', '1e-1001']) {
    assert.throws(() => convertUnit(input, 'length', 'mi', 'km'));
  }
  for (const [category, from, to] of [['length', 'km', 's'], ['time', 'm', 's'], ['unknown', 'lb', 'kg']]) {
    assert.throws(() => convertUnit('1', category, from, to), /same measurement/);
  }
});

test('every category has compatible defaults and every listed unit converts to itself', () => {
  const categories = new Set(measurements.map(group => group.id));
  assert.equal(categories.size, measurements.length);
  for (const group of measurements) {
    assert.notEqual(group.from, group.to);
    assert.ok(convertUnit('1', group.id, group.from, group.to));
    assert.equal(new Set(group.units.map(unit => unit.id)).size, group.units.length);
    for (const unit of group.units) assert.equal(convertUnit('12.75', group.id, unit.id, unit.id), '12.75');
  }
});
