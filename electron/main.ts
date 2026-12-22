import { app, BrowserWindow, dialog, ipcMain, session } from "electron";
import Database from "better-sqlite3";
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { ElectronDatabase } from "./database";

declare const __dirname: string;

const BRAND_NAME = "L´GaVeta";
const USER_DATA_FOLDER = "La GaBta"; // NO cambiar: compatibilidad con DBs existentes

let mainWindow: BrowserWindow | null = null;
let localDatabase: ElectronDatabase | null = null;

function isTrustedWindow(senderId: number): boolean {
  return Boolean(mainWindow && mainWindow.webContents.id === senderId);
}

function logError(scope: string, error: unknown): void {
  try {
    const logsDir = join(app.getPath("userData"), "logs");
    mkdirSync(logsDir, { recursive: true });
    const line = `[${new Date().toISOString()}] [${scope}] ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`;
    appendFileSync(join(logsDir, "main.log"), line, "utf8");
  } catch {
    // Si falla el log, no debe tumbar la app.
  }
  console.error(`[${scope}]`, error);
}

function resolveWindowIcon(): string | undefined {
  // En producción empaquetada, build/icon.ico está dentro del asar.
  // En dev, __dirname es dist-electron/, así que subimos a la raíz del proyecto.
  const candidates = [
    join(__dirname, "..", "build", "icon.ico"),
    join(process.resourcesPath ?? "", "build", "icon.ico"),
  ];
  for (const candidate of candidates) {
    try {
      // require("node:fs").existsSync sin importar arriba para no inflar el bundle
      if (require("node:fs").existsSync(candidate)) return candidate;
    } catch {
      // ignore
    }
  }
  return undefined;
}

function registerDatabaseIPC(): void {
  ipcMain.handle("lagabta:invoke", async (event, command: unknown, payload: unknown) => {
    if (!isTrustedWindow(event.sender.id)) throw new Error("La solicitud no proviene de la ventana de L´GaVeta.");
    if (typeof command !== "string" || !localDatabase) throw new Error("La operacion solicitada no es valida.");
    return localDatabase.dispatch(command, payload);
  });

  ipcMain.handle("lagabta:backup-database", async (event, ownerPin: unknown) => {
    if (!isTrustedWindow(event.sender.id) || !localDatabase) throw new Error("La solicitud de respaldo no esta permitida.");
    if (typeof ownerPin !== "string") throw new Error("Se requiere el PIN del dueño para respaldar la base.");
    await localDatabase.authorizeOwner(ownerPin);
    const defaultPath = join(app.getPath("documents"), `lgaveta-respaldo-${new Date().toISOString().slice(0, 10)}.db`);
    const result = await dialog.showSaveDialog(mainWindow ?? undefined, {
      title: "Guardar copia de la base local",
      defaultPath,
      filters: [{ name: "Base SQLite", extensions: ["db"] }],
    });
    if (result.canceled || !result.filePath) return null;
    await localDatabase.createDatabaseBackup(result.filePath);
    return result.filePath;
  });
}

async function createMainWindow(): Promise<void> {
  const icon = resolveWindowIcon();
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 920,
    minHeight: 650,
    show: false,
    backgroundColor: "#07191e",
    title: BRAND_NAME,
    autoHideMenuBar: true,
    icon,
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    await mainWindow.loadURL(devUrl);
  } else {
    // CSP estricta solo en producción (no interfiere con Vite dev server)
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          "Content-Security-Policy": [
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self';",
          ],
        },
      });
    });
    await mainWindow.loadFile(join(__dirname, "..", "dist", "index.html"));
  }
}

async function startApplication(): Promise<void> {
  // Fijar userData ANTES de whenReady para que Electron no cree la carpeta default primero.
  const stableUserData = join(app.getPath("appData"), USER_DATA_FOLDER);
  app.setPath("userData", stableUserData);

  await app.whenReady();

  const userDataPath = app.getPath("userData");
  mkdirSync(userDataPath, { recursive: true });
  const databasePath = join(userDataPath, "lagabta.db");
  const sqlite = new Database(databasePath);
  localDatabase = new ElectronDatabase(sqlite);
  await localDatabase.initialize();
  registerDatabaseIPC();
  await createMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) void createMainWindow();
  });
}

// --- Single instance lock (crítico para POS con better-sqlite3) ---
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  process.on("uncaughtException", (error) => logError("uncaughtException", error));
  process.on("unhandledRejection", (reason) => logError("unhandledRejection", reason));

  app.on("before-quit", () => localDatabase?.close());
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  void startApplication().catch((error: unknown) => {
    logError("startApplication", error);
    app.quit();
  });
}
