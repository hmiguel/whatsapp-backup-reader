# WhatsApp backup reader

A local, read only viewer for chats from WhatsApp for Mac. It runs on your own computer in the
browser, needs nothing but Python 3, and never sends anything over the network.

You can read the chats on the same Mac that has WhatsApp, or copy the files from a Mac that is
offline (or no longer used) to another computer and read them there. This guide covers the second
case. If WhatsApp is on the same Mac, start the app (step 3) and run `./backup.sh` with no
folder instead of making a zip.

The short version: make a zip on the WhatsApp Mac, start the app on the other computer, and
drop the zip onto the page.

## What you need

- **Source laptop:** the Mac with WhatsApp for Mac installed and signed in. It does not need
  internet access.
- **Reader computer:** any Mac, Linux or Windows machine with Python 3.8 or newer and a browser.
  Check with `python3 --version`.
- A USB drive or other way to move about 50 to 500 MB between them.

## 1. Copy the files from the source laptop

Quit WhatsApp first (WhatsApp menu, Quit WhatsApp). If it is running, the files keep changing
while you copy them and the copy can come out inconsistent.

Everything lives in this folder:

```
~/Library/Group Containers/group.net.whatsapp.WhatsApp.shared/
```

Copy these items from it:

| Item | What it holds | Required |
| --- | --- | --- |
| `ChatStorage.sqlite` | All chats and messages | Yes |
| `ChatStorage.sqlite-wal` | Recent messages not yet merged into the main file | Yes, if present |
| `ChatStorage.sqlite-shm` | Index for the file above | Yes, if present |
| `ContactsV2.sqlite`, `-wal`, `-shm` | Contact names, used for group senders and @mentions | Recommended |
| `Media/Profile/` | Profile pictures | Optional |

Always copy each `.sqlite` file together with its `-wal` and `-shm` files. Leaving the `-wal`
behind can lose the most recent days of messages.

### Option A: One zip file (recommended)

Run this in Terminal on the source laptop. It puts everything the app needs into a single
`whatsapp.zip` on the Desktop:

```sh
cd "$HOME/Library/Group Containers/group.net.whatsapp.WhatsApp.shared" &&
zip -r "$HOME/Desktop/whatsapp.zip" ChatStorage.sqlite* ContactsV2.sqlite* Media/Profile &&
ls -lh "$HOME/Desktop/whatsapp.zip"
```

The last line prints the zip's size, which confirms it was made. Copy `whatsapp.zip` to the USB
drive, or move it any other way. You will drop it onto the app in step 4. No need to unzip it.

The app's welcome page shows this same command with a Copy button.

If you prefer Finder: open the folder as in Option C below, select `ChatStorage.sqlite`, its
`-wal` and `-shm`, the three `ContactsV2` files and the `Media` folder, then right click and
choose Compress. Finder names the result `Archive.zip`, which the app reads just the same.
This zip can be larger, because it takes the whole `Media` folder.

### Option B: Copy the files to a USB drive

Plug in the USB drive and run this on the source laptop. Replace `USB` with the name of your
drive as it appears in Finder:

```sh
SRC="$HOME/Library/Group Containers/group.net.whatsapp.WhatsApp.shared"
DEST="/Volumes/USB/whatsapp"
mkdir -p "$DEST/Media"
cp "$SRC"/ChatStorage.sqlite* "$SRC"/ContactsV2.sqlite* "$DEST"/
cp -R "$SRC/Media/Profile" "$DEST/Media/"
ls -la "$DEST"
```

If macOS asks whether Terminal may access data from other apps, click Allow. If you see
"Operation not permitted", open System Settings, Privacy & Security, Full Disk Access, turn it on
for Terminal, then quit and reopen Terminal.

### Option C: Finder

1. In Finder, press Cmd+Shift+G and paste
   `~/Library/Group Containers/group.net.whatsapp.WhatsApp.shared` then press Return.
2. Make a folder called `whatsapp` on the USB drive.
3. Copy the files from the table above into it, keeping `Media/Profile` inside a `Media` folder.

With Option B or C, the USB drive should end up looking like this:

```
whatsapp/
  ChatStorage.sqlite
  ChatStorage.sqlite-shm
  ChatStorage.sqlite-wal
  ContactsV2.sqlite
  ContactsV2.sqlite-shm
  ContactsV2.sqlite-wal
  Media/
    Profile/
      ...
```

## 2. Get this app onto the reader computer

Copy this project folder over (or clone it). It holds:

```
server.py     the local server
static/       the web page
backup.sh     optional: imports from a folder, a zip, or this Mac's WhatsApp
README.md
```

## 3. Start the app

```sh
python3 server.py
```

Then open http://localhost:8765 in a browser. Leave the terminal open while you use the app,
and press Ctrl+C in it to stop.

To use another port: `PORT=9000 python3 server.py`.

## 4. Import the zip

The first time, the page shows a welcome screen. Drag `whatsapp.zip` onto it, or click the box
and choose the file. A progress bar shows the upload, and the chats open when it finishes.

The zip only travels from the browser to the server on the same computer. The app keeps just
the files it needs, in a `data/` folder inside the project, and throws the rest away. After the
import the USB drive can be removed.

### Other ways to import

- **From the terminal**, with a zip or a copied folder (Options B and C):

  ```sh
  ./backup.sh /Volumes/USB/whatsapp.zip
  ./backup.sh /Volumes/USB/whatsapp
  ```

  Then restart `server.py` and reload the page.
- **By hand**, on Windows or without a shell: create a `data` folder next to `server.py` and
  copy the files into it, so that `data/ChatStorage.sqlite` and `data/Media/Profile/` exist.
  Then restart `server.py`.

## Using it

- Pick a chat on the left. It opens at the latest message.
- Type in the search box (or press `/`) to filter chats by name and search every message.
  Click a result to jump to that message.
- The strip on the right has one bar per month, longer when more was said. Click a month to
  jump to it.

## Updating later

Make a fresh zip (step 1), then drop it anywhere on the open app, or use the Import zip button
above the chat list. It replaces the chats shown now. No restart needed.

## Privacy

- `data/` holds the full chat history. It is listed in `.gitignore`, so it stays out of
  commits. Do not share it, and delete it when you are done.
- The server listens only on 127.0.0.1, so other machines on the network cannot reach it.
- The database is opened read only. The app never changes the copied files.
- Imports are only accepted from the app's own page, so another website open in the browser
  cannot send a zip to it.

## What is not included

- **Photos, videos, voice notes and documents.** WhatsApp for Mac downloads them only when
  opened, so the database just records what each one was: its type, size, duration, file name,
  caption or map location.
- **Quoted replies and reactions.** They are stored in a binary format this app does not decode
  yet.
- **Status updates.** They are hidden on purpose.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| The welcome screen shows even after copying files by hand | Check that the file sits directly at `data/ChatStorage.sqlite`, then restart `server.py`. |
| "The zip has no ChatStorage.sqlite" | The zip was made from the wrong folder. Use the command in step 1. |
| "ChatStorage.sqlite could not be read" | WhatsApp was running while zipping, or the `-wal` file is missing. Quit WhatsApp and make the zip again. |
| `No ChatStorage.sqlite in: ...` | The path given to `backup.sh` is wrong. It must be the zip, or the folder that directly holds the file. |
| `zip error: Nothing to do` or `Operation not permitted` while zipping | Terminal cannot read the WhatsApp folder. Give it Full Disk Access as described in step 1, then reopen Terminal. |
| `database disk image is malformed` | WhatsApp was running during the copy, or a `-wal` file is missing. Quit WhatsApp and copy again. |
| The latest messages are missing | The `-wal` file was not copied. Copy all three `ChatStorage` files. |
| Group senders show as numbers or "Unknown" | Copy `ContactsV2.sqlite` and its `-wal` and `-shm`. A few people may still lack a name if they were never in the contacts. |
| `Address already in use` | The app is already running, or something else uses port 8765. Use `PORT=9000 python3 server.py`. |
