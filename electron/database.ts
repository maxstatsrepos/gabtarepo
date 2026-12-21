import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { validateBackupFile } from "../src/lib/backupValidation";
import { assertCupInteger, assertPositiveQuantity, calculatePayments, sellingPriceCUP, summarizeShift } from "../src/lib/money";
import { SQLITE_MIGRATIONS } from "../src/lib/sqliteSchema";
import { hashPin, verifyPin } from "../src/lib/security";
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
} from "../src/lib/types";

type SqliteDatabase = InstanceType<typeof Database>;
type SqlRow = Record<string, unknown>;
type SqlValue = string | number | null;

function id(): string {
  return randomUUID();
}

function text(value: unknown): string {
  return typeof value === "string" ? value : value === null || value === undefined ? "" : String(value);
}

function numeric(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function nullableNumeric(value: unknown): number | null {
  return value === null || value === undefined ? null : numeric(value);
}

function nullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : text(value);
}

function booleanValue(value: unknown): boolean {
  return value === true || value === 1;
}

function base(deviceId: string, timestamp = Date.now()) {
  return { id: id(), created_at: timestamp, updated_at: timestamp, deleted_at: null, device_id: deviceId };
}

function readBase(row: SqlRow) {
  return {
    id: text(row.id),
    created_at: numeric(row.created_at),
    updated_at: numeric(row.updated_at),
    deleted_at: nullableNumeric(row.deleted_at),
    device_id: text(row.device_id),
  };
}

function readProduct(row: SqlRow): Product {
  return {
    ...readBase(row),
    sku: nullableText(row.sku),
    name: text(row.name),
    category: text(row.category),
    cost_cup: numeric(row.cost_cup),
    margin_percent: numeric(row.margin_percent),
    manual_price_cup: nullableNumeric(row.manual_price_cup),
    stock: numeric(row.stock),
    min_stock: numeric(row.min_stock),
    active: booleanValue(row.active),
  };
}

function readSettings(row: SqlRow): Settings {
  return {
    ...readBase(row),
    business_name: text(row.business_name),
    owner_pin_hash: text(row.owner_pin_hash),
    last_backup_at: nullableNumeric(row.last_backup_at),
  };
}

function readShift(row: SqlRow): Shift {
  return {
    ...readBase(row),
    opened_at: numeric(row.opened_at),
    closed_at: nullableNumeric(row.closed_at),
    opening_cup_cash: numeric(row.opening_cup_cash),
    expected_cup_cash: numeric(row.expected_cup_cash),
    expected_transfer: numeric(row.expected_transfer),
    counted_cup_cash: nullableNumeric(row.counted_cup_cash),
    counted_transfer: nullableNumeric(row.counted_transfer),
    notes: text(row.notes),
    status: text(row.status) === "CLOSED" ? "CLOSED" : "OPEN",
  };
}

function readSale(row: SqlRow): Sale {
  return {
    ...readBase(row),
    shift_id: text(row.shift_id),
    total_cup: numeric(row.total_cup),
    change_given_cup: numeric(row.change_given_cup),
    status: text(row.status) === "VOIDED" ? "VOIDED" : "COMPLETED",
  };
}

function readItem(row: SqlRow): SaleItem {
  return {
    ...readBase(row),
    sale_id: text(row.sale_id),
    product_id: text(row.product_id),
    product_name: text(row.product_name),
    quantity: numeric(row.quantity),
    unit_price_cup: numeric(row.unit_price_cup),
    unit_cost_cup: numeric(row.unit_cost_cup),
  };
}

function readPayment(row: SqlRow): SalePayment {
  return {
    ...readBase(row),
    sale_id: text(row.sale_id),
    method: text(row.method) === "TRANSFER" ? "TRANSFER" : "CUP_CASH",
    amount_cup: numeric(row.amount_cup),
    transaction_number: nullableText(row.transaction_number),
  };
}

function requireObject(payload: unknown): Record<string, unknown> {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) throw new Error("La solicitud recibida no es valida.");
  return payload as Record<string, unknown>;
}

function requireString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string") throw new Error(`El campo ${key} no es valido.`);
  return value;
}

function requireInteger(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new Error(`El campo ${key} debe ser un entero valido.`);
  return value;
}

function parseProductDraft(value: unknown): ProductDraft {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Los datos del producto no son validos.");
  const draft = value as Record<string, unknown>;
  const manualPrice = draft.manual_price_cup;
  const sku = draft.sku;
  const idValue = draft.id;
  const name = draft.name;
  const category = draft.category;
  const cost = draft.cost_cup;
  const stock = draft.stock;
  const minimumStock = draft.min_stock;
  if (manualPrice !== null && (typeof manualPrice !== "number" || !Number.isSafeInteger(manualPrice))) throw new Error("El precio manual debe ser un entero de CUP.");
  if (sku !== null && typeof sku !== "string") throw new Error("El codigo del producto no es valido.");
  if (idValue !== undefined && typeof idValue !== "string") throw new Error("El identificador del producto no es valido.");
  if (typeof name !== "string" || typeof category !== "string") throw new Error("El nombre o categoria del producto no son validos.");
  if (typeof cost !== "number" || !Number.isSafeInteger(cost)) throw new Error("El costo debe ser un entero de CUP.");
  if (typeof stock !== "number" || !Number.isSafeInteger(stock)) throw new Error("La existencia debe ser un entero.");
  if (typeof minimumStock !== "number" || !Number.isSafeInteger(minimumStock)) throw new Error("El minimo de stock debe ser un entero.");
  if (typeof draft.margin_percent !== "number" || !Number.isSafeInteger(draft.margin_percent)) throw new Error("El margen debe ser un porcentaje entero.");
  if (typeof draft.active !== "boolean") throw new Error("El estado del producto no es valido.");
  return {
    id: idValue as string | undefined,
    sku: sku as string | null,
    name,
    category,
    cost_cup: cost,
    margin_percent: draft.margin_percent,
    manual_price_cup: manualPrice as number | null,
    stock,
    min_stock: minimumStock,
    active: draft.active,
  };
}

function parseSaleLines(value: unknown): SaleLineInput[] {
  if (!Array.isArray(value)) throw new Error("La lista de productos no es valida.");
  return value.map((entry) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) throw new Error("Hay un articulo invalido en la venta.");
    const line = entry as Record<string, unknown>;
    if (typeof line.product_id !== "string" || typeof line.quantity !== "number" || !Number.isSafeInteger(line.quantity)) {
      throw new Error("Cada articulo debe tener producto y cantidad entera.");
    }
    return { product_id: line.product_id, quantity: line.quantity };
  });
}

function parsePayment(value: unknown): SalePaymentInput {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Los datos de pago no son validos.");
  const payment = value as Record<string, unknown>;
  if (typeof payment.cash_received_cup !== "number" || !Number.isSafeInteger(payment.cash_received_cup)) throw new Error("El efectivo recibido debe ser un entero de CUP.");
  if (typeof payment.transfer_amount_cup !== "number" || !Number.isSafeInteger(payment.transfer_amount_cup)) throw new Error("La transferencia debe ser un entero de CUP.");
  if (typeof payment.transaction_number !== "string") throw new Error("El numero de transaccion no es valido.");
  return {
    cash_received_cup: payment.cash_received_cup,
    transfer_amount_cup: payment.transfer_amount_cup,
    transaction_number: payment.transaction_number,
  };
}

export class ElectronDatabase {
  constructor(private readonly database: SqliteDatabase) {}

  async initialize(): Promise<void> {
    this.database.pragma("journal_mode = WAL");
    this.database.pragma("synchronous = FULL");
    this.database.pragma("foreign_keys = ON");

    const hasMigrations = this.getRow("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'");
    const initialDeviceId = id();
    if (!hasMigrations) {
      const migration = SQLITE_MIGRATIONS[0];
      const timestamp = Date.now();
      this.transaction(() => {
        this.database.exec(migration.sql);
        this.run(
          "INSERT INTO schema_migrations (id, version, applied_at, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
          [id(), migration.version, timestamp, timestamp, timestamp, null, initialDeviceId],
        );
      });
    }

    const settingRow = this.getRow("SELECT * FROM settings WHERE deleted_at IS NULL LIMIT 1");
    const savedMigration = this.getRow("SELECT device_id FROM schema_migrations WHERE deleted_at IS NULL ORDER BY version LIMIT 1");
    const deviceId = settingRow ? text(settingRow.device_id) : savedMigration ? text(savedMigration.device_id) : initialDeviceId;
    const appliedRows = this.all("SELECT version FROM schema_migrations WHERE deleted_at IS NULL");
    const applied = new Set(appliedRows.map((row) => numeric(row.version)));
    for (const migration of SQLITE_MIGRATIONS) {
      if (applied.has(migration.version)) continue;
      const timestamp = Date.now();
      this.transaction(() => {
        this.database.exec(migration.sql);
        this.run(
          "INSERT INTO schema_migrations (id, version, applied_at, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
          [id(), migration.version, timestamp, timestamp, timestamp, null, deviceId],
        );
      });
    }

    if (!settingRow) {
      const settings: Settings = {
        ...base(deviceId),
        business_name: "La GaBta",
        owner_pin_hash: await hashPin("2468"),
        last_backup_at: null,
      };
      this.insertSettings(settings);
    }
    const count = this.getRow("SELECT COUNT(*) AS total FROM products WHERE deleted_at IS NULL");
    if (numeric(count?.total) === 0) this.seedProducts(deviceId);
  }

  private transaction<T>(operation: () => T): T {
    return this.database.transaction(operation).immediate();
  }

  private all(statement: string, values: SqlValue[] = []): SqlRow[] {
    return this.database.prepare<SqlValue[], SqlRow>(statement).all(...values);
  }

  private getRow(statement: string, values: SqlValue[] = []): SqlRow | undefined {
    return this.database.prepare<SqlValue[], SqlRow>(statement).get(...values);
  }

  private run(statement: string, values: SqlValue[] = []): void {
    this.database.prepare<SqlValue[], SqlRow>(statement).run(...values);
  }

  private getSettingsSync(): Settings {
    const row = this.getRow("SELECT * FROM settings WHERE deleted_at IS NULL LIMIT 1");
    if (!row) throw new Error("No se encontraron los ajustes locales.");
    return readSettings(row);
  }

  private async verifyOwner(pin: string): Promise<void> {
    if (!(await verifyPin(pin, this.getSettingsSync().owner_pin_hash))) throw new Error("PIN incorrecto. No se realizaron cambios.");
  }

  authorizeOwner(pin: string): Promise<void> {
    return this.verifyOwner(pin);
  }

  private insertSettings(settings: Settings): void {
    this.run(
      "INSERT INTO settings (id, business_name, owner_pin_hash, device_id, last_backup_at, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [settings.id, settings.business_name, settings.owner_pin_hash, settings.device_id, settings.last_backup_at, settings.created_at, settings.updated_at, settings.deleted_at],
    );
  }

  private insertProduct(product: Product): void {
    this.run(
      "INSERT INTO products (id, sku, name, category, cost_cup, margin_percent, manual_price_cup, stock, min_stock, active, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [product.id, product.sku, product.name, product.category, product.cost_cup, product.margin_percent, product.manual_price_cup, product.stock, product.min_stock, product.active ? 1 : 0, product.created_at, product.updated_at, product.deleted_at, product.device_id],
    );
  }

  private insertShift(shift: Shift): void {
    this.run(
      "INSERT INTO shifts (id, opened_at, closed_at, opening_cup_cash, expected_cup_cash, expected_transfer, counted_cup_cash, counted_transfer, notes, status, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [shift.id, shift.opened_at, shift.closed_at, shift.opening_cup_cash, shift.expected_cup_cash, shift.expected_transfer, shift.counted_cup_cash, shift.counted_transfer, shift.notes, shift.status, shift.created_at, shift.updated_at, shift.deleted_at, shift.device_id],
    );
  }

  private insertSale(sale: Sale): void {
    this.run(
      "INSERT INTO sales (id, shift_id, total_cup, change_given_cup, status, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [sale.id, sale.shift_id, sale.total_cup, sale.change_given_cup, sale.status, sale.created_at, sale.updated_at, sale.deleted_at, sale.device_id],
    );
  }

  private insertItem(item: SaleItem): void {
    this.run(
      "INSERT INTO sale_items (id, sale_id, product_id, product_name, quantity, unit_price_cup, unit_cost_cup, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [item.id, item.sale_id, item.product_id, item.product_name, item.quantity, item.unit_price_cup, item.unit_cost_cup, item.created_at, item.updated_at, item.deleted_at, item.device_id],
    );
  }

  private insertPayment(payment: SalePayment): void {
    this.run(
      "INSERT INTO sale_payments (id, sale_id, method, amount_cup, transaction_number, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [payment.id, payment.sale_id, payment.method, payment.amount_cup, payment.transaction_number, payment.created_at, payment.updated_at, payment.deleted_at, payment.device_id],
    );
  }

  private seedProducts(deviceId: string): void {
    const seeds: Array<Pick<Product, "sku" | "name" | "category" | "cost_cup" | "margin_percent" | "stock" | "min_stock">> = [
      { sku: "850001", name: "Agua natural 1.5 L", category: "Bebidas", cost_cup: 90, margin_percent: 45, stock: 26, min_stock: 8 },
      { sku: "850002", name: "Refresco cola 500 ml", category: "Bebidas", cost_cup: 180, margin_percent: 40, stock: 18, min_stock: 6 },
      { sku: "850003", name: "Cafe molido 250 g", category: "Despensa", cost_cup: 520, margin_percent: 35, stock: 12, min_stock: 4 },
      { sku: "850004", name: "Arroz selecto 1 kg", category: "Despensa", cost_cup: 340, margin_percent: 28, stock: 22, min_stock: 8 },
      { sku: "850005", name: "Jabon de baño", category: "Higiene", cost_cup: 230, margin_percent: 38, stock: 15, min_stock: 5 },
      { sku: "850006", name: "Detergente 500 g", category: "Hogar", cost_cup: 460, margin_percent: 32, stock: 3, min_stock: 5 },
      { sku: "850007", name: "Galletas de soda", category: "Despensa", cost_cup: 125, margin_percent: 40, stock: 31, min_stock: 10 },
      { sku: "850008", name: "Leche en polvo 400 g", category: "Despensa", cost_cup: 890, margin_percent: 25, stock: 6, min_stock: 6 },
    ];
    this.transaction(() => {
      const timestamp = Date.now();
      seeds.forEach((seed) => this.insertProduct({
        ...base(deviceId, timestamp),
        ...seed,
        manual_price_cup: null,
        active: true,
      }));
    });
  }

  async settings(): Promise<Settings> {
    return this.getSettingsSync();
  }

  async renameBusiness(name: string, ownerPin: string): Promise<Settings> {
    await this.verifyOwner(ownerPin);
    const cleaned = name.trim();
    if (cleaned.length < 2 || cleaned.length > 60) throw new Error("El nombre debe tener entre 2 y 60 caracteres.");
    this.run("UPDATE settings SET business_name = ?, updated_at = ? WHERE deleted_at IS NULL", [cleaned, Date.now()]);
    return this.getSettingsSync();
  }

  async changePin(currentPin: string, nextPin: string): Promise<void> {
    await this.verifyOwner(currentPin);
    const pinHash = await hashPin(nextPin);
    this.run("UPDATE settings SET owner_pin_hash = ?, updated_at = ? WHERE deleted_at IS NULL", [pinHash, Date.now()]);
  }

  products(): Product[] {
    return this.all("SELECT * FROM products WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE").map(readProduct);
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
    return this.transaction(() => {
      const current = this.getSettingsSync();
      const duplicate = sku ? this.getRow("SELECT id FROM products WHERE sku = ? COLLATE NOCASE AND id != ? AND deleted_at IS NULL LIMIT 1", [sku, draft.id ?? ""]) : undefined;
      if (duplicate) throw new Error("Ese codigo ya esta asignado a otro producto.");
      const timestamp = Date.now();
      if (draft.id) {
        const existing = this.getRow("SELECT * FROM products WHERE id = ? AND deleted_at IS NULL", [draft.id]);
        if (!existing) throw new Error("No se encontro el producto que quieres editar.");
        this.run("UPDATE products SET sku = ?, name = ?, category = ?, cost_cup = ?, margin_percent = ?, manual_price_cup = ?, stock = ?, min_stock = ?, active = ?, updated_at = ? WHERE id = ?", [sku, name, category, draft.cost_cup, draft.margin_percent, draft.manual_price_cup, draft.stock, draft.min_stock, draft.active ? 1 : 0, timestamp, draft.id]);
        return readProduct(this.getRow("SELECT * FROM products WHERE id = ?", [draft.id]) as SqlRow);
      }
      const product: Product = {
        ...base(current.device_id, timestamp),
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
      this.insertProduct(product);
      return product;
    });
  }

  async removeProduct(productId: string, ownerPin: string): Promise<void> {
    await this.verifyOwner(ownerPin);
    const now = Date.now();
    const result = this.database.prepare<SqlValue[], SqlRow>("UPDATE products SET deleted_at = ?, updated_at = ?, active = 0 WHERE id = ? AND deleted_at IS NULL").run(now, now, productId);
    if (result.changes === 0) throw new Error("No se encontro el producto.");
  }

  async adjustProductStock(productId: string, change: number, ownerPin: string): Promise<Product> {
    await this.verifyOwner(ownerPin);
    if (!Number.isSafeInteger(change) || change === 0) throw new Error("El ajuste debe ser un entero distinto de cero.");
    return this.transaction(() => {
      const row = this.getRow("SELECT * FROM products WHERE id = ? AND deleted_at IS NULL", [productId]);
      if (!row) throw new Error("No se encontro el producto.");
      const product = readProduct(row);
      if (product.stock + change < 0) throw new Error("La existencia no puede quedar por debajo de cero.");
      this.run("UPDATE products SET stock = ?, updated_at = ? WHERE id = ?", [product.stock + change, Date.now(), productId]);
      return readProduct(this.getRow("SELECT * FROM products WHERE id = ?", [productId]) as SqlRow);
    });
  }

  activeShift(): Shift | null {
    const row = this.getRow("SELECT * FROM shifts WHERE status = 'OPEN' AND deleted_at IS NULL ORDER BY opened_at DESC LIMIT 1");
    return row ? readShift(row) : null;
  }

  shifts(): Shift[] {
    return this.all("SELECT * FROM shifts WHERE deleted_at IS NULL ORDER BY opened_at DESC").map(readShift);
  }

  openShift(openingCashCUP: number): Shift {
    assertCupInteger(openingCashCUP, "El fondo inicial");
    return this.transaction(() => {
      if (this.getRow("SELECT id FROM shifts WHERE status = 'OPEN' AND deleted_at IS NULL LIMIT 1")) throw new Error("Ya existe un turno abierto. Cierra ese turno antes de abrir otro.");
      const timestamp = Date.now();
      const shift: Shift = {
        ...base(this.getSettingsSync().device_id, timestamp),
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
      this.insertShift(shift);
      return shift;
    });
  }

  private saleDetails(shiftId?: string): SaleDetails[] {
    const sales = (shiftId
      ? this.all("SELECT * FROM sales WHERE shift_id = ? AND deleted_at IS NULL ORDER BY created_at DESC", [shiftId])
      : this.all("SELECT * FROM sales WHERE deleted_at IS NULL ORDER BY created_at DESC"))
      .map(readSale);
    if (sales.length === 0) return [];
    const ids = sales.map((sale) => sale.id);
    const marks = ids.map(() => "?").join(", ");
    const items = this.all(`SELECT * FROM sale_items WHERE sale_id IN (${marks}) AND deleted_at IS NULL`, ids).map(readItem);
    const payments = this.all(`SELECT * FROM sale_payments WHERE sale_id IN (${marks}) AND deleted_at IS NULL`, ids).map(readPayment);
    return sales.map((sale) => ({
      ...sale,
      items: items.filter((item) => item.sale_id === sale.id),
      payments: payments.filter((payment) => payment.sale_id === sale.id),
    }));
  }

  shiftSummary(shiftId: string): ShiftSummary {
    const row = this.getRow("SELECT * FROM shifts WHERE id = ?", [shiftId]);
    if (!row) throw new Error("No se encontro el turno.");
    return summarizeShift(readShift(row), this.saleDetails(shiftId));
  }

  closeShift(shiftId: string, countedCashCUP: number, countedTransferCUP: number, notes: string): Shift {
    assertCupInteger(countedCashCUP, "El efectivo contado");
    assertCupInteger(countedTransferCUP, "La transferencia contada");
    return this.transaction(() => {
      const row = this.getRow("SELECT * FROM shifts WHERE id = ? AND status = 'OPEN' AND deleted_at IS NULL", [shiftId]);
      if (!row) throw new Error("El turno ya esta cerrado o no existe.");
      const shift = readShift(row);
      const summary = summarizeShift(shift, this.saleDetails(shiftId));
      const now = Date.now();
      this.run("UPDATE shifts SET closed_at = ?, expected_cup_cash = ?, expected_transfer = ?, counted_cup_cash = ?, counted_transfer = ?, notes = ?, status = 'CLOSED', updated_at = ? WHERE id = ?", [now, summary.expected_cup_cash, summary.expected_transfer, countedCashCUP, countedTransferCUP, notes.trim().slice(0, 500), now, shiftId]);
      return readShift(this.getRow("SELECT * FROM shifts WHERE id = ?", [shiftId]) as SqlRow);
    });
  }

  createSale(lines: SaleLineInput[], payment: SalePaymentInput): SaleDetails {
    if (lines.length === 0) throw new Error("Agrega al menos un producto antes de cobrar.");
    const quantities = new Map<string, number>();
    lines.forEach((line) => {
      assertPositiveQuantity(line.quantity);
      quantities.set(line.product_id, (quantities.get(line.product_id) ?? 0) + line.quantity);
    });
    return this.transaction(() => {
      const shift = this.activeShift();
      if (!shift) throw new Error("Abre un turno antes de registrar ventas.");
      const selected: Array<{ product: Product; quantity: number; price: number }> = [];
      let total = 0;
      quantities.forEach((quantity, productId) => {
        const row = this.getRow("SELECT * FROM products WHERE id = ? AND active = 1 AND deleted_at IS NULL", [productId]);
        if (!row) throw new Error("Uno de los productos ya no esta disponible.");
        const product = readProduct(row);
        if (product.stock < quantity) throw new Error(`Stock insuficiente para ${product.name}.`);
        const price = sellingPriceCUP(product.cost_cup, product.margin_percent, product.manual_price_cup);
        total += price * quantity;
        selected.push({ product, quantity, price });
      });
      const breakdown = calculatePayments(total, payment.cash_received_cup, payment.transfer_amount_cup, payment.transaction_number);
      const timestamp = Date.now();
      const deviceId = this.getSettingsSync().device_id;
      const sale: Sale = {
        ...base(deviceId, timestamp),
        shift_id: shift.id,
        total_cup: total,
        change_given_cup: breakdown.change_given_cup,
        status: "COMPLETED",
      };
      const items: SaleItem[] = selected.map(({ product, quantity, price }) => ({
        ...base(deviceId, timestamp),
        sale_id: sale.id,
        product_id: product.id,
        product_name: product.name,
        quantity,
        unit_price_cup: price,
        unit_cost_cup: product.cost_cup,
      }));
      const payments: SalePayment[] = [];
      if (payment.cash_received_cup > 0) payments.push({
        ...base(deviceId, timestamp), sale_id: sale.id, method: "CUP_CASH", amount_cup: payment.cash_received_cup, transaction_number: null,
      });
      if (payment.transfer_amount_cup > 0) payments.push({
        ...base(deviceId, timestamp), sale_id: sale.id, method: "TRANSFER", amount_cup: payment.transfer_amount_cup, transaction_number: payment.transaction_number.trim(),
      });
      this.insertSale(sale);
      items.forEach((item) => this.insertItem(item));
      payments.forEach((record) => this.insertPayment(record));
      selected.forEach(({ product, quantity }) => {
        const result = this.database.prepare<SqlValue[], SqlRow>("UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ? AND stock >= ?").run(quantity, timestamp, product.id, quantity);
        if (result.changes !== 1) throw new Error(`Stock insuficiente para ${product.name}.`);
      });
      return { ...sale, items, payments };
    });
  }

  sales(shiftId?: string): SaleDetails[] {
    return this.saleDetails(shiftId);
  }

  async voidSale(saleId: string, ownerPin: string): Promise<void> {
    await this.verifyOwner(ownerPin);
    this.transaction(() => {
      const row = this.getRow("SELECT * FROM sales WHERE id = ? AND status = 'COMPLETED' AND deleted_at IS NULL", [saleId]);
      if (!row) throw new Error("Esta venta ya fue anulada o no existe.");
      const items = this.all("SELECT * FROM sale_items WHERE sale_id = ? AND deleted_at IS NULL", [saleId]);
      items.forEach((item) => this.run("UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?", [numeric(item.quantity), Date.now(), text(item.product_id)]));
      this.run("UPDATE sales SET status = 'VOIDED', updated_at = ? WHERE id = ?", [Date.now(), saleId]);
    });
  }

  async backup(ownerPin: string): Promise<BackupFile> {
    await this.verifyOwner(ownerPin);
    return { application: "lagabta", schema_version: 1, exported_at: Date.now(), data: this.snapshot() };
  }

  snapshot(): DatabaseSnapshot {
    const settings = this.getSettingsSync();
    return {
      version: 1,
      device_id: settings.device_id,
      settings,
      products: this.all("SELECT * FROM products").map(readProduct),
      shifts: this.all("SELECT * FROM shifts").map(readShift),
      sales: this.all("SELECT * FROM sales").map(readSale),
      sale_items: this.all("SELECT * FROM sale_items").map(readItem),
      sale_payments: this.all("SELECT * FROM sale_payments").map(readPayment),
    };
  }

  async restore(backupInput: unknown, ownerPin: string): Promise<void> {
    await this.verifyOwner(ownerPin);
    const validated = validateBackupFile(backupInput);
    const snapshot = structuredClone(validated.data);
    snapshot.device_id = this.getSettingsSync().device_id;
    snapshot.settings.device_id = snapshot.device_id;
    this.transaction(() => {
      this.run("DELETE FROM sale_payments");
      this.run("DELETE FROM sale_items");
      this.run("DELETE FROM sales");
      this.run("DELETE FROM shifts");
      this.run("DELETE FROM products");
      this.run("DELETE FROM settings");
      this.insertSettings(snapshot.settings);
      snapshot.products.forEach((product) => this.insertProduct(product));
      snapshot.shifts.forEach((shift) => this.insertShift(shift));
      snapshot.sales.forEach((sale) => this.insertSale(sale));
      snapshot.sale_items.forEach((item) => this.insertItem(item));
      snapshot.sale_payments.forEach((payment) => this.insertPayment(payment));
    });
  }

  markBackup(): void {
    const now = Date.now();
    this.run("UPDATE settings SET last_backup_at = ?, updated_at = ? WHERE deleted_at IS NULL", [now, now]);
  }

  async dispatch(command: string, payload?: unknown): Promise<unknown> {
    switch (command) {
      case "database:ready": return undefined;
      case "settings:get": return this.settings();
      case "settings:name": {
        const value = requireObject(payload);
        return this.renameBusiness(requireString(value, "name"), requireString(value, "ownerPin"));
      }
      case "settings:pin": {
        const value = requireObject(payload);
        return this.changePin(requireString(value, "currentPin"), requireString(value, "nextPin"));
      }
      case "products:list": return this.products();
      case "products:save": {
        const value = requireObject(payload);
        return this.saveProduct(parseProductDraft(value.draft), requireString(value, "ownerPin"));
      }
      case "products:delete": {
        const value = requireObject(payload);
        return this.removeProduct(requireString(value, "id"), requireString(value, "ownerPin"));
      }
      case "products:stock": {
        const value = requireObject(payload);
        return this.adjustProductStock(requireString(value, "id"), requireInteger(value, "change"), requireString(value, "ownerPin"));
      }
      case "shifts:active": return this.activeShift();
      case "shifts:list": return this.shifts();
      case "shifts:open": return this.openShift(requireInteger(requireObject(payload), "openingCashCUP"));
      case "shifts:summary": return this.shiftSummary(requireString(requireObject(payload), "shiftId"));
      case "shifts:close": {
        const value = requireObject(payload);
        return this.closeShift(
          requireString(value, "shiftId"),
          requireInteger(value, "countedCashCUP"),
          requireInteger(value, "countedTransferCUP"),
          requireString(value, "notes"),
        );
      }
      case "sales:create": {
        const value = requireObject(payload);
        return this.createSale(parseSaleLines(value.lines), parsePayment(value.payment));
      }
      case "sales:list": {
        const value = payload === undefined ? {} : requireObject(payload);
        const shiftId = typeof value.shiftId === "string" ? value.shiftId : undefined;
        return this.sales(shiftId);
      }
      case "sales:void": {
        const value = requireObject(payload);
        return this.voidSale(requireString(value, "id"), requireString(value, "ownerPin"));
      }
      case "backup:export": return this.backup(requireString(requireObject(payload), "ownerPin"));
      case "backup:import": {
        const value = requireObject(payload);
        return this.restore(value.backup, requireString(value, "ownerPin"));
      }
      case "backup:mark": this.markBackup(); return undefined;
      default: throw new Error("La operacion solicitada no esta permitida.");
    }
  }

  close(): void {
    if (this.database.open) this.database.close();
  }

  async createDatabaseBackup(destination: string): Promise<void> {
    await this.database.backup(destination);
  }
}
