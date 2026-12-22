#!/usr/bin/env bash
set -euo pipefail

KEYSTORE_DIR="android/keystore"
KEYSTORE_FILE="$KEYSTORE_DIR/lgaveta-release.jks"
ALIAS="lgaveta"
VALIDITY_DAYS=10000

mkdir -p "$KEYSTORE_DIR"

if [ -f "$KEYSTORE_FILE" ]; then
  echo "⚠️  Ya existe $KEYSTORE_FILE. No lo sobrescribo."
  echo "    Si quieres regenerarlo, bórralo manualmente (¡perderás la capacidad de actualizar instalaciones existentes!)."
  exit 1
fi

read -r -p "Contraseña del keystore (mín. 6 caracteres): " STORE_PASS
read -r -p "Repite la contraseña: " STORE_PASS_2
if [ "$STORE_PASS" != "$STORE_PASS_2" ]; then
  echo "❌ Las contraseñas no coinciden."
  exit 1
fi

read -r -p "Contraseña de la key (Enter = misma que keystore): " KEY_PASS
KEY_PASS="${KEY_PASS:-$STORE_PASS}"

keytool -genkeypair \
  -v \
  -keystore "$KEYSTORE_FILE" \
  -alias "$ALIAS" \
  -keyalg RSA \
  -keysize 2048 \
  -validity "$VALIDITY_DAYS" \
  -storepass "$STORE_PASS" \
  -keypass "$KEY_PASS" \
  -dname "CN=LGaVeta, OU=POS, O=LGaVeta, L=Havana, ST=Havana, C=CU"

echo ""
echo "✅ Keystore creado: $KEYSTORE_FILE"
echo "   Alias: $ALIAS"
echo ""
echo "📋 Ahora crea android/keystore.properties con:"
echo "   storeFile=../keystore/lgaveta-release.jks"
echo "   storePassword=$STORE_PASS"
echo "   keyAlias=$ALIAS"
echo "   keyPassword=$KEY_PASS"
echo ""
echo "🔐 Para GitHub Secrets, codifica el keystore en base64:"
echo "   base64 -w0 $KEYSTORE_FILE > keystore.b64"
echo "   (En macOS: base64 -i $KEYSTORE_FILE -o keystore.b64)"
echo "   Copia el contenido de keystore.b64 en el secret ANDROID_KEYSTORE_BASE64"
echo ""
echo "⚠️  GUARDA ESTE KEYSTORE Y LAS CONTRASEÑAS EN LUGAR SEGURO."
echo "    Si lo pierdes, no podrás actualizar la app en dispositivos existentes."
