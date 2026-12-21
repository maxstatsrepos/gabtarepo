import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("laGabta", {
  platform: "electron",
  invoke: (command: string, payload?: unknown) => ipcRenderer.invoke("lagabta:invoke", command, payload),
  backupDatabase: (ownerPin: string) => ipcRenderer.invoke("lagabta:backup-database", ownerPin),
});