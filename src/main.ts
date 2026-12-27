import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Crepe } from "@milkdown/crepe";
import { editorViewCtx } from "@milkdown/kit/core";
import { TextSelection } from "@milkdown/kit/prose/state";
import "@milkdown/crepe/theme/common/style.css";
import "./styles.css";
import { codeTheme } from "./cm-theme";

// ───────────────────────── helpers ─────────────────────────

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const SEP = "\\";
const MD_RE = /\.(md|markdown|mdx|mdown|mkd)$/i;
const dirOf = (p: string) => p.replace(/[\\/][^\\/]*$/, "");
const baseName = (p: string) => p.split(/[\\/]/).pop() || p;
const stripExt = (n: string) => n.replace(MD_RE, "");
const norm = (p: string) => p.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
const samePath = (a: string, b: string) => norm(a) === norm(b);
const isInside = (p: string, root: string) => norm(p).startsWith(norm(root) + "\\");
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function resolvePath(base: string, rel: string): string {
  if (/^[a-zA-Z]:[\\/]/.test(rel) || rel.startsWith("\\\\")) return rel;
  const parts = base.split(/[\\/]/);
  for (const seg of rel.split(/[\\/]/)) {
    if (seg === "..") parts.pop();
    else if (seg && seg !== ".") parts.push(seg);
  }
  return parts.join(SEP);
}

const ICON_PATHS: Record<string, string> = {
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  hide: '<path d="m11 17-5-5 5-5M18 17l-5-5 5-5"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  fwd: '<path d="m9 18 6-6-6-6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  page: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  reveal: '<path d="M14 4h6v6M20 4l-8 8"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>',
  props: '<path d="M4 6h16M4 12h16M4 18h10"/>',
};
const icon = (name: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] ?? ""}</svg>`;

// ───────────────────────── state ─────────────────────────

interface Doc {
  path: string;
  bom: boolean;
  eol: "\n" | "\r\n";
  fm: string | null; // raw YAML front matter, without the --- fences
  lead: string; // blank lines between front matter and body
  trail: string; // trailing newlines of the file
  body: string;
  lastSaved: string; // exact text on disk, as last read or written
}
interface Entry {
  path: string;
  rel: string;
  mtime: number;
}

let doc: Doc | null = null;
let crepe: Crepe | null = null;
let root: string | null = null;
let files: Entry[] = [];
let touched = false; // the user changed something since load
let saveTimer: number | null = null;
let saving: Promise<void> | null = null;
let mountToken = 0;
let expanded = new Set<string>();
const backStack: string[] = [];
const fwdStack: string[] = [];

// ───────────────────────── document parsing ─────────────────────────

function parseDoc(path: string, raw: string): Doc {
  let text = raw;
  const bom = text.startsWith("﻿");
  if (bom) text = text.slice(1);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  text = text.replace(/\r\n/g, "\n");
  let fm: string | null = null;
  const m = text.match(/^---\n([\s\S]*?)\n?---[ \t]*(?:\n|$)/);
  if (m) {
    fm = m[1];
    text = text.slice(m[0].length);
  }
  const lead = text.match(/^\n*/)![0];
  text = text.slice(lead.length);
  const trail = text.match(/\n*$/)![0];
  const body = text.slice(0, text.length - trail.length);
  return { path, bom, eol, fm, lead, trail, body, lastSaved: raw };
}

function buildFile(d: Doc, body: string): string {
  const b = body.replace(/\n+$/, "");
  let out = (d.fm !== null ? `---\n${d.fm}\n---\n` : "") + d.lead + b + (b ? d.trail || "" : "");
  if (d.eol === "\r\n") out = out.replace(/\n/g, "\r\n");
  return (d.bom ? "﻿" : "") + out;
}

// ───────────────────────── saving ─────────────────────────

type Status = "saved" | "edited" | "saving" | "error" | "";
function setStatus(s: Status, detail = "") {
  const el = $("status");
  el.dataset.state = s;
  el.textContent = { saved: "Saved", edited: "Edited", saving: "Saving…", error: "Couldn't save", "": "" }[s];
  el.title = detail;
}

function scheduleSave() {
  if (!doc) return;
  setStatus("edited");
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    void saveNow();
  }, 400);
}

async function saveNow(force = false): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (saving) await saving;
  if (!doc || !crepe || (!touched && !force)) return;
  const d = doc;
  const full = buildFile(d, crepe.getMarkdown());
  if (full === d.lastSaved) {
    setStatus("saved");
    return;
  }
  setStatus("saving");
  saving = invoke<void>("write_text", { path: d.path, content: full })
    .then(() => {
      d.lastSaved = full;
      if (doc === d) setStatus("saved");
    })
    .catch((e) => setStatus("error", String(e)))
    .finally(() => {
      saving = null;
    });
  await saving;
}

const isDirty = () => saveTimer !== null || saving !== null;

// ───────────────────────── editor ─────────────────────────

async function mountEditor(body: string) {
  const token = ++mountToken;
  if (crepe) {
    const old = crepe;
    crepe = null;
    await old.destroy();
  }
  if (token !== mountToken) return;
  const host = $("editor");
  host.innerHTML = "";
  const el = document.createElement("div");
  host.append(el);
  touched = false;

  const c = new Crepe({
    root: el,
    defaultValue: body,
    preserveSource: true,
    featureConfigs: {
      [Crepe.Feature.Placeholder]: { text: "Type '/' for commands", mode: "block" },
      [Crepe.Feature.CodeMirror]: { theme: codeTheme },
      [Crepe.Feature.ImageBlock]: { proxyDomURL: proxyImage, onUpload: uploadImage },
    },
  });
  c.on((l) => {
    l.markdownUpdated(() => {
      if (touched && crepe === c) scheduleSave();
    });
  });
  await c.create();
  if (token !== mountToken) {
    await c.destroy();
    return;
  }
  crepe = c;
}

function proxyImage(url: string): string {
  if (!url || !doc) return url;
  if (/^[a-zA-Z]:[\\/]/.test(url)) return convertFileSrc(url);
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith("//")) return url;
  let rel = url;
  try {
    rel = decodeURI(url);
  } catch {}
  return convertFileSrc(resolvePath(dirOf(doc.path), rel.split(/[?#]/)[0]));
}

async function uploadImage(file: File): Promise<string> {
  if (!doc) return URL.createObjectURL(file);
  const safe = (file.name || "image.png").replace(/[^\w.\-]+/g, "-");
  const name = `${Date.now().toString(36)}-${safe}`;
  const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
  await invoke("write_bytes", { path: `${dirOf(doc.path)}${SEP}assets${SEP}${name}`, bytes });
  return `assets/${encodeURIComponent(name)}`;
}

function focusTitleSelection() {
  crepe?.editor.action((ctx) => {
    const view = ctx.get(editorViewCtx);
    const first = view.state.doc.firstChild;
    if (!first) return;
    const sel = TextSelection.create(view.state.doc, 1, 1 + first.content.size);
    view.dispatch(view.state.tr.setSelection(sel));
    view.focus();
  });
}

// ───────────────────────── opening files ─────────────────────────

async function openFile(path: string, opts: { push?: boolean; scroll?: number } = {}) {
  const { push = true } = opts;
  await saveNow();
  let raw: string;
  try {
    raw = await invoke<string>("read_text", { path });
  } catch (e) {
    toast(`Couldn't open ${baseName(path)}: ${e}`);
    removeRecent(path);
    return;
  }
  if (push && doc && !samePath(doc.path, path)) {
    backStack.push(doc.path);
    fwdStack.length = 0;
  }
  doc = parseDoc(path, raw);
  hideBanner();
  setStatus("");
  showPage();
  renderProps();
  await mountEditor(doc.body);
  $("scroller").scrollTop = opts.scroll ?? 0;
  updateChrome();
  addRecent(path);
  localStorage.setItem("folio.last", path);

  if (!root || !isInside(path, root)) {
    // Don't block showing the page on scanning the folder.
    void invoke<string>("find_root", { path }).then((r) => {
      if (doc && samePath(doc.path, path)) return setRoot(r);
    });
  } else {
    revealInTree(path);
  }
}

async function setRoot(dir: string) {
  root = dir;
  localStorage.setItem("folio.root", dir);
  expanded = new Set(JSON.parse(localStorage.getItem(`folio.exp:${norm(dir)}`) || "[]"));
  $("ws-name").textContent = baseName(dir) || dir;
  $("ws-badge").textContent = (baseName(dir) || "F").charAt(0).toUpperCase();
  $("ws").title = dir;
  void invoke("watch", { root: dir }).catch(() => {});
  await refreshFiles();
  if (doc) {
    revealInTree(doc.path);
    updateChrome();
  }
}

async function openFolder(dir: string) {
  await saveNow();
  await setRoot(dir);
  const pick =
    files.find((f) => /^(readme|index)\.md$/i.test(f.rel)) ??
    files.find((f) => !f.rel.includes("/")) ??
    files[0];
  if (pick) await openFile(pick.path);
  else {
    doc = null;
    await mountEditor("");
    showWelcome(`No markdown files in ${esc(baseName(dir))} yet.`);
  }
}

async function reloadFromDisk(raw: string) {
  if (!doc) return;
  const scroll = $("scroller").scrollTop;
  doc = parseDoc(doc.path, raw);
  renderProps();
  await mountEditor(doc.body);
  $("scroller").scrollTop = scroll;
  setStatus("saved");
  hideBanner();
}

async function checkExternal() {
  if (!doc) return;
  const d = doc;
  let raw: string;
  try {
    raw = await invoke<string>("read_text", { path: d.path });
  } catch {
    showBanner("This file was moved or deleted outside Folio. Your edits are still on screen.", [
      ["Save here again", () => void saveNow(true).then(hideBanner)],
    ]);
    return;
  }
  if (doc !== d || raw === d.lastSaved) return;
  if (isDirty() && touched) {
    showBanner("This file changed on disk while you were editing.", [
      ["Load disk version", () => void reloadFromDisk(raw)],
      ["Keep mine", () => void saveNow(true).then(hideBanner)],
    ]);
  } else {
    await reloadFromDisk(raw);
  }
}

// ───────────────────────── files & tree ─────────────────────────

async function refreshFiles() {
  if (!root) return;
  const r = root;
  try {
    const list = await invoke<Entry[]>("list_markdown", { root: r });
    if (r !== root) return;
    files = list;
  } catch {
    files = [];
  }
  $("count").textContent = files.length ? String(files.length) : "";
  renderTree();
}

let refreshTimer: number | null = null;
function scheduleRefresh() {
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => {
    refreshTimer = null;
    void refreshFiles();
  }, 400);
}

interface TNode {
  name: string;
  rel: string;
  dirs: Map<string, TNode>;
  files: Entry[];
}

function buildTree(): TNode {
  const top: TNode = { name: "", rel: "", dirs: new Map(), files: [] };
  for (const f of files) {
    const parts = f.rel.split("/");
    let node = top;
    for (let i = 0; i < parts.length - 1; i++) {
      const rel = parts.slice(0, i + 1).join("/");
      let next = node.dirs.get(parts[i]);
      if (!next) {
        next = { name: parts[i], rel, dirs: new Map(), files: [] };
        node.dirs.set(parts[i], next);
      }
      node = next;
    }
    node.files.push(f);
  }
  return top;
}

function renderTree() {
  const tree = $("tree");
  const q = ($("filter") as HTMLInputElement).value.trim().toLowerCase();
  const cur = doc ? norm(doc.path) : "";
  if (!root) {
    tree.innerHTML = `<div class="tree-empty">Open a file or folder to see its pages here.</div>`;
    return;
  }
  if (!files.length) {
    tree.innerHTML = `<div class="tree-empty">No markdown files found.</div>`;
    return;
  }
  if (q) {
    const hits = rank(q).slice(0, 300);
    tree.innerHTML = hits.length
      ? hits.map((f) => fileRow(f, 0, cur, true)).join("")
      : `<div class="tree-empty">No pages match.</div>`;
    return;
  }
  const out: string[] = [];
  const walk = (n: TNode, depth: number) => {
    const dirs = [...n.dirs.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    for (const d of dirs) {
      const open = expanded.has(d.rel);
      out.push(
        `<div class="row dir${open ? " open" : ""}" data-dir="${esc(d.rel)}" style="--d:${depth}"><span class="chev">${icon("chevron")}</span><span class="ic">${icon("folder")}</span><span class="label">${esc(d.name)}</span></div>`,
      );
      if (open) walk(d, depth + 1);
    }
    for (const f of n.files) out.push(fileRow(f, depth, cur, false));
  };
  walk(buildTree(), 0);
  tree.innerHTML = out.join("");
  tree.querySelector(".row.active")?.scrollIntoView({ block: "nearest" });
}

function fileRow(f: Entry, depth: number, cur: string, showDir: boolean) {
  const name = stripExt(f.rel.split("/").pop()!);
  const dir = showDir && f.rel.includes("/") ? `<span class="sub">${esc(f.rel.slice(0, f.rel.lastIndexOf("/")))}</span>` : "";
  return `<div class="row file${norm(f.path) === cur ? " active" : ""}" data-path="${esc(f.path)}" style="--d:${depth}" title="${esc(f.rel)}"><span class="chev"></span><span class="ic">${icon("page")}</span><span class="label">${esc(name)}</span>${dir}</div>`;
}

function saveExpanded() {
  if (root) localStorage.setItem(`folio.exp:${norm(root)}`, JSON.stringify([...expanded]));
}

function revealInTree(path: string) {
  if (!root || !isInside(path, root)) return renderTree();
  const rel = path.slice(root.replace(/[\\/]+$/, "").length + 1).replace(/\\/g, "/");
  const parts = rel.split("/");
  for (let i = 1; i < parts.length; i++) expanded.add(parts.slice(0, i).join("/"));
  saveExpanded();
  renderTree();
}

/** Fuzzy rank files against a query (subsequence match, favouring names). */
function rank(q: string): Entry[] {
  const scored: [number, Entry][] = [];
  for (const f of files) {
    const s = fuzzy(q, f.rel.toLowerCase());
    if (s > 0) {
      const name = stripExt(f.rel.split("/").pop()!).toLowerCase();
      const bonus = name.startsWith(q) ? 100 : name.includes(q) ? 50 : 0;
      scored.push([s + bonus - f.rel.length * 0.05, f]);
    }
  }
  return scored.sort((a, b) => b[0] - a[0]).map((x) => x[1]);
}

function fuzzy(q: string, s: string): number {
  let qi = 0,
    score = 0,
    run = 0;
  for (let i = 0; i < s.length && qi < q.length; i++) {
    if (s[i] === q[qi]) {
      qi++;
      run++;
      score += 1 + run * 2 + (i === 0 || "/-_ .".includes(s[i - 1]) ? 6 : 0);
    } else run = 0;
  }
  return qi === q.length ? score : 0;
}

// ───────────────────────── properties (front matter) ─────────────────────────

function renderProps() {
  const el = $("props");
  if (!doc || doc.fm === null) {
    el.hidden = true;
    el.innerHTML = "";
    return;
  }
  el.hidden = false;
  const rows: { key: string; lines: string[] }[] = [];
  for (const line of doc.fm.split("\n")) {
    const m = line.match(/^([^\s#:][^:]*):\s?(.*)$/);
    if (m) rows.push({ key: m[1], lines: [m[2]] });
    else if (rows.length && line.trim()) rows[rows.length - 1].lines.push(line.trim());
  }
  const value = (lines: string[]) => {
    const first = lines[0].replace(/\s+#.*$/, "").trim();
    const comment = lines[0].match(/\s+#\s?(.*)$/)?.[1];
    let html: string;
    const list = lines.slice(1).filter((l) => l.startsWith("- ")).map((l) => l.slice(2));
    if (first.startsWith("[") && first.endsWith("]")) {
      const items = first.slice(1, -1).split(",").map((s) => s.trim()).filter(Boolean);
      html = items.map((s) => `<span class="chip">${esc(unquote(s))}</span>`).join("");
    } else if (!first && list.length) {
      html = list.map((s) => `<span class="chip">${esc(unquote(s))}</span>`).join("");
    } else if (!first) {
      html = `<span class="empty">Empty</span>`;
    } else {
      html = esc(unquote(first));
    }
    return html + (comment ? `<span class="comment">${esc(comment)}</span>` : "");
  };
  el.innerHTML =
    `<div class="props-grid">` +
    rows.map((r) => `<div class="pk">${icon("props")}<span>${esc(r.key)}</span></div><div class="pv">${value(r.lines)}</div>`).join("") +
    `</div><div class="props-hint">Click to edit properties</div>`;
}
const unquote = (s: string) => s.replace(/^(["'])(.*)\1$/, "$2");

function editProps() {
  if (!doc || doc.fm === null || $("props").querySelector("textarea")) return;
  const el = $("props");
  const ta = document.createElement("textarea");
  ta.className = "props-edit";
  ta.spellcheck = false;
  ta.value = doc.fm;
  el.innerHTML = "";
  el.append(ta);
  const fit = () => {
    ta.style.height = "auto";
    ta.style.height = ta.scrollHeight + "px";
  };
  fit();
  ta.focus();
  ta.addEventListener("input", () => {
    if (!doc) return;
    doc.fm = ta.value;
    touched = true;
    fit();
    scheduleSave();
  });
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Escape") ta.blur();
  });
  ta.addEventListener("blur", () => renderProps());
}

// ───────────────────────── chrome ─────────────────────────

function updateChrome() {
  const crumbs = $("crumbs");
  if (!doc) {
    crumbs.innerHTML = "";
    getCurrentWindow().setTitle("Folio").catch(() => {});
    return;
  }
  const name = stripExt(baseName(doc.path));
  let parts: string[] = [];
  if (root && isInside(doc.path, root)) {
    const rel = doc.path.slice(root.replace(/[\\/]+$/, "").length + 1).split(/[\\/]/);
    parts = [baseName(root), ...rel.slice(0, -1)];
  } else {
    parts = [baseName(dirOf(doc.path))];
  }
  crumbs.innerHTML =
    parts.map((p) => `<span class="crumb">${esc(p)}</span><span class="crumb-sep">/</span>`).join("") +
    `<span class="crumb current" id="crumb-name" title="Double-click or F2 to rename">${esc(name)}</span>`;
  getCurrentWindow().setTitle(`${name} — Folio`).catch(() => {});
  ($("btn-back") as HTMLButtonElement).disabled = !backStack.length;
  ($("btn-fwd") as HTMLButtonElement).disabled = !fwdStack.length;
}

function startRename() {
  const el = document.getElementById("crumb-name");
  if (!doc || !el) return;
  const d = doc;
  const ext = baseName(d.path).match(MD_RE)?.[0] ?? ".md";
  const input = document.createElement("input");
  input.className = "rename";
  input.value = stripExt(baseName(d.path));
  el.replaceWith(input);
  input.select();
  let done = false;
  const finish = async (commit: boolean) => {
    if (done) return;
    done = true;
    const name = input.value.trim().replace(/[\\/:*?"<>|]/g, "-");
    if (commit && name && name !== stripExt(baseName(d.path))) {
      const to = dirOf(d.path) + SEP + name + ext;
      try {
        await saveNow();
        await invoke("rename_file", { from: d.path, to });
        d.path = to;
        localStorage.setItem("folio.last", to);
        await refreshFiles();
        revealInTree(to);
      } catch (e) {
        toast(String(e));
      }
    }
    updateChrome();
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") void finish(true);
    if (e.key === "Escape") void finish(false);
  });
  input.addEventListener("blur", () => void finish(true));
}

function showPage() {
  $("page").hidden = false;
  $("welcome").hidden = true;
}

function showWelcome(note = "") {
  $("page").hidden = true;
  const w = $("welcome");
  w.hidden = false;
  setStatus("");
  updateChrome();
  const recent = getRecent();
  w.innerHTML = `
    <h1>Folio</h1>
    <p class="lede">${note || "Every markdown file, as a clean page you can edit."}</p>
    <div class="actions">
      <button class="btn primary" data-act="open-file">${icon("file")}Open file</button>
      <button class="btn" data-act="open-folder">${icon("folder")}Open folder</button>
      ${root ? `<button class="btn" data-act="new">${icon("plus")}New page</button>` : ""}
    </div>
    ${
      recent.length
        ? `<h3>Recent</h3><ul class="recent">${recent
            .map((p) => `<li data-path="${esc(p)}"><span class="ic">${icon("page")}</span><span class="label">${esc(stripExt(baseName(p)))}</span><span class="sub">${esc(dirOf(p))}</span></li>`)
            .join("")}</ul>`
        : ""
    }
    <h3>Make Folio your .md app</h3>
    <p class="muted">Right-click any <code>.md</code> file → <b>Open with</b> → <b>Choose another app</b> → <b>Folio</b> → <b>Always</b>.
    <button class="link" data-act="defaults">Open Default apps settings</button></p>
    <h3>Shortcuts</h3>
    <div class="keys">
      <span><kbd>/</kbd> Insert block</span><span><kbd>Ctrl</kbd><kbd>P</kbd> Find page</span>
      <span><kbd>Ctrl</kbd><kbd>N</kbd> New page</span><span><kbd>Ctrl</kbd><kbd>O</kbd> Open file</span>
      <span><kbd>Ctrl</kbd><kbd>\\</kbd> Toggle sidebar</span><span><kbd>Ctrl</kbd>+click Follow link</span>
      <span><kbd>F2</kbd> Rename page</span><span><kbd>Alt</kbd><kbd>←</kbd> Back</span>
    </div>`;
}

function showBanner(text: string, actions: [string, () => void][]) {
  const b = $("banner");
  b.hidden = false;
  b.innerHTML = `<span>${esc(text)}</span>`;
  for (const [label, fn] of actions) {
    const btn = document.createElement("button");
    btn.textContent = label;
    btn.onclick = fn;
    b.append(btn);
  }
}
const hideBanner = () => ($("banner").hidden = true);

let toastTimer = 0;
function toast(msg: string) {
  let t = document.getElementById("toast");
  if (!t) {
    t = document.createElement("div");
    t.id = "toast";
    document.body.append(t);
  }
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t!.classList.remove("show"), 3500);
}

// recent files
const getRecent = (): string[] => JSON.parse(localStorage.getItem("folio.recent") || "[]");
function addRecent(p: string) {
  const list = [p, ...getRecent().filter((x) => !samePath(x, p))].slice(0, 8);
  localStorage.setItem("folio.recent", JSON.stringify(list));
}
function removeRecent(p: string) {
  localStorage.setItem("folio.recent", JSON.stringify(getRecent().filter((x) => !samePath(x, p))));
}

// ───────────────────────── theme ─────────────────────────

type Mode = "system" | "light" | "dark";
const media = matchMedia("(prefers-color-scheme: dark)");
const getMode = () => (localStorage.getItem("folio.theme") as Mode) || "system";
function applyTheme() {
  const m = getMode();
  const dark = m === "dark" || (m === "system" && media.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  $("btn-theme").innerHTML = icon(m === "system" ? "monitor" : m === "dark" ? "moon" : "sun");
  $("btn-theme").title = `Theme: ${m} (Ctrl+Shift+L)`;
  getCurrentWindow().setTheme(m === "system" ? null : m).catch(() => {});
}
function cycleTheme() {
  const order: Mode[] = ["system", "light", "dark"];
  localStorage.setItem("folio.theme", order[(order.indexOf(getMode()) + 1) % 3]);
  applyTheme();
}
media.addEventListener("change", applyTheme);

// ───────────────────────── palette ─────────────────────────

let palSel = 0;
let palItems: Entry[] = [];
function openPalette() {
  if (!files.length) return toast("Open a folder first to search its pages.");
  $("palette").hidden = false;
  const input = $("pal-input") as HTMLInputElement;
  input.value = "";
  renderPalette();
  input.focus();
}
const closePalette = () => ($("palette").hidden = true);
function renderPalette() {
  const q = ($("pal-input") as HTMLInputElement).value.trim().toLowerCase();
  palItems = q ? rank(q).slice(0, 60) : [...files].sort((a, b) => b.mtime - a.mtime).slice(0, 60);
  palSel = 0;
  $("pal-list").innerHTML = palItems
    .map((f, i) => {
      const dir = f.rel.includes("/") ? f.rel.slice(0, f.rel.lastIndexOf("/")) : "";
      return `<li class="${i === 0 ? "sel" : ""}" data-i="${i}"><span class="ic">${icon("page")}</span><span class="label">${esc(stripExt(f.rel.split("/").pop()!))}</span><span class="sub">${esc(dir)}</span></li>`;
    })
    .join("") || `<li class="none">No pages match</li>`;
}
function movePal(delta: number) {
  if (!palItems.length) return;
  palSel = (palSel + delta + palItems.length) % palItems.length;
  $("pal-list").querySelectorAll("li").forEach((li, i) => li.classList.toggle("sel", i === palSel));
  $("pal-list").querySelector("li.sel")?.scrollIntoView({ block: "nearest" });
}

// ───────────────────────── actions ─────────────────────────

const MD_FILTER = [{ name: "Markdown", extensions: ["md", "markdown", "mdx", "mdown", "mkd"] }];

async function pickFile() {
  const p = await openDialog({ multiple: false, directory: false, filters: MD_FILTER });
  if (typeof p === "string") await openFile(p);
}
async function pickFolder() {
  const p = await openDialog({ multiple: false, directory: true });
  if (typeof p === "string") await openFolder(p);
}
async function newPage() {
  await saveNow();
  const dir = doc ? dirOf(doc.path) : root;
  let path: string | null;
  if (dir) {
    path = await invoke<string>("create_file", { path: `${dir}${SEP}Untitled.md`, content: "# Untitled\n" });
  } else {
    path = await saveDialog({ defaultPath: "Untitled.md", filters: MD_FILTER });
    if (!path) return;
    await invoke("write_text", { path, content: "# Untitled\n" });
  }
  await openFile(path);
  if (root) await refreshFiles();
  revealInTree(path);
  focusTitleSelection();
}
async function goBack() {
  const p = backStack.pop();
  if (!p) return;
  if (doc) fwdStack.push(doc.path);
  await openFile(p, { push: false });
}
async function goFwd() {
  const p = fwdStack.pop();
  if (!p) return;
  if (doc) backStack.push(doc.path);
  await openFile(p, { push: false });
}
function toggleSidebar() {
  const hidden = document.documentElement.classList.toggle("no-sidebar");
  localStorage.setItem("folio.sidebar", hidden ? "0" : "1");
}

async function openLink(href: string) {
  if (!href) return;
  if (/^(https?:|mailto:)/i.test(href)) return void openUrl(href).catch((e) => toast(String(e)));
  if (href.startsWith("#") || !doc) return;
  let rel = href.split("#")[0];
  try {
    rel = decodeURIComponent(rel);
  } catch {}
  const target = resolvePath(dirOf(doc.path), rel);
  if (MD_RE.test(target)) await openFile(target);
  else void invoke("reveal", { path: target });
}

// ───────────────────────── wiring ─────────────────────────

function wire() {
  document.querySelectorAll<HTMLElement>("[data-icon]").forEach((el) => (el.innerHTML = icon(el.dataset.icon!)));
  $("btn-hide-sidebar").innerHTML = icon("hide");
  $("btn-show-sidebar").innerHTML = icon("sidebar");
  $("btn-back").innerHTML = icon("back");
  $("btn-fwd").innerHTML = icon("fwd");
  $("btn-reveal").innerHTML = icon("reveal");
  applyTheme();

  $("btn-hide-sidebar").onclick = toggleSidebar;
  $("btn-show-sidebar").onclick = toggleSidebar;
  $("btn-back").onclick = () => void goBack();
  $("btn-fwd").onclick = () => void goFwd();
  $("btn-theme").onclick = cycleTheme;
  $("btn-reveal").onclick = () => doc && void invoke("reveal", { path: doc.path });
  $("btn-search").onclick = openPalette;
  $("btn-new").onclick = () => void newPage();
  $("btn-open-file").onclick = () => void pickFile();
  $("btn-open-folder").onclick = () => void pickFolder();
  $("filter").addEventListener("input", renderTree);

  $("tree").addEventListener("click", (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>(".row");
    if (!row) return;
    if (row.dataset.path) void openFile(row.dataset.path);
    else if (row.dataset.dir !== undefined) {
      const d = row.dataset.dir;
      expanded.has(d) ? expanded.delete(d) : expanded.add(d);
      saveExpanded();
      renderTree();
    }
  });

  $("crumbs").addEventListener("dblclick", (e) => {
    if ((e.target as HTMLElement).id === "crumb-name") startRename();
  });

  $("props").addEventListener("click", editProps);

  $("welcome").addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const act = t.closest<HTMLElement>("[data-act]")?.dataset.act;
    if (act === "open-file") void pickFile();
    else if (act === "open-folder") void pickFolder();
    else if (act === "new") void newPage();
    else if (act === "defaults") void invoke("open_default_apps");
    const li = t.closest<HTMLElement>("li[data-path]");
    if (li) void openFile(li.dataset.path!);
  });

  // Mark the document as user-edited on any real interaction with the editor.
  const host = $("editor");
  for (const ev of ["beforeinput", "paste", "drop", "cut"]) host.addEventListener(ev, () => (touched = true), true);
  host.addEventListener("keydown", (e) => {
    if (!e.ctrlKey || ["z", "y", "b", "i", "e", "x", "v"].includes(e.key.toLowerCase())) touched = true;
  }, true);
  host.addEventListener("pointerdown", (e) => {
    const t = e.target as HTMLElement;
    // checkboxes, block handles, menus, table controls…
    if (!t.closest(".ProseMirror p, .ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6"))
      touched = true;
  }, true);
  // Slash menu / toolbars render outside the editor host.
  document.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest(".milkdown-slash-menu, .milkdown-toolbar, .milkdown-link-edit, .milkdown-link-preview, .milkdown-block-handle"))
      touched = true;
  }, true);
  host.addEventListener("click", (e) => {
    const a = (e.target as HTMLElement).closest("a");
    if (a && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      e.stopPropagation();
      void openLink(a.getAttribute("href") || "");
    }
  }, true);

  // sidebar resizer
  const rz = $("resizer");
  rz.addEventListener("pointerdown", (e) => {
    rz.setPointerCapture(e.pointerId);
    document.documentElement.classList.add("resizing");
    const move = (m: PointerEvent) => {
      const w = Math.min(480, Math.max(200, m.clientX));
      document.documentElement.style.setProperty("--sidebar-w", w + "px");
      localStorage.setItem("folio.sidebarWidth", String(w));
    };
    const up = () => {
      rz.removeEventListener("pointermove", move);
      document.documentElement.classList.remove("resizing");
    };
    rz.addEventListener("pointermove", move);
    rz.addEventListener("pointerup", up, { once: true });
  });

  // palette
  const pi = $("pal-input");
  pi.addEventListener("input", renderPalette);
  pi.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") (e.preventDefault(), movePal(1));
    else if (e.key === "ArrowUp") (e.preventDefault(), movePal(-1));
    else if (e.key === "Enter" && palItems[palSel]) (closePalette(), void openFile(palItems[palSel].path));
    else if (e.key === "Escape") closePalette();
  });
  $("palette").addEventListener("mousedown", (e) => {
    const li = (e.target as HTMLElement).closest<HTMLElement>("li[data-i]");
    if (li) {
      e.preventDefault();
      closePalette();
      void openFile(palItems[+li.dataset.i!].path);
    } else if (e.target === $("palette")) closePalette();
  });

  // global shortcuts
  document.addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase();
    const ctrl = e.ctrlKey || e.metaKey;
    document.documentElement.classList.toggle("ctrl-down", ctrl);
    if (ctrl && !e.shiftKey && k === "p") (e.preventDefault(), openPalette());
    else if (ctrl && !e.shiftKey && k === "o") (e.preventDefault(), void pickFile());
    else if (ctrl && e.shiftKey && k === "o") (e.preventDefault(), void pickFolder());
    else if (ctrl && !e.shiftKey && k === "n") (e.preventDefault(), void newPage());
    else if (ctrl && !e.shiftKey && k === "s") (e.preventDefault(), (touched = true), void saveNow());
    else if (ctrl && k === "\\") (e.preventDefault(), toggleSidebar());
    else if (ctrl && e.shiftKey && k === "l") (e.preventDefault(), cycleTheme());
    else if (e.altKey && k === "arrowleft") (e.preventDefault(), void goBack());
    else if (e.altKey && k === "arrowright") (e.preventDefault(), void goFwd());
    else if (e.key === "F2" && doc) (e.preventDefault(), startRename());
    else if (e.key === "F5" || (ctrl && k === "r")) e.preventDefault();
  });
  document.addEventListener("keyup", (e) => document.documentElement.classList.toggle("ctrl-down", e.ctrlKey || e.metaKey));
  window.addEventListener("blur", () => document.documentElement.classList.remove("ctrl-down"));

  // Keep the native menu only where it is useful (spellcheck, copy/paste).
  document.addEventListener("contextmenu", (e) => {
    const t = e.target as HTMLElement;
    if (!t.closest("input, textarea, [contenteditable='true'], .cm-editor")) e.preventDefault();
  });

  void listen<string>("open-file", (e) => void openFile(e.payload));
  void listen<string[]>("fs-change", (e) => {
    const paths = e.payload;
    const onlyCurrent = doc && paths.length > 0 && paths.every((p) => samePath(p, doc!.path));
    if (!onlyCurrent) scheduleRefresh();
    if (doc && (paths.length === 0 || paths.some((p) => samePath(p, doc!.path)))) void checkExternal();
  });

  void getCurrentWindow().onCloseRequested(async () => {
    await saveNow();
  });
}

async function init() {
  if (import.meta.env.DEV && !("__TAURI_INTERNALS__" in window)) await import("./dev-mock");
  wire();
  try {
    const initial = await invoke<string | null>("initial_file");
    const last = localStorage.getItem("folio.last");
    if (initial) await openFile(initial);
    else if (last) {
      await openFile(last);
      if (!doc) showWelcome();
    } else showWelcome();
  } catch (e) {
    console.error(e);
    showWelcome();
  } finally {
    await getCurrentWindow().show();
  }
}

void init();
