import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addScaled,
  divideScaled,
  formatScaled,
  fromScaled,
  multiplyScaled,
  roundHalfUpDivide,
  subtractScaled,
  sumScaled,
  toScaled,
} from '../../src/meals/exact-arithmetic.js';
import { convertAmount, describeConversion, describeUnit, resolveUnitWord } from '../../src/meals/unit-conversion.js';

test('values convert to whole thousandths and back', () => {
  assert.equal(toScaled('1.65'), 1650);
  assert.equal(toScaled(0.1 + 0.2), 300);
  assert.equal(fromScaled(1650), 1.65);
  assert.equal(formatScaled(1650), '1.65');
  assert.equal(formatScaled(703800), '703.80');
  assert.throws(() => toScaled('many'), { code: 'arithmetic.value-invalid' });
  assert.throws(() => fromScaled(1.5), { code: 'arithmetic.scaled-invalid' });
});

test('sums and products stay exact', () => {
  assert.equal(addScaled(1650, 830, 5), 2485);
  assert.equal(sumScaled([100, 200]), 300);
  assert.equal(sumScaled([]), 0);
  assert.equal(subtractScaled(1000, 250), 750);
  assert.equal(multiplyScaled(1500, 1650), 2475);
  assert.equal(multiplyScaled(240000, 640), 153600);
  assert.equal(divideScaled(1000, 3000), 333);
  assert.equal(roundHalfUpDivide(5n, 2n), 3);
  assert.equal(roundHalfUpDivide(-5n, 2n), -3);
  assert.throws(() => divideScaled(1000, 0), { code: 'arithmetic.divide-by-zero' });
});

test('unit conversion uses exact integer factors', () => {
  assert.equal(convertAmount(toScaled(1), 'kilogram', 'gram'), toScaled(1000));
  assert.equal(convertAmount(toScaled(250), 'gram', 'kilogram'), toScaled('0.25'));
  assert.equal(convertAmount(toScaled(1), 'cup', 'millilitre'), toScaled(240));
  assert.equal(convertAmount(toScaled(2), 'tablespoon', 'millilitre'), toScaled(30));
  assert.equal(convertAmount(toScaled(1), 'pound', 'gram'), toScaled('453.592'));
  assert.equal(convertAmount(toScaled(1), 'ounce', 'gram'), toScaled('28.35'));
  assert.equal(convertAmount(toScaled(3), 'piece', 'piece'), toScaled(3));
});

test('a conversion across dimensions or an unknown unit is refused', () => {
  assert.throws(() => convertAmount(toScaled(1), 'cup', 'gram'), { code: 'units.dimension-mismatch' });
  assert.throws(() => convertAmount(toScaled(1), 'cup', 'bucket'), { code: 'units.unknown-unit' });
  assert.throws(() => describeUnit('bucket'), { code: 'units.unknown-unit' });
  assert.throws(() => convertAmount(1.5, 'cup', 'millilitre'), { code: 'units.amount-invalid' });
});

test('unit words resolve through the alias table', () => {
  assert.equal(resolveUnitWord('cups'), 'cup');
  assert.equal(resolveUnitWord('Grams'), 'gram');
  assert.equal(resolveUnitWord('milliliters'), 'millilitre');
  assert.equal(resolveUnitWord('handful'), null);
  assert.equal(describeUnit('slice').dimension, 'count');
  assert.deepEqual(describeConversion('kilogram', 'gram'), {
    fromUnit: 'kilogram',
    toUnit: 'gram',
    dimension: 'mass',
    factor: 1000,
  });
});
