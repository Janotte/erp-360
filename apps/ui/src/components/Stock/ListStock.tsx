import {
  applyStockAbsolute,
  applyStockRelative,
  type ListPageSize,
  listPageSizes,
} from '@erp-360/shared';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';

import { todayInSaoPaulo } from '@/components/Inbound/inboundQuery';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ListPagination } from '@/components/ui/ListPagination';
import {
  ListMessage,
  ListPageHeader,
  ListPanel,
  ListSearch,
} from '@/components/ui/ListShell';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { StatusListHeader, StatusListRow } from '@/components/ui/StatusList';
import { useDebouncedSearch } from '@/hooks/useDebouncedSearch';
import {
  type StockAdjustmentType,
  type StockListItem,
  type StockListSortField,
  stockService,
} from '@/services/stock';

const sortFields: StockListSortField[] = [
  'code',
  'name',
  'quantity',
  'averageCost',
  'stockValue',
];

const columns = 'grid grid-cols-[210px_110px_minmax(220px,1.5fr)_110px_110px_120px]';

const stockTone = {
  background: '#ffffff',
  hover: '#f8fafc',
  border: '#94a3b8',
  text: '#243145',
};

const adjustmentTypeLabels: Record<StockAdjustmentType, string> = {
  opening: 'Carga inicial',
  count: 'Contagem',
  correction: 'Correção',
};

const numberFormatter = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 4,
});

const stockValueFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

function readPage(params: URLSearchParams) {
  const page = Number(params.get('page') ?? '1');
  return Number.isInteger(page) && page > 0 ? page : 1;
}

function readLimit(params: URLSearchParams): ListPageSize {
  const value = Number(params.get('limit'));
  if ((listPageSizes as readonly number[]).includes(value)) return value as ListPageSize;
  return 10;
}

function readSort(params: URLSearchParams): StockListSortField {
  const value = params.get('sortField');
  return sortFields.includes(value as StockListSortField)
    ? (value as StockListSortField)
    : 'code';
}

function readOrder(params: URLSearchParams): 'asc' | 'desc' {
  return params.get('sortOrder') === 'desc' ? 'desc' : 'asc';
}

function formatNumber(value: number) {
  return numberFormatter.format(value);
}

function formatStockValue(value: number) {
  return stockValueFormatter.format(value);
}

function formatCivilDate(value: string) {
  const [year, month, day] = value.split('-');
  return year && month && day ? `${day}/${month}/${year}` : value;
}

function adjustmentMode(type: StockAdjustmentType) {
  return type === 'correction' ? ('relative' as const) : ('absolute' as const);
}

export function ListStock() {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [selectedItem, setSelectedItem] = useState<StockListItem | null>(null);
  const [type, setType] = useState<StockAdjustmentType>('correction');
  const [occurredOn, setOccurredOn] = useState(todayInSaoPaulo);
  const [reason, setReason] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unitCost, setUnitCost] = useState('');
  const page = readPage(params);
  const limit = readLimit(params);
  const sortField = readSort(params);
  const sortOrder = readOrder(params);
  const search = params.get('q') ?? '';

  const { text: searchText, setText: setSearchText } = useDebouncedSearch(
    (next) => {
      setParams(
        (current) => {
          const updated = new URLSearchParams(current);
          if ((updated.get('q') ?? '') === next) return current;
          if (next) updated.set('q', next);
          else updated.delete('q');
          updated.delete('page');
          return updated;
        },
        { replace: true },
      );
    },
    400,
    search,
  );

  const list = useQuery({
    queryKey: ['stock', { page, limit, search, sortField, sortOrder }],
    placeholderData: keepPreviousData,
    queryFn: () =>
      stockService.list({
        page,
        limit,
        q: search || undefined,
        sortField,
        sortOrder,
      }),
  });

  const movements = useQuery({
    queryKey: ['stock', 'movements', selectedItem?.itemId],
    queryFn: () => stockService.movements(selectedItem!.itemId),
    enabled: Boolean(selectedItem),
  });

  const adjustment = useMutation({
    mutationFn: stockService.adjust,
  });

  const preview = useMemo(() => {
    if (!selectedItem || quantity.trim() === '' || unitCost.trim() === '') return null;
    const parsedQuantity = Number(quantity);
    const parsedUnitCost = Number(unitCost);
    if (!Number.isFinite(parsedQuantity) || !Number.isFinite(parsedUnitCost)) {
      return { error: 'Informe valores numéricos válidos.' } as const;
    }
    try {
      const result =
        adjustmentMode(type) === 'absolute'
          ? applyStockAbsolute({
              quantityBefore: selectedItem.quantity,
              averageCostBefore: selectedItem.averageCost,
              quantityAfter: parsedQuantity,
              averageCostAfter: parsedUnitCost,
            })
          : applyStockRelative({
              quantityBefore: selectedItem.quantity,
              averageCostBefore: selectedItem.averageCost,
              delta: parsedQuantity,
              unitCost: parsedUnitCost,
            });
      return { result } as const;
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Não foi possível calcular.',
      } as const;
    }
  }, [quantity, selectedItem, type, unitCost]);

  const openAdjustment = (item: StockListItem, nextType: StockAdjustmentType) => {
    setSelectedItem(item);
    setType(nextType);
    setOccurredOn(todayInSaoPaulo());
    setReason('');
    setQuantity(nextType === 'correction' ? '' : String(item.quantity));
    setUnitCost(String(item.averageCost));
  };

  const changeType = (nextType: StockAdjustmentType) => {
    setType(nextType);
    if (!selectedItem) return;
    setQuantity(nextType === 'correction' ? '' : String(selectedItem.quantity));
    setUnitCost(String(selectedItem.averageCost));
  };

  const closeDialog = () => {
    if (adjustment.isPending) return;
    setSelectedItem(null);
  };

  const confirmAdjustment = async () => {
    if (!selectedItem) return;
    if (!occurredOn) {
      toast.error('Informe a data do ajuste.');
      return;
    }
    if (!reason.trim()) {
      toast.error('Informe o motivo do ajuste.');
      return;
    }
    if (!preview || 'error' in preview) {
      toast.error(preview?.error ?? 'Informe a quantidade e o custo.');
      return;
    }

    try {
      await adjustment.mutateAsync({
        type,
        occurredOn,
        reason: reason.trim(),
        lines: [
          {
            itemId: selectedItem.itemId,
            mode: adjustmentMode(type),
            quantity: Number(quantity),
            unitCost: Number(unitCost),
          },
        ],
      });
      toast.success('Estoque ajustado com sucesso.');
      setSelectedItem(null);
      await queryClient.invalidateQueries({ queryKey: ['stock'] });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : 'Não foi possível ajustar o estoque.',
      );
    }
  };

  const changeSort = (field: StockListSortField) => {
    const next = new URLSearchParams(params);
    const order = sortField === field && sortOrder === 'asc' ? 'desc' : 'asc';
    if (field === 'code') next.delete('sortField');
    else next.set('sortField', field);
    if (order === 'asc') next.delete('sortOrder');
    else next.set('sortOrder', order);
    next.delete('page');
    setParams(next, { replace: true });
  };

  const setPage = (nextPage: number) => {
    const next = new URLSearchParams(params);
    if (nextPage <= 1) next.delete('page');
    else next.set('page', String(nextPage));
    setParams(next, { replace: true });
  };

  const setLimit = (nextLimit: ListPageSize) => {
    const next = new URLSearchParams(params);
    if (nextLimit === 10) next.delete('limit');
    else next.set('limit', String(nextLimit));
    next.delete('page');
    setParams(next, { replace: true });
  };

  const sortIcon = (field: StockListSortField) => {
    if (sortField !== field) return <ArrowUpDown className="h-3.5 w-3.5" />;
    return sortOrder === 'asc' ? (
      <ArrowUp className="h-3.5 w-3.5" />
    ) : (
      <ArrowDown className="h-3.5 w-3.5" />
    );
  };

  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;

  return (
    <div className="space-y-4">
      <ListPageHeader
        title="Estoque"
        description="Consulte saldos, faça cargas iniciais e ajuste quantidades."
      />

      <ListPanel
        title="Saldos"
        description="Itens que controlam estoque, com quantidade disponível e custo médio."
        toolbar={
          <ListSearch
            value={searchText}
            onChange={setSearchText}
            placeholder="Código, SKU ou nome"
            label="Pesquisar estoque"
          />
        }
      >
        <div className="overflow-x-auto">
          <div className="min-w-[900px]">
            <StatusListHeader columns={columns}>
              <span>Ações</span>
              <button
                type="button"
                className="inline-flex items-center gap-1 text-left"
                onClick={() => changeSort('code')}
              >
                Código
                {sortIcon('code')}
              </button>
              <button
                type="button"
                className="inline-flex items-center gap-1 text-left"
                onClick={() => changeSort('name')}
              >
                Nome
                {sortIcon('name')}
              </button>
              <button
                type="button"
                className="inline-flex items-center justify-end gap-1 text-right"
                onClick={() => changeSort('quantity')}
              >
                Disponível
                {sortIcon('quantity')}
              </button>
              <button
                type="button"
                className="inline-flex items-center justify-end gap-1 text-right"
                onClick={() => changeSort('averageCost')}
              >
                Custo médio
                {sortIcon('averageCost')}
              </button>
              <button
                type="button"
                className="inline-flex items-center justify-end gap-1 text-right"
                onClick={() => changeSort('stockValue')}
              >
                Valor
                {sortIcon('stockValue')}
              </button>
            </StatusListHeader>

            {list.isLoading ? (
              <ListMessage>Carregando o estoque...</ListMessage>
            ) : list.isError ? (
              <ListMessage tone="error">Não foi possível carregar o estoque.</ListMessage>
            ) : rows.length === 0 ? (
              <ListMessage>
                {search ? 'Nenhum item encontrado.' : 'Ainda não há itens em estoque.'}
              </ListMessage>
            ) : (
              rows.map((row) => (
                <StatusListRow
                  key={row.itemId}
                  columns={columns}
                  tone={stockTone}
                  label={`${row.code}, ${row.name}, saldo ${formatNumber(row.quantity)}`}
                >
                  <span className="flex gap-1" data-row-ignore>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => openAdjustment(row, 'correction')}
                    >
                      Ajustar
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => openAdjustment(row, 'opening')}
                    >
                      Carga inicial
                    </Button>
                  </span>
                  <span className="font-medium text-[var(--status-text)]">
                    {row.code}
                  </span>
                  <span className="min-w-0 truncate text-[var(--status-text)]">
                    {row.name}
                  </span>
                  <span className="text-right tabular-nums text-[var(--status-text)]">
                    {formatNumber(row.quantity)}
                  </span>
                  <span className="text-right tabular-nums text-[var(--status-text)]">
                    {formatNumber(row.averageCost)}
                  </span>
                  <span className="text-right tabular-nums text-[var(--status-text)]">
                    {formatStockValue(row.quantity * row.averageCost)}
                  </span>
                </StatusListRow>
              ))
            )}
          </div>
        </div>

        {meta ? (
          <ListPagination
            page={page}
            limit={limit}
            total={meta.total}
            totalPages={meta.totalPages}
            onPageChange={setPage}
            onLimitChange={setLimit}
          />
        ) : null}
      </ListPanel>

      <Dialog
        open={Boolean(selectedItem)}
        onOpenChange={(open) => !open && closeDialog()}
      >
        <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Ajustar estoque</DialogTitle>
            <DialogDescription>
              Registre uma carga inicial, contagem física ou correção de saldo.
            </DialogDescription>
          </DialogHeader>

          {selectedItem ? (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-3">
                <label className="space-y-1.5 text-sm font-medium">
                  <span>Tipo</span>
                  <Select
                    value={type}
                    onValueChange={(value) => changeType(value as StockAdjustmentType)}
                    disabled={adjustment.isPending}
                  >
                    <SelectTrigger aria-label="Tipo de ajuste">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(
                        Object.entries(adjustmentTypeLabels) as Array<
                          [StockAdjustmentType, string]
                        >
                      ).map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>

                <label className="space-y-1.5 text-sm font-medium">
                  <span>Data</span>
                  <Input
                    type="date"
                    value={occurredOn}
                    onChange={(event) => setOccurredOn(event.target.value)}
                    disabled={adjustment.isPending}
                  />
                </label>

                <label className="space-y-1.5 text-sm font-medium">
                  <span>Modo</span>
                  <Input
                    value={
                      adjustmentMode(type) === 'absolute'
                        ? 'Saldo final (absoluto)'
                        : 'Variação (relativo)'
                    }
                    readOnly
                    disabled
                  />
                </label>
              </div>

              <label className="block space-y-1.5 text-sm font-medium">
                <span>Motivo</span>
                <Input
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  maxLength={500}
                  placeholder="Descreva o motivo do ajuste"
                  disabled={adjustment.isPending}
                />
              </label>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                <div className="mb-3">
                  <p className="font-semibold text-slate-900">
                    {selectedItem.code} — {selectedItem.name}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Saldo atual: {formatNumber(selectedItem.quantity)} · Custo médio:{' '}
                    {formatNumber(selectedItem.averageCost)}
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="space-y-1.5 text-sm font-medium">
                    <span>
                      {adjustmentMode(type) === 'absolute'
                        ? 'Quantidade final'
                        : 'Quantidade da correção'}
                    </span>
                    <Input
                      type="number"
                      step="0.0001"
                      value={quantity}
                      onChange={(event) => setQuantity(event.target.value)}
                      placeholder={
                        adjustmentMode(type) === 'relative'
                          ? 'Use negativo para saída'
                          : '0'
                      }
                      disabled={adjustment.isPending}
                    />
                  </label>
                  <label className="space-y-1.5 text-sm font-medium">
                    <span>
                      {adjustmentMode(type) === 'absolute'
                        ? 'Custo médio final'
                        : 'Custo unitário'}
                    </span>
                    <Input
                      type="number"
                      min="0"
                      step="0.0001"
                      value={unitCost}
                      onChange={(event) => setUnitCost(event.target.value)}
                      disabled={adjustment.isPending}
                    />
                  </label>
                </div>

                <div className="mt-4 rounded-md border border-slate-200 bg-white p-3 text-sm">
                  <p className="font-medium text-slate-900">Prévia</p>
                  {!preview ? (
                    <p className="mt-1 text-slate-500">
                      Informe quantidade e custo para calcular o novo saldo.
                    </p>
                  ) : 'error' in preview ? (
                    <p className="mt-1 text-red-600">{preview.error}</p>
                  ) : (
                    <p className="mt-1 text-slate-600">
                      Novo saldo: {formatNumber(preview.result.quantityAfter)} · Novo
                      custo médio: {formatNumber(preview.result.averageCostAfter)}
                    </p>
                  )}
                </div>
              </div>

              <section>
                <h3 className="text-sm font-semibold text-slate-900">
                  Movimentações recentes
                </h3>
                <div className="mt-2 overflow-hidden rounded-lg border border-slate-200">
                  {movements.isPending ? (
                    <p className="p-4 text-sm text-slate-500">
                      Carregando movimentações...
                    </p>
                  ) : movements.isError ? (
                    <p className="p-4 text-sm text-red-600">
                      Não foi possível carregar as movimentações.
                    </p>
                  ) : movements.data.length === 0 ? (
                    <p className="p-4 text-sm text-slate-500">
                      Nenhuma movimentação registrada.
                    </p>
                  ) : (
                    <div className="max-h-52 divide-y divide-slate-200 overflow-y-auto">
                      {movements.data.map((movement) => (
                        <div
                          key={movement.id}
                          className="grid grid-cols-[90px_70px_1fr_90px] gap-3 px-3 py-2 text-sm"
                        >
                          <span>{formatCivilDate(movement.occurredOn)}</span>
                          <span>{movement.direction === 'in' ? 'Entrada' : 'Saída'}</span>
                          <span className="truncate" title={movement.reference}>
                            {movement.reference ||
                              (movement.source === 'adjustment'
                                ? 'Ajuste de estoque'
                                : movement.source)}
                          </span>
                          <span className="text-right tabular-nums">
                            {formatNumber(movement.quantity)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            </div>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={closeDialog}
              disabled={adjustment.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => void confirmAdjustment()}
              disabled={adjustment.isPending}
            >
              {adjustment.isPending ? 'Confirmando...' : 'Confirmar ajuste'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
