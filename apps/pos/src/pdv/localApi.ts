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

export async function catalogSearch(q: string): Promise<CatalogSearchItem[]> {
  const params = new URLSearchParams({ q });
  return localRequest<CatalogSearchItem[]>(
    `/catalog/search?${params.toString()}`,
  );
}

export async function cashSupply(
  amountCents: number,
): Promise<CashMovementResponse> {
  return localRequest<CashMovementResponse>("/cash/supply", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ amountCents }),
  });
}

export async function cashWithdraw(
  amountCents: number,
): Promise<CashMovementResponse> {
  return localRequest<CashMovementResponse>("/cash/withdraw", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ amountCents }),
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
