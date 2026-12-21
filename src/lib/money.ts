import type { PaymentBreakdown, SaleDetails, Shift, ShiftSummary } from "./types";

export function assertCupInteger(value: number, label = "El monto"): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} debe ser un entero de CUP mayor o igual a cero.`);
  }
  return value;
}

export function assertPositiveQuantity(value: number): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error("La cantidad debe ser un entero mayor que cero.");
  }
  return value;
}

export function sellingPriceCUP(
  costCUP: number,
  marginPercent: number,
  manualPriceCUP: number | null,
): number {
  assertCupInteger(costCUP, "El costo");
  if (!Number.isFinite(marginPercent) || marginPercent < 0) {
    throw new Error("El margen debe ser un porcentaje valido mayor o igual a cero.");
  }
  if (manualPriceCUP !== null) return assertCupInteger(manualPriceCUP, "El precio manual");
  return Math.ceil(costCUP * (1 + marginPercent / 100));
}

export function calculatePayments(
  totalCUP: number,
  cashReceivedCUP: number,
  transferAmountCUP: number,
  transactionNumber: string,
): PaymentBreakdown {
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
    amount_due_cup: amountDueCUP,
  };
}

export function summarizeShift(shift: Shift, sales: SaleDetails[]): ShiftSummary {
  const activeSales = sales.filter((sale) => sale.status === "COMPLETED");
  const cashReceived = activeSales.reduce(
    (sum, sale) =>
      sum + sale.payments
        .filter((payment) => payment.method === "CUP_CASH")
        .reduce((paymentSum, payment) => paymentSum + payment.amount_cup, 0),
    0,
  );
  const changeGiven = activeSales.reduce((sum, sale) => sum + sale.change_given_cup, 0);
  const transfer = activeSales.reduce(
    (sum, sale) =>
      sum + sale.payments
        .filter((payment) => payment.method === "TRANSFER")
        .reduce((paymentSum, payment) => paymentSum + payment.amount_cup, 0),
    0,
  );
  const totalSold = activeSales.reduce((sum, sale) => sum + sale.total_cup, 0);
  const profit = activeSales.reduce(
    (sum, sale) =>
      sum + sale.items.reduce(
        (itemSum, item) => itemSum + (item.unit_price_cup - item.unit_cost_cup) * item.quantity,
        0,
      ),
    0,
  );

  return {
    shift_id: shift.id,
    sales_count: activeSales.length,
    total_sold_cup: totalSold,
    cash_received_cup: cashReceived,
    change_given_cup: changeGiven,
    expected_cup_cash: shift.opening_cup_cash + cashReceived - changeGiven,
    expected_transfer: transfer,
    estimated_profit_cup: profit,
  };
}

export function formatCUP(value: number): string {
  return `${new Intl.NumberFormat("es-CU", { maximumFractionDigits: 0 }).format(value)} CUP`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat("es-CU", { maximumFractionDigits: 0 }).format(value);
}