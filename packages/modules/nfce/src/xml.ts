import { finalizeNfceSaleTotals, type NfceSaleDraft } from './sale.ts';

const nfeNamespace = 'http://www.portalfiscal.inf.br/nfe';
const homologationText = 'EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';
const qrCodeUrl = 'https://www.fazenda.pr.gov.br/nfce/qrcode?p=';
const consultationUrl = 'https://www.fazenda.pr.gov.br/nfce/consulta';

export function escapeXml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function formatNfceMoney(cents: number) {
  return (cents / 100).toFixed(2);
}

function digits(value: string) {
  return value.replace(/\D/g, '');
}

function itemXml(draft: NfceSaleDraft, item: NfceSaleDraft['items'][number]) {
  const unit = escapeXml(item.unit ?? 'UN');
  const csosn = escapeXml(draft.csosn ?? '102');
  return [
    `<det nItem="${item.lineNumber}">`,
    '<prod>',
    `<cProd>${escapeXml(item.code)}</cProd>`,
    '<cEAN>SEM GTIN</cEAN>',
    `<xProd>${escapeXml(item.description)}</xProd>`,
    `<NCM>${escapeXml(item.ncm ?? '00000000')}</NCM>`,
    `<CFOP>${escapeXml(item.cfop ?? '5102')}</CFOP>`,
    `<uCom>${unit}</uCom>`,
    `<qCom>${item.quantity.toFixed(4)}</qCom>`,
    `<vUnCom>${(item.unitPrice / 100).toFixed(4)}</vUnCom>`,
    `<vProd>${formatNfceMoney(item.totalAmount)}</vProd>`,
    '<cEANTrib>SEM GTIN</cEANTrib>',
    `<uTrib>${unit}</uTrib>`,
    `<qTrib>${item.quantity.toFixed(4)}</qTrib>`,
    `<vUnTrib>${(item.unitPrice / 100).toFixed(4)}</vUnTrib>`,
    '<indTot>1</indTot>',
    '</prod>',
    '<imposto><ICMS>',
    `<ICMSSN102><orig>0</orig><CSOSN>${csosn}</CSOSN></ICMSSN102>`,
    '</ICMS></imposto>',
    '</det>',
  ].join('');
}

function totalXml(draft: NfceSaleDraft) {
  const totals = finalizeNfceSaleTotals(draft);
  return [
    '<total><ICMSTot>',
    '<vBC>0.00</vBC><vICMS>0.00</vICMS><vICMSDeson>0.00</vICMSDeson>',
    '<vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST>',
    '<vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet>',
    `<vProd>${formatNfceMoney(totals.itemsTotal)}</vProd>`,
    '<vFrete>0.00</vFrete><vSeg>0.00</vSeg>',
    `<vDesc>${formatNfceMoney(totals.discountAmount)}</vDesc>`,
    '<vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol>',
    '<vPIS>0.00</vPIS><vCOFINS>0.00</vCOFINS><vOutro>0.00</vOutro>',
    `<vNF>${formatNfceMoney(totals.totalAmount)}</vNF>`,
    '</ICMSTot></total>',
  ].join('');
}

function issuerXml(draft: NfceSaleDraft) {
  const { issuer } = draft;
  const { address } = issuer;
  return [
    '<emit>',
    `<CNPJ>${digits(issuer.cnpj)}</CNPJ>`,
    `<xNome>${escapeXml(issuer.name)}</xNome>`,
    ...(issuer.fantasyName ? [`<xFant>${escapeXml(issuer.fantasyName)}</xFant>`] : []),
    '<enderEmit>',
    `<xLgr>${escapeXml(address.street)}</xLgr>`,
    `<nro>${escapeXml(address.number)}</nro>`,
    `<xBairro>${escapeXml(address.neighborhood)}</xBairro>`,
    `<cMun>${digits(address.cityCode)}</cMun>`,
    `<xMun>${escapeXml(address.cityName)}</xMun>`,
    `<UF>${escapeXml(address.state)}</UF>`,
    `<CEP>${digits(address.postalCode)}</CEP>`,
    '<cPais>1058</cPais><xPais>BRASIL</xPais>',
    '</enderEmit>',
    `<IE>${digits(issuer.ie)}</IE>`,
    '<CRT>1</CRT>',
    '</emit>',
  ].join('');
}

function paymentXml(draft: NfceSaleDraft) {
  return [
    '<pag>',
    ...draft.payments.map(
      (payment) =>
        `<detPag><tPag>${escapeXml(payment.meansCode)}</tPag><vPag>${formatNfceMoney(payment.amount)}</vPag></detPag>`,
    ),
    '</pag>',
  ].join('');
}

export function buildUnsignedNfceXml(input: {
  draft: NfceSaleDraft;
  accessKey: string;
}) {
  const { draft, accessKey } = input;
  if (!/^\d{44}$/.test(accessKey)) {
    throw new Error('A chave de acesso da NFC-e deve conter 44 dígitos.');
  }
  const tpAmb = draft.environment === 'production' ? '1' : '2';
  const destination = draft.consumerCpf
    ? `<dest><CPF>${digits(draft.consumerCpf)}</CPF></dest>`
    : '';
  const additionalInfo =
    draft.environment === 'homologation'
      ? `<infAdic><infCpl>${homologationText}</infCpl></infAdic>`
      : '';
  const infNFe = [
    `<infNFe xmlns="${nfeNamespace}" Id="NFe${accessKey}" versao="4.00">`,
    '<ide>',
    `<cUF>${digits(draft.cUf)}</cUF>`,
    `<cNF>${accessKey.slice(35, 43)}</cNF>`,
    '<natOp>VENDA</natOp>',
    '<mod>65</mod>',
    `<serie>${digits(draft.series)}</serie>`,
    `<nNF>${draft.number}</nNF>`,
    `<dhEmi>${draft.occurredOn}T00:00:00-03:00</dhEmi>`,
    '<tpNF>1</tpNF><idDest>1</idDest>',
    `<cMunFG>${digits(draft.issuer.address.cityCode)}</cMunFG>`,
    '<tpImp>4</tpImp><tpEmis>1</tpEmis>',
    `<cDV>${accessKey.slice(43)}</cDV>`,
    `<tpAmb>${tpAmb}</tpAmb>`,
    '<finNFe>1</finNFe><indFinal>1</indFinal><indPres>1</indPres>',
    '<procEmi>0</procEmi><verProc>ERP360</verProc>',
    '</ide>',
    issuerXml(draft),
    destination,
    ...draft.items.map((item) => itemXml(draft, item)),
    totalXml(draft),
    '<transp><modFrete>9</modFrete></transp>',
    paymentXml(draft),
    additionalInfo,
    '</infNFe>',
  ].join('');
  const supplemental = [
    '<infNFeSupl>',
    `<qrCode><![CDATA[${qrCodeUrl}${accessKey}]]></qrCode>`,
    `<urlChave>${consultationUrl}</urlChave>`,
    '</infNFeSupl>',
  ].join('');
  return `<NFe xmlns="${nfeNamespace}">${infNFe}${supplemental}</NFe>`;
}
