"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// electron/main.ts
var import_electron = require("electron");
var import_better_sqlite3 = __toESM(require("better-sqlite3"), 1);
var import_node_fs = require("node:fs");
var import_node_path = require("node:path");

// electron/database.ts
var import_node_crypto = require("node:crypto");

// src/lib/money.ts
function assertCupInteger(value, label = "El monto") {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} debe ser un entero de CUP mayor o igual a cero.`);
  }
  return value;
}
function assertPositiveQuantity(value) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error("La cantidad debe ser un entero mayor que cero.");
  }
  return value;
}
function sellingPriceCUP(costCUP, marginPercent, manualPriceCUP) {
  assertCupInteger(costCUP, "El costo");
  if (!Number.isFinite(marginPercent) || marginPercent < 0) {
    throw new Error("El margen debe ser un porcentaje valido mayor o igual a cero.");
  }
  if (manualPriceCUP !== null) return assertCupInteger(manualPriceCUP, "El precio manual");
  return Math.ceil(costCUP * (1 + marginPercent / 100));
}
function calculatePayments(totalCUP, cashReceivedCUP, transferAmountCUP, transactionNumber) {
  assertCupInteger(totalCUP, "El total");
  assertCupInteger(cashReceivedCUP, "El efectivo recibido");
  assertCupInteger(transferAmountCUP, "La transferencia");
  if (totalCUP <= 0) throw new Error("La venta debe tener un total mayor que cero.");
  if (transferAmountCUP > totalCUP) {
    throw new Error("La transferencia no puede superar el total de la venta.");
  }
  if (transferAmountCUP > 0 && transactionNumber.trim().length === 0) {
    throw new Error("Escribe el numero de transaccion de la transferencia.");
  }
  const amountDueCUP = totalCUP - transferAmountCUP;
  if (cashReceivedCUP < amountDueCUP) {
    throw new Error(`Faltan ${totalCUP - transferAmountCUP - cashReceivedCUP} CUP por cobrar.`);
  }
  return {
    cash_received_cup: cashReceivedCUP,
    cash_applied_cup: amountDueCUP,
    transfer_amount_cup: transferAmountCUP,
    change_given_cup: cashReceivedCUP - amountDueCUP,
    amount_due_cup: amountDueCUP
  };
}
function summarizeShift(shift, sales) {
  const activeSales = sales.filter((sale) => sale.status === "COMPLETED");
  const cashReceived = activeSales.reduce(
    (sum, sale) => sum + sale.payments.filter((payment) => payment.method === "CUP_CASH").reduce((paymentSum, payment) => paymentSum + payment.amount_cup, 0),
    0
  );
  const changeGiven = activeSales.reduce((sum, sale) => sum + sale.change_given_cup, 0);
  const transfer = activeSales.reduce(
    (sum, sale) => sum + sale.payments.filter((payment) => payment.method === "TRANSFER").reduce((paymentSum, payment) => paymentSum + payment.amount_cup, 0),
    0
  );
  const totalSold = activeSales.reduce((sum, sale) => sum + sale.total_cup, 0);
  const profit = activeSales.reduce(
    (sum, sale) => sum + sale.items.reduce(
      (itemSum, item) => itemSum + (item.unit_price_cup - item.unit_cost_cup) * item.quantity,
      0
    ),
    0
  );
  return {
    shift_id: shift.id,
    sales_count: activeSales.length,
    total_sold_cup: totalSold,
    cash_received_cup: cashReceived,
    change_given_cup: changeGiven,
    expected_cup_cash: shift.opening_cup_cash + cashReceived - changeGiven,
    expected_transfer: transfer,
    estimated_profit_cup: profit
  };
}

// src/lib/repository.ts
function isBackupFile(value) {
  if (!value || typeof value !== "object") return false;
  const candidate = value;
  const data = candidate.data;
  return candidate.application === "lagabta" && candidate.schema_version === 1 && typeof candidate.exported_at === "number" && !!data && data.version === 1 && typeof data.device_id === "string" && !!data.settings && Array.isArray(data.products) && Array.isArray(data.shifts) && Array.isArray(data.sales) && Array.isArray(data.sale_items) && Array.isArray(data.sale_payments);
}

// src/lib/backupValidation.ts
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isUuidV4(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function requireText(value, label) {
  if (typeof value !== "string" || value.trim().length === 0) throw new Error(`El respaldo contiene un campo vacio: ${label}.`);
}
function requireTimestamp(value, label, nullable = false) {
  if (nullable && value === null) return;
  if (!Number.isSafeInteger(value) || Number(value) < 0) throw new Error(`El respaldo contiene una fecha no valida: ${label}.`);
}
function requireCup(value, label) {
  if (typeof value !== "number") throw new Error(`El respaldo contiene un monto no entero: ${label}.`);
  assertCupInteger(value, label);
}
function requireQuantity(value) {
  if (typeof value !== "number") throw new Error("El respaldo contiene una cantidad no entera.");
  assertPositiveQuantity(value);
}
function requireBaseRecord(record, label) {
  if (!isUuidV4(record.id)) throw new Error(`El respaldo contiene un UUID v4 invalido: ${label}.id.`);
  if (!isUuidV4(record.device_id)) throw new Error(`El respaldo contiene un UUID de dispositivo invalido: ${label}.device_id.`);
  requireTimestamp(record.created_at, `${label}.created_at`);
  requireTimestamp(record.updated_at, `${label}.updated_at`);
  requireTimestamp(record.deleted_at, `${label}.deleted_at`, true);
}
function validateBackupSnapshot(snapshot) {
  if (!isRecord(snapshot) || snapshot.version !== 1) throw new Error("La version del respaldo no es compatible.");
  if (!isUuidV4(snapshot.device_id)) throw new Error("El respaldo contiene un UUID de dispositivo invalido.");
  if (!isRecord(snapshot.settings)) throw new Error("El respaldo no contiene configuracion valida.");
  requireBaseRecord(snapshot.settings, "settings");
  requireText(snapshot.settings.business_name, "settings.business_name");
  requireText(snapshot.settings.owner_pin_hash, "settings.owner_pin_hash");
  const pinHashParts = snapshot.settings.owner_pin_hash.split("$");
  if (pinHashParts.length !== 4 || pinHashParts[0] !== "pbkdf2" || pinHashParts[1] !== "100000" || !pinHashParts[2] || !pinHashParts[3]) {
    throw new Error("El respaldo no contiene una proteccion de PIN compatible.");
  }
  requireTimestamp(snapshot.settings.last_backup_at, "settings.last_backup_at", true);
  const records = [
    ...snapshot.products.map((value, index) => ({ value, label: `products[${index}]` })),
    ...snapshot.shifts.map((value, index) => ({ value, label: `shifts[${index}]` })),
    ...snapshot.sales.map((value, index) => ({ value, label: `sales[${index}]` })),
    ...snapshot.sale_items.map((value, index) => ({ value, label: `sale_items[${index}]` })),
    ...snapshot.sale_payments.map((value, index) => ({ value, label: `sale_payments[${index}]` }))
  ];
  const ids = /* @__PURE__ */ new Set([snapshot.settings.id]);
  records.forEach(({ value, label }) => {
    if (!isRecord(value)) throw new Error(`El respaldo contiene un registro invalido en ${label}.`);
    requireBaseRecord(value, label);
    const id2 = value.id;
    if (ids.has(id2)) throw new Error("El respaldo contiene identificadores duplicados.");
    ids.add(id2);
  });
  const productIds = /* @__PURE__ */ new Set();
  const activeSkus = /* @__PURE__ */ new Set();
  snapshot.products.forEach((value, index) => {
    const product = value;
    productIds.add(String(product.id));
    requireText(product.name, `products[${index}].name`);
    requireText(product.category, `products[${index}].category`);
    if (product.sku !== null && typeof product.sku !== "string") throw new Error("El respaldo tiene un codigo SKU invalido.");
    if (typeof product.sku === "string" && product.sku.trim() && product.deleted_at === null) {
      const sku = product.sku.trim().toLocaleLowerCase();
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
  const shiftIds = /* @__PURE__ */ new Set();
  let openShifts = 0;
  snapshot.shifts.forEach((value, index) => {
    const shift = value;
    shiftIds.add(String(shift.id));
    requireTimestamp(shift.opened_at, `shifts[${index}].opened_at`);
    requireTimestamp(shift.closed_at, `shifts[${index}].closed_at`, true);
    requireCup(shift.opening_cup_cash, "El fondo inicial del respaldo");
    requireCup(shift.expected_cup_cash, "El efectivo esperado del respaldo");
    requireCup(shift.expected_transfer, "La transferencia esperada del respaldo");
    if (shift.counted_cup_cash !== null) requireCup(shift.counted_cup_cash, "El efectivo contado del respaldo");
    if (shift.counted_transfer !== null) requireCup(shift.counted_transfer, "La transferencia contada del respaldo");
    if (shift.status !== "OPEN" && shift.status !== "CLOSED") throw new Error("El respaldo contiene un estado de turno invalido.");
    if (shift.status === "OPEN") openShifts += 1;
  });
  if (openShifts > 1) throw new Error("El respaldo contiene mas de un turno abierto.");
  const saleIds = /* @__PURE__ */ new Set();
  snapshot.sales.forEach((value, index) => {
    const sale = value;
    saleIds.add(String(sale.id));
    requireText(sale.shift_id, `sales[${index}].shift_id`);
    if (!shiftIds.has(String(sale.shift_id))) throw new Error("El respaldo tiene una venta sin turno asociado.");
    requireCup(sale.total_cup, "El total de la venta del respaldo");
    requireCup(sale.change_given_cup, "El vuelto del respaldo");
    if (sale.total_cup <= 0 || sale.status !== "COMPLETED" && sale.status !== "VOIDED") {
      throw new Error("El respaldo contiene una venta invalida.");
    }
  });
  snapshot.sale_items.forEach((value, index) => {
    const item = value;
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
    const payment = value;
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
    const cashReceived = salePayments.filter((payment) => payment.method === "CUP_CASH").reduce((sum, payment) => sum + payment.amount_cup, 0);
    const transferReceived = salePayments.filter((payment) => payment.method === "TRANSFER").reduce((sum, payment) => sum + payment.amount_cup, 0);
    const methods = new Set(salePayments.map((payment) => payment.method));
    if (!Number.isSafeInteger(itemTotal) || itemTotal !== sale.total_cup) throw new Error("El respaldo tiene una venta cuyo total no coincide con sus articulos.");
    if (salePayments.length === 0 || methods.size !== salePayments.length) throw new Error("El respaldo tiene una venta sin pagos o con metodos duplicados.");
    if (cashReceived < sale.change_given_cup || cashReceived - sale.change_given_cup + transferReceived !== sale.total_cup) {
      throw new Error("El respaldo tiene pagos que no cuadran con el total de una venta.");
    }
  });
}
function validateBackupFile(value) {
  if (!isBackupFile(value)) throw new Error("El archivo no es un respaldo valido de La GaBta.");
  if (!Number.isSafeInteger(value.exported_at) || value.exported_at < 0) throw new Error("El respaldo contiene una fecha de exportacion invalida.");
  validateBackupSnapshot(value.data);
  return value;
}

// src/lib/sqliteSchema.ts
var SQLITE_MIGRATIONS = [
  {
    version: 1,
    sql: `
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id TEXT PRIMARY KEY NOT NULL,
        version INTEGER NOT NULL UNIQUE,
        applied_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        device_id TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS settings (
        id TEXT PRIMARY KEY NOT NULL,
        business_name TEXT NOT NULL,
        owner_pin_hash TEXT NOT NULL,
        device_id TEXT NOT NULL,
        last_backup_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY NOT NULL,
        sku TEXT,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        cost_cup INTEGER NOT NULL CHECK (typeof(cost_cup) = 'integer' AND cost_cup >= 0),
        margin_percent INTEGER NOT NULL CHECK (typeof(margin_percent) = 'integer' AND margin_percent >= 0),
        manual_price_cup INTEGER CHECK (manual_price_cup IS NULL OR (typeof(manual_price_cup) = 'integer' AND manual_price_cup >= 0)),
        stock INTEGER NOT NULL CHECK (typeof(stock) = 'integer' AND stock >= 0),
        min_stock INTEGER NOT NULL CHECK (typeof(min_stock) = 'integer' AND min_stock >= 0),
        active INTEGER NOT NULL CHECK (active IN (0, 1)),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        device_id TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS shifts (
        id TEXT PRIMARY KEY NOT NULL,
        opened_at INTEGER NOT NULL,
        closed_at INTEGER,
        opening_cup_cash INTEGER NOT NULL CHECK (typeof(opening_cup_cash) = 'integer' AND opening_cup_cash >= 0),
        expected_cup_cash INTEGER NOT NULL CHECK (typeof(expected_cup_cash) = 'integer' AND expected_cup_cash >= 0),
        expected_transfer INTEGER NOT NULL CHECK (typeof(expected_transfer) = 'integer' AND expected_transfer >= 0),
        counted_cup_cash INTEGER CHECK (counted_cup_cash IS NULL OR (typeof(counted_cup_cash) = 'integer' AND counted_cup_cash >= 0)),
        counted_transfer INTEGER CHECK (counted_transfer IS NULL OR (typeof(counted_transfer) = 'integer' AND counted_transfer >= 0)),
        notes TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL CHECK (status IN ('OPEN', 'CLOSED')),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        device_id TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sales (
        id TEXT PRIMARY KEY NOT NULL,
        shift_id TEXT NOT NULL REFERENCES shifts(id),
        total_cup INTEGER NOT NULL CHECK (typeof(total_cup) = 'integer' AND total_cup > 0),
        change_given_cup INTEGER NOT NULL CHECK (typeof(change_given_cup) = 'integer' AND change_given_cup >= 0),
        status TEXT NOT NULL CHECK (status IN ('COMPLETED', 'VOIDED')),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        device_id TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sale_items (
        id TEXT PRIMARY KEY NOT NULL,
        sale_id TEXT NOT NULL REFERENCES sales(id),
        product_id TEXT NOT NULL REFERENCES products(id),
        product_name TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK (typeof(quantity) = 'integer' AND quantity > 0),
        unit_price_cup INTEGER NOT NULL CHECK (typeof(unit_price_cup) = 'integer' AND unit_price_cup >= 0),
        unit_cost_cup INTEGER NOT NULL CHECK (typeof(unit_cost_cup) = 'integer' AND unit_cost_cup >= 0),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        device_id TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sale_payments (
        id TEXT PRIMARY KEY NOT NULL,
        sale_id TEXT NOT NULL REFERENCES sales(id),
        method TEXT NOT NULL CHECK (method IN ('CUP_CASH', 'TRANSFER')),
        amount_cup INTEGER NOT NULL CHECK (typeof(amount_cup) = 'integer' AND amount_cup > 0),
        transaction_number TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        deleted_at INTEGER,
        device_id TEXT NOT NULL,
        CHECK (method != 'TRANSFER' OR length(trim(transaction_number)) > 0)
      );
      CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
      CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_products_sku_unique ON products(sku COLLATE NOCASE) WHERE sku IS NOT NULL AND length(trim(sku)) > 0 AND deleted_at IS NULL;
      CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at);
      CREATE INDEX IF NOT EXISTS idx_sales_shift_id ON sales(shift_id);
      CREATE INDEX IF NOT EXISTS idx_sale_items_sale_id ON sale_items(sale_id);
      CREATE INDEX IF NOT EXISTS idx_sale_payments_sale_id ON sale_payments(sale_id);
    `
  }
];

// src/lib/security.ts
var PIN_ITERATIONS = 1e5;
function toBase64(bytes) {
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}
function fromBase64(value) {
  const binary = atob(value);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}
async function derivePin(pin, salt) {
  if (!globalThis.crypto?.subtle) {
    throw new Error("El dispositivo no permite proteger el PIN en este navegador.");
  }
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const saltBuffer = salt.buffer.slice(salt.byteOffset, salt.byteOffset + salt.byteLength);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBuffer, iterations: PIN_ITERATIONS, hash: "SHA-256" },
    key,
    256
  );
  return new Uint8Array(bits);
}
async function hashPin(pin) {
  if (!/^\d{4,8}$/.test(pin)) throw new Error("El PIN debe tener entre 4 y 8 digitos.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const digest = await derivePin(pin, salt);
  return `pbkdf2$${PIN_ITERATIONS}$${toBase64(salt)}$${toBase64(digest)}`;
}
async function verifyPin(pin, encoded) {
  const [algorithm, iterationText, saltText, digestText] = encoded.split("$");
  if (algorithm !== "pbkdf2" || !iterationText || !saltText || !digestText || !/^\d{4,8}$/.test(pin)) {
    return false;
  }
  try {
    const iterations = Number(iterationText);
    if (iterations !== PIN_ITERATIONS) return false;
    const digest = await derivePin(pin, fromBase64(saltText));
    const expected = fromBase64(digestText);
    if (digest.length !== expected.length) return false;
    let difference = 0;
    digest.forEach((byte, index) => {
      difference |= byte ^ (expected[index] ?? 0);
    });
    return difference === 0;
  } catch {
    return false;
  }
}

// electron/database.ts
function id() {
  return (0, import_node_crypto.randomUUID)();
}
function text(value) {
  return typeof value === "string" ? value : value === null || value === void 0 ? "" : String(value);
}
function numeric(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
function nullableNumeric(value) {
  return value === null || value === void 0 ? null : numeric(value);
}
function nullableText(value) {
  return value === null || value === void 0 ? null : text(value);
}
function booleanValue(value) {
  return value === true || value === 1;
}
function base(deviceId, timestamp = Date.now()) {
  return { id: id(), created_at: timestamp, updated_at: timestamp, deleted_at: null, device_id: deviceId };
}
function readBase(row) {
  return {
    id: text(row.id),
    created_at: numeric(row.created_at),
    updated_at: numeric(row.updated_at),
    deleted_at: nullableNumeric(row.deleted_at),
    device_id: text(row.device_id)
  };
}
function readProduct(row) {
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
    active: booleanValue(row.active)
  };
}
function readSettings(row) {
  return {
    ...readBase(row),
    business_name: text(row.business_name),
    owner_pin_hash: text(row.owner_pin_hash),
    last_backup_at: nullableNumeric(row.last_backup_at)
  };
}
function readShift(row) {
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
    status: text(row.status) === "CLOSED" ? "CLOSED" : "OPEN"
  };
}
function readSale(row) {
  return {
    ...readBase(row),
    shift_id: text(row.shift_id),
    total_cup: numeric(row.total_cup),
    change_given_cup: numeric(row.change_given_cup),
    status: text(row.status) === "VOIDED" ? "VOIDED" : "COMPLETED"
  };
}
function readItem(row) {
  return {
    ...readBase(row),
    sale_id: text(row.sale_id),
    product_id: text(row.product_id),
    product_name: text(row.product_name),
    quantity: numeric(row.quantity),
    unit_price_cup: numeric(row.unit_price_cup),
    unit_cost_cup: numeric(row.unit_cost_cup)
  };
}
function readPayment(row) {
  return {
    ...readBase(row),
    sale_id: text(row.sale_id),
    method: text(row.method) === "TRANSFER" ? "TRANSFER" : "CUP_CASH",
    amount_cup: numeric(row.amount_cup),
    transaction_number: nullableText(row.transaction_number)
  };
}
function requireObject(payload) {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) throw new Error("La solicitud recibida no es valida.");
  return payload;
}
function requireString(record, key) {
  const value = record[key];
  if (typeof value !== "string") throw new Error(`El campo ${key} no es valido.`);
  return value;
}
function requireInteger(record, key) {
  const value = record[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new Error(`El campo ${key} debe ser un entero valido.`);
  return value;
}
function parseProductDraft(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Los datos del producto no son validos.");
  const draft = value;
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
  if (idValue !== void 0 && typeof idValue !== "string") throw new Error("El identificador del producto no es valido.");
  if (typeof name !== "string" || typeof category !== "string") throw new Error("El nombre o categoria del producto no son validos.");
  if (typeof cost !== "number" || !Number.isSafeInteger(cost)) throw new Error("El costo debe ser un entero de CUP.");
  if (typeof stock !== "number" || !Number.isSafeInteger(stock)) throw new Error("La existencia debe ser un entero.");
  if (typeof minimumStock !== "number" || !Number.isSafeInteger(minimumStock)) throw new Error("El minimo de stock debe ser un entero.");
  if (typeof draft.margin_percent !== "number" || !Number.isSafeInteger(draft.margin_percent)) throw new Error("El margen debe ser un porcentaje entero.");
  if (typeof draft.active !== "boolean") throw new Error("El estado del producto no es valido.");
  return {
    id: idValue,
    sku,
    name,
    category,
    cost_cup: cost,
    margin_percent: draft.margin_percent,
    manual_price_cup: manualPrice,
    stock,
    min_stock: minimumStock,
    active: draft.active
  };
}
function parseSaleLines(value) {
  if (!Array.isArray(value)) throw new Error("La lista de productos no es valida.");
  return value.map((entry) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) throw new Error("Hay un articulo invalido en la venta.");
    const line = entry;
    if (typeof line.product_id !== "string" || typeof line.quantity !== "number" || !Number.isSafeInteger(line.quantity)) {
      throw new Error("Cada articulo debe tener producto y cantidad entera.");
    }
    return { product_id: line.product_id, quantity: line.quantity };
  });
}
function parsePayment(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Los datos de pago no son validos.");
  const payment = value;
  if (typeof payment.cash_received_cup !== "number" || !Number.isSafeInteger(payment.cash_received_cup)) throw new Error("El efectivo recibido debe ser un entero de CUP.");
  if (typeof payment.transfer_amount_cup !== "number" || !Number.isSafeInteger(payment.transfer_amount_cup)) throw new Error("La transferencia debe ser un entero de CUP.");
  if (typeof payment.transaction_number !== "string") throw new Error("El numero de transaccion no es valido.");
  return {
    cash_received_cup: payment.cash_received_cup,
    transfer_amount_cup: payment.transfer_amount_cup,
    transaction_number: payment.transaction_number
  };
}
var ElectronDatabase = class {
  constructor(database) {
    this.database = database;
  }
  database;
  async initialize() {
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
          [id(), migration.version, timestamp, timestamp, timestamp, null, initialDeviceId]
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
          [id(), migration.version, timestamp, timestamp, timestamp, null, deviceId]
        );
      });
    }
    if (!settingRow) {
      const settings = {
        ...base(deviceId),
        business_name: "La GaBta",
        owner_pin_hash: await hashPin("2468"),
        last_backup_at: null
      };
      this.insertSettings(settings);
    }
    const count = this.getRow("SELECT COUNT(*) AS total FROM products WHERE deleted_at IS NULL");
    if (numeric(count?.total) === 0) this.seedProducts(deviceId);
  }
  transaction(operation) {
    return this.database.transaction(operation).immediate();
  }
  all(statement, values = []) {
    return this.database.prepare(statement).all(...values);
  }
  getRow(statement, values = []) {
    return this.database.prepare(statement).get(...values);
  }
  run(statement, values = []) {
    this.database.prepare(statement).run(...values);
  }
  getSettingsSync() {
    const row = this.getRow("SELECT * FROM settings WHERE deleted_at IS NULL LIMIT 1");
    if (!row) throw new Error("No se encontraron los ajustes locales.");
    return readSettings(row);
  }
  async verifyOwner(pin) {
    if (!await verifyPin(pin, this.getSettingsSync().owner_pin_hash)) throw new Error("PIN incorrecto. No se realizaron cambios.");
  }
  authorizeOwner(pin) {
    return this.verifyOwner(pin);
  }
  insertSettings(settings) {
    this.run(
      "INSERT INTO settings (id, business_name, owner_pin_hash, device_id, last_backup_at, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [settings.id, settings.business_name, settings.owner_pin_hash, settings.device_id, settings.last_backup_at, settings.created_at, settings.updated_at, settings.deleted_at]
    );
  }
  insertProduct(product) {
    this.run(
      "INSERT INTO products (id, sku, name, category, cost_cup, margin_percent, manual_price_cup, stock, min_stock, active, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [product.id, product.sku, product.name, product.category, product.cost_cup, product.margin_percent, product.manual_price_cup, product.stock, product.min_stock, product.active ? 1 : 0, product.created_at, product.updated_at, product.deleted_at, product.device_id]
    );
  }
  insertShift(shift) {
    this.run(
      "INSERT INTO shifts (id, opened_at, closed_at, opening_cup_cash, expected_cup_cash, expected_transfer, counted_cup_cash, counted_transfer, notes, status, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [shift.id, shift.opened_at, shift.closed_at, shift.opening_cup_cash, shift.expected_cup_cash, shift.expected_transfer, shift.counted_cup_cash, shift.counted_transfer, shift.notes, shift.status, shift.created_at, shift.updated_at, shift.deleted_at, shift.device_id]
    );
  }
  insertSale(sale) {
    this.run(
      "INSERT INTO sales (id, shift_id, total_cup, change_given_cup, status, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [sale.id, sale.shift_id, sale.total_cup, sale.change_given_cup, sale.status, sale.created_at, sale.updated_at, sale.deleted_at, sale.device_id]
    );
  }
  insertItem(item) {
    this.run(
      "INSERT INTO sale_items (id, sale_id, product_id, product_name, quantity, unit_price_cup, unit_cost_cup, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [item.id, item.sale_id, item.product_id, item.product_name, item.quantity, item.unit_price_cup, item.unit_cost_cup, item.created_at, item.updated_at, item.deleted_at, item.device_id]
    );
  }
  insertPayment(payment) {
    this.run(
      "INSERT INTO sale_payments (id, sale_id, method, amount_cup, transaction_number, created_at, updated_at, deleted_at, device_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [payment.id, payment.sale_id, payment.method, payment.amount_cup, payment.transaction_number, payment.created_at, payment.updated_at, payment.deleted_at, payment.device_id]
    );
  }
  seedProducts(deviceId) {
    const seeds = [
      { sku: "850001", name: "Agua natural 1.5 L", category: "Bebidas", cost_cup: 90, margin_percent: 45, stock: 26, min_stock: 8 },
      { sku: "850002", name: "Refresco cola 500 ml", category: "Bebidas", cost_cup: 180, margin_percent: 40, stock: 18, min_stock: 6 },
      { sku: "850003", name: "Cafe molido 250 g", category: "Despensa", cost_cup: 520, margin_percent: 35, stock: 12, min_stock: 4 },
      { sku: "850004", name: "Arroz selecto 1 kg", category: "Despensa", cost_cup: 340, margin_percent: 28, stock: 22, min_stock: 8 },
      { sku: "850005", name: "Jabon de ba\xF1o", category: "Higiene", cost_cup: 230, margin_percent: 38, stock: 15, min_stock: 5 },
      { sku: "850006", name: "Detergente 500 g", category: "Hogar", cost_cup: 460, margin_percent: 32, stock: 3, min_stock: 5 },
      { sku: "850007", name: "Galletas de soda", category: "Despensa", cost_cup: 125, margin_percent: 40, stock: 31, min_stock: 10 },
      { sku: "850008", name: "Leche en polvo 400 g", category: "Despensa", cost_cup: 890, margin_percent: 25, stock: 6, min_stock: 6 }
    ];
    this.transaction(() => {
      const timestamp = Date.now();
      seeds.forEach((seed) => this.insertProduct({
        ...base(deviceId, timestamp),
        ...seed,
        manual_price_cup: null,
        active: true
      }));
    });
  }
  async settings() {
    return this.getSettingsSync();
  }
  async renameBusiness(name, ownerPin) {
    await this.verifyOwner(ownerPin);
    const cleaned = name.trim();
    if (cleaned.length < 2 || cleaned.length > 60) throw new Error("El nombre debe tener entre 2 y 60 caracteres.");
    this.run("UPDATE settings SET business_name = ?, updated_at = ? WHERE deleted_at IS NULL", [cleaned, Date.now()]);
    return this.getSettingsSync();
  }
  async changePin(currentPin, nextPin) {
    await this.verifyOwner(currentPin);
    const pinHash = await hashPin(nextPin);
    this.run("UPDATE settings SET owner_pin_hash = ?, updated_at = ? WHERE deleted_at IS NULL", [pinHash, Date.now()]);
  }
  products() {
    return this.all("SELECT * FROM products WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE").map(readProduct);
  }
  async saveProduct(draft, ownerPin) {
    await this.verifyOwner(ownerPin);
    const name = draft.name.trim();
    const category = draft.category.trim();
    if (name.length < 2 || name.length > 80) throw new Error("El nombre del producto debe tener entre 2 y 80 caracteres.");
    if (!category) throw new Error("Selecciona o escribe una categoria.");
    assertCupInteger(draft.cost_cup, "El costo");
    assertCupInteger(draft.stock, "La existencia");
    assertCupInteger(draft.min_stock, "El minimo de stock");
    if (!Number.isInteger(draft.margin_percent) || draft.margin_percent < 0 || draft.margin_percent > 1e3) throw new Error("El margen debe ser un porcentaje entero entre 0 y 1000.");
    if (draft.manual_price_cup !== null) assertCupInteger(draft.manual_price_cup, "El precio manual");
    if (sellingPriceCUP(draft.cost_cup, draft.margin_percent, draft.manual_price_cup) <= 0) throw new Error("El precio de venta debe ser mayor que cero.");
    const sku = draft.sku?.trim() || null;
    return this.transaction(() => {
      const current = this.getSettingsSync();
      const duplicate = sku ? this.getRow("SELECT id FROM products WHERE sku = ? COLLATE NOCASE AND id != ? AND deleted_at IS NULL LIMIT 1", [sku, draft.id ?? ""]) : void 0;
      if (duplicate) throw new Error("Ese codigo ya esta asignado a otro producto.");
      const timestamp = Date.now();
      if (draft.id) {
        const existing = this.getRow("SELECT * FROM products WHERE id = ? AND deleted_at IS NULL", [draft.id]);
        if (!existing) throw new Error("No se encontro el producto que quieres editar.");
        this.run("UPDATE products SET sku = ?, name = ?, category = ?, cost_cup = ?, margin_percent = ?, manual_price_cup = ?, stock = ?, min_stock = ?, active = ?, updated_at = ? WHERE id = ?", [sku, name, category, draft.cost_cup, draft.margin_percent, draft.manual_price_cup, draft.stock, draft.min_stock, draft.active ? 1 : 0, timestamp, draft.id]);
        return readProduct(this.getRow("SELECT * FROM products WHERE id = ?", [draft.id]));
      }
      const product = {
        ...base(current.device_id, timestamp),
        sku,
        name,
        category,
        cost_cup: draft.cost_cup,
        margin_percent: draft.margin_percent,
        manual_price_cup: draft.manual_price_cup,
        stock: draft.stock,
        min_stock: draft.min_stock,
        active: draft.active
      };
      this.insertProduct(product);
      return product;
    });
  }
  async removeProduct(productId, ownerPin) {
    await this.verifyOwner(ownerPin);
    const now = Date.now();
    const result = this.database.prepare("UPDATE products SET deleted_at = ?, updated_at = ?, active = 0 WHERE id = ? AND deleted_at IS NULL").run(now, now, productId);
    if (result.changes === 0) throw new Error("No se encontro el producto.");
  }
  async adjustProductStock(productId, change, ownerPin) {
    await this.verifyOwner(ownerPin);
    if (!Number.isSafeInteger(change) || change === 0) throw new Error("El ajuste debe ser un entero distinto de cero.");
    return this.transaction(() => {
      const row = this.getRow("SELECT * FROM products WHERE id = ? AND deleted_at IS NULL", [productId]);
      if (!row) throw new Error("No se encontro el producto.");
      const product = readProduct(row);
      if (product.stock + change < 0) throw new Error("La existencia no puede quedar por debajo de cero.");
      this.run("UPDATE products SET stock = ?, updated_at = ? WHERE id = ?", [product.stock + change, Date.now(), productId]);
      return readProduct(this.getRow("SELECT * FROM products WHERE id = ?", [productId]));
    });
  }
  activeShift() {
    const row = this.getRow("SELECT * FROM shifts WHERE status = 'OPEN' AND deleted_at IS NULL ORDER BY opened_at DESC LIMIT 1");
    return row ? readShift(row) : null;
  }
  shifts() {
    return this.all("SELECT * FROM shifts WHERE deleted_at IS NULL ORDER BY opened_at DESC").map(readShift);
  }
  openShift(openingCashCUP) {
    assertCupInteger(openingCashCUP, "El fondo inicial");
    return this.transaction(() => {
      if (this.getRow("SELECT id FROM shifts WHERE status = 'OPEN' AND deleted_at IS NULL LIMIT 1")) throw new Error("Ya existe un turno abierto. Cierra ese turno antes de abrir otro.");
      const timestamp = Date.now();
      const shift = {
        ...base(this.getSettingsSync().device_id, timestamp),
        opened_at: timestamp,
        closed_at: null,
        opening_cup_cash: openingCashCUP,
        expected_cup_cash: openingCashCUP,
        expected_transfer: 0,
        counted_cup_cash: null,
        counted_transfer: null,
        notes: "",
        status: "OPEN"
      };
      this.insertShift(shift);
      return shift;
    });
  }
  saleDetails(shiftId) {
    const sales = (shiftId ? this.all("SELECT * FROM sales WHERE shift_id = ? AND deleted_at IS NULL ORDER BY created_at DESC", [shiftId]) : this.all("SELECT * FROM sales WHERE deleted_at IS NULL ORDER BY created_at DESC")).map(readSale);
    if (sales.length === 0) return [];
    const ids = sales.map((sale) => sale.id);
    const marks = ids.map(() => "?").join(", ");
    const items = this.all(`SELECT * FROM sale_items WHERE sale_id IN (${marks}) AND deleted_at IS NULL`, ids).map(readItem);
    const payments = this.all(`SELECT * FROM sale_payments WHERE sale_id IN (${marks}) AND deleted_at IS NULL`, ids).map(readPayment);
    return sales.map((sale) => ({
      ...sale,
      items: items.filter((item) => item.sale_id === sale.id),
      payments: payments.filter((payment) => payment.sale_id === sale.id)
    }));
  }
  shiftSummary(shiftId) {
    const row = this.getRow("SELECT * FROM shifts WHERE id = ?", [shiftId]);
    if (!row) throw new Error("No se encontro el turno.");
    return summarizeShift(readShift(row), this.saleDetails(shiftId));
  }
  closeShift(shiftId, countedCashCUP, countedTransferCUP, notes) {
    assertCupInteger(countedCashCUP, "El efectivo contado");
    assertCupInteger(countedTransferCUP, "La transferencia contada");
    return this.transaction(() => {
      const row = this.getRow("SELECT * FROM shifts WHERE id = ? AND status = 'OPEN' AND deleted_at IS NULL", [shiftId]);
      if (!row) throw new Error("El turno ya esta cerrado o no existe.");
      const shift = readShift(row);
      const summary = summarizeShift(shift, this.saleDetails(shiftId));
      const now = Date.now();
      this.run("UPDATE shifts SET closed_at = ?, expected_cup_cash = ?, expected_transfer = ?, counted_cup_cash = ?, counted_transfer = ?, notes = ?, status = 'CLOSED', updated_at = ? WHERE id = ?", [now, summary.expected_cup_cash, summary.expected_transfer, countedCashCUP, countedTransferCUP, notes.trim().slice(0, 500), now, shiftId]);
      return readShift(this.getRow("SELECT * FROM shifts WHERE id = ?", [shiftId]));
    });
  }
  createSale(lines, payment) {
    if (lines.length === 0) throw new Error("Agrega al menos un producto antes de cobrar.");
    const quantities = /* @__PURE__ */ new Map();
    lines.forEach((line) => {
      assertPositiveQuantity(line.quantity);
      quantities.set(line.product_id, (quantities.get(line.product_id) ?? 0) + line.quantity);
    });
    return this.transaction(() => {
      const shift = this.activeShift();
      if (!shift) throw new Error("Abre un turno antes de registrar ventas.");
      const selected = [];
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
      const sale = {
        ...base(deviceId, timestamp),
        shift_id: shift.id,
        total_cup: total,
        change_given_cup: breakdown.change_given_cup,
        status: "COMPLETED"
      };
      const items = selected.map(({ product, quantity, price }) => ({
        ...base(deviceId, timestamp),
        sale_id: sale.id,
        product_id: product.id,
        product_name: product.name,
        quantity,
        unit_price_cup: price,
        unit_cost_cup: product.cost_cup
      }));
      const payments = [];
      if (payment.cash_received_cup > 0) payments.push({
        ...base(deviceId, timestamp),
        sale_id: sale.id,
        method: "CUP_CASH",
        amount_cup: payment.cash_received_cup,
        transaction_number: null
      });
      if (payment.transfer_amount_cup > 0) payments.push({
        ...base(deviceId, timestamp),
        sale_id: sale.id,
        method: "TRANSFER",
        amount_cup: payment.transfer_amount_cup,
        transaction_number: payment.transaction_number.trim()
      });
      this.insertSale(sale);
      items.forEach((item) => this.insertItem(item));
      payments.forEach((record) => this.insertPayment(record));
      selected.forEach(({ product, quantity }) => {
        const result = this.database.prepare("UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ? AND stock >= ?").run(quantity, timestamp, product.id, quantity);
        if (result.changes !== 1) throw new Error(`Stock insuficiente para ${product.name}.`);
      });
      return { ...sale, items, payments };
    });
  }
  sales(shiftId) {
    return this.saleDetails(shiftId);
  }
  async voidSale(saleId, ownerPin) {
    await this.verifyOwner(ownerPin);
    this.transaction(() => {
      const row = this.getRow("SELECT * FROM sales WHERE id = ? AND status = 'COMPLETED' AND deleted_at IS NULL", [saleId]);
      if (!row) throw new Error("Esta venta ya fue anulada o no existe.");
      const items = this.all("SELECT * FROM sale_items WHERE sale_id = ? AND deleted_at IS NULL", [saleId]);
      items.forEach((item) => this.run("UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?", [numeric(item.quantity), Date.now(), text(item.product_id)]));
      this.run("UPDATE sales SET status = 'VOIDED', updated_at = ? WHERE id = ?", [Date.now(), saleId]);
    });
  }
  async backup(ownerPin) {
    await this.verifyOwner(ownerPin);
    return { application: "lagabta", schema_version: 1, exported_at: Date.now(), data: this.snapshot() };
  }
  snapshot() {
    const settings = this.getSettingsSync();
    return {
      version: 1,
      device_id: settings.device_id,
      settings,
      products: this.all("SELECT * FROM products").map(readProduct),
      shifts: this.all("SELECT * FROM shifts").map(readShift),
      sales: this.all("SELECT * FROM sales").map(readSale),
      sale_items: this.all("SELECT * FROM sale_items").map(readItem),
      sale_payments: this.all("SELECT * FROM sale_payments").map(readPayment)
    };
  }
  async restore(backupInput, ownerPin) {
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
  markBackup() {
    const now = Date.now();
    this.run("UPDATE settings SET last_backup_at = ?, updated_at = ? WHERE deleted_at IS NULL", [now, now]);
  }
  async dispatch(command, payload) {
    switch (command) {
      case "database:ready":
        return void 0;
      case "settings:get":
        return this.settings();
      case "settings:name": {
        const value = requireObject(payload);
        return this.renameBusiness(requireString(value, "name"), requireString(value, "ownerPin"));
      }
      case "settings:pin": {
        const value = requireObject(payload);
        return this.changePin(requireString(value, "currentPin"), requireString(value, "nextPin"));
      }
      case "products:list":
        return this.products();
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
      case "shifts:active":
        return this.activeShift();
      case "shifts:list":
        return this.shifts();
      case "shifts:open":
        return this.openShift(requireInteger(requireObject(payload), "openingCashCUP"));
      case "shifts:summary":
        return this.shiftSummary(requireString(requireObject(payload), "shiftId"));
      case "shifts:close": {
        const value = requireObject(payload);
        return this.closeShift(
          requireString(value, "shiftId"),
          requireInteger(value, "countedCashCUP"),
          requireInteger(value, "countedTransferCUP"),
          requireString(value, "notes")
        );
      }
      case "sales:create": {
        const value = requireObject(payload);
        return this.createSale(parseSaleLines(value.lines), parsePayment(value.payment));
      }
      case "sales:list": {
        const value = payload === void 0 ? {} : requireObject(payload);
        const shiftId = typeof value.shiftId === "string" ? value.shiftId : void 0;
        return this.sales(shiftId);
      }
      case "sales:void": {
        const value = requireObject(payload);
        return this.voidSale(requireString(value, "id"), requireString(value, "ownerPin"));
      }
      case "backup:export":
        return this.backup(requireString(requireObject(payload), "ownerPin"));
      case "backup:import": {
        const value = requireObject(payload);
        return this.restore(value.backup, requireString(value, "ownerPin"));
      }
      case "backup:mark":
        this.markBackup();
        return void 0;
      default:
        throw new Error("La operacion solicitada no esta permitida.");
    }
  }
  close() {
    if (this.database.open) this.database.close();
  }
  async createDatabaseBackup(destination) {
    await this.database.backup(destination);
  }
};

// electron/main.ts
var mainWindow = null;
var localDatabase = null;
function isTrustedWindow(senderId) {
  return Boolean(mainWindow && mainWindow.webContents.id === senderId);
}
function registerDatabaseIPC() {
  import_electron.ipcMain.handle("lagabta:invoke", async (event, command, payload) => {
    if (!isTrustedWindow(event.sender.id)) throw new Error("La solicitud no proviene de la ventana de La GaBta.");
    if (typeof command !== "string" || !localDatabase) throw new Error("La operacion solicitada no es valida.");
    return localDatabase.dispatch(command, payload);
  });
  import_electron.ipcMain.handle("lagabta:backup-database", async (event, ownerPin) => {
    if (!isTrustedWindow(event.sender.id) || !localDatabase) throw new Error("La solicitud de respaldo no esta permitida.");
    if (typeof ownerPin !== "string") throw new Error("Se requiere el PIN del due\xF1o para respaldar la base.");
    await localDatabase.authorizeOwner(ownerPin);
    const defaultPath = (0, import_node_path.join)(import_electron.app.getPath("documents"), `lagabta-respaldo-${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.db`);
    const result = await import_electron.dialog.showSaveDialog(mainWindow, {
      title: "Guardar copia de la base local",
      defaultPath,
      filters: [{ name: "Base SQLite", extensions: ["db"] }]
    });
    if (result.canceled || !result.filePath) return null;
    await localDatabase.createDatabaseBackup(result.filePath);
    return result.filePath;
  });
}
async function createMainWindow() {
  mainWindow = new import_electron.BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 920,
    minHeight: 650,
    show: false,
    backgroundColor: "#f6f7f8",
    title: "La GaBta",
    autoHideMenuBar: true,
    webPreferences: {
      preload: (0, import_node_path.join)(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) await mainWindow.loadURL(devUrl);
  else await mainWindow.loadFile((0, import_node_path.join)(__dirname, "..", "dist", "index.html"));
}
async function startApplication() {
  await import_electron.app.whenReady();
  const stableUserData = (0, import_node_path.join)(import_electron.app.getPath("appData"), "La GaBta");
  import_electron.app.setPath("userData", stableUserData);
  const userDataPath = import_electron.app.getPath("userData");
  (0, import_node_fs.mkdirSync)(userDataPath, { recursive: true });
  const databasePath = (0, import_node_path.join)(userDataPath, "lagabta.db");
  const sqlite = new import_better_sqlite3.default(databasePath);
  localDatabase = new ElectronDatabase(sqlite);
  await localDatabase.initialize();
  registerDatabaseIPC();
  await createMainWindow();
  import_electron.app.on("activate", () => {
    if (import_electron.BrowserWindow.getAllWindows().length === 0) void createMainWindow();
  });
}
import_electron.app.on("before-quit", () => localDatabase?.close());
import_electron.app.on("window-all-closed", () => {
  if (process.platform !== "darwin") import_electron.app.quit();
});
void startApplication().catch((error) => {
  console.error("No se pudo iniciar La GaBta:", error);
  import_electron.app.quit();
});
