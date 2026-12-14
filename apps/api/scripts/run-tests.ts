import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { config as loadDotenv } from 'dotenv';

import { prepareTestDatabase } from '../test/prepare-database.ts';

const apiRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

loadDotenv({ path: join(apiRoot, '.env') });
process.env.NODE_ENV = 'test';
process.env.DATABASE_NAME = 'erp360_test';

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET com pelo menos 32 caracteres é necessário para os testes.');
}

if (!process.env.CERTIFICATE_SECRET || process.env.CERTIFICATE_SECRET.length < 32) {
  throw new Error(
    'CERTIFICATE_SECRET com pelo menos 32 caracteres é necessário para os testes.',
  );
}

await prepareTestDatabase();

const child = spawn(
  process.execPath,
  [
    '--import',
    'tsx',
    '--test',
    'test/category-visibility.integration.test.ts',
    'test/cash-flow.test.ts',
    'test/card-statement.test.ts',
    'test/certificate.test.ts',
    'test/certificate-delete.test.ts',
    'test/inbound-cost.test.ts',
    'test/stock-adjustment.test.ts',
    'test/stock.integration.test.ts',
    'test/nfe-billing.test.ts',
    'test/nfce-receivable.test.ts',
    'test/nfce-foundation.integration.test.ts',
    'test/nfce-devices-ranges.integration.test.ts',
    'test/nfce-sale.test.ts',
    'test/nfce-access-key.test.ts',
    'test/nfce-xml.test.ts',
    'test/nfce-xml-sign.test.ts',
    'test/nfce-danfe.test.ts',
    'test/nfse-settings.test.ts',
    'test/nfse-settings.integration.test.ts',
    'test/inbound-post.integration.test.ts',
    'test/inbound-pricing.integration.test.ts',
    'test/inbound-list-form.test.ts',
    'test/inbound-repair-setup.integration.test.ts',
    'test/item-margin.test.ts',
    'test/item-service-code.test.ts',
    'test/register-supplier.integration.test.ts',
    'test/cnpj-overlay.test.ts',
    'test/certificate-connection.test.ts',
    'test/dfe-dist.test.ts',
    'test/dfe-store.test.ts',
    'test/dfe-sync.test.ts',
    'test/dfe-note.test.ts',
    'test/dfe-promote.test.ts',
    'test/dfe-event.test.ts',
    'test/dfe-danfe.test.ts',
    'test/dfe-manifest.test.ts',
    'test/dfe-discover.test.ts',
    'test/dashboard-period.test.ts',
    'test/payment-method-rules.test.ts',
    'test/document-payment.test.ts',
    'test/fiscal-payment.test.ts',
    'test/settlement-math.test.ts',
    'test/title-list-status.test.ts',
    'test/statement-order.test.ts',
    'test/contract-rules.test.ts',
    'test/contract.integration.test.ts',
    'test/service-order-rules.test.ts',
    'test/service-order.integration.test.ts',
    'test/service-order-billing.integration.test.ts',
    'test/nfse-request.integration.test.ts',
    'test/nfse-dps.test.ts',
    'test/nfse-event.test.ts',
    'test/nfse-danfse.test.ts',
    'test/nfse-danfse.integration.test.ts',
    'test/nfse-send.integration.test.ts',
    'test/nfse-cancel.integration.test.ts',
    'test/nfse-list.integration.test.ts',
    '../ui/src/components/ServiceOrders/serviceOrderDocument.test.ts',
    '../ui/src/components/ServiceOrders/serviceOrderDecimal.test.ts',
    '../ui/src/components/ServiceOrders/paymentFit.test.ts',
    'test/settlement.integration.test.ts',
  ],
  {
    cwd: apiRoot,
    env: process.env,
    stdio: 'inherit',
  },
);

const exitCode = await new Promise<number>((resolve, reject) => {
  child.on('error', reject);
  child.on('exit', (code) => resolve(code ?? 1));
});

process.exit(exitCode);
