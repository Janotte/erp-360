import type { CartLine } from "./cart";
import { cartTotals } from "./cart";
import type { SignAndQueueSaleBody } from "./localApi";
import type { PdvCloseMethod } from "./usePdvKeys";

export const HOMOLOG_ISSUER = {
  name: "EMPRESA HOMOLOGACAO",
  ie: "ISENTO",
  address: {
    street: "Rua Teste",
    number: "100",
    neighborhood: "Centro",
    cityCode: "4106902",
    cityName: "Curitiba",
    state: "PR",
    postalCode: "80000000",
  },
} as const;

export const HOMOLOG_CUF = "41";

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

export function meansCodeForCloseMethod(method: PdvCloseMethod): string {
  switch (method) {
    case "pix":
      return "20";
    case "card":
      return "03";
    case "cash":
    case "default":
    default:
      return "01";
  }
}

export function todayOccurredOn(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function newLocalSaleId(): string {
  return typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `sale-${Date.now()}`;
}

export function buildSignAndQueueBody(input: {
  lines: CartLine[];
  method: PdvCloseMethod;
  cnpj: string;
  discountAmount?: number;
  localSaleId?: string;
  occurredOn?: string;
}): SignAndQueueSaleBody {
  const { totalCents } = cartTotals(input.lines);
  const discountAmount = Math.min(
    Math.max(0, input.discountAmount ?? 0),
    totalCents,
  );
  const paymentAmount = totalCents - discountAmount;
  const cnpj = digitsOnly(input.cnpj);
  const meansCode = meansCodeForCloseMethod(input.method);

  return {
    localSaleId: input.localSaleId ?? newLocalSaleId(),
    occurredOn: input.occurredOn ?? todayOccurredOn(),
    environment: "homologation",
    issuer: {
      cnpj,
      ie: HOMOLOG_ISSUER.ie,
      name: HOMOLOG_ISSUER.name,
      address: { ...HOMOLOG_ISSUER.address },
    },
    items: input.lines.map((line, index) => {
      const totalAmount = Math.round(line.unitPrice * line.quantity);
      return {
        lineNumber: index + 1,
        itemId: line.itemId,
        code: line.code,
        description: line.name,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        totalAmount,
      };
    }),
    payments: [{ meansCode, amount: paymentAmount }],
    discountAmount,
    cUf: HOMOLOG_CUF,
  };
}
