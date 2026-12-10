import { nextAverage, round4 } from './pricing.ts';

export type StockMovementDraft = {
  direction: 'in' | 'out';
  quantity: number;
  unitCost: number;
};

export type StockApplyResult = {
  quantityAfter: number;
  averageCostAfter: number;
  movement: StockMovementDraft | null;
};

export function unitCostForAbsoluteIn(input: {
  quantityBefore: number;
  averageCostBefore: number;
  delta: number;
  averageCostAfter: number;
}) {
  const { quantityBefore, averageCostBefore, delta, averageCostAfter } = input;
  if (delta <= 0) throw new Error('Delta inválido.');
  const unitCost =
    quantityBefore <= 0
      ? round4(averageCostAfter)
      : round4(
          (averageCostAfter * (quantityBefore + delta) -
            quantityBefore * averageCostBefore) /
            delta,
        );
  if (unitCost < 0) {
    throw new Error('O custo unitário implícito do movimento ficaria negativo.');
  }
  return unitCost;
}

export function applyStockAbsolute(input: {
  quantityBefore: number;
  averageCostBefore: number;
  quantityAfter: number;
  averageCostAfter: number;
}): StockApplyResult {
  const quantityBefore = round4(input.quantityBefore);
  const averageCostBefore = round4(input.averageCostBefore);
  const quantityAfter = round4(input.quantityAfter);
  let averageCostAfter = round4(input.averageCostAfter);
  if (quantityAfter < 0) throw new Error('A quantidade final não pode ser negativa.');
  if (averageCostAfter < 0) throw new Error('O custo médio final não pode ser negativo.');
  if (quantityAfter === 0) averageCostAfter = 0;
  if (quantityAfter === quantityBefore && averageCostAfter === averageCostBefore) {
    throw new Error('Informe uma quantidade ou custo médio diferente do saldo atual.');
  }
  const delta = round4(quantityAfter - quantityBefore);
  if (delta > 0) {
    return {
      quantityAfter,
      averageCostAfter,
      movement: {
        direction: 'in',
        quantity: delta,
        unitCost: unitCostForAbsoluteIn({
          quantityBefore,
          averageCostBefore,
          delta,
          averageCostAfter,
        }),
      },
    };
  }
  if (delta < 0) {
    return {
      quantityAfter,
      averageCostAfter,
      movement: {
        direction: 'out',
        quantity: round4(-delta),
        unitCost: averageCostBefore,
      },
    };
  }
  return { quantityAfter, averageCostAfter, movement: null };
}

export function applyStockRelative(input: {
  quantityBefore: number;
  averageCostBefore: number;
  delta: number;
  unitCost: number;
}): StockApplyResult {
  const quantityBefore = round4(input.quantityBefore);
  const averageCostBefore = round4(input.averageCostBefore);
  const delta = round4(input.delta);
  const unitCost = round4(input.unitCost);
  if (delta === 0) throw new Error('Informe uma quantidade diferente de zero.');
  if (delta > 0) {
    if (unitCost < 0) throw new Error('O custo unitário não pode ser negativo.');
    const quantityAfter = round4(quantityBefore + delta);
    const averageCostAfter = nextAverage(
      quantityBefore,
      averageCostBefore,
      delta,
      unitCost,
    );
    return {
      quantityAfter,
      averageCostAfter,
      movement: { direction: 'in', quantity: delta, unitCost },
    };
  }
  const outQty = round4(-delta);
  const quantityAfter = round4(quantityBefore - outQty);
  if (quantityAfter < 0) {
    throw new Error('A saída deixaria o estoque negativo.');
  }
  return {
    quantityAfter,
    averageCostAfter: quantityAfter === 0 ? 0 : averageCostBefore,
    movement: {
      direction: 'out',
      quantity: outQty,
      unitCost: averageCostBefore,
    },
  };
}
