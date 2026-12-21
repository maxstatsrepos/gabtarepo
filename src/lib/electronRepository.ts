import type { LaGabtaBridge } from "./nativeBridge";
import type { IDatabaseRepository } from "./repository";
import type {
  BackupFile,
  Product,
  ProductDraft,
  SaleDetails,
  SaleLineInput,
  SalePaymentInput,
  Settings,
  Shift,
  ShiftSummary,
} from "./types";

export class ElectronRepository implements IDatabaseRepository {
  constructor(private readonly bridge: LaGabtaBridge) {}

  private call<T>(command: string, payload?: unknown): Promise<T> {
    return this.bridge.invoke<T>(command, payload);
  }

  initialize(): Promise<void> {
    return this.call<void>("database:ready");
  }

  getSettings(): Promise<Settings> {
    return this.call<Settings>("settings:get");
  }

  setBusinessName(name: string, ownerPin: string): Promise<Settings> {
    return this.call<Settings>("settings:name", { name, ownerPin });
  }

  setOwnerPin(currentPin: string, nextPin: string): Promise<void> {
    return this.call<void>("settings:pin", { currentPin, nextPin });
  }

  listProducts(): Promise<Product[]> {
    return this.call<Product[]>("products:list");
  }

  saveProduct(draft: ProductDraft, ownerPin: string): Promise<Product> {
    return this.call<Product>("products:save", { draft, ownerPin });
  }

  deleteProduct(id: string, ownerPin: string): Promise<void> {
    return this.call<void>("products:delete", { id, ownerPin });
  }

  adjustStock(id: string, change: number, ownerPin: string): Promise<Product> {
    return this.call<Product>("products:stock", { id, change, ownerPin });
  }

  getActiveShift(): Promise<Shift | null> {
    return this.call<Shift | null>("shifts:active");
  }

  listShifts(): Promise<Shift[]> {
    return this.call<Shift[]>("shifts:list");
  }

  openShift(openingCashCUP: number): Promise<Shift> {
    return this.call<Shift>("shifts:open", { openingCashCUP });
  }

  getShiftSummary(shiftId: string): Promise<ShiftSummary> {
    return this.call<ShiftSummary>("shifts:summary", { shiftId });
  }

  closeShift(shiftId: string, countedCashCUP: number, countedTransferCUP: number, notes: string): Promise<Shift> {
    return this.call<Shift>("shifts:close", { shiftId, countedCashCUP, countedTransferCUP, notes });
  }

  createSale(lines: SaleLineInput[], payment: SalePaymentInput): Promise<SaleDetails> {
    return this.call<SaleDetails>("sales:create", { lines, payment });
  }

  listSales(shiftId?: string): Promise<SaleDetails[]> {
    return this.call<SaleDetails[]>("sales:list", { shiftId: shiftId ?? null });
  }

  voidSale(id: string, ownerPin: string): Promise<void> {
    return this.call<void>("sales:void", { id, ownerPin });
  }

  exportBackup(ownerPin: string): Promise<BackupFile> {
    return this.call<BackupFile>("backup:export", { ownerPin });
  }

  importBackup(backup: unknown, ownerPin: string): Promise<void> {
    return this.call<void>("backup:import", { backup, ownerPin });
  }

  markBackupComplete(): Promise<void> {
    return this.call<void>("backup:mark");
  }

}