const $ = (id) => document.getElementById(id);
const state = { chats: [], byId: new Map(), current: null, monthNodes: new Map() };

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const dayKey = (t) => { const d = new Date(t * 1000); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const monthKey = (t) => { const d = new Date(t * 1000); return `${d.getFullYear()}-${d.getMonth()}`; };
const fmtTime = (t) => new Date(t * 1000).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
const fmtDay = (t) => new Date(t * 1000).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const fmtShort = (t) => {
  const d = new Date(t * 1000), now = new Date();
  if (d.toDateString() === now.toDateString()) return fmtTime(t);
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};
const fmtMonthYear = (t) => new Date(t * 1000).toLocaleDateString(undefined, { month: "long", year: "numeric" });
const fmtSize = (b) => b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`;
const fmtDur = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const initials = (name) => name.replace(/^~\s*/, "").split(/\s+/).slice(0, 2).map((w) => w[0] || "").join("").toUpperCase() || "?";
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? "" : "s"}`;

// Sender colours for group chats, picked by a stable hash of the sender id.
const SENDER_COLOURS = ["#2f3d8f", "#8a3b6f", "#2e6b57", "#9a5a12", "#5a3d9a", "#a23b3b", "#1f6a8a", "#6b6b1f"];
const colourFor = (key) => { let h = 0; for (const c of key) h = (h * 31 + c.charCodeAt(0)) | 0; return SENDER_COLOURS[Math.abs(h) % SENDER_COLOURS.length]; };

const ICONS = {
  photo: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m21 16-5-5-8 8"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
  audio: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  document: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  location: '<path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.4"/>',
  contact: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  sticker: '<path d="M20 12a8 8 0 1 1-8-8h8z"/><path d="M9 14s1 1.5 3 1.5 3-1.5 3-1.5"/>',
  gif: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 12h2v2H8a2 2 0 0 1 0-4h2M13 10v4M16 14v-4h2M16 12h1.5"/>',
  poll: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
  other: '<circle cx="12" cy="12" r="8"/><path d="M12 8v5M12 16h.01"/>',
};
const icon = (k) => `<span class="media-icon"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k] || ICONS.other}</svg></span>`;

// WhatsApp style formatting on already escaped text.
function format(text) {
  let s = esc(text);
  s = s.replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)"']/g, (u) => `<a href="${u}" target="_blank" rel="noreferrer noopener">${u}</a>`);
  s = s.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?]|$)/g, "$1<b>$2</b>");
  s = s.replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?]|$)/g, "$1<i>$2</i>");
  s = s.replace(/(^|[\s(])~([^~\n]+)~(?=[\s).,!?]|$)/g, "$1<s>$2</s>");
  return s;
}

const MEDIA_LABEL = { photo: "Photo", video: "Video", audio: "Voice message", document: "Document", gif: "GIF", sticker: "Sticker", poll: "Poll" };

function body(m) {
  switch (m.kind) {
    case "text": return format(m.text || "");
    case "link": return (m.title ? `<span class="link-title">${esc(m.title)}</span>` : "") + format(m.text || "");
    case "deleted": return `<span class="deleted">This message was deleted</span>`;
    case "location": {
      const where = m.lat ? `<a href="https://www.openstreetmap.org/?mlat=${m.lat}&mlon=${m.lon}#map=16/${m.lat}/${m.lon}" target="_blank" rel="noreferrer noopener">${m.lat.toFixed(5)}, ${m.lon.toFixed(5)}</a>` : "Not saved in the backup";
      return `<div class="media">${icon("location")}<div><b>Location</b><br>${where}</div></div>`;
    }
    case "contact":
      return `<div class="media">${icon("contact")}<div><b>Contact</b><br>${esc(m.contact || "Shared contact")}</div></div>`;
    default: {
      const label = MEDIA_LABEL[m.kind] || `Message type ${m.rawType} is not supported here`;
      const facts = [m.duration && fmtDur(m.duration), m.size && fmtSize(m.size)].filter(Boolean).join(", ");
      const isDoc = m.kind === "document";
      const name = isDoc && m.text ? esc(m.text) : label;
      const sub = isDoc && m.text ? [label, facts].filter(Boolean).join(", ") : facts;
      return `<div class="media">${icon(m.kind)}<div><b>${name}</b>${sub ? `<br>${sub}` : ""}</div></div>` +
        (m.title ? `<div class="caption">${format(m.title)}</div>` : "");
    }
  }
}

// Group events only store a name or a person, not what happened, so label them plainly.
const systemText = (chat, m) => `${chat.group ? "Group update" : "Update"}: ${m.text}`;

function renderMessages(chat, msgs) {
  const parts = [];
  let day = null, prevSender = null, prevT = 0;
  state.monthNodes.clear();
  for (const m of msgs) {
    const dk = dayKey(m.t);
    if (dk !== day) {
      if (day) parts.push("</section>");
      day = dk; prevSender = null;
      parts.push(`<section class="day" data-month="${monthKey(m.t)}"><div class="day-label"><span>${fmtDay(m.t)}</span></div>`);
    }
    if (m.kind === "system") {
      if (m.text) parts.push(`<p class="note" id="m${m.id}">${esc(systemText(chat, m))}</p>`);
      prevSender = null;
      continue;
    }
    const sender = m.me ? "me" : m.fromKey || "them";
    const first = sender !== prevSender || m.t - prevT > 600;
    prevSender = sender; prevT = m.t;
    const who = chat.group && !m.me && first && m.from
      ? `<span class="who" style="color:${colourFor(m.fromKey)}">${esc(m.from)}</span>` : "";
    parts.push(`<div class="msg${m.me ? " me" : ""}${first ? " first" : ""}" id="m${m.id}"><div class="bubble">${who}<span class="time">${m.starred ? '<span class="star" title="Starred">★</span> ' : ""}${fmtTime(m.t)}</span>${body(m)}</div></div>`);
  }
  if (day) parts.push("</section>");
  $("scroll").innerHTML = parts.join("");
  for (const sec of $("scroll").querySelectorAll(".day")) {
    if (!state.monthNodes.has(sec.dataset.month)) state.monthNodes.set(sec.dataset.month, sec);
  }
}

function renderSpine(msgs) {
  const counts = new Map();
  for (const m of msgs) counts.set(monthKey(m.t), (counts.get(monthKey(m.t)) || 0) + 1);
  const max = Math.max(...counts.values());
  const first = new Date(msgs[0].t * 1000), last = new Date(msgs[msgs.length - 1].t * 1000);
  const out = [];
  for (let y = first.getFullYear(); y <= last.getFullYear(); y++) {
    out.push(`<div class="year">${y}</div>`);
    const m0 = y === first.getFullYear() ? first.getMonth() : 0;
    const m1 = y === last.getFullYear() ? last.getMonth() : 11;
    for (let mo = m0; mo <= m1; mo++) {
      const key = `${y}-${mo}`, n = counts.get(key) || 0;
      const w = n ? Math.max(3, Math.round((Math.sqrt(n) / Math.sqrt(max)) * 30)) : 0;
      const label = new Date(y, mo).toLocaleDateString(undefined, { month: "short" });
      out.push(`<button class="month" data-key="${key}" data-n="${n}" title="${label} ${y}: ${plural(n, "message")}" aria-label="${label} ${y}, ${plural(n, "message")}"${n ? "" : " disabled"}><i style="width:${w}px"></i><span>${label}</span></button>`);
    }
  }
  $("spine").innerHTML = out.join("");
  $("spine").hidden = false;
}

function markMonth(key) {
  const spine = $("spine");
  spine.querySelector(".month.on")?.classList.remove("on");
  const btn = spine.querySelector(`[data-key="${key}"]`);
  if (btn) {
    btn.classList.add("on");
    const r = btn.getBoundingClientRect(), s = spine.getBoundingClientRect();
    if (r.top < s.top + 20 || r.bottom > s.bottom - 20) btn.scrollIntoView({ block: "center" });
  }
}

let scrollRaf = 0;
function onScroll() {
  cancelAnimationFrame(scrollRaf);
  scrollRaf = requestAnimationFrame(() => {
    const top = $("scroll").getBoundingClientRect().top + 40;
    const el = document.elementFromPoint($("scroll").getBoundingClientRect().left + 40, top);
    const sec = el?.closest?.(".day");
    if (sec) markMonth(sec.dataset.month);
  });
}

// Days render lazily (content-visibility), so their real heights only arrive as they
// come into view. Keep re-aiming at the target for a few frames until it stops moving.
function settle(target, block) {
  let frames = 0, lastTop = null;
  const step = () => {
    const el = target();
    if (!el) return;
    el.scrollIntoView({ block });
    const top = $("scroll").scrollTop;
    if (top === lastTop || ++frames > 20) return onScroll();
    lastTop = top;
    requestAnimationFrame(step);
  };
  step();
}

// Export
const pad = (n) => String(n).padStart(2, "0");
const stamp = (t) => { const d = new Date(t * 1000); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

function plainBody(m) {
  const facts = [m.duration && fmtDur(m.duration), m.size && fmtSize(m.size)].filter(Boolean).join(", ");
  const caption = m.title && m.kind !== "link" ? `\n${m.title}` : "";
  switch (m.kind) {
    case "text": case "link": return m.text || "";
    case "deleted": return "<This message was deleted>";
    case "location": return m.lat ? `<Location: ${m.lat.toFixed(5)}, ${m.lon.toFixed(5)}>` : "<Location>";
    case "contact": return `<Contact: ${m.contact || "shared contact"}>`;
    case "document": return `<Document: ${m.text || "file"}${facts ? `, ${facts}` : ""}>${caption}`;
    default: {
      const label = MEDIA_LABEL[m.kind] || `Unsupported message type ${m.rawType}`;
      return `<${label}${facts ? `, ${facts}` : ""}>${caption}`;
    }
  }
}

function chatAsText(chat, msgs) {
  const lines = [chat.name, `${plural(msgs.length, "message")}, exported ${stamp(Date.now() / 1000)}`, ""];
  for (const m of msgs) {
    if (m.kind === "system") { if (m.text) lines.push(`[${stamp(m.t)}] ${systemText(chat, m)}`); continue; }
    if (m.kind === "other") continue;
    const who = m.me ? "You" : chat.group ? m.from || "Unknown" : chat.name;
    lines.push(`[${stamp(m.t)}] ${who}: ${plainBody(m)}${m.starred ? " (starred)" : ""}`);
  }
  return lines.join("\n") + "\n";
}

const fileName = (name, ext) => `${name.replace(/[\\/:*?"<>|]+/g, "").replace(/\s+/g, " ").trim() || "chat"}.${ext}`;

function exportText() {
  const chat = state.byId.get(state.current);
  if (!chat || !state.msgs) return;
  const blob = new Blob([chatAsText(chat, state.msgs)], { type: "text/plain;charset=utf-8" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: fileName(chat.name, "txt") });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function openChat(id, messageId) {
  const chat = state.byId.get(id);
  if (!chat) return;
  if (state.current !== id) {
    state.current = id;
    for (const el of document.querySelectorAll(".chat")) el.setAttribute("aria-current", String(Number(el.dataset.id) === id));
    $("empty").hidden = true;
    $("convo-head").hidden = false;
    $("chat-name").textContent = chat.name;
    $("chat-meta").textContent = `${plural(chat.count, "message")}, ${fmtMonthYear(chat.first)} to ${fmtMonthYear(chat.last)}`;
    $("scroll").innerHTML = "";
    const msgs = await (await fetch(`/api/chats/${id}/messages`)).json();
    if (state.current !== id) return;
    state.msgs = msgs;
    renderMessages(chat, msgs);
    if (msgs.length) renderSpine(msgs);
    if (!messageId) settle(() => $("scroll").lastElementChild, "end");
  }
  $("app").classList.add("reading");
  history.replaceState(null, "", `#chat/${id}${messageId ? `/${messageId}` : ""}`);
  if (messageId) {
    const el = document.getElementById(`m${messageId}`);
    if (el) {
      settle(() => el, "center");
      el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
    }
  }
}

function chatButton(c) {
  const av = c.avatar ? `<img src="${c.avatar}" alt="" loading="lazy">` : esc(initials(c.name));
  return `<button class="chat" data-id="${c.id}" aria-current="${c.id === state.current}">
    <span class="avatar">${av}</span>
    <span class="chat-name">${esc(c.name)}${c.archived ? '<span class="tag">Archived</span>' : ""}</span>
    <span class="chat-date">${c.last ? fmtShort(c.last) : ""}</span>
    <span class="chat-preview">${esc(c.preview || plural(c.count, "message"))}</span>
  </button>`;
}

function highlight(text, q) {
  const i = text.toLowerCase().indexOf(q.toLowerCase());
  if (i < 0) return esc(text.slice(0, 160));
  const start = Math.max(0, i - 50);
  const pre = (start ? "…" : "") + text.slice(start, i);
  return esc(pre) + "<mark>" + esc(text.slice(i, i + q.length)) + "</mark>" + esc(text.slice(i + q.length, i + q.length + 140));
}

let searchSeq = 0;
async function renderList() {
  const q = $("q").value.trim();
  const ql = q.toLowerCase();
  const chats = q ? state.chats.filter((c) => c.name.toLowerCase().includes(ql)) : state.chats;
  let html = chats.map(chatButton).join("");
  if (q && !chats.length) html = "";
  $("chats").innerHTML = (q ? `<p class="section-label">${chats.length ? `Chats named “${esc(q)}”` : `No chat names match “${esc(q)}”`}</p>` : "") + html;
  if (q.length < 2) return;
  const seq = ++searchSeq;
  const hits = await (await fetch(`/api/search?q=${encodeURIComponent(q)}`)).json();
  if (seq !== searchSeq) return;
  const label = hits.length ? `Messages containing “${esc(q)}”${hits.length >= 200 ? ", latest 200" : ""}` : `No messages contain “${esc(q)}”`;
  $("chats").insertAdjacentHTML("beforeend", `<p class="section-label">${label}</p>` + hits.map((h) => {
    const chat = state.byId.get(h.chat);
    if (!chat) return "";
    const from = chat.group && h.from ? `${esc(h.from)}: ` : h.from === "You" ? "You: " : "";
    return `<button class="hit" data-chat="${h.chat}" data-msg="${h.id}"><span class="hit-top"><b>${esc(chat.name)}</b><span>${fmtShort(h.t)}</span></span><span class="hit-text">${from}${highlight(h.text, q)}</span></button>`;
  }).join(""));
}

// Import: drop a zip anywhere, use the button, or the welcome screen.
function upload(file, report) {
  return new Promise((resolve, reject) => {
    if (!/\.zip$/i.test(file.name)) return reject(new Error("That is not a zip. Drop the whatsapp.zip file."));
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/import");
    xhr.setRequestHeader("X-Chat-Archive", "import");
    xhr.setRequestHeader("Content-Type", "application/zip");
    xhr.upload.onprogress = (e) => e.lengthComputable && report(e.loaded / e.total);
    xhr.upload.onload = () => report(1);
    xhr.onload = () => {
      let body = {};
      try { body = JSON.parse(xhr.responseText); } catch {}
      xhr.status === 200 ? resolve(body) : reject(new Error(body.error || `Import failed (${xhr.status}).`));
    };
    xhr.onerror = () => reject(new Error("The server could not be reached. Is server.py running?"));
    xhr.send(file);
  });
}

let importing = false;
async function importFile(file) {
  if (!file || importing) return;
  importing = true;
  const welcome = !$("welcome").hidden;
  const out = welcome ? $("welcome-status") : $("toast");
  out.hidden = false;
  out.classList.remove("error");
  const show = (text, p) => {
    out.innerHTML = esc(text) + (p == null ? "" : `<div class="bar"><i style="width:${Math.round(p * 100)}%"></i></div>`);
  };
  try {
    show(`Uploading ${file.name}`, 0);
    const res = await upload(file, (p) => show(p < 1 ? `Uploading ${file.name}` : "Reading the chats", p));
    show(`Imported ${plural(res.chats, "chat")} and ${plural(res.messages, "message")}.`);
    state.current = null;
    $("scroll").innerHTML = "";
    $("spine").hidden = true;
    $("convo-head").hidden = true;
    $("empty").hidden = false;
    history.replaceState(null, "", location.pathname);
    await loadChats();
    if (!welcome) setTimeout(() => { out.hidden = true; }, 4000);
  } catch (err) {
    out.classList.add("error");
    show(err.message);
    if (!welcome) setTimeout(() => { out.hidden = true; }, 8000);
  } finally {
    importing = false;
  }
}

function setupImport() {
  const picker = $("file");
  picker.addEventListener("change", () => { importFile(picker.files[0]); picker.value = ""; });
  $("import-btn").addEventListener("click", () => picker.click());
  $("copy-cmd").addEventListener("click", async () => {
    await navigator.clipboard.writeText($("zip-cmd").textContent);
    $("copy-cmd").textContent = "Copied";
    setTimeout(() => { $("copy-cmd").textContent = "Copy command"; }, 1500);
  });

  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  window.addEventListener("dragenter", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (depth++ === 0) {
      if ($("welcome").hidden) $("drop-overlay").hidden = false;
      else $("dropzone").classList.add("over");
    }
  });
  window.addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener("dragleave", () => {
    if (--depth <= 0) { depth = 0; $("drop-overlay").hidden = true; $("dropzone").classList.remove("over"); }
  });
  window.addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    $("drop-overlay").hidden = true;
    $("dropzone").classList.remove("over");
    importFile(e.dataTransfer.files[0]);
  });
}

async function loadChats() {
  const { ready } = await (await fetch("/api/status")).json();
  $("welcome").hidden = ready;
  $("app").hidden = !ready;
  if (!ready) return false;
  state.chats = await (await fetch("/api/chats")).json();
  state.byId = new Map(state.chats.map((c) => [c.id, c]));
  const total = state.chats.reduce((n, c) => n + c.count, 0);
  $("totals").textContent = `${plural(state.chats.length, "chat")}, ${plural(total, "message")}`;
  renderList();
  return true;
}

async function init() {
  setupImport();
  const ready = await loadChats();

  $("chats").addEventListener("click", (e) => {
    const chat = e.target.closest(".chat");
    if (chat) return openChat(Number(chat.dataset.id));
    const hit = e.target.closest(".hit");
    if (hit) openChat(Number(hit.dataset.chat), Number(hit.dataset.msg));
  });
  let t;
  $("q").addEventListener("input", () => { clearTimeout(t); t = setTimeout(renderList, 200); });
  $("spine").addEventListener("click", (e) => {
    const btn = e.target.closest(".month");
    const sec = btn && state.monthNodes.get(btn.dataset.key);
    if (!sec) return;
    settle(() => sec, "start");
    markMonth(btn.dataset.key);
  });
  $("scroll").addEventListener("scroll", onScroll, { passive: true });
  $("export-btn").addEventListener("click", exportText);
  $("back").addEventListener("click", () => $("app").classList.remove("reading"));
  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement !== $("q")) { e.preventDefault(); $("q").focus(); }
  });

  const m = ready && location.hash.match(/^#chat\/(\d+)(?:\/(\d+))?/);
  if (m) openChat(Number(m[1]), m[2] && Number(m[2]));
}

init();
