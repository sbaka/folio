# Folio

Opens every `.md` file as a clean, Notion-style page you can edit. Native Windows app (Tauri + WebView2), with a ~4 MB installer and near-instant start.

## What it does

- **Double-click any `.md`** to open it in Folio. A second file opens in the window that's already open.
- **Edit on the page:** headings, lists, task lists, tables, quotes, images, links, math, and code blocks with syntax highlighting. Type `/` for the block menu, drag blocks by their handle, or select text for the formatting toolbar.
- **Saves as you type**, back to the same file. Blocks you didn't touch keep their original markdown byte for byte, and line endings (CRLF/LF), BOM and trailing newlines are preserved.
- **Front matter** (`--- yaml ---`) shows as a properties panel. Click it to edit the raw YAML.
- **Sidebar** with every markdown file in the project: the nearest git repo, or the file's folder. It respects `.gitignore` and skips `node_modules`, `target` and similar.
- **Live reload:** edits from VS Code, git or an AI agent show up straight away. If you're mid-edit, Folio asks before overwriting.
- **Light and dark themes**, following Windows by default.
- Pasted images are saved to `assets/` next to the page.

## Shortcuts

| Keys | Action |
| --- | --- |
| `/` | Insert block |
| `Ctrl P` | Find a page |
| `Ctrl N` | New page |
| `Ctrl O` / `Ctrl Shift O` | Open file / folder |
| `Ctrl S` | Save now (it autosaves anyway) |
| `Ctrl \` | Toggle sidebar |
| `Ctrl` + click | Follow a link (relative `.md` links open in Folio) |
| `F2` or double-click the title in the top bar | Rename the file |
| `Alt ←` / `Alt →` | Back / forward |
| `Ctrl Shift L` | Theme: system → light → dark |

## Make it the default for .md

The installer registers Folio for `.md`, `.markdown`, `.mdx`, `.mdown` and `.mkd`. Windows lets only you set the default app:
right-click any `.md` → **Open with** → **Choose another app** → **Folio** → **Always**.

## Build

Needs Node 20+, Rust (stable) and the MSVC build tools.

```powershell
npm install
.\build.ps1          # → installer in .\release\
npm run tauri dev    # run with hot reload
npm run dev          # UI only, in a browser, with sample files (no native backend)
```

`build.ps1` builds into a short folder (`%TEMP%\folio-target`), because a deep project path can go over Windows' 260-character limit for the linker.
