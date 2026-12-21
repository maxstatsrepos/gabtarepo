import { Capacitor } from "@capacitor/core";
import { CapacitorSqliteRepository } from "./capacitorSqliteRepository";
import { ElectronRepository } from "./electronRepository";
import type { LaGabtaBridge } from "./nativeBridge";
import { createBrowserRepository } from "./indexedDbRepository";
import type { IDatabaseRepository } from "./repository";

export function createRepository(): IDatabaseRepository {
  if (typeof window !== "undefined" && window.laGabta?.platform === "electron") {
    return new ElectronRepository(window.laGabta as LaGabtaBridge);
  }
  if (Capacitor.isNativePlatform()) return new CapacitorSqliteRepository();
  return createBrowserRepository();
}