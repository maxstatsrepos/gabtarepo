import { assertCupInteger, assertPositiveQuantity } from "./money";
import { isBackupFile } from "./repository";
import type { BackupFile, DatabaseSnapshot } from "./types";

type UnknownRecord = Record<string, unknown>;

const MIN_PIN_ITERATIONS = 50_000;
const MAX_PIN_ITERATIONS = 2_000_000;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUuidV4(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function requireText(value: unknown, label: string): asserts value is string {
  if (typeof value !== "string" || value.trim().length === 0) throw new Error(`El respaldo contiene un campo vacio: ${label}.`);
}

function requireTimestamp(value: unknown, label: string, nullable = false): void {
  if (nullable && value === null) return;
  if (!Number.isSafeInteger(value) || Number(value) < 0) throw new Error(`El respaldo contiene una fecha no valida: ${label}.`);
}

function requireCup(value: unknown, label: string): asserts value is number {
  if (typeof value !== "number") throw new Error(`El respaldo contiene un monto no entero: ${label}.`);
  assertCupInteger(value, label);
}

function requireQuantity(value: unknown): asserts value is number {
  if (typeof value !== "number") throw new Error("El respaldo contiene una cantidad no entera.");
  assertPositiveQuantity(value);
}

function requireBaseRecord(record: UnknownRecord, label: string): void {
  if (!isUuidV4(record.id)) throw new Error(`El respaldo contiene un UUID v4 invalido: ${label}.id.`);
  if (!isUuidV4(record.device_id)) throw new Error(`El respaldo contiene un UUID de dispositivo invalido: ${label}.device_id.`);
  requireTimestamp(record.created_at, `${label}.created_at`);
  requireTimestamp(record.updated_at, `${label}.updated_at`);
  requireTimestamp(record.deleted_at, `${label}.deleted_at`, true);

  const createdAt = record.created_at as number;
  const updatedAt = record.updated_at as number;
  if (updatedAt < createdAt) {
    throw new Error(`El respaldo tiene fechas incoherentes: ${label}.updated_at < created_at.`);
  }
  if (record.deleted_at !== null && (record.deleted_at as number) < createdAt) {
    throw new Error(`El respaldo tiene fechas incoherentes: ${label}.deleted_at < created_at.`);
  }
}

export function validateBackupSnapshot(snapshot: DatabaseSnapshot): void {
  if (!isRecord(snapshot) || snapshot.version !== 1) throw new Error("La version del respaldo no es compatible.");
  if (!isUuidV4(snapshot.device_id)) throw new Error("El respaldo contiene un UUID de dispositivo invalido.");
  if (!isRecord(snapshot.settings)) throw new Error("El respaldo no contiene configuracion valida.");
  requireBaseRecord(snapshot.settings, "settings");
  if (typeof snapshot.settings.id !== "string") {
    throw new Error("El respaldo no contiene un identificador de configuracion valido.");
  }
  if (typeof (snapshot.settings as unknown as UnknownRecord).seeded !== "boolean") {
    (snapshot.settings as unknown as UnknownRecord).seeded = true;
  }
  requireText(snapshot.settings.business_name, "settings.business_name");
  requireText(snapshot.settings.owner_pin_hash, "settings.owner_pin_hash");
  const pinHashParts = snapshot.settings.owner_pin_hash.split("$");
  if (pinHashParts.length !== 4 || pinHashParts[0] !== "pbkdf2" || !pinHashParts[2] || !pinHashParts[3]) {
    throw new Error("El respaldo no contiene una proteccion de PIN compatible.");
  }
  const pinIterations = Number(pinHashParts[1]);
  if (!Number.isSafeInteger(pinIterations) || pinIterations < MIN_PIN_ITERATIONS || pinIterations > MAX_PIN_ITERATIONS) {
    throw new Error("El respaldo no contiene una proteccion de PIN compatible.");
  }
  requireTimestamp(snapshot.settings.last_backup_at, "settings.last_backup_at", true);

  const records: Array<{ value: unknown; label: string }> = [
    ...snapshot.products.map((value, index) => ({ value, label: `products[${index}]` })),
    ...snapshot.shifts.map((value, index) => ({ value, label: `shifts[${index}]` })),
    ...snapshot.sales.map((value, index) => ({ value, label: `sales[${index}]` })),
    ...snapshot.sale_items.map((value, index) => ({ value, label: `sale_items[${index}]` })),
    ...snapshot.sale_payments.map((value, index) => ({ value, label: `sale_payments[${index}]` })),
  ];
  const ids = new Set<string>([snapshot.settings.id]);
  records.forEach(({ value, label }) => {
    if (!isRecord(value)) throw new Error(`El respaldo contiene un registro invalido en ${label}.`);
    requireBaseRecord(value, label);
    const id = value.id as string;
    if (ids.has(id)) throw new Error("El respaldo contiene identificadores duplicados.");
    ids.add(id);
  });

  const productIds = new Set<string>();
  const activeSkus = new Set<string>();
  snapshot.products.forEach((value, index) => {
    const product = value as unknown as UnknownRecord;
    productIds.add(String(product.id));
    requireText(product.name, `products[${index}].name`);
    requireText(product.category, `products[${index}].category`);
    if (product.sku !== null && typeof product.sku !== "string") throw new Error("El respaldo tiene un codigo SKU invalido.");
    if (typeof product.sku === "string" && product.sku.trim() && product.deleted_at === null) {
      const sku = product.sku.trim().toLowerCase();
      if (activeSkus.has(sku)) throw new Error("El respaldo repite un codigo de barras activo.");
      activeSkus.add(sku);
    }
    requireCup(product.cost_cup, "El costo del respaldo");
    requireCup(product.stock, "La existencia del respaldo");
    requireCup(product.min_stock, "El minimo de stock del respaldo");
    if (!Number.isSafeInteger(product.margin_percent) || Number(product.margin_percent) < 0) throw new Error("El respaldo tiene un margen invalido.");
    if (product.manual_price_cup !== null) requireCup(product.manual_price_cup, "El precio manual del respaldo");
    if (typeof product.active !== "boolean") throw new Error("El respaldo tiene un estado de producto invalido.");
  });

  const shiftIds = new Set<string>();
  let openShifts = 0;
  snapshot.shifts.forEach((value, index) => {
    const shift = value as unknown as UnknownRecord;
    shiftIds.add(String(shift.id));
    requireTimestamp(shift.opened_at, `shifts[${index}].opened_at`);
    requireTimestamp(shift.closed_at, `shifts[${index}].closed_at`, true);
    if (shift.closed_at !== null && (shift.closed_at as number) < (shift.opened_at as number)) {
      throw new Error("El respaldo contiene un turno cerrado antes de abrirse.");
    }
    requireCup(shift.opening_cup_cash, "El fondo inicial del respaldo");
    requireCup(shift.expected_cup_cash, "El efectivo esperado del respaldo");
    requireCup(shift.expected_transfer, "La transferencia esperada del respaldo");
    if (shift.counted_cup_cash !== null) requireCup(shift.counted_cup_cash, "El efectivo contado del respaldo");
    if (shift.counted_transfer !== null) requireCup(shift.counted_transfer, "La transferencia contada del respaldo");
    if (shift.status !== "OPEN" && shift.status !== "CLOSED") throw new Error("El respaldo contiene un estado de turno invalido.");
    if (shift.status === "OPEN") openShifts += 1;
  });
  if (openShifts > 1) throw new Error("El respaldo contiene mas de un turno abierto.");

  const saleIds = new Set<string>();
  snapshot.sales.forEach((value, index) => {
    const sale = value as unknown as UnknownRecord;
    saleIds.add(String(sale.id));
    requireText(sale.shift_id, `sales[${index}].shift_id`);
    if (!shiftIds.has(String(sale.shift_id))) throw new Error("El respaldo tiene una venta sin turno asociado.");
    requireCup(sale.total_cup, "El total de la venta del respaldo");
    requireCup(sale.change_given_cup, "El vuelto del respaldo");
    if (sale.total_cup <= 0 || (sale.status !== "COMPLETED" && sale.status !== "VOIDED")) {
      throw new Error("El respaldo contiene una venta invalida.");
    }
  });

  snapshot.sale_items.forEach((value, index) => {
    const item = value as unknown as UnknownRecord;
    requireText(item.sale_id, `sale_items[${index}].sale_id`);
    requireText(item.product_id, `sale_items[${index}].product_id`);
    requireText(item.product_name, `sale_items[${index}].product_name`);
    if (!saleIds.has(String(item.sale_id))) throw new Error("El respaldo contiene un articulo sin venta asociada.");
    if (!productIds.has(String(item.product_id))) throw new Error("El respaldo contiene un articulo sin producto historico asociado.");
    requireQuantity(item.quantity);
    requireCup(item.unit_price_cup, "El precio historico del respaldo");
    requireCup(item.unit_cost_cup, "El costo historico del respaldo");
  });

  snapshot.sale_payments.forEach((value, index) => {
    const payment = value as unknown as UnknownRecord;
    requireText(payment.sale_id, `sale_payments[${index}].sale_id`);
    if (!saleIds.has(String(payment.sale_id))) throw new Error("El respaldo contiene un pago sin venta asociada.");
    if (payment.method !== "CUP_CASH" && payment.method !== "TRANSFER") throw new Error("El respaldo contiene un metodo de pago invalido.");
    requireCup(payment.amount_cup, "El pago del respaldo");
    if (payment.amount_cup <= 0) throw new Error("El respaldo contiene un pago sin monto.");
    if (payment.method === "TRANSFER") requireText(payment.transaction_number, "numero de transaccion");
    if (payment.method === "CUP_CASH" && payment.transaction_number !== null) throw new Error("El pago en efectivo no debe incluir referencia de transferencia.");
  });

  snapshot.sales.forEach((sale) => {
    const saleItems = snapshot.sale_items.filter((item) => item.sale_id === sale.id);
    const salePayments = snapshot.sale_payments.filter((payment) => payment.sale_id === sale.id);
    const itemTotal = saleItems.reduce((sum, item) => sum + item.unit_price_cup * item.quantity, 0);
    const cashReceived = salePayments
      .filter((payment) => payment.method === "CUP_CASH")
      .reduce((sum, payment) => sum + payment.amount_cup, 0);
    const transferReceived = salePayments
      .filter((payment) => payment.method === "TRANSFER")
      .reduce((sum, payment) => sum + payment.amount_cup, 0);
    const methods = new Set(salePayments.map((payment) => payment.method));
    if (!Number.isSafeInteger(itemTotal) || itemTotal !== sale.total_cup) throw new Error("El respaldo tiene una venta cuyo total no coincide con sus articulos.");
    if (salePayments.length === 0 || methods.size !== salePayments.length) throw new Error("El respaldo tiene una venta sin pagos o con metodos duplicados.");
    if (cashReceived < sale.change_given_cup || cashReceived - sale.change_given_cup + transferReceived !== sale.total_cup) {
      throw new Error("El respaldo tiene pagos que no cuadran con el total de una venta.");
    }
  });
}

export function validateBackupFile(value: unknown): BackupFile {
  if (!isBackupFile(value)) throw new Error("El archivo no es un respaldo valido de L´GaVeta.");
  if (!Number.isSafeInteger(value.exported_at) || value.exported_at < 0) throw new Error("El respaldo contiene una fecha de exportacion invalida.");
  validateBackupSnapshot(value.data);
  return value;
}
