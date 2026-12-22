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

export function isBackupFile(value: unknown
