# Folio

**Open any `.md` file as a clean, Notion-style page, and edit it right there.**

Folio is a small Windows app for markdown files that already live on your disk. No account, no import, no database: the file you open is the file that gets saved.

### [⬇ Download for Windows](https://github.com/sbaka/folio/releases/latest)

A 3.5 MB installer. No admin rights needed.

![Folio in dark mode, with the sidebar, a task list, a code block and a table](docs/screenshots/dark.png)

## What it does

- **Double-click a `.md` file** and it opens in Folio. Open a second one and it uses the same window.
- **Write on the page.** Headings, lists, task lists, tables, quotes, images, math and highlighted code blocks. Type `/` for the block menu, drag blocks by their handle, or select text to format it. Markdown shortcuts such as `## ` and `**bold**` work as you type.
- **Saves as you type**, back to the same file. It is careful with your markdown: parts you didn't edit stay as you wrote them, including line endings.
- **Sidebar of your project.** Every markdown file in the git repository, or in the file's folder. It skips `node_modules` and anything in `.gitignore`.
- **Live reload.** Changes made by another editor, `git` or an AI agent show up straight away. If you were in the middle of an edit, Folio asks which version to keep.
- **Light and dark mode**, following Windows unless you choose one.

### Front matter becomes properties

![A page in light mode with its YAML front matter shown as a list of properties](docs/screenshots/light-properties.png)

The YAML block at the top of a file is shown as properties. Click it to edit the YAML.

### Type `/` to add a block

![The block menu open under a slash, offering text and headings](docs/screenshots/slash-menu.png)

### Jump to any page with `Ctrl P`

![The search box listing pages by name and folder](docs/screenshots/search.png)

## Install

1. Download `Folio_0.1.0_x64-setup.exe` from the [latest release](https://github.com/sbaka/folio/releases/latest) and run it.
2. The installer is not code-signed, so Windows may show **"Windows protected your PC"**. Click **More info**, then **Run anyway**.
3. To make Folio the default: right-click any `.md` file → **Open with** → **Choose another app** → **Folio** → **Always**.

Folio is built and tested on Windows 11 (64-bit). It uses the WebView2 runtime, which Windows 11 already includes; the installer downloads it if it is missing.

To remove Folio, go to **Settings → Apps** and uninstall it.

## Shortcuts

| Keys | Action |
| --- | --- |
| `/` | Insert a block |
| `Ctrl P` | Find a page |
| `Ctrl N` | New page |
| `Ctrl O` / `Ctrl Shift O` | Open a file / folder |
| `Ctrl \` | Show or hide the sidebar |
| `Ctrl` + click | Follow a link (links to `.md` files open in Folio) |
| `F2` | Rename the file |
| `Alt ←` / `Alt →` | Back / forward |
| `Ctrl Shift L` | Theme: system → light → dark |

## Known limitations

- You can't open a file by dragging it onto the window. Double-click it or press `Ctrl O`.
- In a short window, the top of the `/` menu can be cut off. Scroll so there is more room around the line.
- Windows only.

## Build from source

You need Node 20+, Rust (stable) and the Microsoft C++ build tools.

```powershell
npm install
.\build.ps1          # installer lands in .\release\
npm run tauri dev    # run with hot reload
npm run dev          # interface only, in a browser, with sample pages
```

`build.ps1` compiles into `%TEMP%\folio-target`, because a deep project path can go over Windows' path length limit.

Built with [Tauri](https://tauri.app) and [Milkdown](https://milkdown.dev).
