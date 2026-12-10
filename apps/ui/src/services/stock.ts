import { apiFetch } from './apiClient';

export type StockAdjustmentType = 'opening' | 'count' | 'correction';
export type StockAdjustmentMode = 'absolute' | 'relative';

export type StockListItem = {
  itemId: string;
  name: string;
  code: string;
  sku: string | null;
  quantity: number;
  averageCost: number;
  stockValue: number;
};

export type StockListSortField =
  | 'code'
  | 'name'
  | 'quantity'
  | 'averageCost'
  | 'stockValue';

export type StockListFilter = {
  page?: number;
  limit?: number;
  q?: string;
  sortField?: StockListSortField;
  sortOrder?: 'asc' | 'desc';
};

export type StockListPage = {
  data: StockListItem[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
};

export type StockAdjustmentInput = {
  type: StockAdjustmentType;
  occurredOn: string;
  reason: string;
  lines: Array<{
    itemId: string;
    mode: StockAdjustmentMode;
    quantity: number;
    unitCost: number;
  }>;
};

export type StockAdjustmentResult = {
  id: string;
  type: StockAdjustmentType;
  occurredOn: string;
  reason: string;
  balances: Array<{
    itemId: string;
    quantity: number;
    averageCost: number;
  }>;
};

export type StockMovement = {
  id: string;
  occurredOn: string;
  createdAt: string;
  source: 'inbound' | 'adjustment';
  direction: 'in' | 'out';
  quantity: number;
  unitCost: number;
  reference: string;
};

function buildQuery(filter: StockListFilter) {
  const params = new URLSearchParams();
  if (filter.page && filter.page > 1) params.set('page', String(filter.page));
  if (filter.limit && filter.limit !== 10) params.set('limit', String(filter.limit));
  if (filter.q) params.set('q', filter.q);
  if (filter.sortField && filter.sortField !== 'code') {
    params.set('sortField', filter.sortField);
  }
  if (filter.sortOrder && filter.sortOrder !== 'asc') {
    params.set('sortOrder', filter.sortOrder);
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

async function readBody(response: Response) {
  return response.json().catch(() => ({}));
}

export const stockService = {
  list: async (filter: StockListFilter = {}): Promise<StockListPage> => {
    const response = await apiFetch(`/stock${buildQuery(filter)}`);
    const body = await readBody(response);
    if (!response.ok) {
      throw new Error(body.message || body.error || 'Falha ao carregar o estoque.');
    }
    return body as StockListPage;
  },

  adjust: async (input: StockAdjustmentInput): Promise<StockAdjustmentResult> => {
    const response = await apiFetch('/stock/adjustments', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    const body = await readBody(response);
    if (!response.ok) {
      throw new Error(body.message || body.error || 'Falha ao ajustar o estoque.');
    }
    return body as StockAdjustmentResult;
  },

  movements: async (itemId: string): Promise<StockMovement[]> => {
    const response = await apiFetch(`/stock/${itemId}/movements`);
    const body = await readBody(response);
    if (!response.ok) {
      throw new Error(
        body.message || body.error || 'Falha ao carregar as movimentações.',
      );
    }
    return (body as { data: StockMovement[] }).data;
  },
};
