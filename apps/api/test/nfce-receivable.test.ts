import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { addCalendarDays } from '../src/modules/nfce/receivable.ts';

describe('vencimento da NFC-e', () => {
  it('soma os dias no calendário UTC', () => {
    assert.equal(addCalendarDays('2026-12-11', 0), '2026-12-11');
    assert.equal(addCalendarDays('2026-12-11', 30), '2027-01-10');
    assert.equal(addCalendarDays('2026-12-31', 1), '2027-01-01');
    assert.equal(addCalendarDays('2024-02-28', 1), '2024-02-29');
    assert.equal(addCalendarDays('2026-02-28', 1), '2026-03-01');
  });
});
