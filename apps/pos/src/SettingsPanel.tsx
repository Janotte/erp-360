import { useEffect, useState, type FormEvent } from "react";

import { formatSeries } from "./pdv/format";

const localBaseUrl = "http://127.0.0.1:47831";
const defaultCloudUrl = "http://127.0.0.1:3000";

function displayCloudUrl(value: string) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    const local = host === "localhost" || host === "127.0.0.1";
    if (local && (url.port === "5173" || url.port === "1420")) {
      url.port = "3000";
      return url.origin;
    }
  } catch {
    return value || defaultCloudUrl;
  }
  return value || defaultCloudUrl;
}

type SavedConfig = {
  cloudBaseUrl: string;
  deviceCode: string | null;
  operatorEmail: string | null;
  series: number;
};

type OutboxStatus = {
  pending: number;
  errors: number;
};

type VaultStatus =
  | { configured: false }
  | { configured: true; taxId: string; validUntil: string };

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

function readFileAsBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("Não foi possível ler o arquivo."));
        return;
      }
      resolve(reader.result);
    };
    reader.onerror = () => reject(new Error("Não foi possível ler o arquivo."));
    reader.readAsDataURL(file);
  });
}

function formatCnpj(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 14);
  if (digits.length !== 14) return value;
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("pt-BR");
}

export function SettingsPanel({ embedded = false }: SettingsPanelProps) {
  const [health, setHealth] = useState<"checking" | "online" | "offline">(
    "checking",
  );
  const [cloudBaseUrl, setCloudBaseUrl] = useState(defaultCloudUrl);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [deviceCode, setDeviceCode] = useState("");
  const [connected, setConnected] = useState<SavedConfig | null>(null);
  const [certificateFile, setCertificateFile] = useState<File | null>(null);
  const [certificateKey, setCertificateKey] = useState(0);
  const [certificatePassword, setCertificatePassword] = useState("");
  const [vault, setVault] = useState<VaultStatus>({ configured: false });
  const [outbox, setOutbox] = useState<OutboxStatus>({ pending: 0, errors: 0 });
  const [message, setMessage] = useState("Aguardando o runtime local.");
  const [busy, setBusy] = useState<string | null>(null);

  async function refreshStatus() {
    try {
      await localRequest<{ ok: boolean }>("/health");
      setHealth("online");
      const status = await localRequest<OutboxStatus>("/sync/status");
      setOutbox(status);
      const certificate = await localRequest<VaultStatus>("/vault/status");
      setVault(certificate);
    } catch {
      setHealth("offline");
    }
  }

  useEffect(() => {
    void refreshStatus();
    void localRequest<SavedConfig>("/config")
      .then((saved) => {
        setCloudBaseUrl(displayCloudUrl(saved.cloudBaseUrl));
        setEmail(saved.operatorEmail ?? "");
        setDeviceCode(saved.deviceCode ?? "");
        setConnected(saved.deviceCode ? saved : null);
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

  function connect(event: FormEvent) {
    event.preventDefault();
    void runAction("connect", async () => {
      const saved = await localRequest<SavedConfig & { series: number }>(
        "/config/connect",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            cloudBaseUrl,
            email,
            password,
            deviceCode,
          }),
        },
      );
      setPassword("");
      setEmail(saved.operatorEmail ?? email);
      setDeviceCode(saved.deviceCode ?? deviceCode);
      setConnected(saved);
      return `Caixa ${saved.deviceCode} conectado. Série ${saved.series}.`;
    });
  }

  function importCertificate(event: FormEvent) {
    event.preventDefault();
    void runAction("vault", async () => {
      if (!certificateFile) {
        throw new Error("Selecione o arquivo .pfx ou .p12.");
      }
      const pfxBase64 = await readFileAsBase64(certificateFile);
      const imported = await localRequest<{ taxId: string; validUntil: string }>(
        "/vault/import-pfx",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            pfxBase64,
            password: certificatePassword,
          }),
        },
      );
      setCertificatePassword("");
      setCertificateFile(null);
      setCertificateKey((current) => current + 1);
      return `Certificado importado. CNPJ ${formatCnpj(imported.taxId)}, válido até ${formatDate(imported.validUntil)}.`;
    });
  }

  function sync(direction: "pull" | "push") {
    void runAction(direction, async () => {
      const result = await localRequest<{
        catalogItems?: number;
        stockBalances?: number;
        synced?: number;
        errors?: number;
        reasons?: string[];
      }>(`/sync/${direction}`, { method: "POST" });
      if (direction === "pull") {
        return `Snapshot atualizado: ${result.catalogItems ?? 0} itens, ${result.stockBalances ?? 0} saldos.`;
      }
      const reasons = Array.isArray(result.reasons)
        ? result.reasons.filter((reason) => typeof reason === "string")
        : [];
      const detail = reasons.length > 0 ? ` ${reasons.join(" ")}` : "";
      return `Outbox enviado: ${result.synced ?? 0} sincronizados, ${result.errors ?? 0} erros.${detail}`;
    });
  }

  const rootClass = embedded ? "pdv-settings" : "pdv-settings pdv-settings--page";
  const certificateLabel = vault.configured
    ? `CNPJ ${formatCnpj(vault.taxId)} · válido até ${formatDate(vault.validUntil)}`
    : "Nenhum certificado neste caixa.";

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
        <form className="pdv-settings__panel" onSubmit={connect}>
          <h3>Acesso</h3>
          <p className="pdv-dialog__hint">
            O mesmo usuário do ERP e o código do caixa criado em Configurações
            → NFC-e. A série é a desse caixa. A URL é a da API,
            http://127.0.0.1:3000, não a da tela.
          </p>
          {connected?.deviceCode ? (
            <p className="pdv-dialog__hint">
              Conectado: caixa {connected.deviceCode}
              {connected.operatorEmail ? ` · ${connected.operatorEmail}` : ""}
              {connected.series
                ? ` · série ${formatSeries(connected.series)}`
                : ""}
            </p>
          ) : null}
          <label className="pdv-dialog__field">
            URL da nuvem
            <input
              type="url"
              required
              value={cloudBaseUrl}
              onChange={(event) => setCloudBaseUrl(event.target.value)}
              placeholder="http://127.0.0.1:3000"
            />
          </label>
          <label className="pdv-dialog__field">
            E-mail
            <input
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label className="pdv-dialog__field">
            Senha
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <div className="pdv-settings__pair">
            <label className="pdv-dialog__field">
              Código do caixa
              <input
                required
                maxLength={15}
                value={deviceCode}
                onChange={(event) => setDeviceCode(event.target.value)}
                placeholder="PDV-1"
              />
            </label>
            <label className="pdv-dialog__field">
              Série
              <input
                readOnly
                value={
                  connected?.series ? formatSeries(connected.series) : ""
                }
                placeholder="001"
                aria-label="Série do caixa"
              />
            </label>
          </div>
          <button
            className="pdv-dialog__primary"
            disabled={busy !== null}
            type="submit"
          >
            {busy === "connect" ? "Entrando…" : "Entrar"}
          </button>
        </form>

        <form className="pdv-settings__panel" onSubmit={importCertificate}>
          <h3>Certificado A1</h3>
          <p className="pdv-dialog__hint">
            Arquivo .pfx ou .p12 e a senha do certificado. O CNPJ e a validade
            vêm do arquivo e precisam ser os do emitente.
          </p>
          <p className="pdv-dialog__hint">{certificateLabel}</p>
          <label className="pdv-dialog__field">
            Arquivo
            <input
              key={certificateKey}
              type="file"
              required
              accept=".pfx,.p12,application/x-pkcs12"
              onChange={(event) =>
                setCertificateFile(event.target.files?.[0] ?? null)
              }
            />
          </label>
          <label className="pdv-dialog__field">
            Senha do certificado
            <input
              type="password"
              required
              autoComplete="off"
              value={certificatePassword}
              onChange={(event) => setCertificatePassword(event.target.value)}
            />
          </label>
          <button
            className="pdv-dialog__ghost"
            disabled={busy !== null}
            type="submit"
          >
            {busy === "vault" ? "Importando…" : "Importar certificado"}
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
