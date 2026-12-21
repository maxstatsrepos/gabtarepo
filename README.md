# La GaBta

Punto de venta e inventario local-first para mipymes cubanas. La aplicacion opera exclusivamente con **Pesos Cubanos (CUP) enteros**. No contiene conversiones de moneda ni montos con centavos.

## Funciones

- Catalogo con SKU/codigo de barras, categorias, alerta de stock bajo, precio por margen y precio manual.
- Caja rapida con carrito, control de cantidades, cobro en CUP efectivo con vuelto y transferencia con referencia obligatoria. Admite pago dividido.
- Ventas, costos historicos, turnos, conteo ciego/asistido, cuadre por metodo y anulacion protegida por PIN.
- Respaldo JSON validado y copia del archivo SQLite desde Electron.
- Acceso de cajero y dueño. Los costos, margenes, ajustes de inventario, anulaciones y exportacion completa requieren el PIN del dueño.
- Navegacion lateral en escritorio, barra inferior y hojas tactiles en movil, atajos F2 / Enter / Esc.

## Requisitos

- Node.js 22.12 o posterior recomendado para empaquetar Electron y sus modulos nativos.
- Android Studio, Android SDK y JDK 17 para compilar la version Android.
- npm.

## Desarrollo web

```bash
npm install
npm run dev
```

El modo navegador persiste los datos en IndexedDB (`lagabta-local`) y funciona sin API ni servicio remoto. Usa un catalogo de demostracion y un PIN inicial de dueño `2468`; cambia ese PIN desde **Respaldo > Configuracion del negocio** antes de trabajar con datos reales.

## Pruebas y build web

```bash
npm run test
npm run typecheck
npm run build
npm run preview
```

Las pruebas unitarias cubren precio con redondeo, pago en CUP, vuelto, cobro dividido y costo historico de venta.

## Escritorio: Electron + SQLite

```bash
npm run electron:dev
npm run electron:build
npm run electron:package
```

`electron:dev` inicia Vite y Electron. `electron:package` genera instaladores para Windows, macOS y Linux usando `electron-builder.yml`. Para empaquetar una carpeta sin instalador usa `npm run electron:dir`.

La base se crea automaticamente en la carpeta persistente de datos del sistema, nunca junto al ejecutable:

- Windows: `%APPDATA%\La GaBta\lagabta.db`
- macOS: `~/Library/Application Support/La GaBta/lagabta.db`
- Linux: `~/.config/La GaBta/lagabta.db`

Al abrirla se aplican `journal_mode=WAL`, `synchronous=FULL`, `foreign_keys=ON` y migraciones en `schema_migrations`. El renderer solo accede al proceso principal mediante una API IPC acotada con `contextIsolation`, `sandbox` y `nodeIntegration: false`. La copia `.db` usa la API de backup de SQLite y un selector de destino.

## Android: Capacitor + SQLite nativo

```bash
npx cap add android
npm run android:sync
npm run android:open
npm run android:build
npm run android:run
```

`npx cap add android` se ejecuta una sola vez. Los siguientes cambios de interfaz se pasan al proyecto nativo con `npm run android:sync`. SQLite guarda su archivo en el almacenamiento privado de la aplicacion; las ventas y descuentos de stock se confirman dentro de transacciones SQLite. El adaptador nativo fija WAL, `synchronous=FULL` y claves foraneas, y ejecuta migraciones versionadas.

## Datos y seguridad

- `IDatabaseRepository` separa la UI del almacenamiento. Se selecciona IndexedDB en navegador, SQLite por IPC en Electron o SQLite nativo en Capacitor.
- Los identificadores son UUID v4; las tablas de negocio guardan `created_at`, `updated_at`, `deleted_at` y `device_id`.
- Los importes, costos, cantidades y existencias se validan como enteros seguros. El precio sugerido es `ceil(costo * (1 + margen / 100))`.
- Cada linea de venta conserva el nombre, precio y costo unitario del momento de cobro. Cambiar el catalogo no modifica cierres historicos.
- El PIN se deriva localmente con PBKDF2/SHA-256 y salt aleatorio. El valor inicial `2468` es solo para primera entrada; configurarlo de inmediato.
- Restaurar un JSON reemplaza los datos del dispositivo. La aplicacion valida el esquema, referencias, montos y referencias de transferencia antes de aceptar el archivo.
- El sistema no necesita conexion a internet para vender, cerrar turnos ni consultar el historial.

## Estructura principal

```text
src/App.tsx                         UI React adaptable
src/lib/types.ts                    Modelo de dominio
src/lib/repository.ts               Contrato IDatabaseRepository
src/lib/indexedDbRepository.ts      Adaptador navegador
src/lib/capacitorSqliteRepository.ts Adaptador SQLite Android
src/lib/electronRepository.ts       Adaptador IPC escritorio
src/lib/sqliteSchema.ts             Esquema y migraciones SQLite
src/lib/money.ts                    Reglas CUP y calculos
electron/main.ts                    Ventana segura, userData e IPC
electron/preload.ts                 API estrecha con contextBridge
electron/database.ts                Repositorio SQLite del proceso principal
capacitor.config.ts                 Configuracion Android
```