import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { applyStockAbsolute, applyStockRelative } from '@erp-360/shared';

describe('cálculo de ajuste de estoque', () => {
  it('carga absoluta de zero para N', () => {
    const result = applyStockAbsolute({
      quantityBefore: 0,
      averageCostBefore: 0,
      quantityAfter: 10,
      averageCostAfter: 5,
    });
    assert.equal(result.quantityAfter, 10);
    assert.equal(result.averageCostAfter, 5);
    assert.deepEqual(result.movement, {
      direction: 'in',
      quantity: 10,
      unitCost: 5,
    });
  });

  it('absoluto só altera CM sem movimento', () => {
    const result = applyStockAbsolute({
      quantityBefore: 10,
      averageCostBefore: 5,
      quantityAfter: 10,
      averageCostAfter: 7,
    });
    assert.equal(result.movement, null);
    assert.equal(result.averageCostAfter, 7);
  });

  it('absoluto recusa custo unitário implícito negativo', () => {
    assert.throws(
      () =>
        applyStockAbsolute({
          quantityBefore: 10,
          averageCostBefore: 10,
          quantityAfter: 11,
          averageCostAfter: 0,
        }),
      /O custo unitário implícito do movimento ficaria negativo\./,
    );
  });

  it('absoluto recusa linha sem mudança', () => {
    assert.throws(() =>
      applyStockAbsolute({
        quantityBefore: 2,
        averageCostBefore: 3,
        quantityAfter: 2,
        averageCostAfter: 3,
      }),
    );
  });

  it('relativo entrada recalcula CM', () => {
    const result = applyStockRelative({
      quantityBefore: 10,
      averageCostBefore: 4,
      delta: 10,
      unitCost: 6,
    });
    assert.equal(result.quantityAfter, 20);
    assert.equal(result.averageCostAfter, 5);
    assert.equal(result.movement?.direction, 'in');
  });

  it('relativo saída bloqueia negativo', () => {
    assert.throws(() =>
      applyStockRelative({
        quantityBefore: 1,
        averageCostBefore: 4,
        delta: -2,
        unitCost: 0,
      }),
    );
  });

  it('relativo saída mantém CM', () => {
    const result = applyStockRelative({
      quantityBefore: 10,
      averageCostBefore: 4,
      delta: -3,
      unitCost: 0,
    });
    assert.equal(result.quantityAfter, 7);
    assert.equal(result.averageCostAfter, 4);
    assert.deepEqual(result.movement, {
      direction: 'out',
      quantity: 3,
      unitCost: 4,
    });
  });
});
