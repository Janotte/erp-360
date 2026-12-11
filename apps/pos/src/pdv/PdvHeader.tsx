type PdvHeaderProps = {
  storeLabel: string;
  health: "checking" | "online" | "offline";
  deviceId: string | null;
  series: number | null;
  clock: string;
};

export function PdvHeader({
  storeLabel,
  health,
  deviceId,
  series,
  clock,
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
    deviceId != null && deviceId.length > 0
      ? `Caixa ${deviceId}`
      : "Caixa —";

  const serieLabel =
    series != null ? `Série ${series}` : "Série —";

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
        {serieLabel} &nbsp; | &nbsp; {clock}
      </div>
    </header>
  );
}
