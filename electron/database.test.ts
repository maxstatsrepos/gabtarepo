import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { ElectronDatabase } from "./database";

describe("SQLite local de escritorio", () => {
  let database: Database.Database | null = null;
  let repository: ElectronDatabase | null = null;

  afterEach(() => {
    repository?.close();
    repository = null;
    database = null;
  });

  it("migra, cobra, conserva costos y revierte ventas atomicamente", async () => {
    database = new Database(":memory:");
    repository = new ElectronDatabase(database);
    await repository.initialize();

    const deviceSettings = await repository.settings();
    expect(deviceSettings.owner_pin_hash.startsWith("pbkdf2$")).toBe(true);
    expect(database.prepare("SELECT version FROM schema_migrations").all()).toHaveLength(2);

    const product = repository.products().find((item) => item.sku === "850001");
    expect(product).toBeDefined();
    const shift = repository.openShift(500);
    const cashSale = repository.createSale(
      [{ product_id: product!.id, quantity: 2 }],
      { cash_received_cup: 300, transfer_amount_cup: 0, transaction_number: "" },
    );
    expect(cashSale.total_cup).toBe(262);
    expect(cashSale.change_given_cup).toBe(38);
    expect(cashSale.items[0]?.unit_cost_cup).toBe(90);

    const splitSale = repository.createSale(
      [{ product_id: product!.id, quantity: 1 }],
      { cash_received_cup: 81, transfer_amount_cup: 50, transaction_number: "TM-12345" },
    );
    expect(splitSale.payments).toHaveLength(2);
    expect(splitSale.payments.find((payment) => payment.method === "TRANSFER")?.transaction_number).toBe("TM-12345");
    expect(() => repository?.createSale(
      [{ product_id: product!.id, quantity: 1 }],
      { cash_received_cup: 81, transfer_amount_cup: 50, transaction_number: "" },
    )).toThrow(/numero de transaccion/i);

    const afterCheckout = repository.products().find((item) => item.id === product?.id);
    expect(afterCheckout?.stock).toBe(23);
    await repository.voidSale(cashSale.id, "2468");
    const afterVoid = repository.products().find((item) => item.id === product?.id);
    expect(afterVoid?.stock).toBe(25);
    expect(repository.shiftSummary(shift.id)).toMatchObject({
      sales_count: 1,
      total_sold_cup: 131,
      expected_cup_cash: 581,
      expected_transfer: 50,
      estimated_profit_cup: 41,
    });

    const closed = repository.closeShift(shift.id, 581, 50, "Conteo verificado");
    expect(closed.status).toBe("CLOSED");
    expect(closed.expected_cup_cash).toBe(581);
  });

  it("no re-siembra productos demo tras borrar todo el catalogo", async () => {
    database = new Database(":memory:");
    repository = new ElectronDatabase(database);
    await repository.initialize();

    const initial = repository.products();
    expect(initial.length).toBeGreaterThan(0);
    for (const product of initial) {
      await repository.removeProduct(product.id, "2468");
    }
    expect(repository.products()).toHaveLength(0);

    // Simular reinicio: nueva instancia sobre la misma DB
    const reopened = new ElectronDatabase(database);
    await reopened.initialize();
    expect(reopened.products()).toHaveLength(0);
  });
});
