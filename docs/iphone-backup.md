# Full chat history from an iPhone backup

The Mac only receives about the last year of messages. The iPhone has the full history, and a
local backup made with Finder copies it to the Mac in the same database format this app reads.
This guide turns such a backup into a zip you can drop onto the app.

> These steps are written from how iPhone backups are structured and have not yet been checked
> against a real backup. See "Things that may differ" at the end.

## 1. Make the backup (on the Mac, with Finder)

1. Free up space on the Mac. The backup is about the size of the used storage on the iPhone
   (Settings, General, iPhone Storage), often 20 to 100 GB.
2. Connect the iPhone with a cable and unlock it. If it asks "Trust This Computer?", tap Trust and
   enter the passcode.
3. In Finder, click the iPhone in the sidebar (under Locations) and open the **General** tab.
4. Under Backups, choose **Back up all of the data on your iPhone to this Mac**.
5. Turn **off** "Encrypt local backup". An encrypted backup also works but needs an extra
   decryption step (see the end).
6. Click **Back Up Now** and wait for it to finish.

## 2. Find the backup

Backups live here, one folder per device:

```sh
ls "$HOME/Library/Application Support/MobileSync/Backup/"
```

If Terminal says "Operation not permitted", give it Full Disk Access (System Settings, Privacy &
Security, Full Disk Access), then reopen it.

Inside a device's folder, files are not stored under their real names. Each one has a 40
character code, kept in a subfolder named after the code's first two characters. An index
database, `Manifest.db`, maps each code to the app and file it came from. The chat files belong to
the domain `AppDomainGroup-group.net.whatsapp.WhatsApp.shared`.

## 3. Check that the chat files are there

```sh
D="$HOME/Library/Application Support/MobileSync/Backup/<device folder>"
sqlite3 "$D/Manifest.db" "
  select fileID, relativePath from Files
  where domain = 'AppDomainGroup-group.net.whatsapp.WhatsApp.shared'
    and relativePath in ('ChatStorage.sqlite', 'ContactsV2.sqlite');"
```

Replace `<device folder>` with the folder name from step 2. Each row gives a code and a file
name. The real file is at `$D/<first 2 characters of code>/<code>`.

## 4. Turn them into a zip

This copies the chat database, the contacts and the profile pictures out of the backup under
their real names, then zips them in the same layout as the zip made on the Mac:

```sh
D="$HOME/Library/Application Support/MobileSync/Backup/<device folder>"
OUT="$(mktemp -d)/chats"; mkdir -p "$OUT"
sqlite3 -separator $'\t' "$D/Manifest.db" "
  select fileID, relativePath from Files
  where domain = 'AppDomainGroup-group.net.whatsapp.WhatsApp.shared' and flags = 1
    and (relativePath like 'ChatStorage.sqlite%' or relativePath like 'ContactsV2.sqlite%'
         or relativePath like 'Media/Profile/%');" |
while IFS=$'\t' read -r id rel; do
  mkdir -p "$OUT/$(dirname "$rel")"
  cp "$D/${id:0:2}/$id" "$OUT/$rel"
done
(cd "$OUT" && zip -r "$HOME/Desktop/chats-iphone.zip" .)
```

`flags = 1` keeps regular files and skips folder entries. Drop `chats-iphone.zip` onto the app
(or use the Import zip button). It replaces the chats from the Mac with the iPhone's full history.

## 5. Clean up

An unencrypted backup is a readable copy of almost everything on the phone. Once you have the zip,
delete the backup if you do not need it: in Finder, click the iPhone, then Manage Backups, select
the backup and click Delete. Also delete `chats-iphone.zip` when you are done with it.

## Things that may differ

- **File names.** The iPhone app is expected to use the same `ChatStorage.sqlite` as the Mac app,
  but this has not been checked on a real backup. If step 3 returns nothing, run the query with
  `relativePath like '%.sqlite'` to see what is there.
- **Contacts.** `ContactsV2.sqlite` may be missing on the phone. Group senders then show as
  numbers where no name is known.
- **Media.** Photos and videos are in the backup too (under `Message/Media/`), but the app does
  not show them yet.

## Encrypted backups

Everything is the same, except that `Manifest.db` and every file are encrypted with the backup
password. Decrypt them first, for example with the open source Python tool
[iphone_backup_decrypt](https://github.com/jsharkey13/iphone_backup_decrypt) and your password,
then follow steps 3 and 4 on the decrypted files.
