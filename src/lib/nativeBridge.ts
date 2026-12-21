export interface LaGabtaBridge {
  platform: "electron" | "capacitor";
  invoke<T>(command: string, payload?: unknown): Promise<T>;
  backupDatabase(ownerPin: string): Promise<string | null>;
}

declare global {
  interface Window {
    laGabta?: LaGabtaBridge;
  }
}