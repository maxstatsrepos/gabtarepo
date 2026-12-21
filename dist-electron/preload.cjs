"use strict";

// electron/preload.ts
var import_electron = require("electron");
import_electron.contextBridge.exposeInMainWorld("laGabta", {
  platform: "electron",
  invoke: (command, payload) => import_electron.ipcRenderer.invoke("lagabta:invoke", command, payload),
  backupDatabase: (ownerPin) => import_electron.ipcRenderer.invoke("lagabta:backup-database", ownerPin)
});
