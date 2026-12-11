import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { FloatingInput } from '@/components/ui/FloatingField';
import { ListMessage, ListPanel } from '@/components/ui/ListShell';
import { StatusBadge, StatusListHeader, StatusListRow } from '@/components/ui/StatusList';
import { type StatusTone } from '@/components/ui/statusTone';
import { type NfceDevice, nfceService } from '@/services/nfce';

const columns = 'grid grid-cols-[5.5rem_minmax(0,1fr)_3.5rem_6.5rem]';

const activeTone: StatusTone = {
  background: '#EFF6FF',
  hover: '#DBEAFE',
  border: '#2563EB',
  text: '#1D4ED8',
};

const inactiveTone: StatusTone = {
  background: '#F8FAFC',
  hover: '#F1F5F9',
  border: '#64748B',
  text: '#475569',
};

const selectedTone: StatusTone = {
  background: '#DBEAFE',
  hover: '#BFDBFE',
  border: '#1D4ED8',
  text: '#1E3A8A',
};

const numberFormat = new Intl.NumberFormat('pt-BR');

type DeviceDraft = {
  code: string;
  name: string;
  series: string;
};

type FieldErrors = Partial<Record<keyof DeviceDraft, string>>;

const emptyDraft: DeviceDraft = { code: '', name: '', series: '' };

function padSeries(value: string) {
  return value.replace(/\D/g, '').padStart(3, '0').slice(-3);
}

function validateDraft(draft: DeviceDraft): FieldErrors {
  const errors: FieldErrors = {};
  if (!draft.code.trim()) errors.code = 'Informe o código.';
  else if (draft.code.trim().length > 15) errors.code = 'Use no máximo 15 caracteres.';
  if (!draft.name.trim()) errors.name = 'Informe o nome.';
  else if (draft.name.trim().length > 60) errors.name = 'Use no máximo 60 caracteres.';
  if (!/^\d{1,3}$/.test(draft.series.trim())) {
    errors.series = 'Informe a série com até 3 dígitos.';
  }
  return errors;
}

function readSize(value: string) {
  if (!/^\d+$/.test(value.trim())) return null;
  const size = Number(value);
  if (!Number.isInteger(size) || size < 1 || size > 500) return null;
  return size;
}

function formatNumber(value: number) {
  return numberFormat.format(value);
}

export function NfceSettingsForm() {
  const queryClient = useQueryClient();
  const devices = useQuery({
    queryKey: ['nfce', 'devices'],
    queryFn: nfceService.listDevices,
  });
  const [draft, setDraft] = useState<DeviceDraft>(emptyDraft);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rangeSize, setRangeSize] = useState('50');
  const [rangeSizeError, setRangeSizeError] = useState('');

  useEffect(() => {
    if (!devices.data?.length) return;
    setSelectedId((current) =>
      current && devices.data.some((device) => device.id === current)
        ? current
        : devices.data[0].id,
    );
  }, [devices.data]);

  const selected = devices.data?.find((device) => device.id === selectedId) ?? null;

  const range = useQuery({
    queryKey: ['nfce', 'ranges', 'current', selectedId],
    queryFn: () => nfceService.currentRange(selectedId as string),
    enabled: Boolean(selectedId),
  });

  const createDevice = useMutation({
    mutationFn: () =>
      nfceService.createDevice({
        code: draft.code.trim(),
        name: draft.name.trim(),
        series: padSeries(draft.series),
      }),
    onSuccess: (device) => {
      queryClient.setQueryData<NfceDevice[]>(['nfce', 'devices'], (current) => {
        const next = [...(current ?? []).filter((item) => item.id !== device.id), device];
        return next.sort(
          (left, right) =>
            left.code.localeCompare(right.code, 'pt-BR') ||
            left.id.localeCompare(right.id),
        );
      });
      setSelectedId(device.id);
      setDraft(emptyDraft);
      setErrors({});
      toast.success('Caixa registrado.');
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const allocateRange = useMutation({
    mutationFn: (size: number) => nfceService.allocateRange(selectedId as string, size),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({
        queryKey: ['nfce', 'ranges', 'current', selectedId],
      });
      toast.success(
        `Faixa ${formatNumber(created.startNumber)} a ${formatNumber(created.endNumber)} reservada.`,
      );
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const remaining =
    range.data && range.data.nextNumber <= range.data.endNumber
      ? range.data.endNumber - range.data.nextNumber + 1
      : 0;

  return (
    <div className="space-y-4">
      <form
        className="space-y-4 rounded-lg border bg-white p-6"
        onSubmit={(event) => {
          event.preventDefault();
          const nextErrors = validateDraft(draft);
          setErrors(nextErrors);
          if (Object.keys(nextErrors).length > 0) return;
          createDevice.mutate();
        }}
      >
        <div>
          <h3 className="text-lg font-bold text-[#172337]">NFC-e</h3>
          <p className="mt-1 text-sm text-[#64748b]">
            Cada caixa tem uma série própria. A nuvem reserva a faixa de números e o PDV
            consome essa faixa na emissão.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-[160px_minmax(0,1fr)_140px]">
          <FloatingInput
            id="nfceDeviceCode"
            label="Código"
            required
            maxLength={15}
            value={draft.code}
            error={errors.code}
            onChange={(event) =>
              setDraft((current) => ({ ...current, code: event.target.value }))
            }
          />
          <FloatingInput
            id="nfceDeviceName"
            label="Nome"
            required
            maxLength={60}
            value={draft.name}
            error={errors.name}
            onChange={(event) =>
              setDraft((current) => ({ ...current, name: event.target.value }))
            }
          />
          <FloatingInput
            id="nfceDeviceSeries"
            label="Série"
            required
            inputMode="numeric"
            maxLength={3}
            value={draft.series}
            error={errors.series}
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                series: event.target.value.replace(/\D/g, '').slice(0, 3),
              }))
            }
          />
        </div>
        <div className="flex justify-end">
          <Button type="submit" disabled={createDevice.isPending}>
            {createDevice.isPending ? 'Registrando...' : 'Registrar caixa'}
          </Button>
        </div>
      </form>

      <ListPanel
        title="Caixas"
        description="A série identifica o caixa na NFC-e. Clique em um caixa para ver a faixa."
      >
        {devices.isError ? (
          <ListMessage tone="error">
            {devices.error instanceof Error
              ? devices.error.message
              : 'Falha ao carregar os caixas.'}
          </ListMessage>
        ) : devices.isLoading ? (
          <ListMessage>Carregando caixas...</ListMessage>
        ) : devices.data?.length ? (
          <div>
            <StatusListHeader columns={columns}>
              <span>Código</span>
              <span>Nome</span>
              <span>Série</span>
              <span>Situação</span>
            </StatusListHeader>
            {devices.data.map((device) => {
              const selectedRow = device.id === selectedId;
              return (
                <StatusListRow
                  key={device.id}
                  columns={columns}
                  tone={
                    selectedRow
                      ? selectedTone
                      : device.isActive
                        ? activeTone
                        : inactiveTone
                  }
                  label={`${device.code} ${device.name}`}
                  onOpen={() => setSelectedId(device.id)}
                >
                  <span className="font-medium">{device.code}</span>
                  <span className="truncate">{device.name}</span>
                  <span>{device.series}</span>
                  <StatusBadge
                    label={device.isActive ? 'Ativo' : 'Inativo'}
                    pressed={selectedRow}
                    tone={device.isActive ? activeTone : inactiveTone}
                  />
                </StatusListRow>
              );
            })}
          </div>
        ) : (
          <ListMessage>Nenhum caixa registrado.</ListMessage>
        )}
      </ListPanel>

      <section className="space-y-4 rounded-lg border bg-white p-6">
        <div>
          <h3 className="text-lg font-bold text-[#172337]">
            {selected ? `Faixa · ${selected.name}` : 'Faixa de números'}
          </h3>
          <p className="mt-1 text-sm text-[#64748b]">
            {selected
              ? `Série ${selected.series}. O painel mostra a faixa que o PDV usa agora. Uma reserva nova entra na sequência.`
              : 'Registre um caixa para reservar a primeira faixa.'}
          </p>
        </div>

        {selected && !selected.isActive ? (
          <p className="text-sm text-[#64748b]">
            Este caixa está inativo e não recebe faixa nova.
          </p>
        ) : null}

        {selected && range.isLoading ? (
          <p className="text-sm text-[#64748b]">Carregando faixa...</p>
        ) : null}

        {selected && range.isError ? (
          <p className="text-sm text-red-600">
            {range.error instanceof Error
              ? range.error.message
              : 'Falha ao carregar a faixa.'}
          </p>
        ) : null}

        {selected && range.isSuccess && range.data ? (
          <dl className="grid gap-3 sm:grid-cols-4">
            <div>
              <dt className="text-xs font-bold text-[#64748b]">Início</dt>
              <dd className="mt-1 text-sm font-medium text-[#172337]">
                {formatNumber(range.data.startNumber)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-bold text-[#64748b]">Fim</dt>
              <dd className="mt-1 text-sm font-medium text-[#172337]">
                {formatNumber(range.data.endNumber)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-bold text-[#64748b]">Próximo número</dt>
              <dd className="mt-1 text-sm font-medium text-[#172337]">
                {formatNumber(range.data.nextNumber)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-bold text-[#64748b]">Disponíveis</dt>
              <dd className="mt-1 text-sm font-medium text-[#172337]">
                {formatNumber(remaining)}
              </dd>
            </div>
          </dl>
        ) : null}

        {selected && range.isSuccess && !range.data ? (
          <p className="text-sm text-[#64748b]">Nenhuma faixa aberta para este caixa.</p>
        ) : null}

        {selected?.isActive ? (
          <form
            className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-end"
            onSubmit={(event) => {
              event.preventDefault();
              const size = readSize(rangeSize);
              if (size == null) {
                setRangeSizeError('Informe de 1 a 500 números.');
                return;
              }
              setRangeSizeError('');
              allocateRange.mutate(size);
            }}
          >
            <FloatingInput
              id="nfceRangeSize"
              label="Quantidade"
              required
              pinned
              inputMode="numeric"
              className="sm:w-40"
              value={rangeSize}
              error={rangeSizeError}
              onChange={(event) => {
                setRangeSize(event.target.value.replace(/\D/g, '').slice(0, 3));
                setRangeSizeError('');
              }}
            />
            <Button type="submit" className="sm:mt-1" disabled={allocateRange.isPending}>
              {allocateRange.isPending ? 'Reservando...' : 'Reservar faixa'}
            </Button>
          </form>
        ) : null}
      </section>
    </div>
  );
}
