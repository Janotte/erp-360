export function padDigits(value: string | number, size: number) {
  return String(value).replace(/\D/g, '').padStart(size, '0').slice(-size);
}

export function nfceAccessKeyCheckDigit(base43: string) {
  let weight = 2;
  let sum = 0;
  for (let index = base43.length - 1; index >= 0; index -= 1) {
    sum += Number(base43[index]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const mod = sum % 11;
  const digit = mod === 0 || mod === 1 ? 0 : 11 - mod;
  return String(digit);
}

export function buildNfceAccessKey(input: {
  cUf: string;
  yearMonth: string;
  cnpj: string;
  series: string | number;
  number: number;
  tpEmis: string;
  cNf: string;
}) {
  const base = [
    padDigits(input.cUf, 2),
    padDigits(input.yearMonth, 4),
    padDigits(input.cnpj, 14),
    '65',
    padDigits(input.series, 3),
    padDigits(input.number, 9),
    padDigits(input.tpEmis, 1),
    padDigits(input.cNf, 8),
  ].join('');
  if (base.length !== 43) throw new Error('A base da chave NFC-e é inválida.');
  return `${base}${nfceAccessKeyCheckDigit(base)}`;
}
