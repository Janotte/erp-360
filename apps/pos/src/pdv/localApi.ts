import type { NonFiscalReceipt, ReceiptIssuer } from "./nonFiscalReceipt";

const localBaseUrl = "http://127.0.0.1:47831";

export type CatalogSearchItem = {
  itemId: string;
  code: string;
  sku: string | null;
  barcode: string | null;
  name: string;
  unitPrice: number;
  tracksStock: boolean;
  stockQuantity: string | null;
};

export type SyncStatus = {
  pending: number;
  errors: number;
};

export type HealthStatus = {
  ok: boolean;
  cloud: "unknown" | string;
};

export type DeviceConfig = {
  cloudBaseUrl: string;
  deviceId: string;
  deviceCode: string | null;
  operatorEmail: string | null;
  emitterTaxId: string | null;
  accessToken: string;
  series: number;
  updatedAt: string;
};

export type CashMovementType = "supply" | "withdraw";

export type CashMovementResponse = {
  localMovementId: string;
  type: CashMovementType;
  amount: number;
  amountCents: number;
  occurredAt: string;
  receipt: NonFiscalReceipt;
};

export type CashMeansTotal = {
  meansCode: string;
  amount: number;
};

export type CashSessionSummary = {
  cashSales: number;
  supplies: number;
  withdraws: number;
  expected: number;
  byMeans: CashMeansTotal[];
};

export type CashSessionView = {
  localSessionId: string;
  number: number;
  status: "open" | "closed";
  operatorName: string;
  openingAmount: number;
  openedAt: string;
  closedAt: string | null;
  countedAmount: number | null;
  differenceAmount: number | null;
  reconciledAt: string | null;
  deviceCode: string | null;
  summary: CashSessionSummary;
};

export type NonFiscalDocumentRow = {
  localDocumentId: string;
  number: number;
  kind: "opening" | "supply" | "withdraw" | "reconciliation" | "closing";
  issuedAt: string;
  receipt: NonFiscalReceipt;
};

export type CashMovementRow = {
  localMovementId: string;
  type: CashMovementType;
  amount: number;
  occurredAt: string;
  synced: boolean;
};

export type PafInfo = {
  developer: {
    cnpj: string;
    legalName: string;
    address: string;
    phone: string;
    contact: string;
  };
  paf: {
    commercialName: string;
    version: string;
  };
  architecture: {
    managementStorageType: string;
    pafStorageType: string;
    pafExecution: string;
  };
};

export class LocalApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "LocalApiError";
    this.status = status;
    this.code = code;
  }
}

async function localRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${localBaseUrl}${path}`, init);
  const text = await response.text();
  const body = text
    ? (JSON.parse(text) as T & {
        message?: string;
        error?: string;
        code?: string;
      })
    : null;
  if (!response.ok) {
    const errorCode = body?.error;
    let message = body?.message;
    if (!message && errorCode === "insufficient_stock") {
      const itemCode =
        typeof body?.code === "string" && body.code.trim()
          ? body.code.trim()
          : null;
      message = itemCode
        ? `Estoque insuficiente para o item ${itemCode}.`
        : "Estoque insuficiente.";
    }
    throw new LocalApiError(
      response.status,
      message ?? errorCode ?? `Falha local (${response.status})`,
      typeof errorCode === "string" ? errorCode : undefined,
    );
  }
  return body as T;
}

export function getLocalBaseUrl(): string {
  return localBaseUrl;
}

export async function health(): Promise<HealthStatus> {
  return localRequest<HealthStatus>("/health");
}

export async function getConfig(): Promise<DeviceConfig> {
  return localRequest<DeviceConfig>("/config");
}

export async function syncStatus(): Promise<SyncStatus> {
  return localRequest<SyncStatus>("/sync/status");
}

export type SyncPushResult = {
  sent: number;
  synced: number;
  errors: number;
  reasons: string[];
};

export async function syncPush(): Promise<SyncPushResult> {
  return localRequest<SyncPushResult>("/sync/push", {
    method: "POST",
  });
}

export async function catalogSearch(q: string): Promise<CatalogSearchItem[]> {
  const params = new URLSearchParams({ q });
  return localRequest<CatalogSearchItem[]>(
    `/catalog/search?${params.toString()}`,
  );
}

export async function cashSupply(
  amountCents: number,
  reason: string,
): Promise<CashMovementResponse> {
  return localRequest<CashMovementResponse>("/cash/supply", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ amountCents, reason }),
  });
}

export async function cashWithdraw(
  amountCents: number,
  reason: string,
): Promise<CashMovementResponse> {
  return localRequest<CashMovementResponse>("/cash/withdraw", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ amountCents, reason }),
  });
}

export async function openCashSession(input: {
  openingAmountCents: number;
  operatorName?: string;
  issuer: ReceiptIssuer;
}): Promise<{
  localSessionId: string;
  number: number;
  receipt: NonFiscalReceipt;
}> {
  return localRequest("/cash/sessions/open", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function fetchCashSession(): Promise<{
  session: CashSessionView | null;
}> {
  return localRequest("/cash/session");
}

export async function reconcileCashSession(countedAmountCents: number): Promise<{
  countedAmount: number;
  differenceAmount: number;
  summary: CashSessionSummary;
  receipt: NonFiscalReceipt;
}> {
  return localRequest("/cash/sessions/reconcile", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ countedAmountCents }),
  });
}

export async function closeCashSession(): Promise<{
  status: string;
  closedAt: string | null;
  summary: CashSessionSummary;
  receipt: NonFiscalReceipt;
}> {
  return localRequest("/cash/sessions/close", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
}

export async function fetchCashDocuments(): Promise<NonFiscalDocumentRow[]> {
  return localRequest("/cash/documents");
}

export async function reprintCashDocument(
  localDocumentId: string,
): Promise<{ receipt: NonFiscalReceipt; copyNumber: number }> {
  return localRequest(`/cash/documents/${localDocumentId}/reprint`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
}

export async function cashMovements(
  from: string,
  to: string,
): Promise<CashMovementRow[]> {
  const params = new URLSearchParams({ from, to });
  return localRequest<CashMovementRow[]>(
    `/cash/movements?${params.toString()}`,
  );
}

export async function pafInfo(): Promise<PafInfo> {
  return localRequest<PafInfo>("/paf/info");
}

export type VaultStatus =
  | { configured: false }
  | { configured: true; taxId: string; validUntil: string };

export async function vaultStatus(): Promise<VaultStatus> {
  return localRequest<VaultStatus>("/vault/status");
}

export type SignAndQueueSaleItem = {
  lineNumber: number;
  itemId: string;
  code: string;
  description: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  ncm?: string;
  cfop?: string;
  unit?: string;
};

export type SignAndQueueSalePayment = {
  paymentMethodId?: string;
  meansCode: string;
  amount: number;
  generateReceivable?: boolean;
  dueDays?: number;
};

export type SignAndQueueSaleBody = {
  localSaleId: string;
  occurredOn: string;
  environment: "homologation" | "production";
  issuer: {
    cnpj: string;
    ie: string;
    name: string;
    fantasyName?: string;
    address: {
      street: string;
      number: string;
      neighborhood: string;
      cityCode: string;
      cityName: string;
      state: string;
      postalCode: string;
    };
  };
  consumerCpf?: string | null;
  items: SignAndQueueSaleItem[];
  payments: SignAndQueueSalePayment[];
  discountAmount: number;
  csosn?: string;
  cUf: string;
  cNf?: string;
};

export type SignAndQueueSaleResult = {
  localSaleId: string;
  series: number;
  number: number;
  status: "signed_local";
  accessKey: string;
  danfeHtml: string;
};

export type SaleDanfeResult = {
  localSaleId: string;
  accessKey: string | null;
  danfeHtml: string;
};

export async function signAndQueueSale(
  body: SignAndQueueSaleBody,
): Promise<SignAndQueueSaleResult> {
  return localRequest<SignAndQueueSaleResult>("/sales/sign-and-queue", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function fetchSaleDanfe(
  localSaleId: string,
): Promise<SaleDanfeResult> {
  return localRequest<SaleDanfeResult>(
    `/sales/${encodeURIComponent(localSaleId)}/danfe`,
  );
}
