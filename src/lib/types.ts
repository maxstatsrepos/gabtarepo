export type PaymentMethod = "CUP_CASH" | "TRANSFER";
export type ShiftStatus = "OPEN" | "CLOSED";
export type SaleStatus = "COMPLETED" | "VOIDED";
export type UserRole = "CASHIER" | "OWNER";

export interface BaseRecord {
  id: string;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
  device_id: string;
}

export interface Settings extends BaseRecord {
  business_name: string;
  owner_pin_hash: string;
  last_backup_at: number | null;
  seeded: boolean;
}

export interface Product extends BaseRecord {
  sku: string | null;
  name: string;
  category: string;
  cost_cup: number;
  margin_percent: number;
  manual_price_cup: number | null;
  stock: number;
  min_stock: number;
  active: boolean;
}

export interface Shift extends BaseRecord {
  opened_at: number;
  closed_at: number | null;
  opening_cup_cash: number;
  expected_cup_cash: number;
  expected_transfer: number;
  counted_cup_cash: number | null;
  counted_transfer: number | null;
  notes: string;
  status: ShiftStatus;
}

export interface Sale extends BaseRecord {
  shift_id: string;
  total_cup: number;
  change_given_cup: number;
  status: SaleStatus;
}

export interface SaleItem extends BaseRecord {
  sale_id: string;
  product_id: string;
  product_name: string;
  quantity: number;
  unit_price_cup: number;
  unit_cost_cup: number;
}

export interface SalePayment extends BaseRecord {
  sale_id: string;
  method: PaymentMethod;
  amount_cup: number;
  transaction_number: string | null;
}

export interface SaleDetails extends Sale {
  items: SaleItem[];
  payments: SalePayment[];
}

export interface ProductDraft {
  id?: string;
  sku: string | null;
  name: string;
  category: string;
  cost_cup: number;
  margin_percent: number;
  manual_price_cup: number | null;
  stock: number;
  min_stock: number;
  active: boolean;
}

export interface SaleLineInput {
  product_id: string;
  quantity: number;
}

export interface SalePaymentInput {
  cash_received_cup: number;
  transfer_amount_cup: number;
  transaction_number: string;
}

export interface PaymentBreakdown {
  cash_received_cup: number;
  cash_applied_cup: number;
  transfer_amount_cup: number;
  change_given_cup: number;
  amount_due_cup: number;
}

export interface ShiftSummary {
  shift_id: string;
  sales_count: number;
  total_sold_cup: number;
  cash_received_cup: number;
  change_given_cup: number;
  expected_cup_cash: number;
  expected_transfer: number;
  estimated_profit_cup: number;
}

export interface DatabaseSnapshot {
  version: 1;
  device_id: string;
  settings: Settings;
  products: Product[];
  shifts: Shift[];
  sales: Sale[];
  sale_items: SaleItem[];
  sale_payments: SalePayment[];
}

export interface BackupFile {
  application: "lagabta";
  schema_version: 1;
  exported_at: number;
  data: DatabaseSnapshot;
}

export interface MigrationRecord extends BaseRecord {
  version: number;
  applied_at: number;
}
