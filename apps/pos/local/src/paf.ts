import type { FastifyInstance } from 'fastify';

export const pafInfo = {
  developer: {
    cnpj: '00.000.000/0001-00',
    legalName: 'ERP 360 Tecnologia Ltda',
    address: 'Rua Exemplo, 100 — Centro — Cidade/UF — CEP 00000-000',
    phone: '(00) 0000-0000',
    contact: 'suporte@erp360.local',
  },
  paf: {
    commercialName: 'ERP 360 Frente de Caixa NFC-e',
    version: '0.1.0',
  },
  architecture: {
    managementStorageType:
      'Dados do sistema de gestão integralmente armazenados fora do estabelecimento em equipamento diverso do especificado.',
    pafStorageType: 'PAF-NFC-e interno',
    pafExecution:
      'Programa integralmente executado no estabelecimento em equipamento diverso do especificado.',
  },
} as const;

export type PafInfo = typeof pafInfo;

export function registerPafRoute(server: FastifyInstance): void {
  server.get('/paf/info', async (_request, reply) => {
    return reply.send(pafInfo);
  });
}
