export type NfceSaleItemDraft = {
  lineNumber: number;
  itemId: string;
  code: string;
  description: string;
  quantity: number;
  unitPrice: number; // centavos
  totalAmount: number; // centavos
  ncm?: string;
  cfop?: string;
  unit?: string;
};

export type NfceSalePaymentDraft = {
  paymentMethodId?: string;
  meansCode: string; // tPag 2 dígitos
  amount: number; // centavos
  /** Quando verdadeiro, a sincronização gera um título a receber. */
  generateReceivable?: boolean;
  /** Dias somados à data da venda para o vencimento. */
  dueDays?: number;
};

export type NfceSaleDraft = {
  localSaleId: string;
  series: string;
  number: number;
  occurredOn: string; // YYYY-MM-DD
  environment: 'homologation' | 'production';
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
  items: NfceSaleItemDraft[];
  payments: NfceSalePaymentDraft[];
  discountAmount: number;
  /** Sessão de caixa aberta no PDV, quando houver. */
  localSessionId?: string;
  /** CSOSN padrão Simples (v1). */
  csosn?: string;
  cUf: string; // 2 dígitos IBGE UF
  cNf?: string; // 8 dígitos; se omitido, gerar
};

export function finalizeNfceSaleTotals(input: {
  items: Array<{ quantity: number; unitPrice: number; totalAmount: number }>;
  discountAmount: number;
}) {
  const itemsTotal = input.items.reduce((sum, item) => sum + item.totalAmount, 0);
  if (input.discountAmount < 0) throw new Error('O desconto não pode ser negativo.');
  if (input.discountAmount > itemsTotal) {
    throw new Error('O desconto não pode ser maior que o total dos itens.');
  }
  return {
    itemsTotal,
    discountAmount: input.discountAmount,
    totalAmount: itemsTotal - input.discountAmount,
  };
}
