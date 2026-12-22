import type { ProductDraft, SaleLineInput, SalePaymentInput } from "./types";

export function requireObject(payload: unknown): Record<string, unknown> {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    throw new Error("La solicitud recibida no es valida.");
  }
  return payload as Record<string, unknown>;
}

export function requireString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string") throw new Error(`El campo ${key} no es valido.`);
  return value;
}

export function requireInteger(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(`El campo ${key} debe ser un entero valido.`);
  }
  return value;
}

export function parseProductDraft(value: unknown): ProductDraft {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Los datos del producto no son validos.");
  }
  const draft = value as Record<string, unknown>;
  const manualPrice = draft.manual_price_cup;
  const sku = draft.sku;
  const idValue = draft.id;
  const name = draft.name;
  const category = draft.category;
  const cost = draft.cost_cup;
  const stock = draft.stock;
  const minimumStock = draft.min_stock;

  if (manualPrice !== null && (typeof manualPrice !== "number" || !Number.isSafeInteger(manualPrice))) {
    throw new Error("El precio manual debe ser un entero de CUP.");
  }
  if (sku !== null && typeof sku !== "string") {
    throw new Error("El codigo del producto no es valido.");
  }
  if (idValue !== undefined && typeof idValue !== "string") {
    throw new Error("El identificador del producto no es valido.");
  }
  if (typeof name !== "string" || typeof category !== "string") {
    throw new Error("El nombre o categoria del producto no son validos.");
  }
  if (typeof cost !== "number" || !Number.isSafeInteger(cost)) {
    throw new Error("El costo debe ser un entero de CUP.");
  }
  if (typeof stock !== "number" || !Number.isSafeInteger(stock)) {
    throw new Error("La existencia debe ser un entero.");
  }
  if (typeof minimumStock !== "number" || !Number.isSafeInteger(minimumStock)) {
    throw new Error("El minimo de stock debe ser un entero.");
  }
  if (typeof draft.margin_percent !== "number" || !Number.isSafeInteger(draft.margin_percent)) {
    throw new Error("El margen debe ser un porcentaje entero.");
  }
  if (typeof draft.active !== "boolean") {
    throw new Error("El estado del producto no es valido.");
  }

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

export function parseSaleLines(value: unknown): SaleLineInput[] {
  if (!Array.isArray(value)) throw new Error("La lista de productos no es valida.");
  return value.map((entry) => {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new Error("Hay un articulo invalido en la venta.");
    }
    const line = entry as Record<string, unknown>;
    if (
      typeof line.product_id !== "string" ||
      typeof line.quantity !== "number" ||
      !Number.isSafeInteger(line.quantity)
    ) {
      throw new Error("Cada articulo debe tener producto y cantidad entera.");
    }
    return { product_id: line.product_id, quantity: line.quantity };
  });
}

export function parsePayment(value: unknown): SalePaymentInput {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Los datos de pago no son validos.");
  }
  const payment = value as Record<string, unknown>;
  if (typeof payment.cash_received_cup !== "number" || !Number.isSafeInteger(payment.cash_received_cup)) {
    throw new Error("El efectivo recibido debe ser un entero de CUP.");
  }
  if (typeof payment.transfer_amount_cup !== "number" || !Number.isSafeInteger(payment.transfer_amount_cup)) {
    throw new Error("La transferencia debe ser un entero de CUP.");
  }
  if (typeof payment.transaction_number !== "string") {
    throw new Error("El numero de transaccion no es valido.");
  }
  return {
    cash_received_cup: payment.cash_received_cup,
    transfer_amount_cup: payment.transfer_amount_cup,
    transaction_number: payment.transaction_number,
  };
}
