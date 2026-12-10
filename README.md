# WhatsApp backup reader

A local, read only viewer for chats from WhatsApp for Mac. It runs in the browser on your own
computer, needs nothing but Python 3, and never sends anything over the network.

Three steps: make a zip on the Mac with WhatsApp, start the app, drop the zip onto the page.
The Mac with WhatsApp can stay offline the whole time, and the app can run on that Mac or on any other computer.

This is an independent project. It is not affiliated with, endorsed by or supported by
WhatsApp or Meta. It only reads a copy of your own data.

## What you need

- The Mac where WhatsApp for Mac was used. It can be offline. Do not log out of WhatsApp on it,
  because logging out deletes the chats from that Mac.
- A computer to read on (Mac, Linux or Windows) with Python 3.8 or newer and a browser.
  Check with `python3 --version`. It can be the same Mac.
- A USB drive or any other way to move one file between them, if they are different machines.

## 1. Make the zip on the Mac with WhatsApp

1. Quit WhatsApp (WhatsApp menu, Quit WhatsApp). If it is running, the files change while they
   are zipped and the copy can come out broken.
2. Open Terminal and paste this:

   ```sh
   cd "$HOME/Library/Group Containers/group.net.whatsapp.WhatsApp.shared" &&
   zip -r "$HOME/Desktop/whatsapp.zip" ChatStorage.sqlite* ContactsV2.sqlite* Media/Profile &&
   ls -lh "$HOME/Desktop/whatsapp.zip"
   ```

   It saves `whatsapp.zip` on the Desktop and prints its size.
3. If macOS asks whether Terminal may access data from other apps, click Allow. If you see
   "Operation not permitted", open System Settings, Privacy & Security, Full Disk Access, turn
   it on for Terminal, then quit and reopen Terminal and paste the command again.
4. Move `whatsapp.zip` to the reading computer. No need to unzip it.

The zip holds the chats (`ChatStorage.sqlite`), contact names (`ContactsV2.sqlite`) and profile
pictures (`Media/Profile`).

## 2. Start the app

Get this project onto the reading computer (copy the folder or clone the repo), then from inside
it run:

```sh
python3 server.py
```

Open http://localhost:8765 in a browser. Leave the terminal open while you use the app, and
press Ctrl+C in it to stop. To use another port: `PORT=9000 python3 server.py`.

## 3. Drop the zip onto the page

The first time, the page shows a welcome screen. Drag `whatsapp.zip` onto it, or click the box
and choose the file. The chats open when the import finishes.

The zip only travels from the browser to the server on the same computer. The app keeps the
files it needs in a `data/` folder inside the project and throws the rest away.

## Using it

- Pick a chat on the left. It opens at the latest message.
- Type in the search box (or press `/`) to filter chats by name and search every message.
  Click a result to jump to that message.
- The strip on the right has one bar per month, longer when more was said. Click a month to
  jump to it.
- Click Export above a chat to download all of it as a `.txt` file, one line per message:
  `[2026-12-09 21:41] Name: text`. Photos and other attachments appear as placeholders such as
  `<Photo, 385 KB>`, since the files themselves are not in the backup.

## Updating later

Make a fresh zip (step 1), then drop it anywhere on the open app, or use the Import zip button
above the chat list. It replaces the chats shown now.

## Full history from an iPhone backup

The Mac only receives about the last year of messages. To get the full history of every chat,
make a local iPhone backup with Finder and turn it into a zip: see
[Full chat history from an iPhone backup](docs/iphone-backup.md).

## Privacy

- `data/` holds the full chat history. Git ignores it, along with any `.sqlite` or `.zip` file,
  so it stays out of commits. Do not share it, and delete it when you are done.
- The server listens only on 127.0.0.1, so other machines on the network cannot reach it.
- The database is opened read only.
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
| `zip error: Nothing to do` or "Operation not permitted" while zipping | Terminal cannot read the WhatsApp folder. Give it Full Disk Access (step 1.3), reopen Terminal, try again. |
| "The zip has no ChatStorage.sqlite" | The zip was made from the wrong folder. Use the command in step 1. |
| "ChatStorage.sqlite could not be read" | WhatsApp was running while zipping. Quit it and make the zip again. |
| The latest messages are missing | WhatsApp was running while zipping. Quit it and make the zip again. |
| Group senders show as numbers or "Unknown" | Those people are not in the contacts on the WhatsApp Mac. |
| `Address already in use` | The app is already running, or something else uses port 8765. Use `PORT=9000 python3 server.py`. |
