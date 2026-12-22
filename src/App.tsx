import { memo, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpRight,
  BadgeCheck,
  Banknote,
  Barcode,
  BriefcaseBusiness,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleHelp,
  CreditCard,
  FileArchive,
  FileJson2,
  Filter,
  GlassWater,
  History,
  House,
  KeyRound,
  LockKeyhole,
  LogOut,
  Minus,
  Package,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Store,
  Trash2,
  TrendingUp,
  Upload,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import iconUrl from "./assets/icon.ico";
import { BRAND_NAME } from "./lib/constants";
import { dateLabel, timeLabel } from "./lib/format";
import { formatCUP, formatNumber, sellingPriceCUP } from "./lib/money";
import { createRepository } from "./lib/runtime";
import { verifyPin } from "./lib/security";
import type {
  Product,
  ProductDraft,
  SaleDetails,
  Settings,
  Shift,
  ShiftSummary,
  UserRole,
} from "./lib/types";

type Page = "pos" | "inventory" | "shifts" | "history" | "backups";
type Notice = { type: "success" | "error" | "info"; message: string };
type ModalName = "owner" | "product" | "open-shift" | "close-shift" | "checkout" | "stock" | "business" | "pin" | "void" | "sale" | "restore" | null;

const OWNER_SESSION_MS = 5 * 60 * 1000;

const pageDetails: Record<Page, { label: string; title: string; icon: LucideIcon }> = {
  pos: { label: "Caja rapida", title: "Caja rapida", icon: ShoppingCart },
  inventory: { label: "Inventario", title: "Inventario", icon: Package },
  shifts: { label: "Turnos", title: "Turnos y caja", icon: Wallet },
  history: { label: "Historial", title: "Historial de ventas", icon: History },
  backups: { label: "Respaldo", title: "Datos y respaldo", icon: FileArchive },
};

const categoryIcons: Record<string, LucideIcon> = {
  Bebidas: GlassWater,
  Despensa: ShoppingBag,
  Higiene: Sparkles,
  Hogar: House,
};

function money(value: number, compact = false) {
  return (
    <span className={`money tabular-nums${compact ? " money-compact" : ""}`}>
      {formatNumber(value)} <span>CUP</span>
    </span>
  );
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]?.toUpperCase() ?? "").join("") || "LG";
}

function storageLabel(): string {
  if (typeof window !== "undefined" && window.laGabta?.platform === "electron") return "SQLite local (better-sqlite3)";
  if (typeof window !== "undefined" && window.laGabta?.platform === "capacitor") return "SQLite nativo (Android)";
  return "IndexedDB local (navegador)";
}

function AppModal({
  title,
  description,
  onClose,
  children,
  wide = false,
  locked = false,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  locked?: boolean;
}) {
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && !locked && onClose()}>
      <section className={`modal-sheet${wide ? " modal-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-handle" />
        <header className="modal-heading">
          <div>
            <h2>{title}</h2>
            {description && <p>{description}</p>}
          </div>
          {!locked && <button className="icon-button modal-close" onClick={onClose} aria-label="Cerrar ventana"><X size={19} /></button>}
        </header>
        {children}
      </section>
    </div>
  );
}

function Field({
  label,
  helper,
  children,
}: {
  label: string;
  helper?: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {helper && <span className="field-helper">{helper}</span>}
    </label>
  );
}

function ProductGlyph({ product, large = false }: { product: Product; large?: boolean }) {
  const Icon = categoryIcons[product.category] ?? Package;
  const className = `product-glyph ${large ? "product-glyph-large " : ""}${product.category.toLowerCase().replace(/\s+/g, "-")}`;
  return <span className={className}><Icon size={large ? 22 : 19} strokeWidth={1.8} /></span>;
}

const ProductTile = memo(function ProductTile({
  product,
  quantityInCart,
  onAdd,
}: {
  product: Product;
  quantityInCart: number;
  onAdd: (product: Product) => void;
}) {
  const unitPrice = sellingPriceCUP(product.cost_cup, product.margin_percent, product.manual_price_cup);
  return (
    <button className={`product-tile${product.stock === 0 ? " product-soldout" : ""}`} onClick={() => onAdd(product)} disabled={product.stock === 0}>
      <div className="product-tile-top"><ProductGlyph product={product} /><span className={product.stock <= product.min_stock ? "stock-low" : "stock-good"}>{product.stock <= product.min_stock ? "Pocas" : `${product.stock} uds`}</span></div>
      <span className="product-name">{product.name}</span>
      <span className="product-price">{money(unitPrice)}</span>
      <span className="product-category">{product.category}</span>
      {quantityInCart > 0 && <span className="in-cart-count">{quantityInCart}</span>}
    </button>
  );
});

function App() {
  const repository = useMemo(() => createRepository(), []);
  const searchRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const ownerPinRef = useRef<string>("");
  const [page, setPage] = useState<Page>("pos");
  const [products, setProducts] = useState<Product[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [activeShift, setActiveShift] = useState<Shift | null>(null);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [sales, setSales] = useState<SaleDetails[]>([]);
  const [summary, setSummary] = useState<ShiftSummary | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("Todas");
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [inventorySearch, setInventorySearch] = useState("");
  const [ownerSessionUntil, setOwnerSessionUntil] = useState<number>(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [modal, setModal] = useState<ModalName>(null);
  const [ownerAction, setOwnerAction] = useState<((pin: string) => void) | null>(null);
  const [ownerPinInput, setOwnerPinInput] = useState("");
  const [ownerPinError, setOwnerPinError] = useState("");
  const [productDraft, setProductDraft] = useState<ProductDraft | null>(null);
  const [stockProduct, setStockProduct] = useState<Product | null>(null);
  const [selectedSale, setSelectedSale] = useState<SaleDetails | null>(null);
  const [saleToVoid, setSaleToVoid] = useState<SaleDetails | null>(null);
  const [restoreCandidate, setRestoreCandidate] = useState<unknown>(null);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [blindCount, setBlindCount] = useState(true);
  const [closeResult, setCloseResult] = useState<Shift | null>(null);
  const [businessNameDraft, setBusinessNameDraft] = useState("");
  const [bootError, setBootError] = useState<string | null>(null);

  const role: UserRole = ownerSessionUntil > Date.now() ? "OWNER" : "CASHIER";

  const notify = useCallback((message: string, type: Notice["type"] = "info") => {
    setNotice({ message, type });
    window.setTimeout(() => setNotice((current) => current?.message === message ? null : current), 3400);
  }, []);

  const reload = useCallback(async () => {
    const [nextProducts, nextSettings, nextActiveShift, nextShifts, nextSales] = await Promise.all([
      repository.listProducts(),
      repository.getSettings(),
      repository.getActiveShift(),
      repository.listShifts(),
      repository.listSales(),
    ]);
    setProducts(nextProducts);
    setSettings(nextSettings);
    setActiveShift(nextActiveShift);
    setShifts(nextShifts);
    setSales(nextSales);
    setSummary(nextActiveShift ? await repository.getShiftSummary(nextActiveShift.id) : null);
  }, [repository]);

  useEffect(() => {
    let alive = true;
    repository.initialize()
      .then(() => reload())
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "No se pudo iniciar la base local.";
        if (alive) setBootError(message);
        notify(message, "error");
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [repository, reload, notify]);

  useEffect(() => {
    if (ownerSessionUntil <= Date.now()) return;
    const remaining = ownerSessionUntil - Date.now();
    const timer = window.setTimeout(() => {
      ownerPinRef.current = "";
      setOwnerSessionUntil(0);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [ownerSessionUntil]);

  useEffect(() => {
    const clear = () => {
      ownerPinRef.current = "";
      setOwnerSessionUntil(0);
    };
    const onVisibility = () => { if (document.hidden) clear(); };
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const activeProducts = useMemo(() => products.filter((product) => product.active && !product.deleted_at), [products]);
  const categories = useMemo(() => ["Todas", ...Array.from(new Set(activeProducts.map((product) => product.category))).sort()], [activeProducts]);
  const visiblePosProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return activeProducts.filter((product) => {
      const matchesTerm = !term || product.name.toLowerCase().includes(term) || product.sku?.toLowerCase().includes(term);
      const matchesCategory = categoryFilter === "Todas" || product.category === categoryFilter;
      const matchesStock = !lowStockOnly || product.stock <= product.min_stock;
      return matchesTerm && matchesCategory && matchesStock;
    });
  }, [activeProducts, search, categoryFilter, lowStockOnly]);
  const visibleInventory = useMemo(() => {
    const term = inventorySearch.trim().toLowerCase();
    return products.filter((product) => {
      const matchesTerm = !term || product.name.toLowerCase().includes(term) || product.sku?.toLowerCase().includes(term);
      return matchesTerm && (!lowStockOnly || product.stock <= product.min_stock);
    });
  }, [products, inventorySearch, lowStockOnly]);
  const cartLines = useMemo(() => Object.entries(cart).flatMap(([id, quantity]) => {
    const product = activeProducts.find((item) => item.id === id);
    return product ? [{ product, quantity, unitPrice: sellingPriceCUP(product.cost_cup, product.margin_percent, product.manual_price_cup) }] : [];
  }), [activeProducts, cart]);
  const cartQuantity = useMemo(() => cartLines.reduce((sum, line) => sum + line.quantity, 0), [cartLines]);
  const cartTotal = useMemo(() => cartLines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0), [cartLines]);
  const capitalCUP = useMemo(() => activeProducts.reduce((sum, product) => sum + product.cost_cup * product.stock, 0), [activeProducts]);
  const lowStockCount = useMemo(() => activeProducts.filter((product) => product.stock <= product.min_stock).length, [activeProducts]);
  const latestClosedShift = useMemo(() => shifts.find((shift) => shift.status === "CLOSED"), [shifts]);
  const backupDue = Boolean(latestClosedShift && (!settings?.last_backup_at || settings.last_backup_at < (latestClosedShift.closed_at ?? 0)));

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "F2") {
        event.preventDefault();
        setPage("pos");
        window.setTimeout(() => searchRef.current?.focus(), 30);
      }
      if (event.key === "Escape") {
        setMobileCartOpen(false);
        if (modal && modal !== "owner") setModal(null);
        else if (modal === "owner") {
          setModal(null);
          setOwnerAction(null);
        }
      }
      if (event.key === "Enter" && page === "pos" && !modal && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault();
        if (cartQuantity > 0) setModal("checkout");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modal, page, cartQuantity]);

  async function guarded(action: () => Promise<void>, successMessage?: string) {
    setBusy(true);
    try {
      await action();
      if (successMessage) notify(successMessage, "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "No se pudo completar la operacion.", "error");
    } finally {
      setBusy(false);
    }
  }

  function askForOwner(action?: (pin: string) => void) {
    setOwnerAction(() => action ?? null);
    setOwnerPinInput("");
    setOwnerPinError("");
    setModal("owner");
  }

  async function unlockOwner(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings) return;
    setBusy(true);
    try {
      if (!(await verifyPin(ownerPinInput, settings.owner_pin_hash))) {
        setOwnerPinError("El PIN no coincide. Intentalo de nuevo.");
        return;
      }
      ownerPinRef.current = ownerPinInput;
      setOwnerSessionUntil(Date.now() + OWNER_SESSION_MS);
      setModal(null);
      const action = ownerAction;
      setOwnerAction(null);
      action?.(ownerPinInput);
    } finally {
      setBusy(false);
    }
  }

  function lockOwner() {
    ownerPinRef.current = "";
    setOwnerSessionUntil(0);
    notify("Sesion de dueño bloqueada.", "info");
  }

  const addToCart = useCallback((product: Product) => {
    if (product.stock <= 0) {
      notify("Este producto no tiene existencias.", "error");
      return;
    }
    setCart((current) => {
      const existing = current[product.id] ?? 0;
      if (existing >= product.stock) {
        notify(`Solo quedan ${product.stock} unidades de ${product.name}.`, "error");
        return current;
      }
      return { ...current, [product.id]: existing + 1 };
    });
  }, [notify]);

  function changeCart(productId: string, amount: number) {
    setCart((current) => {
      const next = (current[productId] ?? 0) + amount;
      if (next <= 0) {
        const copy = { ...current };
        delete copy[productId];
        return copy;
      }
      const product = activeProducts.find((item) => item.id === productId);
      if (product && next > product.stock) {
        notify(`Solo quedan ${product.stock} unidades disponibles.`, "error");
        return current;
      }
      return { ...current, [productId]: next };
    });
  }

  function handleBarcodeEnter(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    const code = search.trim().toLowerCase();
    if (!code) return;
    const exact = activeProducts.find((product) => product.sku?.toLowerCase() === code);
    if (exact) {
      event.preventDefault();
      addToCart(exact);
      setSearch("");
    }
  }

  function openProductEditor(product?: Product) {
    const draft: ProductDraft = product ? {
      id: product.id,
      sku: product.sku,
      name: product.name,
      category: product.category,
      cost_cup: product.cost_cup,
      margin_percent: product.margin_percent,
      manual_price_cup: product.manual_price_cup,
      stock: product.stock,
      min_stock: product.min_stock,
      active: product.active,
    } : {
      sku: null,
      name: "",
      category: categories.find((category) => category !== "Todas") ?? "Despensa",
      cost_cup: 0,
      margin_percent: 35,
      manual_price_cup: null,
      stock: 0,
      min_stock: 5,
      active: true,
    };
    setProductDraft(draft);
    setModal("product");
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!productDraft || !ownerPinRef.current) return;
    await guarded(async () => {
      await repository.saveProduct(productDraft, ownerPinRef.current);
      await reload();
      setModal(null);
      notify(productDraft.id ? "Producto actualizado." : "Producto agregado al catalogo.", "success");
    });
  }

  async function deleteProduct(product: Product) {
    if (!ownerPinRef.current) return;
    const confirmed = window.confirm(`¿Retirar "${product.name}" del catalogo? Las ventas anteriores se conservan.`);
    if (!confirmed) return;
    await guarded(async () => {
      await repository.deleteProduct(product.id, ownerPinRef.current);
      await reload();
      setModal(null);
      notify("Producto retirado del catalogo.", "success");
    });
  }

  async function openNewShift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const opening = Number(formData.get("openingCash"));
    await guarded(async () => {
      await repository.openShift(opening);
      await reload();
      setModal(null);
      notify("Turno abierto. La caja esta lista para vender.", "success");
    });
  }

  async function closeCurrentShift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeShift) return;
    const formData = new FormData(event.currentTarget);
    const cash = Number(formData.get("countedCash"));
    const transfer = Number(formData.get("countedTransfer"));
    const notes = String(formData.get("notes") ?? "");
    await guarded(async () => {
      const closed = await repository.closeShift(activeShift.id, cash, transfer, notes);
      setCloseResult(closed);
      setCart({});
      await reload();
      setModal(null);
      notify("Turno cerrado. Revisa el cuadre y guarda una copia de respaldo.", "success");
    });
  }

  async function completeSale(event: FormEvent<HTMLFormElement>, payment: { cash: number; transfer: number; transactionNumber: string }) {
    event.preventDefault();
    await guarded(async () => {
      const details = await repository.createSale(
        cartLines.map((line) => ({ product_id: line.product.id, quantity: line.quantity })),
        { cash_received_cup: payment.cash, transfer_amount_cup: payment.transfer, transaction_number: payment.transactionNumber },
      );
      setCart({});
      setModal(null);
      setMobileCartOpen(false);
      await reload();
      notify(`Venta de ${formatCUP(details.total_cup)} registrada.`, "success");
    });
  }

  async function confirmVoid(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saleToVoid) return;
    const formData = new FormData(event.currentTarget);
    const pin = String(formData.get("voidPin") ?? "");
    await guarded(async () => {
      await repository.voidSale(saleToVoid.id, pin);
      setModal(null);
      setSaleToVoid(null);
      await reload();
      notify("Venta anulada; las existencias fueron restituidas.", "success");
    });
  }

  async function adjustStock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!stockProduct || !ownerPinRef.current) return;
    const formData = new FormData(event.currentTarget);
    const direction = String(formData.get("direction"));
    const amount = Number(formData.get("amount"));
    await guarded(async () => {
      await repository.adjustStock(stockProduct.id, direction === "add" ? amount : -amount, ownerPinRef.current);
      await reload();
      setModal(null);
      notify("Existencias actualizadas.", "success");
    });
  }

  async function updateBusinessName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ownerPinRef.current) return;
    await guarded(async () => {
      await repository.setBusinessName(businessNameDraft, ownerPinRef.current);
      await reload();
      setModal(null);
      notify("Nombre del negocio actualizado.", "success");
    });
  }

  async function updateOwnerPin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ownerPinRef.current) return;
    const formData = new FormData(event.currentTarget);
    const nextPin = String(formData.get("newPin") ?? "");
    const confirmPin = String(formData.get("confirmPin") ?? "");
    if (nextPin !== confirmPin) {
      notify("Los PIN no coinciden.", "error");
      return;
    }
    await guarded(async () => {
      await repository.setOwnerPin(ownerPinRef.current, nextPin);
      ownerPinRef.current = nextPin;
      await reload();
      setModal(null);
      notify("PIN de dueño actualizado.", "success");
    });
  }

  async function exportBackup(pin: string) {
    await guarded(async () => {
      const backup = await repository.exportBackup(pin);
      const file = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(file);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `lgaveta-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      await repository.markBackupComplete();
      await reload();
      notify("Copia JSON descargada y marcada como reciente.", "success");
    });
  }

  function requestBackupExport() {
    askForOwner((pin) => void exportBackup(pin));
  }

  async function onBackupSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      setRestoreCandidate(parsed);
      askForOwner(() => setModal("restore"));
    } catch {
      notify("No se pudo leer el JSON. Comprueba que sea un respaldo de L´GaVeta.", "error");
    }
  }

  async function restoreBackup() {
    if (!ownerPinRef.current || restoreCandidate === null) return;
    const confirmed = window.confirm("La restauracion reemplazara los datos de este dispositivo. ¿Continuar?");
    if (!confirmed) return;
    await guarded(async () => {
      await repository.importBackup(restoreCandidate, ownerPinRef.current);
      setCart({});
      setModal(null);
      setRestoreCandidate(null);
      await reload();
      notify("Respaldo restaurado correctamente.", "success");
    });
  }

  async function backupDatabaseFile(pin?: string) {
    const nativeApi = window.laGabta;
    const backupDatabase = nativeApi?.backupDatabase;
    if (!backupDatabase) {
      notify("La copia .db esta disponible en la version de escritorio.", "info");
      return;
    }
    if (!pin) {
      askForOwner((ownerAccessPin) => void backupDatabaseFile(ownerAccessPin));
      return;
    }
    await guarded(async () => {
      const path = await backupDatabase(pin);
      if (path) {
        await repository.markBackupComplete();
        await reload();
        notify(`Base local respaldada: ${path}`, "success");
      }
    });
  }

  function beginCheckout() {
    if (cartQuantity === 0) return;
    if (!activeShift) {
      notify("Abre un turno para poder registrar la venta.", "info");
      setModal("open-shift");
      return;
    }
    setModal("checkout");
  }

  function showShiftSummary(shift: Shift) {
    void repository.getShiftSummary(shift.id).then(setSummary).catch((error: unknown) => {
      notify(error instanceof Error ? error.message : "No se pudo cargar el resumen del turno.", "error");
    });
  }

  const currentPage = pageDetails[page];
  const PageIcon = currentPage.icon;

  if (loading) {
    return (
      <div className="loading-screen">
        <img className="loading-logo" src={iconUrl} alt={BRAND_NAME} />
        <span>Abriendo caja local...</span>
        {bootError && <span style={{ color: "#ff5d6c", marginTop: 8, fontSize: 10 }}>{bootError}</span>}
      </div>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#inicio" onClick={(event) => { event.preventDefault(); setPage("pos"); }}>
          <img className="brand-logo" src={iconUrl} alt={BRAND_NAME} />
          <span className="brand-copy"><strong>{settings?.business_name ?? BRAND_NAME}</strong><small>CAJA LOCAL</small></span>
        </a>
        <div className="store-switcher">
          <span className="store-avatar"><Store size={17} /></span>
          <span><strong>Punto de venta</strong><small>Dispositivo principal</small></span>
          <ChevronDown size={15} />
        </div>
        <div className="nav-caption">OPERACIONES</div>
        <nav className="side-nav" aria-label="Navegacion principal">
          {(Object.keys(pageDetails) as Page[]).map((item) => {
            const Icon = pageDetails[item].icon;
            const isActive = page === item;
            return (
              <button className={`nav-item${isActive ? " nav-item-active" : ""}`} key={item} onClick={() => setPage(item)}>
                <Icon size={18} strokeWidth={isActive ? 2.1 : 1.8} />
                <span>{pageDetails[item].label}</span>
                {item === "shifts" && activeShift && <i className="nav-live-dot" />}
              </button>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-offline"><span className="status-orb" /><span><strong>Listo para trabajar</strong><small>Los datos quedan aqui</small></span></div>
          <button className="account-row" onClick={() => role === "OWNER" ? lockOwner() : askForOwner()}>
            <span className={`account-avatar${role === "OWNER" ? " account-avatar-owner" : ""}`}>{initials(settings?.business_name ?? BRAND_NAME)}</span>
            <span className="account-copy"><strong>{role === "OWNER" ? "Modo dueño" : "Modo cajero"}</strong><small>{role === "OWNER" ? "Acceso protegido" : "Acceso limitado"}</small></span>
            {role === "OWNER" ? <LogOut size={16} /> : <KeyRound size={16} />}
          </button>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb"><span>{BRAND_NAME}</span><ChevronRight size={14} /><strong><PageIcon size={15} />{currentPage.label}</strong></div>
          <div className="topbar-actions">
            <div className="local-chip"><span className="local-dot" /><span>Local</span><span className="local-divider" />Sin internet</div>
            {activeShift ? (
              <button className="shift-status-button" onClick={() => setPage("shifts")}><span className="shift-indicator" /><span>Turno abierto</span><span className="shift-clock">{timeLabel(activeShift.opened_at)}</span></button>
            ) : (
              <button className="button button-dark button-small" onClick={() => setModal("open-shift")}><Plus size={15} /> Abrir turno</button>
            )}
            <button className={`role-button${role === "OWNER" ? " role-button-owner" : ""}`} onClick={() => role === "OWNER" ? lockOwner() : askForOwner()} aria-label={role === "OWNER" ? "Bloquear modo dueño" : "Abrir modo dueño"}>
              {role === "OWNER" ? <ShieldCheck size={17} /> : <LockKeyhole size={17} />}
            </button>
          </div>
        </header>

        <main className="page-content">
          {page === "pos" && (
            <section className="pos-page page-enter">
              <div className="page-heading pos-heading">
                <div><div className="eyebrow">VENTA DEL DIA <span className="heading-dot" /></div><h1>Caja rapida</h1><p>Agrega productos y cobra en CUP, incluso sin conexion.</p></div>
                <button className="button button-outline keyboard-hint" onClick={() => { searchRef.current?.focus(); }}><span className="shortcut">F2</span> Buscar producto</button>
              </div>
              <div className="pos-layout">
                <div className="product-browser">
                  <div className="search-row">
                    <div className="search-field pos-search">
                      <Search size={19} />
                      <input ref={searchRef} value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={handleBarcodeEnter} placeholder="Buscar por nombre o escanear codigo..." aria-label="Buscar productos" />
                      {search ? <button className="clear-search" onClick={() => setSearch("")} aria-label="Limpiar busqueda"><X size={15} /></button> : <Barcode size={17} className="barcode-hint" />}
                    </div>
                    <button className={`filter-button${lowStockOnly ? " filter-active" : ""}`} onClick={() => setLowStockOnly((value) => !value)}><SlidersHorizontal size={17} /><span>Stock bajo</span>{lowStockCount > 0 && <i>{lowStockCount}</i>}</button>
                  </div>
                  <div className="category-row" aria-label="Filtrar por categoria">
                    {categories.map((category) => <button key={category} className={`category-button${categoryFilter === category ? " category-selected" : ""}`} onClick={() => setCategoryFilter(category)}>{category}</button>)}
                  </div>
                  <div className="product-grid">
                    {visiblePosProducts.map((product) => <ProductTile key={product.id} product={product} quantityInCart={cart[product.id] ?? 0} onAdd={addToCart} />)}
                    {visiblePosProducts.length === 0 && (
                      <div className="empty-state product-empty"><span className="empty-icon"><Search size={21} /></span><strong>No hay productos aqui</strong><span>Prueba otra busqueda o cambia el filtro.</span></div>
                    )}
                  </div>
                </div>
                <aside className="cart-panel">
                  <CartContents
                    lines={cartLines}
                    total={cartTotal}
                    quantity={cartQuantity}
                    onChange={changeCart}
                    onClear={() => setCart({})}
                    onCheckout={beginCheckout}
                    hasShift={Boolean(activeShift)}
                  />
                </aside>
              </div>
              <div className="mobile-cart-bar">
                <button className="mobile-cart-summary" onClick={() => setMobileCartOpen(true)}>
                  <span className="mobile-cart-icon"><ShoppingCart size={19} /><i>{cartQuantity}</i></span>
                  <span><strong>{cartQuantity ? `${cartQuantity} producto${cartQuantity === 1 ? "" : "s"}` : "Venta vacia"}</strong><small>{cartQuantity ? "Ver venta" : "Agrega un producto"}</small></span>
                  <span className="mobile-cart-total">{money(cartTotal)}</span>
                  <ChevronRight size={18} />
                </button>
              </div>
              {mobileCartOpen && (
                <div className="mobile-cart-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setMobileCartOpen(false)}>
                  <div className="mobile-cart-sheet"><button className="mobile-sheet-handle" onClick={() => setMobileCartOpen(false)} aria-label="Cerrar carrito" /><CartContents lines={cartLines} total={cartTotal} quantity={cartQuantity} onChange={changeCart} onClear={() => setCart({})} onCheckout={beginCheckout} hasShift={Boolean(activeShift)} mobile /></div>
                </div>
              )}
            </section>
          )}

          {page === "inventory" && (
            <section className="standard-page page-enter">
              <div className="page-heading inventory-heading">
                <div><div className="eyebrow">ALMACEN <span className="heading-dot" /></div><h1>Inventario</h1><p>Controla existencias y precios de venta en CUP.</p></div>
                <div className="heading-actions">
                  {role === "OWNER" && <div className="capital-summary"><span>Capital en almacen</span><strong>{money(capitalCUP)}</strong></div>}
                  <button className="button button-dark" onClick={() => askForOwner(() => openProductEditor())}><Plus size={17} /> Nuevo producto</button>
                </div>
              </div>
              <div className="inventory-toolbar">
                <div className="search-field inventory-search"><Search size={18} /><input value={inventorySearch} onChange={(event) => setInventorySearch(event.target.value)} placeholder="Buscar producto o codigo..." /><span className="inventory-count">{visibleInventory.length} articulos</span></div>
                <button className={`filter-button${lowStockOnly ? " filter-active" : ""}`} onClick={() => setLowStockOnly((value) => !value)}><Filter size={16} /> Stock bajo <i>{lowStockCount}</i></button>
                {role !== "OWNER" && <button className="access-note" onClick={() => askForOwner()}><LockKeyhole size={15} /> Costos y ajustes protegidos</button>}
              </div>
              <div className="inventory-table-wrap">
                <table className="data-table inventory-table">
                  <thead><tr><th>Producto</th><th>Categoria</th><th>Existencias</th><th>Precio de venta</th>{role === "OWNER" && <th>Costo / ganancia</th>}<th aria-label="Acciones" /></tr></thead>
                  <tbody>
                    {visibleInventory.map((product) => {
                      const price = sellingPriceCUP(product.cost_cup, product.margin_percent, product.manual_price_cup);
                      return (
                        <tr key={product.id}>
                          <td><div className="inventory-product"><ProductGlyph product={product} /><span><strong>{product.name}</strong><small>{product.sku ? `Codigo ${product.sku}` : "Sin codigo"}</small></span></div></td>
                          <td><span className="plain-category">{product.category}</span></td>
                          <td><span className={`stock-value${product.stock <= product.min_stock ? " stock-value-low" : ""}`}>{formatNumber(product.stock)} <small>uds</small></span>{product.stock <= product.min_stock && <span className="low-caption">Min. {formatNumber(product.min_stock)}</span>}</td>
                          <td><strong className="table-price">{money(price)}</strong></td>
                          {role === "OWNER" && <td><span className="cost-value">{money(product.cost_cup, true)}</span><small className="gain-caption">+{formatNumber(price - product.cost_cup)} CUP · {formatNumber(product.margin_percent)}%</small></td>}
                          <td className="table-actions"><button className="text-action" onClick={() => askForOwner(() => { setStockProduct(product); setModal("stock"); })}>Ajustar</button><button className="row-more" onClick={() => askForOwner(() => openProductEditor(product))} aria-label={`Editar ${product.name}`}><ChevronRight size={18} /></button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {visibleInventory.length === 0 && <div className="empty-state table-empty"><span className="empty-icon"><Package size={22} /></span><strong>El catalogo esta vacio</strong><span>Agrega productos para empezar a vender desde caja rapida.</span><button className="button button-outline" onClick={() => askForOwner(() => openProductEditor())}><Plus size={15} /> Crear primer producto</button></div>}
              </div>
              <div className="inventory-footnote"><CircleHelp size={15} /><span>El precio sugerido se redondea al CUP entero superior. El precio manual, si existe, tiene prioridad.</span></div>
            </section>
          )}

          {page === "shifts" && (
            <section className="standard-page page-enter">
              <div className="page-heading">
                <div><div className="eyebrow">CONTROL DE CAJA <span className="heading-dot" /></div><h1>Turnos y caja</h1><p>Cuadre por metodo de pago y cierre sin perder el detalle.</p></div>
                {activeShift ? <button className="button button-outline button-danger-outline" onClick={() => { setBlindCount(true); setModal("close-shift"); }}><LockKeyhole size={16} /> Cerrar turno</button> : <button className="button button-dark" onClick={() => setModal("open-shift")}><Plus size={16} /> Abrir turno</button>}
              </div>
              {activeShift ? (
                <>
                  <section className="shift-overview">
                    <div className="shift-overview-heading"><div><span className="live-pill"><i /> EN CURSO</span><h2>Turno iniciado {timeLabel(activeShift.opened_at)}</h2><p>Abierto el {dateLabel(activeShift.opened_at)} · Fondo inicial {money(activeShift.opening_cup_cash, true)}</p></div><button className="icon-button subtle-icon" onClick={() => showShiftSummary(activeShift)} aria-label="Actualizar resumen"><ArrowUpRight size={18} /></button></div>
                    <div className="shift-metrics">
                      <div><span>Ventas completadas</span><strong className="tabular-nums">{formatNumber(summary?.sales_count ?? 0)}</strong></div>
                      <div><span>Total vendido</span><strong>{money(summary?.total_sold_cup ?? 0)}</strong></div>
                      <div><span>Debe haber en caja</span><strong>{money(summary?.expected_cup_cash ?? activeShift.opening_cup_cash)}</strong></div>
                      <div><span>Transferencias</span><strong>{money(summary?.expected_transfer ?? 0)}</strong></div>
                      {role === "OWNER" && <div><span>Ganancia estimada</span><strong className="profit-value">{money(summary?.estimated_profit_cup ?? 0)}</strong></div>}
                    </div>
                  </section>
                  <div className="section-title-row"><div><h2>Movimientos del turno</h2><p>Los numeros de transaccion quedan visibles para conciliacion.</p></div><button className="text-action" onClick={() => setPage("history")}>Ver historial completo <ArrowUpRight size={14} /></button></div>
                  <SalesTable sales={sales.filter((sale) => sale.shift_id === activeShift.id)} onOpen={(sale) => { setSelectedSale(sale); setModal("sale"); }} onVoid={(sale) => { setSaleToVoid(sale); setModal("void"); }} />
                </>
              ) : (
                <div className="shift-closed-empty"><span className="empty-icon"><Wallet size={22} /></span><div><h2>No hay un turno abierto</h2><p>Abre caja con el fondo inicial para registrar ventas y llevar el cuadre de efectivo y transferencias.</p></div><button className="button button-dark" onClick={() => setModal("open-shift")}><Plus size={16} /> Abrir turno</button></div>
              )}
              <div className="section-title-row past-shifts-heading"><div><h2>Turnos anteriores</h2><p>El cierre conserva el conteo y las diferencias registradas.</p></div></div>
              <div className="shift-history-list">
                {shifts.filter((shift) => shift.status === "CLOSED").slice(0, 6).map((shift) => {
                  const cashGap = (shift.counted_cup_cash ?? 0) - shift.expected_cup_cash;
                  const transferGap = (shift.counted_transfer ?? 0) - shift.expected_transfer;
                  const balanced = cashGap === 0 && transferGap === 0;
                  const combinedGap = cashGap + transferGap;
                  return <div className="past-shift-row" key={shift.id}>
                    <span className="past-shift-icon"><CalendarClock size={18} /></span>
                    <span className="past-shift-date"><strong>{dateLabel(shift.opened_at)}</strong><small>{timeLabel(shift.opened_at)} — {shift.closed_at ? timeLabel(shift.closed_at) : "Abierto"}</small></span>
                    <span className="past-shift-amount"><strong>{money(shift.expected_cup_cash + shift.expected_transfer)}</strong><small>Esperado en total</small></span>
                    <span className={`difference-tag${balanced ? " difference-even" : " difference-gap"}`}>{balanced ? "Cuadrado" : combinedGap === 0 ? "Revisar vias" : `${combinedGap > 0 ? "+" : ""}${formatNumber(combinedGap)} CUP`}</span>
                  </div>;
                })}
                {!shifts.some((shift) => shift.status === "CLOSED") && <div className="quiet-empty">Los turnos cerrados apareceran aqui.</div>}
              </div>
            </section>
          )}

          {page === "history" && (
            <section className="standard-page page-enter">
              <div className="page-heading">
                <div><div className="eyebrow">REGISTRO LOCAL <span className="heading-dot" /></div><h1>Historial de ventas</h1><p>Ventas, pagos y referencias para conciliar Transfermovil.</p></div>
                <div className="history-total"><span>Movimientos guardados</span><strong className="tabular-nums">{formatNumber(sales.length)}</strong></div>
              </div>
              <SalesTable sales={sales} onOpen={(sale) => { setSelectedSale(sale); setModal("sale"); }} onVoid={(sale) => { setSaleToVoid(sale); setModal("void"); }} full />
            </section>
          )}

          {page === "backups" && (
            <section className="standard-page backup-page page-enter">
              <div className="page-heading">
                <div><div className="eyebrow">DATOS LOCALES <span className="heading-dot" /></div><h1>Respaldo y restauracion</h1><p>Protege la informacion del negocio sin depender de internet.</p></div>
                <div className="backup-state"><span className="backup-state-icon"><ShieldCheck size={20} /></span><span><strong>{settings?.last_backup_at ? "Respaldo reciente" : "Sin respaldo reciente"}</strong><small>{settings?.last_backup_at ? `Ultima copia ${dateLabel(settings.last_backup_at)}` : "Se guarda en este dispositivo"}</small></span></div>
              </div>
              {backupDue && <div className="backup-reminder"><span><CircleAlert size={18} /></span><div><strong>Turno cerrado: guarda una copia</strong><p>Un respaldo JSON permite recuperar el historial si el equipo se dana o cambia.</p></div><button className="button button-dark button-small" onClick={requestBackupExport}><ArrowDownToLine size={15} /> Respaldar ahora</button></div>}
              <div className="backup-actions">
                <section className="backup-action-row">
                  <span className="backup-action-icon"><FileJson2 size={21} /></span>
                  <div className="backup-action-copy"><strong>Exportar copia JSON</strong><p>Incluye productos, turnos, ventas y el costo historico de cada venta.</p><small>Archivo validado · Se puede guardar en USB o compartir fuera de linea</small></div>
                  <button className="button button-dark" onClick={requestBackupExport} disabled={busy}><ArrowDownToLine size={16} /> Descargar JSON</button>
                </section>
                <section className="backup-action-row">
                  <span className="backup-action-icon backup-import-icon"><Upload size={21} /></span>
                  <div className="backup-action-copy"><strong>Restaurar desde un archivo</strong><p>Reemplaza los datos locales por una copia compatible de L´GaVeta.</p><small>Solo el dueño puede restaurar; primero se valida el contenido completo.</small></div>
                  <button className="button button-outline" onClick={() => importRef.current?.click()}><Upload size={16} /> Elegir archivo</button>
                  <input ref={importRef} className="visually-hidden" type="file" accept="application/json,.json" onChange={(event) => void onBackupSelected(event)} />
                </section>
                <section className="backup-action-row">
                  <span className="backup-action-icon backup-db-icon"><FileArchive size={21} /></span>
                  <div className="backup-action-copy"><strong>Copia de base SQLite</strong><p>En escritorio guarda tambien una copia del archivo local <code>lagabta.db</code>.</p><small>Los datos de trabajo permanecen en la carpeta segura de la aplicacion.</small></div>
                  <button className="button button-outline" onClick={() => void backupDatabaseFile()}><ArrowDownToLine size={16} /> Respaldar .db</button>
                </section>
              </div>
              <div className="settings-divider" />
              <div className="section-title-row settings-title"><div><h2>Configuracion del negocio</h2><p>La moneda del sistema esta fijada a CUP entero.</p></div></div>
              <div className="settings-lines">
                <div className="settings-line"><span className="settings-line-icon"><Store size={18} /></span><span><strong>Nombre del negocio</strong><small>{settings?.business_name}</small></span><button className="text-action" onClick={() => askForOwner(() => { setBusinessNameDraft(settings?.business_name ?? ""); setModal("business"); })}>Editar <ChevronRight size={15} /></button></div>
                <div className="settings-line"><span className="settings-line-icon"><KeyRound size={18} /></span><span><strong>PIN del dueño</strong><small>Protegido con derivacion PBKDF2 local</small></span><button className="text-action" onClick={() => askForOwner(() => setModal("pin"))}>Cambiar PIN <ChevronRight size={15} /></button></div>
                <div className="settings-line"><span className="settings-line-icon"><BriefcaseBusiness size={18} /></span><span><strong>Almacenamiento</strong><small>{storageLabel()} · dispositivo {settings?.device_id.slice(0, 8)}</small></span><span className="storage-local-tag"><i /> En este equipo</span></div>
              </div>
              <div className="backup-footnote"><BadgeCheck size={16} /><span>Esta instalacion trabaja completamente sin internet. Los respaldos no se envian a ningun servidor.</span></div>
            </section>
          )}
        </main>
      </div>

      <nav className="mobile-nav" aria-label="Navegacion inferior">
        {(Object.keys(pageDetails) as Page[]).slice(0, 4).map((item) => {
          const Icon = pageDetails[item].icon;
          return <button key={item} className={`mobile-nav-item${page === item ? " mobile-nav-active" : ""}`} onClick={() => setPage(item)}><Icon size={19} /><span>{pageDetails[item].label}</span></button>;
        })}
        <button className={`mobile-nav-item${page === "backups" ? " mobile-nav-active" : ""}`} onClick={() => setPage("backups")}><Settings2 size={19} /><span>Mas</span></button>
      </nav>

      {modal === "owner" && (
        <AppModal title="Acceso de dueño" description="Ingresa el PIN local para desbloquear funciones protegidas." onClose={() => { setModal(null); setOwnerAction(null); }} locked={busy}>
          <form className="modal-form" onSubmit={(event) => void unlockOwner(event)}>
            <div className="pin-emblem"><KeyRound size={22} /></div>
            <Field label="PIN del dueño" helper="Entre 4 y 8 digitos. No se guarda en texto claro."><input autoFocus className="input-control pin-input" type="password" inputMode="numeric" pattern="[0-9]{4,8}" maxLength={8} value={ownerPinInput} onChange={(event) => setOwnerPinInput(event.target.value.replace(/\D/g, ""))} required /></Field>
            {ownerPinError && <div className="form-error"><CircleAlert size={15} />{ownerPinError}</div>}
            <div className="modal-actions"><button className="button button-dark button-wide" type="submit" disabled={busy}><ShieldCheck size={16} /> Desbloquear funciones</button></div>
          </form>
        </AppModal>
      )}

      {modal === "product" && productDraft && (
        <ProductEditor
          draft={productDraft}
          categories={categories.filter((item) => item !== "Todas")}
          busy={busy}
          onDraft={setProductDraft}
          onClose={() => setModal(null)}
          onSave={(event) => void saveProduct(event)}
          onDelete={productDraft.id ? () => {
            const product = products.find((item) => item.id === productDraft.id);
            if (product) void deleteProduct(product);
          } : undefined}
        />
      )}

      {modal === "open-shift" && (
        <AppModal title="Abrir turno" description="Registra el fondo inicial para empezar a vender." onClose={() => setModal(null)}>
          <form className="modal-form" onSubmit={(event) => void openNewShift(event)}>
            <div className="shift-open-note"><span className="shift-note-icon"><Wallet size={18} /></span><span>El efectivo inicial se suma al efectivo neto cobrado durante este turno.</span></div>
            <Field label="Fondo inicial · CUP" helper="Solo enteros. Si comienzas sin fondo, escribe 0."><MoneyInput name="openingCash" defaultValue="0" min="0" required autoFocus /></Field>
            <div className="modal-actions"><button className="button button-outline" type="button" onClick={() => setModal(null)}>Cancelar</button><button className="button button-dark" type="submit" disabled={busy}><Check size={16} /> Abrir caja</button></div>
          </form>
        </AppModal>
      )}

      {modal === "close-shift" && activeShift && (
        <CloseShiftModal
          shift={activeShift}
          summary={summary}
          showProfit={role === "OWNER"}
          blind={blindCount}
          onBlindChange={setBlindCount}
          onClose={() => setModal(null)}
          onSubmit={(event) => void closeCurrentShift(event)}
          busy={busy}
        />
      )}

      {modal === "checkout" && (
        <CheckoutModal
          total={cartTotal}
          lines={cartLines.map((line) => ({ name: line.product.name, quantity: line.quantity, total: line.quantity * line.unitPrice }))}
          busy={busy}
          onClose={() => setModal(null)}
          onSubmit={(event, payment) => void completeSale(event, payment)}
        />
      )}

      {modal === "stock" && stockProduct && (
        <AppModal title="Ajustar existencias" description={stockProduct.name} onClose={() => setModal(null)}>
          <form className="modal-form" onSubmit={(event) => void adjustStock(event)}>
            <div className="stock-current-line"><span>Existencia actual</span><strong className="tabular-nums">{formatNumber(stockProduct.stock)} uds</strong></div>
            <Field label="Movimiento"><select className="input-control" name="direction"><option value="add">Entrada de mercancia (+)</option><option value="remove">Salida o merma (-)</option></select></Field>
            <Field label="Unidades" helper="Cantidad entera mayor que cero."><input className="input-control" type="number" name="amount" min="1" step="1" defaultValue="1" required autoFocus /></Field>
            <div className="modal-actions"><button className="button button-outline" type="button" onClick={() => setModal(null)}>Cancelar</button><button className="button button-dark" type="submit" disabled={busy}><Check size={16} /> Aplicar ajuste</button></div>
          </form>
        </AppModal>
      )}

      {modal === "business" && (
        <AppModal title="Nombre del negocio" description="Se muestra en la navegacion y en los respaldos." onClose={() => setModal(null)}>
          <form className="modal-form" onSubmit={(event) => void updateBusinessName(event)}><Field label="Nombre"><input className="input-control" value={businessNameDraft} onChange={(event) => setBusinessNameDraft(event.target.value)} minLength={2} maxLength={60} required autoFocus /></Field><div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setModal(null)}>Cancelar</button><button type="submit" className="button button-dark" disabled={busy}>Guardar cambios</button></div></form>
        </AppModal>
      )}

      {modal === "pin" && (
        <AppModal title="Cambiar PIN de dueño" description="Usa un codigo de 4 a 8 digitos que no compartas con cajeros." onClose={() => setModal(null)}>
          <form className="modal-form" onSubmit={(event) => void updateOwnerPin(event)}><Field label="Nuevo PIN"><input className="input-control" name="newPin" type="password" inputMode="numeric" pattern="[0-9]{4,8}" minLength={4} maxLength={8} required autoFocus /></Field><Field label="Repetir PIN"><input className="input-control" name="confirmPin" type="password" inputMode="numeric" pattern="[0-9]{4,8}" minLength={4} maxLength={8} required /></Field><div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setModal(null)}>Cancelar</button><button type="submit" className="button button-dark" disabled={busy}>Actualizar PIN</button></div></form>
        </AppModal>
      )}

      {modal === "void" && saleToVoid && (
        <AppModal title="Anular venta" description="Esta accion conserva el registro y restituye las existencias." onClose={() => { setModal(null); setSaleToVoid(null); }}>
          <form className="modal-form" onSubmit={(event) => void confirmVoid(event)}>
            <div className="void-summary"><span className="void-icon"><CircleAlert size={20} /></span><div><strong>Venta de {money(saleToVoid.total_cup)}</strong><small>{dateLabel(saleToVoid.created_at)} · {timeLabel(saleToVoid.created_at)}</small></div></div>
            <Field label="Confirma con el PIN del dueño"><input className="input-control" name="voidPin" type="password" inputMode="numeric" pattern="[0-9]{4,8}" required autoFocus /></Field>
            <div className="modal-actions"><button className="button button-outline" type="button" onClick={() => setModal(null)}>Volver</button><button className="button button-danger" type="submit" disabled={busy}><X size={16} /> Anular venta</button></div>
          </form>
        </AppModal>
      )}

      {modal === "sale" && selectedSale && <SaleDetailModal sale={selectedSale} onClose={() => setModal(null)} />}

      {modal === "restore" && (
        <AppModal title="Restaurar respaldo" description="Se validara la estructura y los montos CUP antes de reemplazar los datos." onClose={() => { setModal(null); setRestoreCandidate(null); }}>
          <div className="modal-form"><div className="restore-warning"><CircleAlert size={20} /><span>La restauracion reemplaza el catalogo, turnos e historial de este equipo. Exporta una copia actual antes de continuar.</span></div><div className="modal-actions"><button className="button button-outline" onClick={() => setModal(null)}>Cancelar</button><button className="button button-danger" onClick={() => void restoreBackup()} disabled={busy}><Upload size={16} /> Restaurar datos</button></div></div>
        </AppModal>
      )}

      {closeResult && <CloseResultModal shift={closeResult} onClose={() => setCloseResult(null)} onBackup={() => { setCloseResult(null); setPage("backups"); requestBackupExport(); }} />}

      {notice && <div className={`toast toast-${notice.type}`} role="status"><span className="toast-icon">{notice.type === "success" ? <CheckCircle2 size={18} /> : notice.type === "error" ? <CircleAlert size={18} /> : <CircleHelp size={18} />}</span><span>{notice.message}</span><button onClick={() => setNotice(null)} aria-label="Cerrar aviso"><X size={15} /></button></div>}
    </div>
  );
}

type CartLine = { product: Product; quantity: number; unitPrice: number };

function CartContents({
  lines,
  total,
  quantity,
  onChange,
  onClear,
  onCheckout,
  hasShift,
  mobile = false,
}: {
  lines: CartLine[];
  total: number;
  quantity: number;
  onChange: (productId: string, amount: number) => void;
  onClear: () => void;
  onCheckout: () => void;
  hasShift: boolean;
  mobile?: boolean;
}) {
  return (
    <>
      <div className="cart-heading"><div><div className="cart-title-row"><h2>Venta actual</h2>{quantity > 0 && <span className="cart-count">{quantity}</span>}</div><p>{hasShift ? "Los productos quedan reservados hasta cobrar." : "Abre un turno para finalizar el cobro."}</p></div>{quantity > 0 && <button className="cart-clear" onClick={onClear}>Vaciar</button>}</div>
      <div className={`cart-items${mobile ? " cart-items-mobile" : ""}`}>
        {lines.length > 0 ? lines.map(({ product, quantity: lineQuantity, unitPrice }) => (
          <div className="cart-line" key={product.id}>
            <ProductGlyph product={product} />
            <div className="cart-line-info"><strong>{product.name}</strong><small>{money(unitPrice, true)} c/u</small><div className="quantity-control"><button onClick={() => onChange(product.id, -1)} aria-label={`Quitar ${product.name}`}><Minus size={13} /></button><span className="tabular-nums">{lineQuantity}</span><button onClick={() => onChange(product.id, 1)} aria-label={`Agregar ${product.name}`}><Plus size={13} /></button></div></div>
            <strong className="cart-line-total tabular-nums">{formatNumber(unitPrice * lineQuantity)}</strong>
          </div>
        )) : <div className="cart-empty"><span className="cart-empty-icon"><ShoppingCart size={23} /></span><strong>Tu venta empieza aqui</strong><span>Toca un producto para agregarlo a esta cuenta.</span></div>}
      </div>
      <div className="cart-footer">
        <div className="cart-subtotal"><span>Subtotal</span><strong>{money(total)}</strong></div>
        <div className="cart-total-line"><span>Total a cobrar</span><strong>{money(total)}</strong></div>
        <button className="button button-pay" onClick={onCheckout} disabled={quantity === 0}>{hasShift ? <><CreditCard size={17} /> Cobrar venta <span className="pay-shortcut">Enter</span></> : <><Plus size={17} /> Abrir turno y cobrar</>}</button>
        <div className="cart-secure"><LockKeyhole size={13} /> Registro local protegido</div>
      </div>
    </>
  );
}

function MoneyInput({
  name,
  defaultValue,
  value,
  onChange,
  min,
  required,
  autoFocus,
  placeholder,
}: {
  name?: string;
  defaultValue?: string;
  value?: string;
  onChange?: (value: string) => void;
  min?: string;
  required?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  return <div className="money-input-wrap"><input className="input-control money-input tabular-nums" name={name} type="number" inputMode="numeric" min={min ?? "0"} step="1" value={value} defaultValue={defaultValue} onChange={onChange ? (event) => onChange(event.target.value) : undefined} required={required} autoFocus={autoFocus} placeholder={placeholder} /><span>CUP</span></div>;
}

function CheckoutModal({
  total,
  lines,
  busy,
  onClose,
  onSubmit,
}: {
  total: number;
  lines: Array<{ name: string; quantity: number; total: number }>;
  busy: boolean;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>, payment: { cash: number; transfer: number; transactionNumber: string }) => void;
}) {
  const [cashEnabled, setCashEnabled] = useState(true);
  const [transferEnabled, setTransferEnabled] = useState(false);
  const [cash, setCash] = useState(String(total));
  const [transfer, setTransfer] = useState("0");
  const [transactionNumber, setTransactionNumber] = useState("");
  const cashValue = Number(cash || 0);
  const transferValue = Number(transfer || 0);
  const dueByCash = Math.max(total - transferValue, 0);
  const missing = Math.max(dueByCash - cashValue, 0);
  const change = Math.max(cashValue - dueByCash, 0);
  const transferError = transferEnabled && transferValue > 0 && !transactionNumber.trim();
  const paymentError = (!cashEnabled && !transferEnabled)
    ? "Selecciona al menos un metodo de pago."
    : !Number.isSafeInteger(cashValue) || !Number.isSafeInteger(transferValue)
      ? "Los montos deben ser enteros de CUP."
      : transferValue > total
        ? "La transferencia no puede superar el total."
        : missing > 0
          ? `Faltan ${formatCUP(missing)} por cobrar.`
          : transferError
            ? "El numero de transaccion es obligatorio."
            : null;

  function toggleTransfer(enabled: boolean) {
    setTransferEnabled(enabled);
    if (enabled && !cashEnabled) {
      setCashEnabled(true);
      setCash(String(Math.ceil(total / 2)));
      setTransfer(String(Math.floor(total / 2)));
    } else if (enabled && cashEnabled) {
      setCash(String(Math.ceil(total / 2)));
      setTransfer(String(Math.floor(total / 2)));
    } else if (!enabled) {
      setCashEnabled(true);
      setCash(String(total));
      setTransfer("0");
      setTransactionNumber("");
    }
  }

  function toggleCash(enabled: boolean) {
    setCashEnabled(enabled);
    if (!enabled && !transferEnabled) {
      setTransferEnabled(true);
      setTransfer(String(total));
      setCash("0");
    } else if (enabled && !transferEnabled) {
      setCash(String(total));
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    if (paymentError) {
      event.preventDefault();
      return;
    }
    onSubmit(event, { cash: cashEnabled ? cashValue : 0, transfer: transferEnabled ? transferValue : 0, transactionNumber });
  }

  return (
    <AppModal title="Cobrar venta" description="Confirma los montos recibidos antes de finalizar." onClose={onClose} wide>
      <form className="checkout-form" onSubmit={submit}>
        <div className="checkout-layout">
          <div className="checkout-payment">
            <div className="checkout-total-block"><span>Total de la venta</span><strong>{money(total)}</strong><small>{lines.reduce((sum, line) => sum + line.quantity, 0)} productos · CUP entero</small></div>
            <div className="payment-methods">
              <button type="button" className={`payment-method-choice${cashEnabled ? " payment-choice-selected" : ""}`} onClick={() => toggleCash(!cashEnabled)}><span className="payment-choice-icon"><Banknote size={19} /></span><span><strong>CUP Efectivo</strong><small>{cashEnabled ? "Seleccionado" : "Agregar efectivo"}</small></span><span className="choice-check">{cashEnabled && <Check size={14} />}</span></button>
              <button type="button" className={`payment-method-choice${transferEnabled ? " payment-choice-selected" : ""}`} onClick={() => toggleTransfer(!transferEnabled)}><span className="payment-choice-icon transfer-choice-icon"><ArrowLeftRight size={18} /></span><span><strong>Transferencia</strong><small>{transferEnabled ? "Seleccionado" : "Agregar transferencia"}</small></span><span className="choice-check">{transferEnabled && <Check size={14} />}</span></button>
            </div>
            {cashEnabled && <Field label="Efectivo recibido"><MoneyInput value={cash} onChange={setCash} min="0" required autoFocus /></Field>}
            {transferEnabled && <>
              <Field label="Monto transferido"><MoneyInput value={transfer} onChange={setTransfer} min="0" required /></Field>
              <Field label="Numero de transaccion" helper="Transfermovil u operacion bancaria. Obligatorio si el monto es mayor que cero."><input className="input-control" value={transactionNumber} onChange={(event) => setTransactionNumber(event.target.value)} placeholder="Ej. 874512309" maxLength={60} autoComplete="off" /></Field>
            </>}
            <div className={`payment-balance${missing > 0 ? " balance-missing" : change > 0 ? " balance-change" : ""}`}>
              <span>{missing > 0 ? "Falta por cubrir" : change > 0 ? "Vuelto en CUP efectivo" : "Monto cubierto"}</span>
              <strong>{money(missing > 0 ? missing : change > 0 ? change : total)}</strong>
            </div>
            {paymentError && <div className="form-error checkout-error"><CircleAlert size={15} />{paymentError}</div>}
          </div>
          <aside className="checkout-receipt"><div className="receipt-heading"><span>Detalle de la venta</span><span>{lines.length} lineas</span></div><div className="receipt-lines">{lines.map((line, index) => <div key={`${line.name}-${index}`}><span><strong>{line.name}</strong><small>{line.quantity} × {formatCUP(line.total / line.quantity)}</small></span><strong>{formatNumber(line.total)}</strong></div>)}</div><div className="receipt-total"><span>Total</span><strong>{money(total)}</strong></div><div className="receipt-note"><ShieldCheck size={15} /> Cobro y descuento de stock en una sola operacion local.</div></aside>
        </div>
        <div className="modal-actions checkout-actions"><button className="button button-outline" type="button" onClick={onClose}>Volver a la venta</button><button className="button button-pay" type="submit" disabled={busy || Boolean(paymentError)}><CheckCircle2 size={17} /> Confirmar cobro</button></div>
      </form>
    </AppModal>
  );
}

function ProductEditor({
  draft,
  categories,
  busy,
  onDraft,
  onClose,
  onSave,
  onDelete,
}: {
  draft: ProductDraft;
  categories: string[];
  busy: boolean;
  onDraft: (draft: ProductDraft) => void;
  onClose: () => void;
  onSave: (event: FormEvent<HTMLFormElement>) => void;
  onDelete?: () => void;
}) {
  const safeCost = Number.isSafeInteger(draft.cost_cup) && draft.cost_cup >= 0 ? draft.cost_cup : 0;
  const safeMargin = Number.isFinite(draft.margin_percent) && draft.margin_percent >= 0 ? draft.margin_percent : 0;
  const safeManualPrice = draft.manual_price_cup === null
    ? null
    : Number.isSafeInteger(draft.manual_price_cup) && draft.manual_price_cup >= 0 ? draft.manual_price_cup : null;
  const suggested = sellingPriceCUP(safeCost, safeMargin, safeManualPrice);
  const gain = suggested - safeCost;
  return (
    <AppModal title={draft.id ? "Editar producto" : "Agregar producto"} description="Precio y costo se guardan como CUP enteros." onClose={onClose} wide>
      <form className="product-form modal-form" onSubmit={onSave}>
        <div className="product-form-grid">
          <Field label="Nombre del producto"><input className="input-control" value={draft.name} onChange={(event) => onDraft({ ...draft, name: event.target.value })} maxLength={80} required autoFocus placeholder="Ej. Agua natural 1.5 L" /></Field>
          <Field label="Categoria"><input className="input-control" value={draft.category} onChange={(event) => onDraft({ ...draft, category: event.target.value })} list="product-categories" required placeholder="Despensa" /><datalist id="product-categories">{categories.map((category) => <option key={category} value={category} />)}</datalist></Field>
          <Field label="Codigo de barras · opcional"><input className="input-control" value={draft.sku ?? ""} onChange={(event) => onDraft({ ...draft, sku: event.target.value || null })} maxLength={60} placeholder="Escanea o escribe codigo" /></Field>
          <Field label="Costo de compra"><MoneyInput value={String(draft.cost_cup)} onChange={(value) => onDraft({ ...draft, cost_cup: Number(value || 0) })} min="0" required /></Field>
          <Field label="Margen de ganancia (%)"><input className="input-control tabular-nums" type="number" min="0" max="1000" step="1" value={draft.margin_percent} onChange={(event) => onDraft({ ...draft, margin_percent: Number(event.target.value || 0) })} required /></Field>
          <Field label="Precio manual · opcional"><MoneyInput value={draft.manual_price_cup === null ? "" : String(draft.manual_price_cup)} onChange={(value) => onDraft({ ...draft, manual_price_cup: value === "" ? null : Number(value) })} min="0" placeholder="Usar calculo por margen" /></Field>
          <Field label="Existencias"><input className="input-control tabular-nums" type="number" min="0" step="1" value={draft.stock} onChange={(event) => onDraft({ ...draft, stock: Number(event.target.value || 0) })} required /></Field>
          <Field label="Avisar cuando queden"><input className="input-control tabular-nums" type="number" min="0" step="1" value={draft.min_stock} onChange={(event) => onDraft({ ...draft, min_stock: Number(event.target.value || 0) })} required /></Field>
        </div>
        <div className="price-preview"><span className="preview-mark"><TrendingUp size={17} /></span><span className="preview-copy"><strong>Precio de venta</strong><small>{draft.manual_price_cup !== null ? "Precio manual aplicado" : `Costo ${formatCUP(draft.cost_cup)} + margen ${formatNumber(draft.margin_percent)}%`}</small></span><strong className="preview-price">{money(suggested)}</strong><span className="preview-gain">Ganancia estimada <strong>{money(gain, true)}</strong></span></div>
        <div className="product-active-row"><span><strong>Disponible para la venta</strong><small>Desactiva el producto sin borrar su historial.</small></span><button type="button" className={`toggle-control${draft.active ? " toggle-on" : ""}`} aria-pressed={draft.active} onClick={() => onDraft({ ...draft, active: !draft.active })}><i /></button></div>
        <div className="modal-actions product-actions">{onDelete && <button className="button button-delete" type="button" onClick={onDelete}><Trash2 size={15} /> Retirar</button>}<span className="action-spacer" /><button className="button button-outline" type="button" onClick={onClose}>Cancelar</button><button className="button button-dark" type="submit" disabled={busy}><Check size={16} /> Guardar producto</button></div>
      </form>
    </AppModal>
  );
}

function CloseShiftModal({
  shift,
  summary,
  showProfit,
  blind,
  onBlindChange,
  onClose,
  onSubmit,
  busy,
}: {
  shift: Shift;
  summary: ShiftSummary | null;
  showProfit: boolean;
  blind: boolean;
  onBlindChange: (blind: boolean) => void;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  busy: boolean;
}) {
  const [cashCount, setCashCount] = useState(blind ? "" : String(summary?.expected_cup_cash ?? shift.opening_cup_cash));
  const [transferCount, setTransferCount] = useState(blind ? "" : String(summary?.expected_transfer ?? 0));

  useEffect(() => {
    if (blind) {
      setCashCount("");
      setTransferCount("");
    } else {
      setCashCount(String(summary?.expected_cup_cash ?? shift.opening_cup_cash));
      setTransferCount(String(summary?.expected_transfer ?? 0));
    }
  }, [blind, shift.opening_cup_cash, summary?.expected_cup_cash, summary?.expected_transfer]);

  return (
    <AppModal title="Cerrar turno" description="Cuenta cada via y compara contra los importes registrados." onClose={onClose} wide>
      <form className="modal-form close-form" onSubmit={onSubmit}>
        <div className="close-shift-head"><span className="close-shift-icon"><CalendarClock size={19} /></span><span><strong>Turno de {timeLabel(shift.opened_at)}</strong><small>Fondo inicial {money(shift.opening_cup_cash, true)} · {summary?.sales_count ?? 0} ventas completadas</small></span><button type="button" className={`blind-toggle${blind ? " blind-toggle-on" : ""}`} onClick={() => onBlindChange(!blind)}><span>{blind ? "Conteo ciego" : "Conteo asistido"}</span><i>{blind ? <LockKeyhole size={13} /> : <BadgeCheck size={13} />}</i></button></div>
        <div className="expected-breakdown">
          <div><span><Banknote size={15} /> CUP Efectivo esperado</span><strong>{blind ? "•••••• CUP" : money(summary?.expected_cup_cash ?? shift.opening_cup_cash)}</strong></div>
          <div><span><ArrowLeftRight size={15} /> Transferencia esperada</span><strong>{blind ? "•••••• CUP" : money(summary?.expected_transfer ?? 0)}</strong></div>
        </div>
        <div className="count-fields"><Field label="Efectivo contado · CUP"><MoneyInput name="countedCash" value={cashCount} onChange={setCashCount} min="0" required autoFocus placeholder="0" /></Field><Field label="Transferencias conciliadas · CUP"><MoneyInput name="countedTransfer" value={transferCount} onChange={setTransferCount} min="0" required placeholder="0" /></Field></div>
        <Field label="Nota del cierre · opcional"><textarea className="input-control textarea-control" name="notes" maxLength={500} placeholder="Anota faltantes, sobrantes o incidencias del turno." /></Field>
        {showProfit && <div className="close-estimate"><span>Ganancia neta estimada</span><strong>{money(summary?.estimated_profit_cup ?? 0)}</strong></div>}
        <div className="modal-actions"><button className="button button-outline" type="button" onClick={onClose}>Seguir en caja</button><button className="button button-danger" type="submit" disabled={busy}><LockKeyhole size={16} /> Confirmar cierre</button></div>
      </form>
    </AppModal>
  );
}

function SalesTable({
  sales,
  onOpen,
  onVoid,
  full = false,
}: {
  sales: SaleDetails[];
  onOpen: (sale: SaleDetails) => void;
  onVoid: (sale: SaleDetails) => void;
  full?: boolean;
}) {
  const visible = full ? sales : sales.slice(0, 30);
  return (
    <div className="sales-table-wrap">
      <table className="data-table sales-table">
        <thead><tr><th>Hora</th><th>Venta</th><th>Metodo y referencia</th><th>Estado</th><th className="align-right">Total</th><th /></tr></thead>
        <tbody>{visible.map((sale) => {
          const paymentLabels = sale.payments.map((payment) => payment.method === "CUP_CASH" ? "CUP efectivo" : `Transf. ${payment.transaction_number ?? ""}`);
          return <tr key={sale.id} className="sale-row" onClick={() => onOpen(sale)}>
            <td><span className="sale-time">{timeLabel(sale.created_at)}</span><small className="sale-date">{dateLabel(sale.created_at)}</small></td>
            <td><button className="sale-id" onClick={(event) => { event.stopPropagation(); onOpen(sale); }}>#{sale.id.slice(0, 8).toUpperCase()}</button><small className="sale-item-count">{sale.items.reduce((sum, item) => sum + item.quantity, 0)} articulos</small></td>
            <td><div className="payment-labels">{paymentLabels.map((label, index) => <span key={`${sale.id}-${index}`} className={label.startsWith("Transf.") ? "transaction-label" : "cash-label"}>{label}</span>)}</div></td>
            <td><span className={`sale-status${sale.status === "VOIDED" ? " sale-voided" : ""}`}>{sale.status === "COMPLETED" ? "Completada" : "Anulada"}</span></td>
            <td className="align-right"><strong className={`sale-total tabular-nums${sale.status === "VOIDED" ? " void-total" : ""}`}>{money(sale.total_cup)}</strong>{sale.change_given_cup > 0 && <small className="change-hint">Vuelto {formatNumber(sale.change_given_cup)} CUP</small>}</td>
            <td className="sale-actions-cell">{sale.status === "COMPLETED" && <button className="void-action" onClick={(event) => { event.stopPropagation(); onVoid(sale); }}>Anular</button>}<ChevronRight size={16} className="sale-chevron" /></td>
          </tr>;
        })}</tbody>
      </table>
      {visible.length === 0 && <div className="empty-state table-empty"><span className="empty-icon"><History size={22} /></span><strong>Aun no hay ventas registradas</strong><span>Cuando completes un cobro, aparecera con su metodo de pago y referencia.</span></div>}
      {!full && sales.length > 30 && <div className="table-footer-note">Se muestran las ultimas 30 ventas de este turno.</div>}
    </div>
  );
}

function SaleDetailModal({ sale, onClose }: { sale: SaleDetails; onClose: () => void }) {
  return (
    <AppModal title="Detalle de venta" description={`${dateLabel(sale.created_at)} · ${timeLabel(sale.created_at)} · #${sale.id.slice(0, 8).toUpperCase()}`} onClose={onClose}>
      <div className="sale-detail-content">
        <div className={`detail-sale-state${sale.status === "VOIDED" ? " detail-voided" : ""}`}><span>{sale.status === "COMPLETED" ? <CheckCircle2 size={18} /> : <CircleAlert size={18} />}</span><strong>{sale.status === "COMPLETED" ? "Venta completada" : "Venta anulada"}</strong><span className="detail-total">{money(sale.total_cup)}</span></div>
        <div className="sale-detail-lines">{sale.items.map((item) => <div key={item.id}><span><strong>{item.product_name}</strong><small>{item.quantity} × {money(item.unit_price_cup, true)}</small></span><strong>{money(item.quantity * item.unit_price_cup, true)}</strong></div>)}</div>
        <div className="sale-detail-block"><span className="detail-label">PAGOS</span>{sale.payments.map((payment) => <div className="detail-payment" key={payment.id}><span>{payment.method === "CUP_CASH" ? <><Banknote size={15} /> CUP Efectivo</> : <><ArrowLeftRight size={15} /> Transferencia</>}</span><strong>{money(payment.amount_cup, true)}</strong>{payment.transaction_number && <small>Ref. {payment.transaction_number}</small>}</div>)}{sale.change_given_cup > 0 && <div className="detail-change"><span>Vuelto entregado</span><strong>{money(sale.change_given_cup, true)}</strong></div>}</div>
        <div className="detail-historical-note"><ShieldCheck size={15} /><span>Costo historico por producto protegido. Las modificaciones actuales no alteran esta venta.</span></div>
        <button className="button button-outline button-wide" onClick={onClose}>Cerrar detalle</button>
      </div>
    </AppModal>
  );
}

function CloseResultModal({ shift, onClose, onBackup }: { shift: Shift; onClose: () => void; onBackup: () => void }) {
  const cashDifference = (shift.counted_cup_cash ?? 0) - shift.expected_cup_cash;
  const transferDifference = (shift.counted_transfer ?? 0) - shift.expected_transfer;
  const balanced = cashDifference === 0 && transferDifference === 0;
  return (
    <AppModal title="Turno cerrado" description="El conteo queda guardado para conciliacion." onClose={onClose}>
      <div className="close-result-content">
        <div className={`close-result-stamp${balanced ? " result-balanced" : " result-unbalanced"}`}>{balanced ? <CheckCircle2 size={23} /> : <CircleAlert size={23} />}<span><strong>{balanced ? "Caja cuadrada" : "Diferencias por revisar"}</strong><small>{dateLabel(shift.opened_at)} · Turno cerrado {shift.closed_at ? timeLabel(shift.closed_at) : ""}</small></span></div>
        <div className="close-result-lines"><div><span>CUP Efectivo · esperado</span><strong>{money(shift.expected_cup_cash, true)}</strong><small>Contado {formatCUP(shift.counted_cup_cash ?? 0)}</small><em className={cashDifference === 0 ? "difference-zero" : "difference-nonzero"}>{cashDifference > 0 ? "+" : ""}{formatNumber(cashDifference)} CUP</em></div><div><span>Transferencia · esperada</span><strong>{money(shift.expected_transfer, true)}</strong><small>Conciliada {formatCUP(shift.counted_transfer ?? 0)}</small><em className={transferDifference === 0 ? "difference-zero" : "difference-nonzero"}>{transferDifference > 0 ? "+" : ""}{formatNumber(transferDifference)} CUP</em></div></div>
        <div className="close-result-reminder"><FileArchive size={18} /><span><strong>Protege el cierre</strong><small>Guarda un respaldo JSON fuera de este dispositivo.</small></span></div>
        <div className="modal-actions"><button className="button button-outline" onClick={onClose}>Listo</button><button className="button button-dark" onClick={onBackup}><ArrowDownToLine size={16} /> Hacer respaldo</button></div>
      </div>
    </AppModal>
  );
}

export default App;import { memo, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpRight,
  BadgeCheck,
  Banknote,
  Barcode,
  BriefcaseBusiness,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleHelp,
  CreditCard,
  FileArchive,
  FileJson2,
  Filter,
  GlassWater,
  History,
  House,
  KeyRound,
  LockKeyhole,
  LogOut,
  Minus,
  Package,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Store,
  Trash2,
  TrendingUp,
  Upload,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import iconUrl from "./assets/icon.ico";
import { BRAND_NAME } from "./lib/constants";
import { dateLabel, timeLabel } from "./lib/format";
import { formatCUP, formatNumber, sellingPriceCUP } from "./lib/money";
import { createRepository } from "./lib/runtime";
import { verifyPin } from "./lib/security";
import type {
  Product,
  ProductDraft,
  SaleDetails,
  Settings,
  Shift,
  ShiftSummary,
  UserRole,
} from "./lib/types";

type Page = "pos" | "inventory" | "shifts" | "history" | "backups";
type Notice = { type: "success" | "error" | "info"; message: string };
type ModalName = "owner" | "product" | "open-shift" | "close-shift" | "checkout" | "stock" | "business" | "pin" | "void" | "sale" | "restore" | null;

const OWNER_SESSION_MS = 5 * 60 * 1000;

const pageDetails: Record<Page, { label: string; title: string; icon: LucideIcon }> = {
  pos: { label: "Caja rapida", title: "Caja rapida", icon: ShoppingCart },
  inventory: { label: "Inventario", title: "Inventario", icon: Package },
  shifts: { label: "Turnos", title: "Turnos y caja", icon: Wallet },
  history: { label: "Historial", title: "Historial de ventas", icon: History },
  backups: { label: "Respaldo", title: "Datos y respaldo", icon: FileArchive },
};

const categoryIcons: Record<string, LucideIcon> = {
  Bebidas: GlassWater,
  Despensa: ShoppingBag,
  Higiene: Sparkles,
  Hogar: House,
};

function money(value: number, compact = false) {
  return (
    <span className={`money tabular-nums${compact ? " money-compact" : ""}`}>
      {formatNumber(value)} <span>CUP</span>
    </span>
  );
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]?.toUpperCase() ?? "").join("") || "LG";
}

function storageLabel(): string {
  if (typeof window !== "undefined" && window.laGabta?.platform === "electron") return "SQLite local (better-sqlite3)";
  if (typeof window !== "undefined" && window.laGabta?.platform === "capacitor") return "SQLite nativo (Android)";
  return "IndexedDB local (navegador)";
}

function AppModal({
  title,
  description,
  onClose,
  children,
  wide = false,
  locked = false,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  locked?: boolean;
}) {
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && !locked && onClose()}>
      <section className={`modal-sheet${wide ? " modal-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-handle" />
        <header className="modal-heading">
          <div>
            <h2>{title}</h2>
            {description && <p>{description}</p>}
          </div>
          {!locked && <button className="icon-button modal-close" onClick={onClose} aria-label="Cerrar ventana"><X size={19} /></button>}
        </header>
        {children}
      </section>
    </div>
  );
}

function Field({
  label,
  helper,
  children,
}: {
  label: string;
  helper?: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {helper && <span className="field-helper">{helper}</span>}
    </label>
  );
}

function ProductGlyph({ product, large = false }: { product: Product; large?: boolean }) {
  const Icon = categoryIcons[product.category] ?? Package;
  const className = `product-glyph ${large ? "product-glyph-large " : ""}${product.category.toLowerCase().replace(/\s+/g, "-")}`;
  return <span className={className}><Icon size={large ? 22 : 19} strokeWidth={1.8} /></span>;
}

const ProductTile = memo(function ProductTile({
  product,
  quantityInCart,
  onAdd,
}: {
  product: Product;
  quantityInCart: number;
  onAdd: (product: Product) => void;
}) {
  const unitPrice = sellingPriceCUP(product.cost_cup, product.margin_percent, product.manual_price_cup);
  return (
    <button className={`product-tile${product.stock === 0 ? " product-soldout" : ""}`} onClick={() => onAdd(product)} disabled={product.stock === 0}>
      <div className="product-tile-top"><ProductGlyph product={product} /><span className={product.stock <= product.min_stock ? "stock-low" : "stock-good"}>{product.stock <= product.min_stock ? "Pocas" : `${product.stock} uds`}</span></div>
      <span className="product-name">{product.name}</span>
      <span className="product-price">{money(unitPrice)}</span>
      <span className="product-category">{product.category}</span>
      {quantityInCart > 0 && <span className="in-cart-count">{quantityInCart}</span>}
    </button>
  );
});

function App() {
  const repository = useMemo(() => createRepository(), []);
  const searchRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const ownerPinRef = useRef<string>("");
  const [page, setPage] = useState<Page>("pos");
  const [products, setProducts] = useState<Product[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [activeShift, setActiveShift] = useState<Shift | null>(null);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [sales, setSales] = useState<SaleDetails[]>([]);
  const [summary, setSummary] = useState<ShiftSummary | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("Todas");
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [inventorySearch, setInventorySearch] = useState("");
  const [ownerSessionUntil, setOwnerSessionUntil] = useState<number>(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [modal, setModal] = useState<ModalName>(null);
  const [ownerAction, setOwnerAction] = useState<((pin: string) => void) | null>(null);
  const [ownerPinInput, setOwnerPinInput] = useState("");
  const [ownerPinError, setOwnerPinError] = useState("");
  const [productDraft, setProductDraft] = useState<ProductDraft | null>(null);
  const [stockProduct, setStockProduct] = useState<Product | null>(null);
  const [selectedSale, setSelectedSale] = useState<SaleDetails | null>(null);
  const [saleToVoid, setSaleToVoid] = useState<SaleDetails | null>(null);
  const [restoreCandidate, setRestoreCandidate] = useState<unknown>(null);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [blindCount, setBlindCount] = useState(true);
  const [closeResult, setCloseResult] = useState<Shift | null>(null);
  const [businessNameDraft, setBusinessNameDraft] = useState("");

  const role: UserRole = ownerSessionUntil > Date.now() ? "OWNER" : "CASHIER";

  const notify = useCallback((message: string, type: Notice["type"] = "info") => {
    setNotice({ message, type });
    window.setTimeout(() => setNotice((current) => current?.message === message ? null : current), 3400);
  }, []);

  const reload = useCallback(async () => {
    const [nextProducts, nextSettings, nextActiveShift, nextShifts, nextSales] = await Promise.all([
      repository.listProducts(),
      repository.getSettings(),
      repository.getActiveShift(),
      repository.listShifts(),
      repository.listSales(),
    ]);
    setProducts(nextProducts);
    setSettings(nextSettings);
    setActiveShift(nextActiveShift);
    setShifts(nextShifts);
    setSales(nextSales);
    setSummary(nextActiveShift ? await repository.getShiftSummary(nextActiveShift.id) : null);
  }, [repository]);

  useEffect(() => {
    let alive = true;
    repository.initialize()
      .then(() => reload())
      .catch((error: unknown) => notify(error instanceof Error ? error.message : "No se pudo iniciar la base local.", "error"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [repository, reload, notify]);

  useEffect(() => {
    if (ownerSessionUntil <= Date.now()) return;
    const remaining = ownerSessionUntil - Date.now();
    const timer = window.setTimeout(() => {
      ownerPinRef.current = "";
      setOwnerSessionUntil(0);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [ownerSessionUntil]);

  useEffect(() => {
    const clear = () => {
      ownerPinRef.current = "";
      setOwnerSessionUntil(0);
    };
    const onVisibility = () => { if (document.hidden) clear(); };
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const activeProducts = useMemo(() => products.filter((product) => product.active && !product.deleted_at), [products]);
  const categories = useMemo(() => ["Todas", ...Array.from(new Set(activeProducts.map((product) => product.category))).sort()], [activeProducts]);
  const visiblePosProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return activeProducts.filter((product) => {
      const matchesTerm = !term || product.name.toLowerCase().includes(term) || product.sku?.toLowerCase().includes(term);
      const matchesCategory = categoryFilter === "Todas" || product.category === categoryFilter;
      const matchesStock = !lowStockOnly || product.stock <= product.min_stock;
      return matchesTerm && matchesCategory && matchesStock;
    });
  }, [activeProducts, search, categoryFilter, lowStockOnly]);
  const visibleInventory = useMemo(() => {
    const term = inventorySearch.trim().toLowerCase();
    return products.filter((product) => {
      const matchesTerm = !term || product.name.toLowerCase().includes(term) || product.sku?.toLowerCase().includes(term);
      return matchesTerm && (!lowStockOnly || product.stock <= product.min_stock);
    });
  }, [products, inventorySearch, lowStockOnly]);
  const cartLines = useMemo(() => Object.entries(cart).flatMap(([id, quantity]) => {
    const product = activeProducts.find((item) => item.id === id);
    return product ? [{ product, quantity, unitPrice: sellingPriceCUP(product.cost_cup, product.margin_percent, product.manual_price_cup) }] : [];
  }), [activeProducts, cart]);
  const cartQuantity = useMemo(() => cartLines.reduce((sum, line) => sum + line.quantity, 0), [cartLines]);
  const cartTotal = useMemo(() => cartLines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0), [cartLines]);
  const capitalCUP = useMemo(() => activeProducts.reduce((sum, product) => sum + product.cost_cup * product.stock, 0), [activeProducts]);
  const lowStockCount = useMemo(() => activeProducts.filter((product) => product.stock <= product.min_stock).length, [activeProducts]);
  const latestClosedShift = useMemo(() => shifts.find((shift) => shift.status === "CLOSED"), [shifts]);
  const backupDue = Boolean(latestClosedShift && (!settings?.last_backup_at || settings.last_backup_at < (latestClosedShift.closed_at ?? 0)));

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "F2") {
        event.preventDefault();
        setPage("pos");
        window.setTimeout(() => searchRef.current?.focus(), 30);
      }
      if (event.key === "Escape") {
        setMobileCartOpen(false);
        if (modal && modal !== "owner") setModal(null);
        else if (modal === "owner") {
          setModal(null);
          setOwnerAction(null);
        }
      }
      if (event.key === "Enter" && page === "pos" && !modal && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault();
        if (cartQuantity > 0) setModal("checkout");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modal, page, cartQuantity]);

  async function guarded(action: () => Promise<void>, successMessage?: string) {
    setBusy(true);
    try {
      await action();
      if (successMessage) notify(successMessage, "success");
    } catch (error) {
      notify(error instanceof Error ? error.message : "No se pudo completar la operacion.", "error");
    } finally {
      setBusy(false);
    }
  }

  function askForOwner(action?: (pin: string) => void) {
    setOwnerAction(() => action ?? null);
    setOwnerPinInput("");
    setOwnerPinError("");
    setModal("owner");
  }

  async function unlockOwner(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings) return;
    setBusy(true);
    try {
      if (!(await verifyPin(ownerPinInput, settings.owner_pin_hash))) {
        setOwnerPinError("El PIN no coincide. Intentalo de nuevo.");
        return;
      }
      ownerPinRef.current = ownerPinInput;
      setOwnerSessionUntil(Date.now() + OWNER_SESSION_MS);
      setModal(null);
      const action = ownerAction;
      setOwnerAction(null);
      action?.(ownerPinInput);
    } finally {
      setBusy(false);
    }
  }

  function lockOwner() {
    ownerPinRef.current = "";
    setOwnerSessionUntil(0);
    notify("Sesion de dueño bloqueada.", "info");
  }

  const addToCart = useCallback((product: Product) => {
    if (product.stock <= 0) {
      notify("Este producto no tiene existencias.", "error");
      return;
    }
    setCart((current) => {
      const existing = current[product.id] ?? 0;
      if (existing >= product.stock) {
        notify(`Solo quedan ${product.stock} unidades de ${product.name}.`, "error");
        return current;
      }
      return { ...current, [product.id]: existing + 1 };
    });
  }, [notify]);

  function changeCart(productId: string, amount: number) {
    setCart((current) => {
      const next = (current[productId] ?? 0) + amount;
      if (next <= 0) {
        const copy = { ...current };
        delete copy[productId];
        return copy;
      }
      const product = activeProducts.find((item) => item.id === productId);
      if (product && next > product.stock) {
        notify(`Solo quedan ${product.stock} unidades disponibles.`, "error");
        return current;
      }
      return { ...current, [productId]: next };
    });
  }

  function handleBarcodeEnter(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    const code = search.trim().toLowerCase();
    if (!code) return;
    const exact = activeProducts.find((product) => product.sku?.toLowerCase() === code);
    if (exact) {
      event.preventDefault();
      addToCart(exact);
      setSearch("");
    }
  }

  function openProductEditor(product?: Product) {
    const draft: ProductDraft = product ? {
      id: product.id,
      sku: product.sku,
      name: product.name,
      category: product.category,
      cost_cup: product.cost_cup,
      margin_percent: product.margin_percent,
      manual_price_cup: product.manual_price_cup,
      stock: product.stock,
      min_stock: product.min_stock,
      active: product.active,
    } : {
      sku: null,
      name: "",
      category: categories.find((category) => category !== "Todas") ?? "Despensa",
      cost_cup: 0,
      margin_percent: 35,
      manual_price_cup: null,
      stock: 0,
      min_stock: 5,
      active: true,
    };
    setProductDraft(draft);
    setModal("product");
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!productDraft || !ownerPinRef.current) return;
    await guarded(async () => {
      await repository.saveProduct(productDraft, ownerPinRef.current);
      await reload();
      setModal(null);
      notify(productDraft.id ? "Producto actualizado." : "Producto agregado al catalogo.", "success");
    });
  }

  async function deleteProduct(product: Product) {
    if (!ownerPinRef.current) return;
    const confirmed = window.confirm(`¿Retirar "${product.name}" del catalogo? Las ventas anteriores se conservan.`);
    if (!confirmed) return;
    await guarded(async () => {
      await repository.deleteProduct(product.id, ownerPinRef.current);
      await reload();
      setModal(null);
      notify("Producto retirado del catalogo.", "success");
    });
  }

  async function openNewShift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const opening = Number(formData.get("openingCash"));
    await guarded(async () => {
      await repository.openShift(opening);
      await reload();
      setModal(null);
      notify("Turno abierto. La caja esta lista para vender.", "success");
    });
  }

  async function closeCurrentShift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeShift) return;
    const formData = new FormData(event.currentTarget);
    const cash = Number(formData.get("countedCash"));
    const transfer = Number(formData.get("countedTransfer"));
    const notes = String(formData.get("notes") ?? "");
    await guarded(async () => {
      const closed = await repository.closeShift(activeShift.id, cash, transfer, notes);
      setCloseResult(closed);
      setCart({});
      await reload();
      setModal(null);
      notify("Turno cerrado. Revisa el cuadre y guarda una copia de respaldo.", "success");
    });
  }

  async function completeSale(event: FormEvent<HTMLFormElement>, payment: { cash: number; transfer: number; transactionNumber: string }) {
    event.preventDefault();
    await guarded(async () => {
      const details = await repository.createSale(
        cartLines.map((line) => ({ product_id: line.product.id, quantity: line.quantity })),
        { cash_received_cup: payment.cash, transfer_amount_cup: payment.transfer, transaction_number: payment.transactionNumber },
      );
      setCart({});
      setModal(null);
      setMobileCartOpen(false);
      await reload();
      notify(`Venta de ${formatCUP(details.total_cup)} registrada.`, "success");
    });
  }

  async function confirmVoid(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!saleToVoid) return;
    const formData = new FormData(event.currentTarget);
    const pin = String(formData.get("voidPin") ?? "");
    await guarded(async () => {
      await repository.voidSale(saleToVoid.id, pin);
      setModal(null);
      setSaleToVoid(null);
      await reload();
      notify("Venta anulada; las existencias fueron restituidas.", "success");
    });
  }

  async function adjustStock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!stockProduct || !ownerPinRef.current) return;
    const formData = new FormData(event.currentTarget);
    const direction = String(formData.get("direction"));
    const amount = Number(formData.get("amount"));
    await guarded(async () => {
      await repository.adjustStock(stockProduct.id, direction === "add" ? amount : -amount, ownerPinRef.current);
      await reload();
      setModal(null);
      notify("Existencias actualizadas.", "success");
    });
  }

  async function updateBusinessName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ownerPinRef.current) return;
    await guarded(async () => {
      await repository.setBusinessName(businessNameDraft, ownerPinRef.current);
      await reload();
      setModal(null);
      notify("Nombre del negocio actualizado.", "success");
    });
  }

  async function updateOwnerPin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ownerPinRef.current) return;
    const formData = new FormData(event.currentTarget);
    const nextPin = String(formData.get("newPin") ?? "");
    const confirmPin = String(formData.get("confirmPin") ?? "");
    if (nextPin !== confirmPin) {
      notify("Los PIN no coinciden.", "error");
      return;
    }
    await guarded(async () => {
      await repository.setOwnerPin(ownerPinRef.current, nextPin);
      ownerPinRef.current = nextPin;
      await reload();
      setModal(null);
      notify("PIN de dueño actualizado.", "success");
    });
  }

  async function exportBackup(pin: string) {
    await guarded(async () => {
      const backup = await repository.exportBackup(pin);
      const file = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(file);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `lgaveta-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      await repository.markBackupComplete();
      await reload();
      notify("Copia JSON descargada y marcada como reciente.", "success");
    });
  }

  function requestBackupExport() {
    askForOwner((pin) => void exportBackup(pin));
  }

  async function onBackupSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      setRestoreCandidate(parsed);
      askForOwner(() => setModal("restore"));
    } catch {
      notify("No se pudo leer el JSON. Comprueba que sea un respaldo de L´GaVeta.", "error");
    }
  }

  async function restoreBackup() {
    if (!ownerPinRef.current || restoreCandidate === null) return;
    const confirmed = window.confirm("La restauracion reemplazara los datos de este dispositivo. ¿Continuar?");
    if (!confirmed) return;
    await guarded(async () => {
      await repository.importBackup(restoreCandidate, ownerPinRef.current);
      setCart({});
      setModal(null);
      setRestoreCandidate(null);
      await reload();
      notify("Respaldo restaurado correctamente.", "success");
    });
  }

  async function backupDatabaseFile(pin?: string) {
    const nativeApi = window.laGabta;
    const backupDatabase = nativeApi?.backupDatabase;
    if (!backupDatabase) {
      notify("La copia .db esta disponible en la version de escritorio.", "info");
      return;
    }
    if (!pin) {
      askForOwner((ownerAccessPin) => void backupDatabaseFile(ownerAccessPin));
      return;
    }
    await guarded(async () => {
      const path = await backupDatabase(pin);
      if (path) {
        await repository.markBackupComplete();
        await reload();
        notify(`Base local respaldada: ${path}`, "success");
      }
    });
  }

  function beginCheckout() {
    if (cartQuantity === 0) return;
    if (!activeShift) {
      notify("Abre un turno para poder registrar la venta.", "info");
      setModal("open-shift");
      return;
    }
    setModal("checkout");
  }

  function showShiftSummary(shift: Shift) {
    void repository.getShiftSummary(shift.id).then(setSummary).catch((error: unknown) => {
      notify(error instanceof Error ? error.message : "No se pudo cargar el resumen del turno.", "error");
    });
  }

  const currentPage = pageDetails[page];
  const PageIcon = currentPage.icon;

  if (loading) {
    return (
      <div className="loading-screen">
        <img className="loading-logo" src={iconUrl} alt={BRAND_NAME} />
        <span>Abriendo caja local...</span>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#inicio" onClick={(event) => { event.preventDefault(); setPage("pos"); }}>
          <img className="brand-logo" src={iconUrl} alt={BRAND_NAME} />
          <span className="brand-copy"><strong>{settings?.business_name ?? BRAND_NAME}</strong><small>CAJA LOCAL</small></span>
        </a>
        <div className="store-switcher">
          <span className="store-avatar"><Store size={17} /></span>
          <span><strong>Punto de venta</strong><small>Dispositivo principal</small></span>
          <ChevronDown size={15} />
        </div>
        <div className="nav-caption">OPERACIONES</div>
        <nav className="side-nav" aria-label="Navegacion principal">
          {(Object.keys(pageDetails) as Page[]).map((item) => {
            const Icon = pageDetails[item].icon;
            const isActive = page === item;
            return (
              <button className={`nav-item${isActive ? " nav-item-active" : ""}`} key={item} onClick={() => setPage(item)}>
                <Icon size={18} strokeWidth={isActive ? 2.1 : 1.8} />
                <span>{pageDetails[item].label}</span>
                {item === "shifts" && activeShift && <i className="nav-live-dot" />}
              </button>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-offline"><span className="status-orb" /><span><strong>Listo para trabajar</strong><small>Los datos quedan aqui</small></span></div>
          <button className="account-row" onClick={() => role === "OWNER" ? lockOwner() : askForOwner()}>
            <span className={`account-avatar${role === "OWNER" ? " account-avatar-owner" : ""}`}>{initials(settings?.business_name ?? BRAND_NAME)}</span>
            <span className="account-copy"><strong>{role === "OWNER" ? "Modo dueño" : "Modo cajero"}</strong><small>{role === "OWNER" ? "Acceso protegido" : "Acceso limitado"}</small></span>
            {role === "OWNER" ? <LogOut size={16} /> : <KeyRound size={16} />}
          </button>
        </div>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb"><span>{BRAND_NAME}</span><ChevronRight size={14} /><strong><PageIcon size={15} />{currentPage.label}</strong></div>
          <div className="topbar-actions">
            <div className="local-chip"><span className="local-dot" /><span>Local</span><span className="local-divider" />Sin internet</div>
            {activeShift ? (
              <button className="shift-status-button" onClick={() => setPage("shifts")}><span className="shift-indicator" /><span>Turno abierto</span><span className="shift-clock">{timeLabel(activeShift.opened_at)}</span></button>
            ) : (
              <button className="button button-dark button-small" onClick={() => setModal("open-shift")}><Plus size={15} /> Abrir turno</button>
            )}
            <button className={`role-button${role === "OWNER" ? " role-button-owner" : ""}`} onClick={() => role === "OWNER" ? lockOwner() : askForOwner()} aria-label={role === "OWNER" ? "Bloquear modo dueño" : "Abrir modo dueño"}>
              {role === "OWNER" ? <ShieldCheck size={17} /> : <LockKeyhole size={17} />}
            </button>
          </div>
        </header>

        <main className="page-content">
          {page === "pos" && (
            <section className="pos-page page-enter">
              <div className="page-heading pos-heading">
                <div><div className="eyebrow">VENTA DEL DIA <span className="heading-dot" /></div><h1>Caja rapida</h1><p>Agrega productos y cobra en CUP, incluso sin conexion.</p></div>
                <button className="button button-outline keyboard-hint" onClick={() => { searchRef.current?.focus(); }}><span className="shortcut">F2</span> Buscar producto</button>
              </div>
              <div className="pos-layout">
                <div className="product-browser">
                  <div className="search-row">
                    <div className="search-field pos-search">
                      <Search size={19} />
                      <input ref={searchRef} value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={handleBarcodeEnter} placeholder="Buscar por nombre o escanear codigo..." aria-label="Buscar productos" />
                      {search ? <button className="clear-search" onClick={() => setSearch("")} aria-label="Limpiar busqueda"><X size={15} /></button> : <Barcode size={17} className="barcode-hint" />}
                    </div>
                    <button className={`filter-button${lowStockOnly ? " filter-active" : ""}`} onClick={() => setLowStockOnly((value) => !value)}><SlidersHorizontal size={17} /><span>Stock bajo</span>{lowStockCount > 0 && <i>{lowStockCount}</i>}</button>
                  </div>
                  <div className="category-row" aria-label="Filtrar por categoria">
                    {categories.map((category) => <button key={category} className={`category-button${categoryFilter === category ? " category-selected" : ""}`} onClick={() => setCategoryFilter(category)}>{category}</button>)}
                  </div>
                  <div className="product-grid">
                    {visiblePosProducts.map((product) => <ProductTile key={product.id} product={product} quantityInCart={cart[product.id] ?? 0} onAdd={addToCart} />)}
                    {visiblePosProducts.length === 0 && (
                      <div className="empty-state product-empty"><span className="empty-icon"><Search size={21} /></span><strong>No hay productos aqui</strong><span>Prueba otra busqueda o cambia el filtro.</span></div>
                    )}
                  </div>
                </div>
                <aside className="cart-panel">
                  <CartContents
                    lines={cartLines}
                    total={cartTotal}
                    quantity={cartQuantity}
                    onChange={changeCart}
                    onClear={() => setCart({})}
                    onCheckout={beginCheckout}
                    hasShift={Boolean(activeShift)}
                  />
                </aside>
              </div>
              <div className="mobile-cart-bar">
                <button className="mobile-cart-summary" onClick={() => setMobileCartOpen(true)}>
                  <span className="mobile-cart-icon"><ShoppingCart size={19} /><i>{cartQuantity}</i></span>
                  <span><strong>{cartQuantity ? `${cartQuantity} producto${cartQuantity === 1 ? "" : "s"}` : "Venta vacia"}</strong><small>{cartQuantity ? "Ver venta" : "Agrega un producto"}</small></span>
                  <span className="mobile-cart-total">{money(cartTotal)}</span>
                  <ChevronRight size={18} />
                </button>
              </div>
              {mobileCartOpen && (
                <div className="mobile-cart-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setMobileCartOpen(false)}>
                  <div className="mobile-cart-sheet"><button className="mobile-sheet-handle" onClick={() => setMobileCartOpen(false)} aria-label="Cerrar carrito" /><CartContents lines={cartLines} total={cartTotal} quantity={cartQuantity} onChange={changeCart} onClear={() => setCart({})} onCheckout={beginCheckout} hasShift={Boolean(activeShift)} mobile /></div>
                </div>
              )}
            </section>
          )}

          {page === "inventory" && (
            <section className="standard-page page-enter">
              <div className="page-heading inventory-heading">
                <div><div className="eyebrow">ALMACEN <span className="heading-dot" /></div><h1>Inventario</h1><p>Controla existencias y precios de venta en CUP.</p></div>
                <div className="heading-actions">
                  {role === "OWNER" && <div className="capital-summary"><span>Capital en almacen</span><strong>{money(capitalCUP)}</strong></div>}
                  <button className="button button-dark" onClick={() => askForOwner(() => openProductEditor())}><Plus size={17} /> Nuevo producto</button>
                </div>
              </div>
              <div className="inventory-toolbar">
                <div className="search-field inventory-search"><Search size={18} /><input value={inventorySearch} onChange={(event) => setInventorySearch(event.target.value)} placeholder="Buscar producto o codigo..." /><span className="inventory-count">{visibleInventory.length} articulos</span></div>
                <button className={`filter-button${lowStockOnly ? " filter-active" : ""}`} onClick={() => setLowStockOnly((value) => !value)}><Filter size={16} /> Stock bajo <i>{lowStockCount}</i></button>
                {role !== "OWNER" && <button className="access-note" onClick={() => askForOwner()}><LockKeyhole size={15} /> Costos y ajustes protegidos</button>}
              </div>
              <div className="inventory-table-wrap">
                <table className="data-table inventory-table">
                  <thead><tr><th>Producto</th><th>Categoria</th><th>Existencias</th><th>Precio de venta</th>{role === "OWNER" && <th>Costo / ganancia</th>}<th aria-label="Acciones" /></tr></thead>
                  <tbody>
                    {visibleInventory.map((product) => {
                      const price = sellingPriceCUP(product.cost_cup, product.margin_percent, product.manual_price_cup);
                      return (
                        <tr key={product.id}>
                          <td><div className="inventory-product"><ProductGlyph product={product} /><span><strong>{product.name}</strong><small>{product.sku ? `Codigo ${product.sku}` : "Sin codigo"}</small></span></div></td>
                          <td><span className="plain-category">{product.category}</span></td>
                          <td><span className={`stock-value${product.stock <= product.min_stock ? " stock-value-low" : ""}`}>{formatNumber(product.stock)} <small>uds</small></span>{product.stock <= product.min_stock && <span className="low-caption">Min. {formatNumber(product.min_stock)}</span>}</td>
                          <td><strong className="table-price">{money(price)}</strong></td>
                          {role === "OWNER" && <td><span className="cost-value">{money(product.cost_cup, true)}</span><small className="gain-caption">+{formatNumber(price - product.cost_cup)} CUP · {formatNumber(product.margin_percent)}%</small></td>}
                          <td className="table-actions"><button className="text-action" onClick={() => askForOwner(() => { setStockProduct(product); setModal("stock"); })}>Ajustar</button><button className="row-more" onClick={() => askForOwner(() => openProductEditor(product))} aria-label={`Editar ${product.name}`}><ChevronRight size={18} /></button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {visibleInventory.length === 0 && <div className="empty-state table-empty"><span className="empty-icon"><Package size={22} /></span><strong>El catalogo esta vacio</strong><span>Agrega productos para empezar a vender desde caja rapida.</span><button className="button button-outline" onClick={() => askForOwner(() => openProductEditor())}><Plus size={15} /> Crear primer producto</button></div>}
              </div>
              <div className="inventory-footnote"><CircleHelp size={15} /><span>El precio sugerido se redondea al CUP entero superior. El precio manual, si existe, tiene prioridad.</span></div>
            </section>
          )}

          {page === "shifts" && (
            <section className="standard-page page-enter">
              <div className="page-heading">
                <div><div className="eyebrow">CONTROL DE CAJA <span className="heading-dot" /></div><h1>Turnos y caja</h1><p>Cuadre por metodo de pago y cierre sin perder el detalle.</p></div>
                {activeShift ? <button className="button button-outline button-danger-outline" onClick={() => { setBlindCount(true); setModal("close-shift"); }}><LockKeyhole size={16} /> Cerrar turno</button> : <button className="button button-dark" onClick={() => setModal("open-shift")}><Plus size={16} /> Abrir turno</button>}
              </div>
              {activeShift ? (
                <>
                  <section className="shift-overview">
                    <div className="shift-overview-heading"><div><span className="live-pill"><i /> EN CURSO</span><h2>Turno iniciado {timeLabel(activeShift.opened_at)}</h2><p>Abierto el {dateLabel(activeShift.opened_at)} · Fondo inicial {money(activeShift.opening_cup_cash, true)}</p></div><button className="icon-button subtle-icon" onClick={() => showShiftSummary(activeShift)} aria-label="Actualizar resumen"><ArrowUpRight size={18} /></button></div>
                    <div className="shift-metrics">
                      <div><span>Ventas completadas</span><strong className="tabular-nums">{formatNumber(summary?.sales_count ?? 0)}</strong></div>
                      <div><span>Total vendido</span><strong>{money(summary?.total_sold_cup ?? 0)}</strong></div>
                      <div><span>Debe haber en caja</span><strong>{money(summary?.expected_cup_cash ?? activeShift.opening_cup_cash)}</strong></div>
                      <div><span>Transferencias</span><strong>{money(summary?.expected_transfer ?? 0)}</strong></div>
                      {role === "OWNER" && <div><span>Ganancia estimada</span><strong className="profit-value">{money(summary?.estimated_profit_cup ?? 0)}</strong></div>}
                    </div>
                  </section>
                  <div className="section-title-row"><div><h2>Movimientos del turno</h2><p>Los numeros de transaccion quedan visibles para conciliacion.</p></div><button className="text-action" onClick={() => setPage("history")}>Ver historial completo <ArrowUpRight size={14} /></button></div>
                  <SalesTable sales={sales.filter((sale) => sale.shift_id === activeShift.id)} onOpen={(sale) => { setSelectedSale(sale); setModal("sale"); }} onVoid={(sale) => { setSaleToVoid(sale); setModal("void"); }} />
                </>
              ) : (
                <div className="shift-closed-empty"><span className="empty-icon"><Wallet size={22} /></span><div><h2>No hay un turno abierto</h2><p>Abre caja con el fondo inicial para registrar ventas y llevar el cuadre de efectivo y transferencias.</p></div><button className="button button-dark" onClick={() => setModal("open-shift")}><Plus size={16} /> Abrir turno</button></div>
              )}
              <div className="section-title-row past-shifts-heading"><div><h2>Turnos anteriores</h2><p>El cierre conserva el conteo y las diferencias registradas.</p></div></div>
              <div className="shift-history-list">
                {shifts.filter((shift) => shift.status === "CLOSED").slice(0, 6).map((shift) => {
                  const cashGap = (shift.counted_cup_cash ?? 0) - shift.expected_cup_cash;
                  const transferGap = (shift.counted_transfer ?? 0) - shift.expected_transfer;
                  const balanced = cashGap === 0 && transferGap === 0;
                  const combinedGap = cashGap + transferGap;
                  return <div className="past-shift-row" key={shift.id}>
                    <span className="past-shift-icon"><CalendarClock size={18} /></span>
                    <span className="past-shift-date"><strong>{dateLabel(shift.opened_at)}</strong><small>{timeLabel(shift.opened_at)} — {shift.closed_at ? timeLabel(shift.closed_at) : "Abierto"}</small></span>
                    <span className="past-shift-amount"><strong>{money(shift.expected_cup_cash + shift.expected_transfer)}</strong><small>Esperado en total</small></span>
                    <span className={`difference-tag${balanced ? " difference-even" : " difference-gap"}`}>{balanced ? "Cuadrado" : combinedGap === 0 ? "Revisar vias" : `${combinedGap > 0 ? "+" : ""}${formatNumber(combinedGap)} CUP`}</span>
                  </div>;
                })}
                {!shifts.some((shift) => shift.status === "CLOSED") && <div className="quiet-empty">Los turnos cerrados apareceran aqui.</div>}
              </div>
            </section>
          )}

          {page === "history" && (
            <section className="standard-page page-enter">
              <div className="page-heading">
                <div><div className="eyebrow">REGISTRO LOCAL <span className="heading-dot" /></div><h1>Historial de ventas</h1><p>Ventas, pagos y referencias para conciliar Transfermovil.</p></div>
                <div className="history-total"><span>Movimientos guardados</span><strong className="tabular-nums">{formatNumber(sales.length)}</strong></div>
              </div>
              <SalesTable sales={sales} onOpen={(sale) => { setSelectedSale(sale); setModal("sale"); }} onVoid={(sale) => { setSaleToVoid(sale); setModal("void"); }} full />
            </section>
          )}

          {page === "backups" && (
            <section className="standard-page backup-page page-enter">
              <div className="page-heading">
                <div><div className="eyebrow">DATOS LOCALES <span className="heading-dot" /></div><h1>Respaldo y restauracion</h1><p>Protege la informacion del negocio sin depender de internet.</p></div>
                <div className="backup-state"><span className="backup-state-icon"><ShieldCheck size={20} /></span><span><strong>{settings?.last_backup_at ? "Respaldo reciente" : "Sin respaldo reciente"}</strong><small>{settings?.last_backup_at ? `Ultima copia ${dateLabel(settings.last_backup_at)}` : "Se guarda en este dispositivo"}</small></span></div>
              </div>
              {backupDue && <div className="backup-reminder"><span><CircleAlert size={18} /></span><div><strong>Turno cerrado: guarda una copia</strong><p>Un respaldo JSON permite recuperar el historial si el equipo se dana o cambia.</p></div><button className="button button-dark button-small" onClick={requestBackupExport}><ArrowDownToLine size={15} /> Respaldar ahora</button></div>}
              <div className="backup-actions">
                <section className="backup-action-row">
                  <span className="backup-action-icon"><FileJson2 size={21} /></span>
                  <div className="backup-action-copy"><strong>Exportar copia JSON</strong><p>Incluye productos, turnos, ventas y el costo historico de cada venta.</p><small>Archivo validado · Se puede guardar en USB o compartir fuera de linea</small></div>
                  <button className="button button-dark" onClick={requestBackupExport} disabled={busy}><ArrowDownToLine size={16} /> Descargar JSON</button>
                </section>
                <section className="backup-action-row">
                  <span className="backup-action-icon backup-import-icon"><Upload size={21} /></span>
                  <div className="backup-action-copy"><strong>Restaurar desde un archivo</strong><p>Reemplaza los datos locales por una copia compatible de L´GaVeta.</p><small>Solo el dueño puede restaurar; primero se valida el contenido completo.</small></div>
                  <button className="button button-outline" onClick={() => importRef.current?.click()}><Upload size={16} /> Elegir archivo</button>
                  <input ref={importRef} className="visually-hidden" type="file" accept="application/json,.json" onChange={(event) => void onBackupSelected(event)} />
                </section>
                <section className="backup-action-row">
                  <span className="backup-action-icon backup-db-icon"><FileArchive size={21} /></span>
                  <div className="backup-action-copy"><strong>Copia de base SQLite</strong><p>En escritorio guarda tambien una copia del archivo local <code>lagabta.db</code>.</p><small>Los datos de trabajo permanecen en la carpeta segura de la aplicacion.</small></div>
                  <button className="button button-outline" onClick={() => void backupDatabaseFile()}><ArrowDownToLine size={16} /> Respaldar .db</button>
                </section>
              </div>
              <div className="settings-divider" />
              <div className="section-title-row settings-title"><div><h2>Configuracion del negocio</h2><p>La moneda del sistema esta fijada a CUP entero.</p></div></div>
              <div className="settings-lines">
                <div className="settings-line"><span className="settings-line-icon"><Store size={18} /></span><span><strong>Nombre del negocio</strong><small>{settings?.business_name}</small></span><button className="text-action" onClick={() => askForOwner(() => { setBusinessNameDraft(settings?.business_name ?? ""); setModal("business"); })}>Editar <ChevronRight size={15} /></button></div>
                <div className="settings-line"><span className="settings-line-icon"><KeyRound size={18} /></span><span><strong>PIN del dueño</strong><small>Protegido con derivacion PBKDF2 local</small></span><button className="text-action" onClick={() => askForOwner(() => setModal("pin"))}>Cambiar PIN <ChevronRight size={15} /></button></div>
                <div className="settings-line"><span className="settings-line-icon"><BriefcaseBusiness size={18} /></span><span><strong>Almacenamiento</strong><small>{storageLabel()} · dispositivo {settings?.device_id.slice(0, 8)}</small></span><span className="storage-local-tag"><i /> En este equipo</span></div>
              </div>
              <div className="backup-footnote"><BadgeCheck size={16} /><span>Esta instalacion trabaja completamente sin internet. Los respaldos no se envian a ningun servidor.</span></div>
            </section>
          )}
        </main>
      </div>

      <nav className="mobile-nav" aria-label="Navegacion inferior">
        {(Object.keys(pageDetails) as Page[]).slice(0, 4).map((item) => {
          const Icon = pageDetails[item].icon;
          return <button key={item} className={`mobile-nav-item${page === item ? " mobile-nav-active" : ""}`} onClick={() => setPage(item)}><Icon size={19} /><span>{pageDetails[item].label}</span></button>;
        })}
        <button className={`mobile-nav-item${page === "backups" ? " mobile-nav-active" : ""}`} onClick={() => setPage("backups")}><Settings2 size={19} /><span>Mas</span></button>
      </nav>

      {modal === "owner" && (
        <AppModal title="Acceso de dueño" description="Ingresa el PIN local para desbloquear funciones protegidas." onClose={() => { setModal(null); setOwnerAction(null); }} locked={busy}>
          <form className="modal-form" onSubmit={(event) => void unlockOwner(event)}>
            <div className="pin-emblem"><KeyRound size={22} /></div>
            <Field label="PIN del dueño" helper="Entre 4 y 8 digitos. No se guarda en texto claro."><input autoFocus className="input-control pin-input" type="password" inputMode="numeric" pattern="[0-9]{4,8}" maxLength={8} value={ownerPinInput} onChange={(event) => setOwnerPinInput(event.target.value.replace(/\D/g, ""))} required /></Field>
            {ownerPinError && <div className="form-error"><CircleAlert size={15} />{ownerPinError}</div>}
            <div className="modal-actions"><button className="button button-dark button-wide" type="submit" disabled={busy}><ShieldCheck size={16} /> Desbloquear funciones</button></div>
          </form>
        </AppModal>
      )}

      {modal === "product" && productDraft && (
        <ProductEditor
          draft={productDraft}
          categories={categories.filter((item) => item !== "Todas")}
          busy={busy}
          onDraft={setProductDraft}
          onClose={() => setModal(null)}
          onSave={(event) => void saveProduct(event)}
          onDelete={productDraft.id ? () => {
            const product = products.find((item) => item.id === productDraft.id);
            if (product) void deleteProduct(product);
          } : undefined}
        />
      )}

      {modal === "open-shift" && (
        <AppModal title="Abrir turno" description="Registra el fondo inicial para empezar a vender." onClose={() => setModal(null)}>
          <form className="modal-form" onSubmit={(event) => void openNewShift(event)}>
            <div className="shift-open-note"><span className="shift-note-icon"><Wallet size={18} /></span><span>El efectivo inicial se suma al efectivo neto cobrado durante este turno.</span></div>
            <Field label="Fondo inicial · CUP" helper="Solo enteros. Si comienzas sin fondo, escribe 0."><MoneyInput name="openingCash" defaultValue="0" min="0" required autoFocus /></Field>
            <div className="modal-actions"><button className="button button-outline" type="button" onClick={() => setModal(null)}>Cancelar</button><button className="button button-dark" type="submit" disabled={busy}><Check size={16} /> Abrir caja</button></div>
          </form>
        </AppModal>
      )}

      {modal === "close-shift" && activeShift && (
        <CloseShiftModal
          shift={activeShift}
          summary={summary}
          showProfit={role === "OWNER"}
          blind={blindCount}
          onBlindChange={setBlindCount}
          onClose={() => setModal(null)}
          onSubmit={(event) => void closeCurrentShift(event)}
          busy={busy}
        />
      )}

      {modal === "checkout" && (
        <CheckoutModal
          total={cartTotal}
          lines={cartLines.map((line) => ({ name: line.product.name, quantity: line.quantity, total: line.quantity * line.unitPrice }))}
          busy={busy}
          onClose={() => setModal(null)}
          onSubmit={(event, payment) => void completeSale(event, payment)}
        />
      )}

      {modal === "stock" && stockProduct && (
        <AppModal title="Ajustar existencias" description={stockProduct.name} onClose={() => setModal(null)}>
          <form className="modal-form" onSubmit={(event) => void adjustStock(event)}>
            <div className="stock-current-line"><span>Existencia actual</span><strong className="tabular-nums">{formatNumber(stockProduct.stock)} uds</strong></div>
            <Field label="Movimiento"><select className="input-control" name="direction"><option value="add">Entrada de mercancia (+)</option><option value="remove">Salida o merma (-)</option></select></Field>
            <Field label="Unidades" helper="Cantidad entera mayor que cero."><input className="input-control" type="number" name="amount" min="1" step="1" defaultValue="1" required autoFocus /></Field>
            <div className="modal-actions"><button className="button button-outline" type="button" onClick={() => setModal(null)}>Cancelar</button><button className="button button-dark" type="submit" disabled={busy}><Check size={16} /> Aplicar ajuste</button></div>
          </form>
        </AppModal>
      )}

      {modal === "business" && (
        <AppModal title="Nombre del negocio" description="Se muestra en la navegacion y en los respaldos." onClose={() => setModal(null)}>
          <form className="modal-form" onSubmit={(event) => void updateBusinessName(event)}><Field label="Nombre"><input className="input-control" value={businessNameDraft} onChange={(event) => setBusinessNameDraft(event.target.value)} minLength={2} maxLength={60} required autoFocus /></Field><div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setModal(null)}>Cancelar</button><button type="submit" className="button button-dark" disabled={busy}>Guardar cambios</button></div></form>
        </AppModal>
      )}

      {modal === "pin" && (
        <AppModal title="Cambiar PIN de dueño" description="Usa un codigo de 4 a 8 digitos que no compartas con cajeros." onClose={() => setModal(null)}>
          <form className="modal-form" onSubmit={(event) => void updateOwnerPin(event)}><Field label="Nuevo PIN"><input className="input-control" name="newPin" type="password" inputMode="numeric" pattern="[0-9]{4,8}" minLength={4} maxLength={8} required autoFocus /></Field><Field label="Repetir PIN"><input className="input-control" name="confirmPin" type="password" inputMode="numeric" pattern="[0-9]{4,8}" minLength={4} maxLength={8} required /></Field><div className="modal-actions"><button type="button" className="button button-outline" onClick={() => setModal(null)}>Cancelar</button><button type="submit" className="button button-dark" disabled={busy}>Actualizar PIN</button></div></form>
        </AppModal>
      )}

      {modal === "void" && saleToVoid && (
        <AppModal title="Anular venta" description="Esta accion conserva el registro y restituye las existencias." onClose={() => { setModal(null); setSaleToVoid(null); }}>
          <form className="modal-form" onSubmit={(event) => void confirmVoid(event)}>
            <div className="void-summary"><span className="void-icon"><CircleAlert size={20} /></span><div><strong>Venta de {money(saleToVoid.total_cup)}</strong><small>{dateLabel(saleToVoid.created_at)} · {timeLabel(saleToVoid.created_at)}</small></div></div>
            <Field label="Confirma con el PIN del dueño"><input className="input-control" name="voidPin" type="password" inputMode="numeric" pattern="[0-9]{4,8}" required autoFocus /></Field>
            <div className="modal-actions"><button className="button button-outline" type="button" onClick={() => setModal(null)}>Volver</button><button className="button button-danger" type="submit" disabled={busy}><X size={16} /> Anular venta</button></div>
          </form>
        </AppModal>
      )}

      {modal === "sale" && selectedSale && <SaleDetailModal sale={selectedSale} onClose={() => setModal(null)} />}

      {modal === "restore" && (
        <AppModal title="Restaurar respaldo" description="Se validara la estructura y los montos CUP antes de reemplazar los datos." onClose={() => { setModal(null); setRestoreCandidate(null); }}>
          <div className="modal-form"><div className="restore-warning"><CircleAlert size={20} /><span>La restauracion reemplaza el catalogo, turnos e historial de este equipo. Exporta una copia actual antes de continuar.</span></div><div className="modal-actions"><button className="button button-outline" onClick={() => setModal(null)}>Cancelar</button><button className="button button-danger" onClick={() => void restoreBackup()} disabled={busy}><Upload size={16} /> Restaurar datos</button></div></div>
        </AppModal>
      )}

      {closeResult && <CloseResultModal shift={closeResult} onClose={() => setCloseResult(null)} onBackup={() => { setCloseResult(null); setPage("backups"); requestBackupExport(); }} />}

      {notice && <div className={`toast toast-${notice.type}`} role="status"><span className="toast-icon">{notice.type === "success" ? <CheckCircle2 size={18} /> : notice.type === "error" ? <CircleAlert size={18} /> : <CircleHelp size={18} />}</span><span>{notice.message}</span><button onClick={() => setNotice(null)} aria-label="Cerrar aviso"><X size={15} /></button></div>}
    </div>
  );
}

type CartLine = { product: Product; quantity: number; unitPrice: number };

function CartContents({
  lines,
  total,
  quantity,
  onChange,
  onClear,
  onCheckout,
  hasShift,
  mobile = false,
}: {
  lines: CartLine[];
  total: number;
  quantity: number;
  onChange: (productId: string, amount: number) => void;
  onClear: () => void;
  onCheckout: () => void;
  hasShift: boolean;
  mobile?: boolean;
}) {
  return (
    <>
      <div className="cart-heading"><div><div className="cart-title-row"><h2>Venta actual</h2>{quantity > 0 && <span className="cart-count">{quantity}</span>}</div><p>{hasShift ? "Los productos quedan reservados hasta cobrar." : "Abre un turno para finalizar el cobro."}</p></div>{quantity > 0 && <button className="cart-clear" onClick={onClear}>Vaciar</button>}</div>
      <div className={`cart-items${mobile ? " cart-items-mobile" : ""}`}>
        {lines.length > 0 ? lines.map(({ product, quantity: lineQuantity, unitPrice }) => (
          <div className="cart-line" key={product.id}>
            <ProductGlyph product={product} />
            <div className="cart-line-info"><strong>{product.name}</strong><small>{money(unitPrice, true)} c/u</small><div className="quantity-control"><button onClick={() => onChange(product.id, -1)} aria-label={`Quitar ${product.name}`}><Minus size={13} /></button><span className="tabular-nums">{lineQuantity}</span><button onClick={() => onChange(product.id, 1)} aria-label={`Agregar ${product.name}`}><Plus size={13} /></button></div></div>
            <strong className="cart-line-total tabular-nums">{formatNumber(unitPrice * lineQuantity)}</strong>
          </div>
        )) : <div className="cart-empty"><span className="cart-empty-icon"><ShoppingCart size={23} /></span><strong>Tu venta empieza aqui</strong><span>Toca un producto para agregarlo a esta cuenta.</span></div>}
      </div>
      <div className="cart-footer">
        <div className="cart-subtotal"><span>Subtotal</span><strong>{money(total)}</strong></div>
        <div className="cart-total-line"><span>Total a cobrar</span><strong>{money(total)}</strong></div>
        <button className="button button-pay" onClick={onCheckout} disabled={quantity === 0}>{hasShift ? <><CreditCard size={17} /> Cobrar venta <span className="pay-shortcut">Enter</span></> : <><Plus size={17} /> Abrir turno y cobrar</>}</button>
        <div className="cart-secure"><LockKeyhole size={13} /> Registro local protegido</div>
      </div>
    </>
  );
}

function MoneyInput({
  name,
  defaultValue,
  value,
  onChange,
  min,
  required,
  autoFocus,
  placeholder,
}: {
  name?: string;
  defaultValue?: string;
  value?: string;
  onChange?: (value: string) => void;
  min?: string;
  required?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  return <div className="money-input-wrap"><input className="input-control money-input tabular-nums" name={name} type="number" inputMode="numeric" min={min ?? "0"} step="1" value={value} defaultValue={defaultValue} onChange={onChange ? (event) => onChange(event.target.value) : undefined} required={required} autoFocus={autoFocus} placeholder={placeholder} /><span>CUP</span></div>;
}

function CheckoutModal({
  total,
  lines,
  busy,
  onClose,
  onSubmit,
}: {
  total: number;
  lines: Array<{ name: string; quantity: number; total: number }>;
  busy: boolean;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>, payment: { cash: number; transfer: number; transactionNumber: string }) => void;
}) {
  const [cashEnabled, setCashEnabled] = useState(true);
  const [transferEnabled, setTransferEnabled] = useState(false);
  const [cash, setCash] = useState(String(total));
  const [transfer, setTransfer] = useState("0");
  const [transactionNumber, setTransactionNumber] = useState("");
  const cashValue = Number(cash || 0);
  const transferValue = Number(transfer || 0);
  const dueByCash = Math.max(total - transferValue, 0);
  const missing = Math.max(dueByCash - cashValue, 0);
  const change = Math.max(cashValue - dueByCash, 0);
  const transferError = transferEnabled && transferValue > 0 && !transactionNumber.trim();
  const paymentError = (!cashEnabled && !transferEnabled)
    ? "Selecciona al menos un metodo de pago."
    : !Number.isSafeInteger(cashValue) || !Number.isSafeInteger(transferValue)
      ? "Los montos deben ser enteros de CUP."
      : transferValue > total
        ? "La transferencia no puede superar el total."
        : missing > 0
          ? `Faltan ${formatCUP(missing)} por cobrar.`
          : transferError
            ? "El numero de transaccion es obligatorio."
            : null;

  function toggleTransfer(enabled: boolean) {
    setTransferEnabled(enabled);
    if (enabled && !cashEnabled) {
      setCashEnabled(true);
      setCash(String(Math.ceil(total / 2)));
      setTransfer(String(Math.floor(total / 2)));
    } else if (enabled && cashEnabled) {
      setCash(String(Math.ceil(total / 2)));
      setTransfer(String(Math.floor(total / 2)));
    } else if (!enabled) {
      setCashEnabled(true);
      setCash(String(total));
      setTransfer("0");
      setTransactionNumber("");
    }
  }

  function toggleCash(enabled: boolean) {
    setCashEnabled(enabled);
    if (!enabled && !transferEnabled) {
      setTransferEnabled(true);
      setTransfer(String(total));
      setCash("0");
    } else if (enabled && !transferEnabled) {
      setCash(String(total));
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    if (paymentError) {
      event.preventDefault();
      return;
    }
    onSubmit(event, { cash: cashEnabled ? cashValue : 0, transfer: transferEnabled ? transferValue : 0, transactionNumber });
  }

  return (
    <AppModal title="Cobrar venta" description="Confirma los montos recibidos antes de finalizar." onClose={onClose} wide>
      <form className="checkout-form" onSubmit={submit}>
        <div className="checkout-layout">
          <div className="checkout-payment">
            <div className="checkout-total-block"><span>Total de la venta</span><strong>{money(total)}</strong><small>{lines.reduce((sum, line) => sum + line.quantity, 0)} productos · CUP entero</small></div>
            <div className="payment-methods">
              <button type="button" className={`payment-method-choice${cashEnabled ? " payment-choice-selected" : ""}`} onClick={() => toggleCash(!cashEnabled)}><span className="payment-choice-icon"><Banknote size={19} /></span><span><strong>CUP Efectivo</strong><small>{cashEnabled ? "Seleccionado" : "Agregar efectivo"}</small></span><span className="choice-check">{cashEnabled && <Check size={14} />}</span></button>
              <button type="button" className={`payment-method-choice${transferEnabled ? " payment-choice-selected" : ""}`} onClick={() => toggleTransfer(!transferEnabled)}><span className="payment-choice-icon transfer-choice-icon"><ArrowLeftRight size={18} /></span><span><strong>Transferencia</strong><small>{transferEnabled ? "Seleccionado" : "Agregar transferencia"}</small></span><span className="choice-check">{transferEnabled && <Check size={14} />}</span></button>
            </div>
            {cashEnabled && <Field label="Efectivo recibido"><MoneyInput value={cash} onChange={setCash} min="0" required autoFocus /></Field>}
            {transferEnabled && <>
              <Field label="Monto transferido"><MoneyInput value={transfer} onChange={setTransfer} min="0" required /></Field>
              <Field label="Numero de transaccion" helper="Transfermovil u operacion bancaria. Obligatorio si el monto es mayor que cero."><input className="input-control" value={transactionNumber} onChange={(event) => setTransactionNumber(event.target.value)} placeholder="Ej. 874512309" maxLength={60} autoComplete="off" /></Field>
            </>}
            <div className={`payment-balance${missing > 0 ? " balance-missing" : change > 0 ? " balance-change" : ""}`}>
              <span>{missing > 0 ? "Falta por cubrir" : change > 0 ? "Vuelto en CUP efectivo" : "Monto cubierto"}</span>
              <strong>{money(missing > 0 ? missing : change > 0 ? change : total)}</strong>
            </div>
            {paymentError && <div className="form-error checkout-error"><CircleAlert size={15} />{paymentError}</div>}
          </div>
          <aside className="checkout-receipt"><div className="receipt-heading"><span>Detalle de la venta</span><span>{lines.length} lineas</span></div><div className="receipt-lines">{lines.map((line, index) => <div key={`${line.name}-${index}`}><span><strong>{line.name}</strong><small>{line.quantity} × {formatCUP(line.total / line.quantity)}</small></span><strong>{formatNumber(line.total)}</strong></div>)}</div><div className="receipt-total"><span>Total</span><strong>{money(total)}</strong></div><div className="receipt-note"><ShieldCheck size={15} /> Cobro y descuento de stock en una sola operacion local.</div></aside>
        </div>
        <div className="modal-actions checkout-actions"><button className="button button-outline" type="button" onClick={onClose}>Volver a la venta</button><button className="button button-pay" type="submit" disabled={busy || Boolean(paymentError)}><CheckCircle2 size={17} /> Confirmar cobro</button></div>
      </form>
    </AppModal>
  );
}

function ProductEditor({
  draft,
  categories,
  busy,
  onDraft,
  onClose,
  onSave,
  onDelete,
}: {
  draft: ProductDraft;
  categories: string[];
  busy: boolean;
  onDraft: (draft: ProductDraft) => void;
  onClose: () => void;
  onSave: (event: FormEvent<HTMLFormElement>) => void;
  onDelete?: () => void;
}) {
  const safeCost = Number.isSafeInteger(draft.cost_cup) && draft.cost_cup >= 0 ? draft.cost_cup : 0;
  const safeMargin = Number.isFinite(draft.margin_percent) && draft.margin_percent >= 0 ? draft.margin_percent : 0;
  const safeManualPrice = draft.manual_price_cup === null
    ? null
    : Number.isSafeInteger(draft.manual_price_cup) && draft.manual_price_cup >= 0 ? draft.manual_price_cup : null;
  const suggested = sellingPriceCUP(safeCost, safeMargin, safeManualPrice);
  const gain = suggested - safeCost;
  return (
    <AppModal title={draft.id ? "Editar producto" : "Agregar producto"} description="Precio y costo se guardan como CUP enteros." onClose={onClose} wide>
      <form className="product-form modal-form" onSubmit={onSave}>
        <div className="product-form-grid">
          <Field label="Nombre del producto"><input className="input-control" value={draft.name} onChange={(event) => onDraft({ ...draft, name: event.target.value })} maxLength={80} required autoFocus placeholder="Ej. Agua natural 1.5 L" /></Field>
          <Field label="Categoria"><input className="input-control" value={draft.category} onChange={(event) => onDraft({ ...draft, category: event.target.value })} list="product-categories" required placeholder="Despensa" /><datalist id="product-categories">{categories.map((category) => <option key={category} value={category} />)}</datalist></Field>
          <Field label="Codigo de barras · opcional"><input className="input-control" value={draft.sku ?? ""} onChange={(event) => onDraft({ ...draft, sku: event.target.value || null })} maxLength={60} placeholder="Escanea o escribe codigo" /></Field>
          <Field label="Costo de compra"><MoneyInput value={String(draft.cost_cup)} onChange={(value) => onDraft({ ...draft, cost_cup: Number(value || 0) })} min="0" required /></Field>
          <Field label="Margen de ganancia (%)"><input className="input-control tabular-nums" type="number" min="0" max="1000" step="1" value={draft.margin_percent} onChange={(event) => onDraft({ ...draft, margin_percent: Number(event.target.value || 0) })} required /></Field>
          <Field label="Precio manual · opcional"><MoneyInput value={draft.manual_price_cup === null ? "" : String(draft.manual_price_cup)} onChange={(value) => onDraft({ ...draft, manual_price_cup: value === "" ? null : Number(value) })} min="0" placeholder="Usar calculo por margen" /></Field>
          <Field label="Existencias"><input className="input-control tabular-nums" type="number" min="0" step="1" value={draft.stock} onChange={(event) => onDraft({ ...draft, stock: Number(event.target.value || 0) })} required /></Field>
          <Field label="Avisar cuando queden"><input className="input-control tabular-nums" type="number" min="0" step="1" value={draft.min_stock} onChange={(event) => onDraft({ ...draft, min_stock: Number(event.target.value || 0) })} required /></Field>
        </div>
        <div className="price-preview"><span className="preview-mark"><TrendingUp size={17} /></span><span className="preview-copy"><strong>Precio de venta</strong><small>{draft.manual_price_cup !== null ? "Precio manual aplicado" : `Costo ${formatCUP(draft.cost_cup)} + margen ${formatNumber(draft.margin_percent)}%`}</small></span><strong className="preview-price">{money(suggested)}</strong><span className="preview-gain">Ganancia estimada <strong>{money(gain, true)}</strong></span></div>
        <div className="product-active-row"><span><strong>Disponible para la venta</strong><small>Desactiva el producto sin borrar su historial.</small></span><button type="button" className={`toggle-control${draft.active ? " toggle-on" : ""}`} aria-pressed={draft.active} onClick={() => onDraft({ ...draft, active: !draft.active })}><i /></button></div>
        <div className="modal-actions product-actions">{onDelete && <button className="button button-delete" type="button" onClick={onDelete}><Trash2 size={15} /> Retirar</button>}<span className="action-spacer" /><button className="button button-outline" type="button" onClick={onClose}>Cancelar</button><button className="button button-dark" type="submit" disabled={busy}><Check size={16} /> Guardar producto</button></div>
      </form>
    </AppModal>
  );
}

function CloseShiftModal({
  shift,
  summary,
  showProfit,
  blind,
  onBlindChange,
  onClose,
  onSubmit,
  busy,
}: {
  shift: Shift;
  summary: ShiftSummary | null;
  showProfit: boolean;
  blind: boolean;
  onBlindChange: (blind: boolean) => void;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  busy: boolean;
}) {
  const [cashCount, setCashCount] = useState(blind ? "" : String(summary?.expected_cup_cash ?? shift.opening_cup_cash));
  const [transferCount, setTransferCount] = useState(blind ? "" : String(summary?.expected_transfer ?? 0));

  useEffect(() => {
    if (blind) {
      setCashCount("");
      setTransferCount("");
    } else {
      setCashCount(String(summary?.expected_cup_cash ?? shift.opening_cup_cash));
      setTransferCount(String(summary?.expected_transfer ?? 0));
    }
  }, [blind, shift.opening_cup_cash, summary?.expected_cup_cash, summary?.expected_transfer]);

  return (
    <AppModal title="Cerrar turno" description="Cuenta cada via y compara contra los importes registrados." onClose={onClose} wide>
      <form className="modal-form close-form" onSubmit={onSubmit}>
        <div className="close-shift-head"><span className="close-shift-icon"><CalendarClock size={19} /></span><span><strong>Turno de {timeLabel(shift.opened_at)}</strong><small>Fondo inicial {money(shift.opening_cup_cash, true)} · {summary?.sales_count ?? 0} ventas completadas</small></span><button type="button" className={`blind-toggle${blind ? " blind-toggle-on" : ""}`} onClick={() => onBlindChange(!blind)}><span>{blind ? "Conteo ciego" : "Conteo asistido"}</span><i>{blind ? <LockKeyhole size={13} /> : <BadgeCheck size={13} />}</i></button></div>
        <div className="expected-breakdown">
          <div><span><Banknote size={15} /> CUP Efectivo esperado</span><strong>{blind ? "•••••• CUP" : money(summary?.expected_cup_cash ?? shift.opening_cup_cash)}</strong></div>
          <div><span><ArrowLeftRight size={15} /> Transferencia esperada</span><strong>{blind ? "•••••• CUP" : money(summary?.expected_transfer ?? 0)}</strong></div>
        </div>
        <div className="count-fields"><Field label="Efectivo contado · CUP"><MoneyInput name="countedCash" value={cashCount} onChange={setCashCount} min="0" required autoFocus placeholder="0" /></Field><Field label="Transferencias conciliadas · CUP"><MoneyInput name="countedTransfer" value={transferCount} onChange={setTransferCount} min="0" required placeholder="0" /></Field></div>
        <Field label="Nota del cierre · opcional"><textarea className="input-control textarea-control" name="notes" maxLength={500} placeholder="Anota faltantes, sobrantes o incidencias del turno." /></Field>
        {showProfit && <div className="close-estimate"><span>Ganancia neta estimada</span><strong>{money(summary?.estimated_profit_cup ?? 0)}</strong></div>}
        <div className="modal-actions"><button className="button button-outline" type="button" onClick={onClose}>Seguir en caja</button><button className="button button-danger" type="submit" disabled={busy}><LockKeyhole size={16} /> Confirmar cierre</button></div>
      </form>
    </AppModal>
  );
}

function SalesTable({
  sales,
  onOpen,
  onVoid,
  full = false,
}: {
  sales: SaleDetails[];
  onOpen: (sale: SaleDetails) => void;
  onVoid: (sale: SaleDetails) => void;
  full?: boolean;
}) {
  const visible = full ? sales : sales.slice(0, 30);
  return (
    <div className="sales-table-wrap">
      <table className="data-table sales-table">
        <thead><tr><th>Hora</th><th>Venta</th><th>Metodo y referencia</th><th>Estado</th><th className="align-right">Total</th><th /></tr></thead>
        <tbody>{visible.map((sale) => {
          const paymentLabels = sale.payments.map((payment) => payment.method === "CUP_CASH" ? "CUP efectivo" : `Transf. ${payment.transaction_number ?? ""}`);
          return <tr key={sale.id} className="sale-row" onClick={() => onOpen(sale)}>
            <td><span className="sale-time">{timeLabel(sale.created_at)}</span><small className="sale-date">{dateLabel(sale.created_at)}</small></td>
            <td><button className="sale-id" onClick={(event) => { event.stopPropagation(); onOpen(sale); }}>#{sale.id.slice(0, 8).toUpperCase()}</button><small className="sale-item-count">{sale.items.reduce((sum, item) => sum + item.quantity, 0)} articulos</small></td>
            <td><div className="payment-labels">{paymentLabels.map((label, index) => <span key={`${sale.id}-${index}`} className={label.startsWith("Transf.") ? "transaction-label" : "cash-label"}>{label}</span>)}</div></td>
            <td><span className={`sale-status${sale.status === "VOIDED" ? " sale-voided" : ""}`}>{sale.status === "COMPLETED" ? "Completada" : "Anulada"}</span></td>
            <td className="align-right"><strong className={`sale-total tabular-nums${sale.status === "VOIDED" ? " void-total" : ""}`}>{money(sale.total_cup)}</strong>{sale.change_given_cup > 0 && <small className="change-hint">Vuelto {formatNumber(sale.change_given_cup)} CUP</small>}</td>
            <td className="sale-actions-cell">{sale.status === "COMPLETED" && <button className="void-action" onClick={(event) => { event.stopPropagation(); onVoid(sale); }}>Anular</button>}<ChevronRight size={16} className="sale-chevron" /></td>
          </tr>;
        })}</tbody>
      </table>
      {visible.length === 0 && <div className="empty-state table-empty"><span className="empty-icon"><History size={22} /></span><strong>Aun no hay ventas registradas</strong><span>Cuando completes un cobro, aparecera con su metodo de pago y referencia.</span></div>}
      {!full && sales.length > 30 && <div className="table-footer-note">Se muestran las ultimas 30 ventas de este turno.</div>}
    </div>
  );
}

function SaleDetailModal({ sale, onClose }: { sale: SaleDetails; onClose: () => void }) {
  return (
    <AppModal title="Detalle de venta" description={`${dateLabel(sale.created_at)} · ${timeLabel(sale.created_at)} · #${sale.id.slice(0, 8).toUpperCase()}`} onClose={onClose}>
      <div className="sale-detail-content">
        <div className={`detail-sale-state${sale.status === "VOIDED" ? " detail-voided" : ""}`}><span>{sale.status === "COMPLETED" ? <CheckCircle2 size={18} /> : <CircleAlert size={18} />}</span><strong>{sale.status === "COMPLETED" ? "Venta completada" : "Venta anulada"}</strong><span className="detail-total">{money(sale.total_cup)}</span></div>
        <div className="sale-detail-lines">{sale.items.map((item) => <div key={item.id}><span><strong>{item.product_name}</strong><small>{item.quantity} × {money(item.unit_price_cup, true)}</small></span><strong>{money(item.quantity * item.unit_price_cup, true)}</strong></div>)}</div>
        <div className="sale-detail-block"><span className="detail-label">PAGOS</span>{sale.payments.map((payment) => <div className="detail-payment" key={payment.id}><span>{payment.method === "CUP_CASH" ? <><Banknote size={15} /> CUP Efectivo</> : <><ArrowLeftRight size={15} /> Transferencia</>}</span><strong>{money(payment.amount_cup, true)}</strong>{payment.transaction_number && <small>Ref. {payment.transaction_number}</small>}</div>)}{sale.change_given_cup > 0 && <div className="detail-change"><span>Vuelto entregado</span><strong>{money(sale.change_given_cup, true)}</strong></div>}</div>
        <div className="detail-historical-note"><ShieldCheck size={15} /><span>Costo historico por producto protegido. Las modificaciones actuales no alteran esta venta.</span></div>
        <button className="button button-outline button-wide" onClick={onClose}>Cerrar detalle</button>
      </div>
    </AppModal>
  );
}

function CloseResultModal({ shift, onClose, onBackup }: { shift: Shift; onClose: () => void; onBackup: () => void }) {
  const cashDifference = (shift.counted_cup_cash ?? 0) - shift.expected_cup_cash;
  const transferDifference = (shift.counted_transfer ?? 0) - shift.expected_transfer;
  const balanced = cashDifference === 0 && transferDifference === 0;
  return (
    <AppModal title="Turno cerrado" description="El conteo queda guardado para conciliacion." onClose={onClose}>
      <div className="close-result-content">
        <div className={`close-result-stamp${balanced ? " result-balanced" : " result-unbalanced"}`}>{balanced ? <CheckCircle2 size={23} /> : <CircleAlert size={23} />}<span><strong>{balanced ? "Caja cuadrada" : "Diferencias por revisar"}</strong><small>{dateLabel(shift.opened_at)} · Turno cerrado {shift.closed_at ? timeLabel(shift.closed_at) : ""}</small></span></div>
        <div className="close-result-lines"><div><span>CUP Efectivo · esperado</span><strong>{money(shift.expected_cup_cash, true)}</strong><small>Contado {formatCUP(shift.counted_cup_cash ?? 0)}</small><em className={cashDifference === 0 ? "difference-zero" : "difference-nonzero"}>{cashDifference > 0 ? "+" : ""}{formatNumber(cashDifference)} CUP</em></div><div><span>Transferencia · esperada</span><strong>{money(shift.expected_transfer, true)}</strong><small>Conciliada {formatCUP(shift.counted_transfer ?? 0)}</small><em className={transferDifference === 0 ? "difference-zero" : "difference-nonzero"}>{transferDifference > 0 ? "+" : ""}{formatNumber(transferDifference)} CUP</em></div></div>
        <div className="close-result-reminder"><FileArchive size={18} /><span><strong>Protege el cierre</strong><small>Guarda un respaldo JSON fuera de este dispositivo.</small></span></div>
        <div className="modal-actions"><button className="button button-outline" onClick={onClose}>Listo</button><button className="button button-dark" onClick={onBackup}><ArrowDownToLine size={16} /> Hacer respaldo</button></div>
      </div>
    </AppModal>
  );
}

export default App;
