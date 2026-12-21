import { calculatePayments, assertCupInteger, assertPositiveQuantity, sellingPriceCUP, summarizeShift } from "./money";
import { validateBackupFile } from "./backupValidation";
import { hashPin, verifyPin } from "./security";
import type { IDatabaseRepository } from "./repository";
import type {
  BackupFile,
  DatabaseSnapshot,
  Product,
  ProductDraft,
  Sale,
  SaleDetails,
  SaleItem,
  SaleLineInput,
  SalePayment,
  SalePaymentInput,
  Settings,
  Shift,
  ShiftSummary,
} from "./types";

const DATABASE_NAME = "lagabta-local";
const SNAPSHOT_KEY = "main";
const DEMO_PIN = "2468";

function makeId(): string {
  return crypto.randomUUID();
}

function baseRecord(deviceId: string, timestamp = Date.now()) {
  return { id: makeId(), created_at: timestamp, updated_at: timestamp, deleted_at: null, device_id: deviceId };
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("snapshot")) database.createObjectStore("snapshot");
      if (!database.objectStoreNames.contains("schema_migrations")) database.createObjectStore("schema_migrations", { keyPath: "version" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("No se pudo abrir el almacenamiento local."));
    request.onblocked = () => reject(new Error("Cierra otras ventanas de La GaBta para actualizar el almacenamiento."));
  });
}

function createSeed(deviceId: string, pinHash: string): DatabaseSnapshot {
  const now = Date.now();
  const products: Array<Omit<Product, "id" | "created_at" | "updated_at" | "deleted_at" | "device_id">> = [
    { sku: "850001", name: "Agua natural 1.5 L", category: "Bebidas", cost_cup: 90, margin_percent: 45, manual_price_cup: null, stock: 26, min_stock: 8, active: true },
    { sku: "850002", name: "Refresco cola 500 ml", category: "Bebidas", cost_cup: 180, margin_percent: 40, manual_price_cup: null, stock: 18, min_stock: 6, active: true },
    { sku: "850003", name: "Cafe molido 250 g", category: "Despensa", cost_cup: 520, margin_percent: 35, manual_price_cup: null, stock: 12, min_stock: 4, active: true },
    { sku: "850004", name: "Arroz selecto 1 kg", category: "Despensa", cost_cup: 340, margin_percent: 28, manual_price_cup: null, stock: 22, min_stock: 8, active: true },
    { sku: "850005", name: "Jabon de baño", category: "Higiene", cost_cup: 230, margin_percent: 38, manual_price_cup: null, stock: 15, min_stock: 5, active: true },
    { sku: "850006", name: "Detergente 500 g", category: "Hogar", cost_cup: 460, margin_percent: 32, manual_price_cup: null, stock: 3, min_stock: 5, active: true },
    { sku: "850007", name: "Galletas de soda", category: "Despensa", cost_cup: 125, margin_percent: 40, manual_price_cup: null, stock: 31, min_stock: 10, active: true },
    { sku: "850008", name: "Leche en polvo 400 g", category: "Despensa", cost_cup: 890, margin_percent: 25, manual_price_cup: null, stock: 6, min_stock: 6, active: true },
  ];
  const settings: Settings = {
    ...baseRecord(deviceId, now),
    business_name: "La GaBta",
    owner_pin_hash: pinHash,
    last_backup_at: null,
  };
  return {
    version: 1,
    device_id: deviceId,
    settings,
    products: products.map((product) => ({ ...product, ...baseRecord(deviceId, now) })),
    shifts: [],
    sales: [],
    sale_items: [],
    sale_payments: [],
  };
}

export class IndexedDbRepository implements IDatabaseRepository {
  private database: IDBDatabase | null = null;
  private ready: Promise<void> | null = null;

  initialize(): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = this.initializeOnce();
    return this.ready;
  }

  private async initializeOnce(): Promise<void> {
    this.database = await openDatabase();
    const saved = await this.readSnapshot();
    let deviceId: string;
    if (!saved) {
      deviceId = makeId();
      const initialSnapshot = createSeed(deviceId, await hashPin(DEMO_PIN));
      await this.writeSnapshot(initialSnapshot);
    } else {
      deviceId = saved.device_id || makeId();
      saved.device_id = deviceId;
      saved.settings.device_id = deviceId;
      if (saved.settings.last_backup_at === undefined) saved.settings.last_backup_at = null;
      await this.writeSnapshot(saved);
    }
    const migration = await this.readMigration(1);
    if (!migration) {
      const record = { ...baseRecord(deviceId), version: 1, applied_at: Date.now() };
      await new Promise<void>((resolve, reject) => {
        const transaction = this.requireDatabase().transaction("schema_migrations", "readwrite");
        transaction.objectStore("schema_migrations").put(record);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(new Error("No se pudo registrar la migracion local."));
      });
    }
  }

  private requireDatabase(): IDBDatabase {
    if (!this.database) throw new Error("El almacenamiento local aun no esta listo.");
    return this.database;
  }

  private async readSnapshot(): Promise<DatabaseSnapshot | null> {
    const database = this.requireDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction("snapshot", "readonly").objectStore("snapshot").get(SNAPSHOT_KEY);
      request.onsuccess = () => resolve((request.result as DatabaseSnapshot | undefined) ?? null);
      request.onerror = () => reject(new Error("No se pudieron leer los datos locales."));
    });
  }

  private async writeSnapshot(snapshot: DatabaseSnapshot): Promise<void> {
    const database = this.requireDatabase();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction("snapshot", "readwrite");
      transaction.objectStore("snapshot").put(snapshot, SNAPSHOT_KEY);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(new Error("No se pudieron guardar los datos locales."));
      transaction.onabort = () => reject(new Error("El guardado local fue cancelado."));
    });
  }

  private async readMigration(version: number): Promise<unknown | null> {
    return new Promise((resolve, reject) => {
      const request = this.requireDatabase().transaction("schema_migrations", "readonly")
        .objectStore("schema_migrations").get(version);
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(new Error("No se pudo revisar la version de los datos."));
    });
  }

  private async update<T>(mutate: (snapshot: DatabaseSnapshot) => T): Promise<T> {
    await this.initialize();
    const database = this.requireDatabase();
    return new Promise<T>((resolve, reject) => {
      const transaction = database.transaction("snapshot", "readwrite");
      const store = transaction.objectStore("snapshot");
      const request = store.get(SNAPSHOT_KEY);
      let result: T;
      let failed = false;
      request.onsuccess = () => {
        try {
          const current = request.result as DatabaseSnapshot | undefined;
          if (!current) throw new Error("La base local no contiene una copia inicial.");
          const next = clone(current);
          result = mutate(next);
          store.put(next, SNAPSHOT_KEY);
        } catch (error) {
          failed = true;
          transaction.abort();
          reject(error instanceof Error ? error : new Error("No se pudo actualizar el almacenamiento local."));
        }
      };
      request.onerror = () => {
        failed = true;
        reject(new Error("No se pudieron leer los datos para actualizarlos."));
      };
      transaction.oncomplete = () => {
        if (!failed) resolve(result);
      };
      transaction.onerror = () => {
        if (!failed) reject(new Error("La transaccion local no se completo."));
      };
      transaction.onabort = () => {
        if (!failed) reject(new Error("La transaccion local fue cancelada."));
      };
    });
  }

  private async requireOwner(pin: string): Promise<void> {
    const settings = await this.getSettings();
    if (!(await verifyPin(pin, settings.owner_pin_hash))) throw new Error("PIN incorrecto. No se realizaron cambios.");
  }

  async getSnapshot(): Promise<DatabaseSnapshot> {
    await this.initialize();
    const snapshot = await this.readSnapshot();
    if (!snapshot) throw new Error("No se encontro la base de datos local.");
    return clone(snapshot);
  }

  async getSettings(): Promise<Settings> {
    return (await this.getSnapshot()).settings;
  }

  async setBusinessName(name: string, ownerPin: string): Promise<Settings> {
    await this.requireOwner(ownerPin);
    const cleaned = name.trim();
    if (cleaned.length < 2 || cleaned.length > 60) throw new Error("El nombre debe tener entre 2 y 60 caracteres.");
    return this.update((snapshot) => {
      snapshot.settings.business_name = cleaned;
      snapshot.settings.updated_at = Date.now();
      return snapshot.settings;
    });
  }

  async setOwnerPin(currentPin: string, nextPin: string): Promise<void> {
    await this.requireOwner(currentPin);
    const ownerPinHash = await hashPin(nextPin);
    await this.update((snapshot) => {
      snapshot.settings.owner_pin_hash = ownerPinHash;
      snapshot.settings.updated_at = Date.now();
    });
  }

  async listProducts(): Promise<Product[]> {
    return (await this.getSnapshot()).products.filter((product) => !product.deleted_at);
  }

  async saveProduct(draft: ProductDraft, ownerPin: string): Promise<Product> {
    await this.requireOwner(ownerPin);
    const name = draft.name.trim();
    const category = draft.category.trim();
    if (name.length < 2 || name.length > 80) throw new Error("El nombre del producto debe tener entre 2 y 80 caracteres.");
    if (!category) throw new Error("Selecciona o escribe una categoria.");
    assertCupInteger(draft.cost_cup, "El costo");
    assertCupInteger(draft.stock, "La existencia");
    assertCupInteger(draft.min_stock, "El minimo de stock");
    if (!Number.isInteger(draft.margin_percent) || draft.margin_percent < 0 || draft.margin_percent > 1000) {
      throw new Error("El margen debe ser un porcentaje entero entre 0 y 1000.");
    }
    if (draft.manual_price_cup !== null) assertCupInteger(draft.manual_price_cup, "El precio manual");
    if (sellingPriceCUP(draft.cost_cup, draft.margin_percent, draft.manual_price_cup) <= 0) {
      throw new Error("El precio de venta debe ser mayor que cero.");
    }
    const sku = draft.sku?.trim() || null;
    return this.update((snapshot) => {
      const duplicateSku = sku && snapshot.products.some((product) => product.sku?.toLocaleLowerCase() === sku.toLocaleLowerCase() && product.id !== draft.id && !product.deleted_at);
      if (duplicateSku) throw new Error("Ese codigo ya esta asignado a otro producto.");
      const timestamp = Date.now();
      if (draft.id) {
        const existing = snapshot.products.find((product) => product.id === draft.id && !product.deleted_at);
        if (!existing) throw new Error("No se encontro el producto que quieres editar.");
        Object.assign(existing, {
          sku,
          name,
          category,
          cost_cup: draft.cost_cup,
          margin_percent: draft.margin_percent,
          manual_price_cup: draft.manual_price_cup,
          stock: draft.stock,
          min_stock: draft.min_stock,
          active: draft.active,
          updated_at: timestamp,
        });
        return existing;
      }
      const product: Product = {
        ...baseRecord(snapshot.device_id, timestamp),
        sku,
        name,
        category,
        cost_cup: draft.cost_cup,
        margin_percent: draft.margin_percent,
        manual_price_cup: draft.manual_price_cup,
        stock: draft.stock,
        min_stock: draft.min_stock,
        active: draft.active,
      };
      snapshot.products.push(product);
      return product;
    });
  }

  async deleteProduct(id: string, ownerPin: string): Promise<void> {
    await this.requireOwner(ownerPin);
    await this.update((snapshot) => {
      const product = snapshot.products.find((item) => item.id === id && !item.deleted_at);
      if (!product) throw new Error("No se encontro el producto.");
      const now = Date.now();
      product.deleted_at = now;
      product.updated_at = now;
      product.active = false;
    });
  }

  async adjustStock(id: string, change: number, ownerPin: string): Promise<Product> {
    await this.requireOwner(ownerPin);
    if (!Number.isSafeInteger(change) || change === 0) throw new Error("El ajuste debe ser un entero distinto de cero.");
    return this.update((snapshot) => {
      const product = snapshot.products.find((item) => item.id === id && !item.deleted_at);
      if (!product) throw new Error("No se encontro el producto.");
      if (product.stock + change < 0) throw new Error("La existencia no puede quedar por debajo de cero.");
      product.stock += change;
      product.updated_at = Date.now();
      return product;
    });
  }

  async getActiveShift(): Promise<Shift | null> {
    const snapshot = await this.getSnapshot();
    return snapshot.shifts.find((shift) => shift.status === "OPEN" && !shift.deleted_at) ?? null;
  }

  async listShifts(): Promise<Shift[]> {
    return (await this.getSnapshot()).shifts.filter((shift) => !shift.deleted_at).sort((a, b) => b.opened_at - a.opened_at);
  }

  async openShift(openingCashCUP: number): Promise<Shift> {
    assertCupInteger(openingCashCUP, "El fondo inicial");
    return this.update((snapshot) => {
      if (snapshot.shifts.some((shift) => shift.status === "OPEN" && !shift.deleted_at)) {
        throw new Error("Ya existe un turno abierto. Cierra ese turno antes de abrir otro.");
      }
      const timestamp = Date.now();
      const shift: Shift = {
        ...baseRecord(snapshot.device_id, timestamp),
        opened_at: timestamp,
        closed_at: null,
        opening_cup_cash: openingCashCUP,
        expected_cup_cash: openingCashCUP,
        expected_transfer: 0,
        counted_cup_cash: null,
        counted_transfer: null,
        notes: "",
        status: "OPEN",
      };
      snapshot.shifts.push(shift);
      return shift;
    });
  }

  async getShiftSummary(shiftId: string): Promise<ShiftSummary> {
    const snapshot = await this.getSnapshot();
    const shift = snapshot.shifts.find((item) => item.id === shiftId);
    if (!shift) throw new Error("No se encontro el turno.");
    return summarizeShift(shift, this.detailsForSnapshot(snapshot, shiftId));
  }

  async closeShift(shiftId: string, countedCashCUP: number, countedTransferCUP: number, notes: string): Promise<Shift> {
    assertCupInteger(countedCashCUP, "El efectivo contado");
    assertCupInteger(countedTransferCUP, "La transferencia contada");
    return this.update((snapshot) => {
      const shift = snapshot.shifts.find((item) => item.id === shiftId && item.status === "OPEN");
      if (!shift) throw new Error("El turno ya esta cerrado o no existe.");
      const summary = summarizeShift(shift, this.detailsForSnapshot(snapshot, shiftId));
      const now = Date.now();
      shift.closed_at = now;
      shift.expected_cup_cash = summary.expected_cup_cash;
      shift.expected_transfer = summary.expected_transfer;
      shift.counted_cup_cash = countedCashCUP;
      shift.counted_transfer = countedTransferCUP;
      shift.notes = notes.trim().slice(0, 500);
      shift.status = "CLOSED";
      shift.updated_at = now;
      return shift;
    });
  }

  async createSale(lines: SaleLineInput[], payment: SalePaymentInput): Promise<SaleDetails> {
    if (lines.length === 0) throw new Error("Agrega al menos un producto antes de cobrar.");
    const cleanLines = new Map<string, number>();
    for (const line of lines) {
      assertPositiveQuantity(line.quantity);
      cleanLines.set(line.product_id, (cleanLines.get(line.product_id) ?? 0) + line.quantity);
    }
    return this.update((snapshot) => {
      const shift = snapshot.shifts.find((item) => item.status === "OPEN" && !item.deleted_at);
      if (!shift) throw new Error("Abre un turno antes de registrar ventas.");
      const selected: Array<{ product: Product; quantity: number; unitPrice: number; unitCost: number }> = [];
      let totalCUP = 0;
      for (const [productId, quantity] of cleanLines) {
        const product = snapshot.products.find((item) => item.id === productId && item.active && !item.deleted_at);
        if (!product) throw new Error("Uno de los productos ya no esta disponible.");
        if (product.stock < quantity) throw new Error(`Stock insuficiente para ${product.name}.`);
        const unitPrice = sellingPriceCUP(product.cost_cup, product.margin_percent, product.manual_price_cup);
        totalCUP += unitPrice * quantity;
        selected.push({ product, quantity, unitPrice, unitCost: product.cost_cup });
      }
      const breakdown = calculatePayments(totalCUP, payment.cash_received_cup, payment.transfer_amount_cup, payment.transaction_number);
      const timestamp = Date.now();
      const sale: Sale = {
        ...baseRecord(snapshot.device_id, timestamp),
        shift_id: shift.id,
        total_cup: totalCUP,
        change_given_cup: breakdown.change_given_cup,
        status: "COMPLETED",
      };
      const items: SaleItem[] = selected.map(({ product, quantity, unitPrice, unitCost }) => ({
        ...baseRecord(snapshot.device_id, timestamp),
        sale_id: sale.id,
        product_id: product.id,
        product_name: product.name,
        quantity,
        unit_price_cup: unitPrice,
        unit_cost_cup: unitCost,
      }));
      const payments: SalePayment[] = [];
      if (payment.cash_received_cup > 0) {
        payments.push({
          ...baseRecord(snapshot.device_id, timestamp),
          sale_id: sale.id,
          method: "CUP_CASH",
          amount_cup: payment.cash_received_cup,
          transaction_number: null,
        });
      }
      if (payment.transfer_amount_cup > 0) {
        const transactionNumber = payment.transaction_number.trim();
        if (!transactionNumber) throw new Error("La transferencia necesita un numero de transaccion.");
        payments.push({
          ...baseRecord(snapshot.device_id, timestamp),
          sale_id: sale.id,
          method: "TRANSFER",
          amount_cup: payment.transfer_amount_cup,
          transaction_number: transactionNumber,
        });
      }
      selected.forEach(({ product, quantity }) => {
        product.stock -= quantity;
        product.updated_at = timestamp;
      });
      snapshot.sales.push(sale);
      snapshot.sale_items.push(...items);
      snapshot.sale_payments.push(...payments);
      return { ...sale, items, payments };
    });
  }

  async listSales(shiftId?: string): Promise<SaleDetails[]> {
    const snapshot = await this.getSnapshot();
    return snapshot.sales
      .filter((sale) => !sale.deleted_at && (!shiftId || sale.shift_id === shiftId))
      .sort((a, b) => b.created_at - a.created_at)
      .map((sale) => this.detailsForSale(snapshot, sale));
  }

  async voidSale(id: string, ownerPin: string): Promise<void> {
    await this.requireOwner(ownerPin);
    await this.update((snapshot) => {
      const sale = snapshot.sales.find((item) => item.id === id);
      if (!sale || sale.status !== "COMPLETED") throw new Error("Esta venta ya fue anulada o no existe.");
      const items = snapshot.sale_items.filter((item) => item.sale_id === sale.id);
      items.forEach((item) => {
        const product = snapshot.products.find((candidate) => candidate.id === item.product_id);
        if (product) {
          product.stock += item.quantity;
          product.updated_at = Date.now();
        }
      });
      sale.status = "VOIDED";
      sale.updated_at = Date.now();
    });
  }

  async exportBackup(ownerPin: string): Promise<BackupFile> {
    await this.requireOwner(ownerPin);
    return {
      application: "lagabta",
      schema_version: 1,
      exported_at: Date.now(),
      data: await this.getSnapshot(),
    };
  }

  async importBackup(backup: unknown, ownerPin: string): Promise<void> {
    await this.requireOwner(ownerPin);
    const validated = validateBackupFile(backup);
    const data = clone(validated.data);
    const currentSettings = await this.getSettings();
    data.device_id = currentSettings.device_id;
    data.settings.device_id = currentSettings.device_id;
    await this.writeSnapshot(data);
  }

  async markBackupComplete(): Promise<void> {
    await this.update((snapshot) => {
      snapshot.settings.last_backup_at = Date.now();
      snapshot.settings.updated_at = Date.now();
    });
  }

  private detailsForSnapshot(snapshot: DatabaseSnapshot, shiftId: string): SaleDetails[] {
    return snapshot.sales
      .filter((sale) => sale.shift_id === shiftId && !sale.deleted_at)
      .map((sale) => this.detailsForSale(snapshot, sale));
  }

  private detailsForSale(snapshot: DatabaseSnapshot, sale: Sale): SaleDetails {
    return {
      ...sale,
      items: snapshot.sale_items.filter((item) => item.sale_id === sale.id && !item.deleted_at),
      payments: snapshot.sale_payments.filter((payment) => payment.sale_id === sale.id && !payment.deleted_at),
    };
  }

}

export function createBrowserRepository(): IDatabaseRepository {
  return new IndexedDbRepository();
}