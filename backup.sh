#!/bin/sh
# Copy the WhatsApp for Mac database, contacts and profile pictures into ./data
#
#   ./backup.sh                    read from this Mac's WhatsApp
#   ./backup.sh /path/to/folder    read from a folder copied from another Mac
#   ./backup.sh /path/to/file.zip  read from a zip made on another Mac
set -e
SRC="${1:-$HOME/Library/Group Containers/group.net.whatsapp.WhatsApp.shared}"
cd "$(dirname "$0")"

TMP=""
cleanup() { [ -n "$TMP" ] && rm -rf "$TMP"; }
trap cleanup EXIT

case "$SRC" in
  *.zip|*.ZIP)
    [ -f "$SRC" ] || { echo "Zip not found: $SRC" >&2; exit 1; }
    TMP="$(mktemp -d)"
    unzip -q "$SRC" -d "$TMP"
    # The files may sit at the top of the zip or inside a folder in it.
    FOUND="$(find "$TMP" -name ChatStorage.sqlite -not -path '*/__MACOSX/*' | head -n 1)"
    [ -n "$FOUND" ] || { echo "No ChatStorage.sqlite inside $SRC" >&2; exit 1; }
    SRC="$(dirname "$FOUND")"
    ;;
esac

if [ ! -f "$SRC/ChatStorage.sqlite" ]; then
  echo "No ChatStorage.sqlite in: $SRC" >&2
  echo "Pass the folder or zip that holds it, for example: ./backup.sh /Volumes/USB/whatsapp.zip" >&2
  exit 1
fi

mkdir -p data/Media
rm -f data/ChatStorage.sqlite* data/ContactsV2.sqlite*
cp "$SRC"/ChatStorage.sqlite* data/
cp "$SRC"/ContactsV2.sqlite* data/ 2>/dev/null || echo "ContactsV2.sqlite not found, group senders will show as numbers"
rm -rf data/Media/Profile
if [ -d "$SRC/Media/Profile" ]; then
  cp -R "$SRC/Media/Profile" data/Media/Profile
elif [ -d "$SRC/Profile" ]; then
  cp -R "$SRC/Profile" data/Media/Profile
else
  echo "Media/Profile not found, chats will show initials instead of photos"
fi
ls -la data
