import { formatSeries } from "./format";

type PdvHeaderProps = {
  storeLabel: string;
  health: "checking" | "online" | "offline";
  deviceCode: string | null;
  series: number | null;
  clock: string;
  outboxPending?: number;
  outboxErrors?: number;
};

export function PdvHeader({
  storeLabel,
  health,
  deviceCode,
  series,
  clock,
  outboxPending = 0,
  outboxErrors = 0,
}: PdvHeaderProps) {
  const statusClass =
    health === "online"
      ? "pdv-status"
      : health === "offline"
        ? "pdv-status pdv-status--offline"
        : "pdv-status pdv-status--checking";

  const statusLabel =
    health === "online"
      ? "Online"
      : health === "offline"
        ? "Offline"
        : "Verificando";

  const caixaLabel =
    deviceCode != null && deviceCode.length > 0
      ? `Caixa ${deviceCode}`
      : "Caixa —";

  const serieLabel =
    series != null ? `Série ${formatSeries(series)}` : "Série —";

  const outboxLabel =
    outboxErrors > 0
      ? `Outbox ${outboxPending} pend. · ${outboxErrors} err.`
      : `Outbox ${outboxPending} pend.`;

  return (
    <header className="pdv-header">
      <div>
        <h1>▤ Frente de Caixa (PDV)</h1>
        <small>{storeLabel}</small>
      </div>
      <div>
        <span className={statusClass} aria-label={statusLabel}>
          ●
        </span>{" "}
        {statusLabel} &nbsp; | &nbsp; {caixaLabel} &nbsp; | &nbsp;{" "}
        {serieLabel} &nbsp; | &nbsp; {outboxLabel} &nbsp; | &nbsp; {clock}
      </div>
    </header>
  );
}
