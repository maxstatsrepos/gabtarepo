import { describe, expect, it } from "vitest";
import { calculatePayments, sellingPriceCUP, summarizeShift } from "./money";
import type { SaleDetails, Shift } from "./types";

const shift: Shift = {
  id: "shift-1",
  created_at: 1,
  updated_at: 1,
  deleted_at: null,
  device_id: "device-1",
  opened_at: 1,
  closed_at: null,
  opening_cup_cash: 500,
  expected_cup_cash: 500,
  expected_transfer: 0,
  counted_cup_cash: null,
  counted_transfer: null,
  notes: "",
  status: "OPEN",
};

describe("calculos en CUP entero", () => {
  it("redondea el precio sugerido hacia el CUP superior", () => {
    expect(sellingPriceCUP(101, 10, null)).toBe(112);
    expect(sellingPriceCUP(250, 35, null)).toBe(338);
  });

  it("prioriza un precio manual entero", () => {
    expect(sellingPriceCUP(250, 35, 399)).toBe(399);
  });

  it("calcula el vuelto exacto sin fracciones", () => {
    expect(calculatePayments(735, 1000, 0, "")).toMatchObject({
      cash_applied_cup: 735,
      change_given_cup: 265,
      transfer_amount_cup: 0,
    });
  });

  it("cuadra un pago dividido y exige referencia bancaria", () => {
    expect(calculatePayments(1000, 650, 350, "TM-80421")).toMatchObject({
      cash_applied_cup: 650,
      transfer_amount_cup: 350,
      change_given_cup: 0,
    });
    expect(() => calculatePayments(1000, 650, 350, " ")).toThrow(/numero de transaccion/i);
  });

  it("rechaza decimales y cobros incompletos", () => {
    expect(() => calculatePayments(1000, 999, 0, "")).toThrow(/Faltan 1 CUP/);
    expect(() => calculatePayments(1000, 1000.5, 0, "")).toThrow(/entero de CUP/);
  });

  it("conserva el costo historico para estimar la ganancia", () => {
    const sale: SaleDetails = {
      id: "sale-1",
      created_at: 2,
      updated_at: 2,
      deleted_at: null,
      device_id: "device-1",
      shift_id: shift.id,
      total_cup: 600,
      change_given_cup: 0,
      status: "COMPLETED",
      items: [{
        id: "item-1",
        created_at: 2,
        updated_at: 2,
        deleted_at: null,
        device_id: "device-1",
        sale_id: "sale-1",
        product_id: "product-1",
        product_name: "Cafe",
        quantity: 2,
        unit_price_cup: 300,
        unit_cost_cup: 190,
      }],
      payments: [{
        id: "payment-1",
        created_at: 2,
        updated_at: 2,
        deleted_at: null,
        device_id: "device-1",
        sale_id: "sale-1",
        method: "CUP_CASH",
        amount_cup: 600,
        transaction_number: null,
      }],
    };
    expect(summarizeShift(shift, [sale])).toMatchObject({
      sales_count: 1,
      total_sold_cup: 600,
      expected_cup_cash: 1100,
      expected_transfer: 0,
      estimated_profit_cup: 220,
    });
  });
});