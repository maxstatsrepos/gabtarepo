export const SQLITE_MIGRATIONS: Array<{ version: number; sql: string }> = [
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
    `,
  },
  {
    version: 2,
    sql: `
      ALTER TABLE settings ADD COLUMN seeded INTEGER NOT NULL DEFAULT 0;
      UPDATE settings SET seeded = 1 WHERE seeded = 0;
    `,
  },
];
