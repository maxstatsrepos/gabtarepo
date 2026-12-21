import { app, BrowserWindow, dialog, ipcMain } from "electron";
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ElectronDatabase } from "./database";

declare const __dirname: string;

let mainWindow: BrowserWindow | null = null;
let localDatabase: ElectronDatabase | null = null;

function isTrustedWindow(senderId: number): boolean {
  return Boolean(mainWindow && mainWindow.webContents.id === senderId);
}

function registerDatabaseIPC(): void {
  ipcMain.handle("lagabta:invoke", async (event, command: unknown, payload: unknown) => {
    if (!isTrustedWindow(event.sender.id)) throw new Error("La solicitud no proviene de la ventana de La GaBta.");
    if (typeof command !== "string" || !localDatabase) throw new Error("La operacion solicitada no es valida.");
    return localDatabase.dispatch(command, payload);
  });

  ipcMain.handle("lagabta:backup-database", async (event, ownerPin: unknown) => {
    if (!isTrustedWindow(event.sender.id) || !localDatabase) throw new Error("La solicitud de respaldo no esta permitida.");
    if (typeof ownerPin !== "string") throw new Error("Se requiere el PIN del dueño para respaldar la base.");
    await localDatabase.authorizeOwner(ownerPin);
    const defaultPath = join(app.getPath("documents"), `lagabta-respaldo-${new Date().toISOString().slice(0, 10)}.db`);
    const result = await dialog.showSaveDialog(mainWindow!, {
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
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 920,
    minHeight: 650,
    show: false,
    backgroundColor: "#f6f7f8",
    title: "La GaBta",
    autoHideMenuBar: true,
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
  if (devUrl) await mainWindow.loadURL(devUrl);
  else await mainWindow.loadFile(join(__dirname, "..", "dist", "index.html"));
}

async function startApplication(): Promise<void> {
  await app.whenReady();
  const stableUserData = join(app.getPath("appData"), "La GaBta");
  app.setPath("userData", stableUserData);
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

app.on("before-quit", () => localDatabase?.close());
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

void startApplication().catch((error: unknown) => {
  console.error("No se pudo iniciar La GaBta:", error);
  app.quit();
});