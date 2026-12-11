import { formatMoney } from "./format";

export type ProductPanelView = {
  code: string;
  barcode?: string | null;
  name: string;
  unitPrice: number;
};

type PdvProductPanelProps = {
  product: ProductPanelView | null;
};

const PALETTE = [
  "#87452c",
  "#1678b5",
  "#1554b5",
  "#0f766e",
  "#7c3aed",
  "#b45309",
  "#be123c",
];

function pickColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return PALETTE[hash % PALETTE.length]!;
}

function shortLabel(name: string): string {
  const word = name.trim().split(/\s+/)[0] ?? "ITEM";
  return word.slice(0, 12).toUpperCase();
}

export function PdvProductPanel({ product }: PdvProductPanelProps) {
  if (!product) {
    return (
      <aside className="pdv-product">
        <div className="pdv-photo">
          <svg viewBox="0 0 320 220" role="img" aria-label="Sem produto">
            <rect
              x="35"
              y="40"
              width="250"
              height="140"
              rx="12"
              fill="#94a3b8"
            />
            <text
              x="160"
              y="120"
              textAnchor="middle"
              fill="white"
              fontSize="18"
              fontWeight="bold"
            >
              SEM ITEM
            </text>
          </svg>
        </div>
        <div className="pdv-details">
          <small>Selecione um item ou consulte o preço (F5)</small>
          <h2>—</h2>
          <span className="pdv-price">—</span>
        </div>
      </aside>
    );
  }

  const color = pickColor(product.code || product.name);
  const label = shortLabel(product.name);
  const meta =
    product.barcode != null && product.barcode.length > 0
      ? `Código: ${product.code} • EAN: ${product.barcode}`
      : `Código: ${product.code}`;

  return (
    <aside className="pdv-product">
      <div className="pdv-photo">
        <svg
          viewBox="0 0 320 220"
          role="img"
          aria-label={`Ilustração de ${product.name}`}
        >
          <rect
            x="35"
            y="40"
            width="250"
            height="140"
            rx="12"
            fill={color}
          />
          <path
            d="M48 55H272M48 165H272"
            stroke="white"
            opacity=".35"
            strokeWidth="3"
          />
          <text
            x="160"
            y="112"
            textAnchor="middle"
            fill="white"
            fontSize="30"
            fontWeight="bold"
          >
            {label}
          </text>
          <text
            x="160"
            y="138"
            textAnchor="middle"
            fill="white"
            fontSize="12"
          >
            PRODUTO
          </text>
        </svg>
      </div>
      <div className="pdv-details">
        <small>{meta}</small>
        <h2>{product.name}</h2>
        <span className="pdv-price">{formatMoney(product.unitPrice)}</span> / un
      </div>
    </aside>
  );
}
