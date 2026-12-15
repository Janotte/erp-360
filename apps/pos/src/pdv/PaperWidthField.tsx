import { useState } from "react";

import { paperWidthMm, setPaperWidthMm } from "./nonFiscalReceipt";

export function PaperWidthField() {
  const [width, setWidth] = useState<58 | 80>(() => paperWidthMm());

  return (
    <label className="pdv-dialog__field">
      Bobina
      <select
        value={String(width)}
        onChange={(event) => {
          const next = event.target.value === "58" ? 58 : 80;
          setPaperWidthMm(next);
          setWidth(next);
        }}
      >
        <option value="80">80 mm</option>
        <option value="58">58 mm</option>
      </select>
    </label>
  );
}
