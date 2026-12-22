import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "cu.lgaveta.pos",
  appName: "L´GaVeta", // visible en el launcher de Android
  webDir: "dist",
  server: {
    androidScheme: "https",
  },
  plugins: {
    CapacitorSQLite: {
      iosDatabaseLocation: "Library/NoCloud",
    },
  },
};

export default config;
