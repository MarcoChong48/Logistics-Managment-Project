// The flags of a product's stock (MASTER 4.4): a shortfall names its units; low stock is the Admin's rule.

import { Flag } from "../../shared/components/ui";
import type { StockRow } from "../api/types";

export const isLow = (p: StockRow) => p.listingStatus === "ACTIVE" && p.availableStock < p.lowStockThreshold;

export function StockFlags({ product }: { product: StockRow }) {
  if (product.shortfall > 0) return <Flag family="problem">Shortfall {product.shortfall}</Flag>;
  return isLow(product) ? <Flag family="waiting">Low stock</Flag> : null;
}
