import type { Product } from "./types";

export const BRAND_NAME = "L´GaVeta";
export const BACKUP_APPLICATION = "lagabta" as const;
export const BACKUP_SCHEMA_VERSION = 1 as const;

/** PIN por defecto en primer arranque. El usuario debe cambiarlo. */
export const DEFAULT_PIN = "2468";

/** Nombre de la carpeta de datos en Electron (NO cambiar: compatibilidad). */
export const ELECTRON_USER_DATA_FOLDER = "La GaBta";

/** Nombre de la base SQLite en Electron. */
export const ELECTRON_DB_FILENAME = "lagabta.db";

/** Nombre de la base en Capacitor SQLite. */
export const CAPACITOR_DB_NAME = "lagabta";

/** Nombre de la base en IndexedDB. */
export const INDEXEDDB_DATABASE_NAME = "lagabta-local";

export type SeedProduct = Pick<
  Product,
  "sku" | "name" | "category" | "cost_cup" | "margin_percent" | "stock" | "min_stock"
>;

export const SEED_PRODUCTS: SeedProduct[] = [
  { sku: "850001", name: "Agua natural 1.5 L", category: "Bebidas", cost_cup: 90, margin_percent: 45, stock: 26, min_stock: 8 },
  { sku: "850002", name: "Refresco cola 500 ml", category: "Bebidas", cost_cup: 180, margin_percent: 40, stock: 18, min_stock: 6 },
  { sku: "850003", name: "Cafe molido 250 g", category: "Despensa", cost_cup: 520, margin_percent: 35, stock: 12, min_stock: 4 },
  { sku: "850004", name: "Arroz selecto 1 kg", category: "Despensa", cost_cup: 340, margin_percent: 28, stock: 22, min_stock: 8 },
  { sku: "850005", name: "Jabon de baño", category: "Higiene", cost_cup: 230, margin_percent: 38, stock: 15, min_stock: 5 },
  { sku: "850006", name: "Detergente 500 g", category: "Hogar", cost_cup: 460, margin_percent: 32, stock: 3, min_stock: 5 },
  { sku: "850007", name: "Galletas de soda", category: "Despensa", cost_cup: 125, margin_percent: 40, stock: 31, min_stock: 10 },
  { sku: "850008", name: "Leche en polvo 400 g", category: "Despensa", cost_cup: 890, margin_percent: 25, stock: 6, min_stock: 6 },
];
