import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection, type capSQLiteChanges } from "@capacitor-community/sqlite";
import { validateBackupFile } from "./backupValidation";
import { assertCupInteger, assertPositiveQuantity, calculatePayments, sellingPriceCUP, summarizeShift } from "./money";
import { SQLITE_MIGRATIONS } from "./sqliteSchema";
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

const DATABASE_NAME = "lagabta";
const DEFAULT_PIN = "2468";
type SqlRow = Record<string, unknown>;
type SqlValue = string | number | null;

function newId(): string {
  return crypto.randomUUID();
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : value === null || value === undefined ? "" : String(value);
}

function asNumber(value: unknown): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function asNullableNumber(value: unknown): number | null {
  return value === null || value === undefined ? null : asNumber(value);
}

function asNullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : asText(value);
}

function asBoolean(value: unknown): boolean {
  return value === true || value === 1;
}

function recordBase(row: SqlRow) {
  return {
    id: asText(row.id),
    created_at: asNumber(row.created_at),
    updated_at: asNumber(row.updated_at),
    deleted_at: asNullableNumber(row.deleted_at),
    device_id: asText(row.device_id),
  };
}

function productFromRow(row: SqlRow): Product {
  return {
    ...recordBase(row),
    sku: asNullableText(row.sku),
    name: asText(row.name),
    category: asText(row.category),
    cost_cup: asNumber(row.cost_cup),
    margin_percent: asNumber(row.margin_percent),
    manual_price_cup: asNullableNumber(row.manual_price_cup),
    stock: asNumber(row.stock),
    min_stock: asNumber(row.min_stock),
    active: asBoolean(row.active),
  };
}

function settingsFromRow(row: SqlRow): Settings {
  return {
    ...recordBase(row),
    business_name: asText(row.business_name),
    owner_pin_hash: asText(row.owner_pin_hash),
    last_backup_at: asNullableNumber(row.last_backup_at),
  };
}

function shiftFromRow(row: SqlRow): Shift {
  return {
    ...recordBase(row),
    opened_at: asNumber(row.opened_at),
    closed_at: asNullableNumber(row.closed_at),
    opening_cup_cash: asNumber(row.opening_cup_cash),
    expected_cup_cash: asNumber(row.expected_cup_cash),
    expected_transfer: asNumber(row.expected_transfer),
    counted_cup_cash: asNullableNumber(row.counted_cup_cash),
    counted_transfer: asNullableNumber(row.counted_transfer),
    notes: asText(row.notes),
    status: asText(row.status) === "CLOSED" ? "CLOSED" : "OPEN",
  };
}

function saleFromRow(row: SqlRow): Sale {
  return {
    ...recordBase(row),
    shift_id: asText(row.shift_id),
    total_cup: asNumber(row.total_cup),
    change_given_cup: asNumber(row.change_given_cup),
    status: asText(row.status) === "VOIDED" ? "VOIDED" : "COMPLETED",
  };
}

function itemFromRow(row: SqlRow): SaleItem {
  return {
    ...recordBase(row),
    sale_id: asText(row.sale_id),
    product_id: asText(row.product_id),
    product_name: asText(row.product_name),
    quantity: asNumber(row.quantity),
    unit_price_cup: asNumber(row.unit_price_cup),
    unit_cost_cup: asNumber(row.unit_cost_cup),
  };
}

function paymentFromRow(row: SqlRow): SalePayment {
  return {
    ...recordBase(row),
    sale_id: asText(row.sale_id),
    method: asText(row.method) === "TRANSFER" ? "TRANSFER" : "CUP_CASH",
    amount_cup: asNumber(row.amount_cup),
    transaction_number: asNullableText(row.transaction_number),
  };
}

function baseFor(deviceId: string, timestamp = Date.now()) {
  return { id: newId(), created_at: timestamp, updated_at: timestamp, deleted_at: null, device_id: deviceId };
}

export class CapacitorSqliteRepository implements IDatabaseRepository {
  private readonly sqlite = new SQLiteConnection(CapacitorSQLite);
  private connection: SQLiteDBConnection | null = null;
  private ready: Promise<void> | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  initialize(): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = this.initializeOnce();
    return this.ready;
  }

  private async initializeOnce(): Promise<void> {
    const existing = await this.sqlite.isConnection(DATABASE_NAME, false);
    this.connection = existing.result
      ? await this.sqlite.retrieveConnection(DATABASE_NAME, false)
      : await this.sqlite.createConnection(DATABASE_NAME, false, "no-encryption", 1, false);
    const isOpen = await this.connection.isDBOpen();
    if (!isOpen.result) await this.connection.open();

    await this.connection.execute("PRAGMA journal_mode = WAL;", false);
    await this.connection.execute("PRAGMA synchronous = FULL;", false);
    await this.connection.execute("PRAGMA foreign_keys = ON;", false);

    const hasMigrations = await this.rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'");
    const initialDeviceId = newId();
    if (hasMigrations.length === 0) {
      const firstMigration = SQLITE_MIGRATIONS[0];
      await this.connection.execute(firstMigration.sql, true);
      const timestamp = Date.now();
      await this.connection.run(
        "INSERT INTO schema_migrations (id, version, applied_at, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [newId(), firstMigration.version, timestamp, timestamp, timestamp, null, initialDeviceId],
        true,
      );
    }

    const appliedRows = await this.rows("SELECT version FROM schema_migrations WHERE deleted_at IS NULL");
    const applied = new Set(appliedRows.map((row) => asNumber(row.version)));
    const settingsRows = await this.rows("SELECT * FROM settings WHERE deleted_at IS NULL LIMIT 1");
    const deviceId = settingsRows[0] ? asText(settingsRows[0].device_id) || initialDeviceId : initialDeviceId;
    for (const migration of SQLITE_MIGRATIONS) {
      if (applied.has(migration.version)) continue;
      await this.connection.execute(migration.sql, true);
      const timestamp = Date.now();
      await this.connection.run(
        "INSERT INTO schema_migrations (id, version, applied_at, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [newId(), migration.version, timestamp, timestamp, timestamp, null, deviceId],
        true,
      );
    }

    if (settingsRows.length === 0) {
      const now = Date.now();
      const settings: Settings = {
        ...baseFor(deviceId, now),
        business_name: "La GaBta",
        owner_pin_hash: await hashPin(DEFAULT_PIN),
        last_backup_at: null,
      };
      await this.insertSettings(settings, false);
    }

    const productCount = await this.rows("SELECT COUNT(*) AS total FROM products WHERE deleted_at IS NULL");
    if (asNumber(productCount[0]?.total) === 0) await this.seedProducts(deviceId);
  }

  private requireConnection(): SQLiteDBConnection {
    if (!this.connection) throw new Error("La base SQLite todavia no esta lista.");
    return this.connection;
  }

  private async rows(statement: string, values: SqlValue[] = []): Promise<SqlRow[]> {
    const result = await this.requireConnection().query(statement, values);
    return (result.values ?? []) as unknown as SqlRow[];
  }

  private async run(statement: string, values: SqlValue[] = [], inTransaction = false): Promise<capSQLiteChanges> {
    return this.requireConnection().run(statement, values, !inTransaction, "no");
  }

  private async atomic<T>(operation: () => Promise<T>): Promise<T> {
    await this.initialize();
    const pending = this.writeQueue.then(async () => {
      const connection = this.requireConnection();
      await connection.beginTransaction();
      try {
        const result = await operation();
        await connection.commitTransaction();
        return result;
      } catch (error) {
        try {
          await connection.rollbackTransaction();
        } catch {
          // A failed SQLite transaction is already rolled back by the native engine.
        }
        throw error;
      }
    });
    this.writeQueue = pending.then(() => undefined, () => undefined);
    return pending;
  }

  private async getOwnerSettings(): Promise<Settings> {
    const settings = await this.getSettings();
    return settings;
  }

  private async verifyOwner(pin: string): Promise<void> {
    const settings = await this.getOwnerSettings();
    if (!(await verifyPin(pin, settings.owner_pin_hash))) throw new Error("PIN incorrecto. No se realizaron cambios.");
  }

  private async insertSettings(settings: Settings, inTransaction: boolean): Promise<void> {
    await this.run(
      "INSERT INTO settings (id, business_name, owner_pin_hash, device_id, last_backup_at, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [settings.id, settings.business_name, settings.owner_pin_hash, settings.device_id, settings.last_backup_at, settings.created_at, settings.updated_at, settings.deleted_at],
      inTransaction,
    );
  }

  private async insertProduct(product: Product, inTransaction: boolean): Promise<void> {
    await this.run(
      "INSERT INTO products (id, sku, name, category, cost_cup, margin_percent, manual_price_cup, stock, min_stock, active, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [product.id, product.sku, product.name, product.category, product.cost_cup, product.margin_percent, product.manual_price_cup, product.stock, product.min_stock, product.active ? 1 : 0, product.created_at, product.updated_at, product.deleted_at, product.device_id],
      inTransaction,
    );
  }

  private async insertShift(shift: Shift, inTransaction: boolean): Promise<void> {
    await this.run(
      "INSERT INTO shifts (id, opened_at, closed_at, opening_cup_cash, expected_cup_cash, expected_transfer, counted_cup_cash, counted_transfer, notes, status, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [shift.id, shift.opened_at, shift.closed_at, shift.opening_cup_cash, shift.expected_cup_cash, shift.expected_transfer, shift.counted_cup_cash, shift.counted_transfer, shift.notes, shift.status, shift.created_at, shift.updated_at, shift.deleted_at, shift.device_id],
      inTransaction,
    );
  }

  private async insertSale(sale: Sale, inTransaction: boolean): Promise<void> {
    await this.run(
      "INSERT INTO sales (id, shift_id, total_cup, change_given_cup, status, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [sale.id, sale.shift_id, sale.total_cup, sale.change_given_cup, sale.status, sale.created_at, sale.updated_at, sale.deleted_at, sale.device_id],
      inTransaction,
    );
  }

  private async insertItem(item: SaleItem, inTransaction: boolean): Promise<void> {
    await this.run(
      "INSERT INTO sale_items (id, sale_id, product_id, product_name, quantity, unit_price_cup, unit_cost_cup, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [item.id, item.sale_id, item.product_id, item.product_name, item.quantity, item.unit_price_cup, item.unit_cost_cup, item.created_at, item.updated_at, item.deleted_at, item.device_id],
      inTransaction,
    );
  }

  private async insertPayment(payment: SalePayment, inTransaction: boolean): Promise<void> {
    await this.run(
      "INSERT INTO sale_payments (id, sale_id, method, amount_cup, transaction_number, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [payment.id, payment.sale_id, payment.method, payment.amount_cup, payment.transaction_number, payment.created_at, payment.updated_at, payment.deleted_at, payment.device_id],
      inTransaction,
    );
  }

  private async seedProducts(deviceId: string): Promise<void> {
    const products: Array<Pick<Product, "sku" | "name" | "category" | "cost_cup" | "margin_percent" | "stock" | "min_stock">> = [
      { sku: "850001", name: "Agua natural 1.5 L", category: "Bebidas", cost_cup: 90, margin_percent: 45, stock: 26, min_stock: 8 },
      { sku: "850002", name: "Refresco cola 500 ml", category: "Bebidas", cost_cup: 180, margin_percent: 40, stock: 18, min_stock: 6 },
      { sku: "850003", name: "Cafe molido 250 g", category: "Despensa", cost_cup: 520, margin_percent: 35, stock: 12, min_stock: 4 },
      { sku: "850004", name: "Arroz selecto 1 kg", category: "Despensa", cost_cup: 340, margin_percent: 28, stock: 22, min_stock: 8 },
      { sku: "850005", name: "Jabon de baño", category: "Higiene", cost_cup: 230, margin_percent: 38, stock: 15, min_stock: 5 },
      { sku: "850006", name: "Detergente 500 g", category: "Hogar", cost_cup: 460, margin_percent: 32, stock: 3, min_stock: 5 },
      { sku: "850007", name: "Galletas de soda", category: "Despensa", cost_cup: 125, margin_percent: 40, stock: 31, min_stock: 10 },
      { sku: "850008", name: "Leche en polvo 400 g", category: "Despensa", cost_cup: 890, margin_percent: 25, stock: 6, min_stock: 6 },
    ];
    const connection = this.requireConnection();
    await connection.beginTransaction();
    try {
      const now = Date.now();
      for (const seed of products) {
        const product: Product = {
          ...baseFor(deviceId, now),
          ...seed,
          manual_price_cup: null,
          active: true,
        };
        await this.insertProduct(product, true);
      }
      await connection.commitTransaction();
    } catch (error) {
      await connection.rollbackTransaction();
      throw error;
    }
  }

  async getSettings(): Promise<Settings> {
    await this.initialize();
    const rows = await this.rows("SELECT * FROM settings WHERE deleted_at IS NULL LIMIT 1");
    if (!rows[0]) throw new Error("No se encontraron los ajustes locales.");
    return settingsFromRow(rows[0]);
  }

  async setBusinessName(name: string, ownerPin: string): Promise<Settings> {
    await this.verifyOwner(ownerPin);
    const cleaned = name.trim();
    if (cleaned.length < 2 || cleaned.length > 60) throw new Error("El nombre debe tener entre 2 y 60 caracteres.");
    await this.atomic(async () => {
      await this.run("UPDATE settings SET business_name = ?, updated_at = ? WHERE deleted_at IS NULL", [cleaned, Date.now()], true);
    });
    return this.getSettings();
  }

  async setOwnerPin(currentPin: string, nextPin: string): Promise<void> {
    await this.verifyOwner(currentPin);
    const ownerPinHash = await hashPin(nextPin);
    await this.atomic(async () => {
      await this.run("UPDATE settings SET owner_pin_hash = ?, updated_at = ? WHERE deleted_at IS NULL", [ownerPinHash, Date.now()], true);
    });
  }

  async listProducts(): Promise<Product[]> {
    await this.initialize();
    return (await this.rows("SELECT * FROM products WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE")).map(productFromRow);
  }

  async saveProduct(draft: ProductDraft, ownerPin: string): Promise<Product> {
    await this.verifyOwner(ownerPin);
    const name = draft.name.trim();
    const category = draft.category.trim();
    if (name.length < 2 || name.length > 80) throw new Error("El nombre del producto debe tener entre 2 y 80 caracteres.");
    if (!category) throw new Error("Selecciona o escribe una categoria.");
    assertCupInteger(draft.cost_cup, "El costo");
    assertCupInteger(draft.stock, "La existencia");
    assertCupInteger(draft.min_stock, "El minimo de stock");
    if (!Number.isInteger(draft.margin_percent) || draft.margin_percent < 0 || draft.margin_percent > 1000) throw new Error("El margen debe ser un porcentaje entero entre 0 y 1000.");
    if (draft.manual_price_cup !== null) assertCupInteger(draft.manual_price_cup, "El precio manual");
    if (sellingPriceCUP(draft.cost_cup, draft.margin_percent, draft.manual_price_cup) <= 0) throw new Error("El precio de venta debe ser mayor que cero.");
    const sku = draft.sku?.trim() || null;
    return this.atomic(async () => {
      const deviceId = (await this.getSettings()).device_id;
      const duplicate = sku ? await this.rows("SELECT id FROM products WHERE sku = ? COLLATE NOCASE AND deleted_at IS NULL AND id != ? LIMIT 1", [sku, draft.id ?? ""]) : [];
      if (duplicate.length > 0) throw new Error("Ese codigo ya esta asignado a otro producto.");
      const now = Date.now();
      if (draft.id) {
        const existing = await this.rows("SELECT * FROM products WHERE id = ? AND deleted_at IS NULL LIMIT 1", [draft.id]);
        if (!existing[0]) throw new Error("No se encontro el producto que quieres editar.");
        await this.run(
          "UPDATE products SET sku = ?, name = ?, category = ?, cost_cup = ?, margin_percent = ?, manual_price_cup = ?, stock = ?, min_stock = ?, active = ?, updated_at = ? WHERE id = ?",
          [sku, name, category, draft.cost_cup, draft.margin_percent, draft.manual_price_cup, draft.stock, draft.min_stock, draft.active ? 1 : 0, now, draft.id],
          true,
        );
        const updated = await this.rows("SELECT * FROM products WHERE id = ?", [draft.id]);
        return productFromRow(updated[0]);
      }
      const product: Product = {
        ...baseFor(deviceId, now),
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
      await this.insertProduct(product, true);
      return product;
    });
  }

  async deleteProduct(id: string, ownerPin: string): Promise<void> {
    await this.verifyOwner(ownerPin);
    await this.atomic(async () => {
      const now = Date.now();
      const result = await this.run("UPDATE products SET deleted_at = ?, updated_at = ?, active = 0 WHERE id = ? AND deleted_at IS NULL", [now, now, id], true);
      if ((result.changes?.changes ?? 0) !== 1) throw new Error("No se encontro el producto.");
    });
  }

  async adjustStock(id: string, change: number, ownerPin: string): Promise<Product> {
    await this.verifyOwner(ownerPin);
    if (!Number.isSafeInteger(change) || change === 0) throw new Error("El ajuste debe ser un entero distinto de cero.");
    return this.atomic(async () => {
      const rows = await this.rows("SELECT * FROM products WHERE id = ? AND deleted_at IS NULL LIMIT 1", [id]);
      if (!rows[0]) throw new Error("No se encontro el producto.");
      const product = productFromRow(rows[0]);
      if (product.stock + change < 0) throw new Error("La existencia no puede quedar por debajo de cero.");
      const updatedAt = Date.now();
      await this.run("UPDATE products SET stock = ?, updated_at = ? WHERE id = ?", [product.stock + change, updatedAt, id], true);
      return { ...product, stock: product.stock + change, updated_at: updatedAt };
    });
  }

  async getActiveShift(): Promise<Shift | null> {
    await this.initialize();
    const rows = await this.rows("SELECT * FROM shifts WHERE status = 'OPEN' AND deleted_at IS NULL ORDER BY opened_at DESC LIMIT 1");
    return rows[0] ? shiftFromRow(rows[0]) : null;
  }

  async listShifts(): Promise<Shift[]> {
    await this.initialize();
    return (await this.rows("SELECT * FROM shifts WHERE deleted_at IS NULL ORDER BY opened_at DESC")).map(shiftFromRow);
  }

  async openShift(openingCashCUP: number): Promise<Shift> {
    assertCupInteger(openingCashCUP, "El fondo inicial");
    return this.atomic(async () => {
      const open = await this.rows("SELECT id FROM shifts WHERE status = 'OPEN' AND deleted_at IS NULL LIMIT 1");
      if (open.length > 0) throw new Error("Ya existe un turno abierto. Cierra ese turno antes de abrir otro.");
      const settings = await this.getSettings();
      const timestamp = Date.now();
      const shift: Shift = {
        ...baseFor(settings.device_id, timestamp),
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
      await this.insertShift(shift, true);
      return shift;
    });
  }

  async getShiftSummary(shiftId: string): Promise<ShiftSummary> {
    const snapshot = await this.getSnapshot();
    const shift = snapshot.shifts.find((item) => item.id === shiftId);
    if (!shift) throw new Error("No se encontro el turno.");
    const sales = this.detailsFromSnapshot(snapshot, shiftId);
    return summarizeShift(shift, sales);
  }

  async closeShift(shiftId: string, countedCashCUP: number, countedTransferCUP: number, notes: string): Promise<Shift> {
    assertCupInteger(countedCashCUP, "El efectivo contado");
    assertCupInteger(countedTransferCUP, "La transferencia contada");
    return this.atomic(async () => {
      const shiftRows = await this.rows("SELECT * FROM shifts WHERE id = ? AND status = 'OPEN' AND deleted_at IS NULL LIMIT 1", [shiftId]);
      if (!shiftRows[0]) throw new Error("El turno ya esta cerrado o no existe.");
      const shift = shiftFromRow(shiftRows[0]);
      const summary = summarizeShift(shift, await this.querySaleDetails(shiftId));
      const now = Date.now();
      await this.run(
        "UPDATE shifts SET closed_at = ?, expected_cup_cash = ?, expected_transfer = ?, counted_cup_cash = ?, counted_transfer = ?, notes = ?, status = 'CLOSED', updated_at = ? WHERE id = ?",
        [now, summary.expected_cup_cash, summary.expected_transfer, countedCashCUP, countedTransferCUP, notes.trim().slice(0, 500), now, shiftId],
        true,
      );
      const closedRows = await this.rows("SELECT * FROM shifts WHERE id = ?", [shiftId]);
      return shiftFromRow(closedRows[0]);
    });
  }

  async createSale(lines: SaleLineInput[], payment: SalePaymentInput): Promise<SaleDetails> {
    if (lines.length === 0) throw new Error("Agrega al menos un producto antes de cobrar.");
    const quantities = new Map<string, number>();
    lines.forEach((line) => {
      assertPositiveQuantity(line.quantity);
      quantities.set(line.product_id, (quantities.get(line.product_id) ?? 0) + line.quantity);
    });
    return this.atomic(async () => {
      const shiftRows = await this.rows("SELECT * FROM shifts WHERE status = 'OPEN' AND deleted_at IS NULL ORDER BY opened_at DESC LIMIT 1");
      if (!shiftRows[0]) throw new Error("Abre un turno antes de registrar ventas.");
      const shift = shiftFromRow(shiftRows[0]);
      const selected: Array<{ product: Product; quantity: number; price: number }> = [];
      let total = 0;
      for (const [productId, quantity] of quantities) {
        const productRows = await this.rows("SELECT * FROM products WHERE id = ? AND active = 1 AND deleted_at IS NULL LIMIT 1", [productId]);
        if (!productRows[0]) throw new Error("Uno de los productos ya no esta disponible.");
        const product = productFromRow(productRows[0]);
        if (product.stock < quantity) throw new Error(`Stock insuficiente para ${product.name}.`);
        const price = sellingPriceCUP(product.cost_cup, product.margin_percent, product.manual_price_cup);
        total += price * quantity;
        selected.push({ product, quantity, price });
      }
      const breakdown = calculatePayments(total, payment.cash_received_cup, payment.transfer_amount_cup, payment.transaction_number);
      const settings = await this.getSettings();
      const timestamp = Date.now();
      const sale: Sale = {
        ...baseFor(settings.device_id, timestamp),
        shift_id: shift.id,
        total_cup: total,
        change_given_cup: breakdown.change_given_cup,
        status: "COMPLETED",
      };
      const items: SaleItem[] = selected.map(({ product, quantity, price }) => ({
        ...baseFor(settings.device_id, timestamp),
        sale_id: sale.id,
        product_id: product.id,
        product_name: product.name,
        quantity,
        unit_price_cup: price,
        unit_cost_cup: product.cost_cup,
      }));
      const payments: SalePayment[] = [];
      if (payment.cash_received_cup > 0) payments.push({
        ...baseFor(settings.device_id, timestamp),
        sale_id: sale.id,
        method: "CUP_CASH",
        amount_cup: payment.cash_received_cup,
        transaction_number: null,
      });
      if (payment.transfer_amount_cup > 0) payments.push({
        ...baseFor(settings.device_id, timestamp),
        sale_id: sale.id,
        method: "TRANSFER",
        amount_cup: payment.transfer_amount_cup,
        transaction_number: payment.transaction_number.trim(),
      });
      await this.insertSale(sale, true);
      for (const item of items) await this.insertItem(item, true);
      for (const record of payments) await this.insertPayment(record, true);
      for (const line of selected) {
        const result = await this.run("UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ? AND stock >= ?", [line.quantity, timestamp, line.product.id, line.quantity], true);
        if ((result.changes?.changes ?? 0) !== 1) throw new Error(`Stock insuficiente para ${line.product.name}.`);
      }
      return { ...sale, items, payments };
    });
  }

  async listSales(shiftId?: string): Promise<SaleDetails[]> {
    await this.initialize();
    return this.querySaleDetails(shiftId);
  }

  private async querySaleDetails(shiftId?: string): Promise<SaleDetails[]> {
    const salesSql = shiftId
      ? "SELECT * FROM sales WHERE shift_id = ? AND deleted_at IS NULL ORDER BY created_at DESC"
      : "SELECT * FROM sales WHERE deleted_at IS NULL ORDER BY created_at DESC";
    const sales = (await this.rows(salesSql, shiftId ? [shiftId] : [])).map(saleFromRow);
    if (sales.length === 0) return [];
    const ids = sales.map((sale) => sale.id);
    const placeholders = ids.map(() => "?").join(", ");
    const [itemsRows, paymentRows] = await Promise.all([
      this.rows(`SELECT * FROM sale_items WHERE sale_id IN (${placeholders}) AND deleted_at IS NULL`, ids),
      this.rows(`SELECT * FROM sale_payments WHERE sale_id IN (${placeholders}) AND deleted_at IS NULL`, ids),
    ]);
    const items = itemsRows.map(itemFromRow);
    const payments = paymentRows.map(paymentFromRow);
    return sales.map((sale) => ({
      ...sale,
      items: items.filter((item) => item.sale_id === sale.id),
      payments: payments.filter((payment) => payment.sale_id === sale.id),
    }));
  }

  async voidSale(id: string, ownerPin: string): Promise<void> {
    await this.verifyOwner(ownerPin);
    await this.atomic(async () => {
      const saleRows = await this.rows("SELECT * FROM sales WHERE id = ? AND status = 'COMPLETED' AND deleted_at IS NULL LIMIT 1", [id]);
      if (!saleRows[0]) throw new Error("Esta venta ya fue anulada o no existe.");
      const itemRows = await this.rows("SELECT * FROM sale_items WHERE sale_id = ? AND deleted_at IS NULL", [id]);
      for (const row of itemRows) {
        await this.run("UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?", [asNumber(row.quantity), Date.now(), asText(row.product_id)], true);
      }
      await this.run("UPDATE sales SET status = 'VOIDED', updated_at = ? WHERE id = ?", [Date.now(), id], true);
    });
  }

  async exportBackup(ownerPin: string): Promise<BackupFile> {
    await this.verifyOwner(ownerPin);
    return { application: "lagabta", schema_version: 1, exported_at: Date.now(), data: await this.getSnapshot() };
  }

  async importBackup(backup: unknown, ownerPin: string): Promise<void> {
    await this.verifyOwner(ownerPin);
    const validated = validateBackupFile(backup);
    const data = structuredClone(validated.data);
    const currentSettings = await this.getSettings();
    data.device_id = currentSettings.device_id;
    data.settings.device_id = currentSettings.device_id;
    await this.atomic(async () => {
      await this.run("DELETE FROM sale_payments", [], true);
      await this.run("DELETE FROM sale_items", [], true);
      await this.run("DELETE FROM sales", [], true);
      await this.run("DELETE FROM shifts", [], true);
      await this.run("DELETE FROM products", [], true);
      await this.run("DELETE FROM settings", [], true);
      await this.insertSettings(data.settings, true);
      for (const product of data.products) await this.insertProduct(product, true);
      for (const shift of data.shifts) await this.insertShift(shift, true);
      for (const sale of data.sales) await this.insertSale(sale, true);
      for (const item of data.sale_items) await this.insertItem(item, true);
      for (const payment of data.sale_payments) await this.insertPayment(payment, true);
    });
  }

  async markBackupComplete(): Promise<void> {
    await this.atomic(async () => {
      const now = Date.now();
      await this.run("UPDATE settings SET last_backup_at = ?, updated_at = ? WHERE deleted_at IS NULL", [now, now], true);
    });
  }

  async getSnapshot(): Promise<DatabaseSnapshot> {
    await this.initialize();
    const [settingRows, productRows, shiftRows, saleRows, itemRows, paymentRows] = await Promise.all([
      this.rows("SELECT * FROM settings WHERE deleted_at IS NULL LIMIT 1"),
      this.rows("SELECT * FROM products"),
      this.rows("SELECT * FROM shifts"),
      this.rows("SELECT * FROM sales"),
      this.rows("SELECT * FROM sale_items"),
      this.rows("SELECT * FROM sale_payments"),
    ]);
    if (!settingRows[0]) throw new Error("No se encontraron los ajustes locales.");
    const settings = settingsFromRow(settingRows[0]);
    return {
      version: 1,
      device_id: settings.device_id,
      settings,
      products: productRows.map(productFromRow),
      shifts: shiftRows.map(shiftFromRow),
      sales: saleRows.map(saleFromRow),
      sale_items: itemRows.map(itemFromRow),
      sale_payments: paymentRows.map(paymentFromRow),
    };
  }

  private detailsFromSnapshot(snapshot: DatabaseSnapshot, shiftId?: string): SaleDetails[] {
    return snapshot.sales
      .filter((sale) => !shiftId || sale.shift_id === shiftId)
      .sort((left, right) => right.created_at - left.created_at)
      .map((sale) => ({
        ...sale,
        items: snapshot.sale_items.filter((item) => item.sale_id === sale.id && !item.deleted_at),
        payments: snapshot.sale_payments.filter((payment) => payment.sale_id === sale.id && !payment.deleted_at),
      }));
  }
}