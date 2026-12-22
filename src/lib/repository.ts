import type {
  BackupFile,
  DatabaseSnapshot,
  Product,
  ProductDraft,
  SaleDetails,
  SaleLineInput,
  SalePaymentInput,
  Settings,
  Shift,
  ShiftSummary,
} from "./types";

export interface IDatabaseRepository {
  initialize(): Promise<void>;
  getSettings(): Promise<Settings>;
  setBusinessName(name: string, ownerPin: string): Promise<Settings>;
  setOwnerPin(currentPin: string, nextPin: string): Promise<void>;
  listProducts(): Promise<Product[]>;
  saveProduct(draft: ProductDraft, ownerPin: string): Promise<Product>;
  deleteProduct(id: string, ownerPin: string): Promise<void>;
  adjustStock(id: string, change: number, ownerPin: string): Promise<Product>;
  getActiveShift(): Promise<Shift | null>;
  listShifts(): Promise<Shift[]>;
  openShift(openingCashCUP: number): Promise<Shift>;
  getShiftSummary(shiftId: string): Promise<ShiftSummary>;
  closeShift(shiftId: string, countedCashCUP: number, countedTransferCUP: number, notes: string): Promise<Shift>;
  createSale(lines: SaleLineInput[], payment: SalePaymentInput): Promise<SaleDetails>;
  listSales(shiftId?: string): Promise<SaleDetails[]>;
  voidSale(id: string, ownerPin: string): Promise<void>;
  exportBackup(ownerPin: string): Promise<BackupFile>;
  importBackup(backup: unknown, ownerPin: string): Promise<void>;
  markBackupComplete(): Promise<void>;
}

export function isBackupFile(value: unknown): value is BackupFile {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<BackupFile>;
  const data = candidate.data as Partial<DatabaseSnapshot> | undefined;
  return candidate.application === "lagabta"
    && candidate.schema_version === 1
    && typeof candidate.exported_at === "number"
    && !!data
    && data.version === 1
    && typeof data.device_id === "string"
    && !!data.settings
    && Array.isArray(data.products)
    && Array.isArray(data.shifts)
    && Array.isArray(data.sales)
    && Array.isArray(data.sale_items)
    && Array.isArray(data.sale_payments);
}
