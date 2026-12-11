import { useEffect, useState, type FormEvent } from "react";

const localBaseUrl = "http://127.0.0.1:47831";

type ConfigForm = {
  cloudBaseUrl: string;
  deviceId: string;
  accessToken: string;
  series: string;
};

type OutboxStatus = {
  pending: number;
  errors: number;
};

type SettingsPanelProps = {
  /** Quando true, usa layout compacto para modal do PDV (sem App.css global). */
  embedded?: boolean;
};

async function localRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${localBaseUrl}${path}`, init);
  const text = await response.text();
  const body = text
    ? (JSON.parse(text) as T & { message?: string; error?: string })
    : null;
  if (!response.ok) {
    throw new Error(
      body?.message ?? body?.error ?? `Falha local (${response.status})`,
    );
  }
  return body as T;
}

export function SettingsPanel({ embedded = false }: SettingsPanelProps) {
  const [health, setHealth] = useState<"checking" | "online" | "offline">(
    "checking",
  );
  const [config, setConfig] = useState<ConfigForm>({
    cloudBaseUrl: "",
    deviceId: "",
    accessToken: "",
    series: "1",
  });
  const [certificatePem, setCertificatePem] = useState("");
  const [privateKeyPem, setPrivateKeyPem] = useState("");
  const [taxId, setTaxId] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [outbox, setOutbox] = useState<OutboxStatus>({ pending: 0, errors: 0 });
  const [message, setMessage] = useState("Aguardando o runtime local.");
  const [busy, setBusy] = useState<string | null>(null);

  async function refreshStatus() {
    try {
      await localRequest<{ ok: boolean }>("/health");
      setHealth("online");
      const status = await localRequest<OutboxStatus>("/sync/status");
      setOutbox(status);
    } catch {
      setHealth("offline");
    }
  }

  useEffect(() => {
    void refreshStatus();
    void localRequest<Omit<ConfigForm, "series"> & { series: number }>(
      "/config",
    )
      .then((saved) => {
        setConfig({
          cloudBaseUrl: saved.cloudBaseUrl,
          deviceId: saved.deviceId,
          accessToken: "",
          series: String(saved.series),
        });
      })
      .catch(() => undefined);
    const timer = window.setInterval(() => void refreshStatus(), 3_000);
    return () => window.clearInterval(timer);
  }, []);

  async function runAction(label: string, action: () => Promise<string>) {
    setBusy(label);
    try {
      setMessage(await action());
      await refreshStatus();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Não foi possível concluir.",
      );
    } finally {
      setBusy(null);
    }
  }

  function saveConfig(event: FormEvent) {
    event.preventDefault();
    void runAction("config", async () => {
      await localRequest("/config", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...config,
          series: Number(config.series),
        }),
      });
      setConfig((current) => ({ ...current, accessToken: "" }));
      return "Configuração do dispositivo salva.";
    });
  }

  function importA1(event: FormEvent) {
    event.preventDefault();
    void runAction("vault", async () => {
      await localRequest("/vault/import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          certificatePem,
          privateKeyPem,
          taxId,
          validUntil: new Date(validUntil).toISOString(),
        }),
      });
      setCertificatePem("");
      setPrivateKeyPem("");
      return "Certificado A1 importado no cofre local.";
    });
  }

  function sync(direction: "pull" | "push") {
    void runAction(direction, async () => {
      const result = await localRequest<Record<string, number | string>>(
        `/sync/${direction}`,
        { method: "POST" },
      );
      return direction === "pull"
        ? `Snapshot atualizado: ${result.catalogItems ?? 0} itens, ${result.stockBalances ?? 0} saldos.`
        : `Outbox enviado: ${result.synced ?? 0} sincronizados, ${result.errors ?? 0} erros.`;
    });
  }

  const rootClass = embedded ? "pdv-settings" : "pdv-settings pdv-settings--page";

  return (
    <div className={rootClass}>
      {!embedded ? (
        <header className="pdv-settings__masthead">
          <div>
            <p className="pdv-settings__eyebrow">ERP 360 · Terminal fiscal</p>
            <h1>Caixa NFC-e</h1>
          </div>
          <div
            className={`pdv-settings__runtime pdv-settings__runtime--${health}`}
            role="status"
          >
            {health === "online"
              ? "Runtime online"
              : health === "offline"
                ? "Runtime offline"
                : "Verificando"}
          </div>
        </header>
      ) : (
        <div
          className={`pdv-settings__runtime pdv-settings__runtime--${health}`}
          role="status"
        >
          {health === "online"
            ? "Runtime online"
            : health === "offline"
              ? "Runtime offline"
              : "Verificando"}
        </div>
      )}

      <section className="pdv-settings__status" aria-live="polite">
        <div>
          <span className="pdv-settings__label">Outbox</span>{" "}
          <strong>{outbox.pending}</strong> pendentes ·{" "}
          <strong>{outbox.errors}</strong> erros
        </div>
        <p>{message}</p>
      </section>

      <div className="pdv-settings__workspace">
        <form className="pdv-settings__panel" onSubmit={saveConfig}>
          <h3>Conexão com a nuvem</h3>
          <p className="pdv-dialog__hint">
            Identidade e credencial deste terminal.
          </p>
          <label className="pdv-dialog__field">
            URL da nuvem
            <input
              type="url"
              required
              value={config.cloudBaseUrl}
              onChange={(event) =>
                setConfig((current) => ({
                  ...current,
                  cloudBaseUrl: event.target.value,
                }))
              }
              placeholder="https://erp.exemplo.com"
            />
          </label>
          <label className="pdv-dialog__field">
            ID do dispositivo
            <input
              required
              value={config.deviceId}
              onChange={(event) =>
                setConfig((current) => ({
                  ...current,
                  deviceId: event.target.value,
                }))
              }
              placeholder="UUID cadastrado na nuvem"
            />
          </label>
          <div className="pdv-settings__pair">
            <label className="pdv-dialog__field">
              Token de acesso
              <input
                type="password"
                required
                value={config.accessToken}
                onChange={(event) =>
                  setConfig((current) => ({
                    ...current,
                    accessToken: event.target.value,
                  }))
                }
                placeholder="Bearer token"
              />
            </label>
            <label className="pdv-dialog__field">
              Série
              <input
                type="number"
                min="1"
                required
                value={config.series}
                onChange={(event) =>
                  setConfig((current) => ({
                    ...current,
                    series: event.target.value,
                  }))
                }
              />
            </label>
          </div>
          <button
            className="pdv-dialog__primary"
            disabled={busy !== null}
            type="submit"
          >
            {busy === "config" ? "Salvando…" : "Salvar configuração"}
          </button>
        </form>

        <form className="pdv-settings__panel" onSubmit={importA1}>
          <h3>Cofre A1</h3>
          <p className="pdv-dialog__hint">
            PEMs criptografados somente no caixa.
          </p>
          <label className="pdv-dialog__field">
            Certificado PEM
            <textarea
              required
              value={certificatePem}
              onChange={(event) => setCertificatePem(event.target.value)}
              placeholder="-----BEGIN CERTIFICATE-----"
              rows={4}
            />
          </label>
          <label className="pdv-dialog__field">
            Chave privada PEM
            <textarea
              required
              value={privateKeyPem}
              onChange={(event) => setPrivateKeyPem(event.target.value)}
              placeholder="-----BEGIN PRIVATE KEY-----"
              rows={4}
            />
          </label>
          <div className="pdv-settings__pair">
            <label className="pdv-dialog__field">
              CNPJ
              <input
                required
                value={taxId}
                onChange={(event) => setTaxId(event.target.value)}
              />
            </label>
            <label className="pdv-dialog__field">
              Validade
              <input
                type="datetime-local"
                required
                value={validUntil}
                onChange={(event) => setValidUntil(event.target.value)}
              />
            </label>
          </div>
          <button
            className="pdv-dialog__ghost"
            disabled={busy !== null}
            type="submit"
          >
            {busy === "vault" ? "Importando…" : "Importar A1"}
          </button>
        </form>
      </div>

      <section className="pdv-settings__sync">
        <div>
          <span className="pdv-settings__label">Sincronização manual</span>
          <p className="pdv-dialog__hint">
            Atualize o catálogo antes de abrir o caixa e envie vendas pendentes
            ao encerrar.
          </p>
        </div>
        <div className="pdv-dialog__actions">
          <button
            type="button"
            className="pdv-dialog__ghost"
            disabled={busy !== null || health !== "online"}
            onClick={() => sync("pull")}
          >
            {busy === "pull" ? "Baixando…" : "Pull snapshot"}
          </button>
          <button
            type="button"
            className="pdv-dialog__primary"
            disabled={busy !== null || health !== "online"}
            onClick={() => sync("push")}
          >
            {busy === "push" ? "Enviando…" : "Push outbox"}
          </button>
        </div>
      </section>
    </div>
  );
}
