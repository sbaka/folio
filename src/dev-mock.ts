// Development-only: lets the UI run in a plain browser (vite dev) without the
// native backend, using an in-memory folder of sample pages.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";

const ROOT = "C:\\demo\\backlog-app";
const fence = "```";
const fsMem: Record<string, string> = {
  [`${ROOT}\\README.md`]: `# Backlog

A light, local kanban and markdown editor over a project's own \`.md\` files, with a side chat that runs your installed Claude Code. One Go binary, about 10–15 MB of memory when idle. Nothing leaves your machine except the chat, which goes through your own \`claude\` login.

## Use it in any project

${fence}sh
cd any-project
backlog              # opens http://127.0.0.1:4747
backlog --root ../other-project --port 4748 --no-open
${fence}

- **Board:** drag cards between columns. Click a chip to set priority or area. Add a card in one line: \`Add supersets #training !p2\`.
- **Card panel:** click a card. Title, chips and a markdown editor that saves as you type.
- **Docs:** every \`.md\` under your docs folders, in the same editor.

Everything is a file. Edits from VS Code, git or Claude show up live.

## Card files

One file per card in the cards folder:

${fence}markdown
---
title: Add supersets
status: open
area: training
priority: p2
order: 3
---

Anything in markdown.
${fence}

## Settings

Optional \`.backlog.yml\` in the project root (these are the defaults):

${fence}yaml
name: my-project
cards: backlog
docs: [docs]
port: 4747
columns: [wanted, open, designed, in-progress, awaiting-release, shipped]
${fence}

- [x] Live reload
- [ ] Plugins

| Key | Default |
| --- | --- |
| port | 4747 |
| cards | backlog |

> Develop the web app with live reload: run \`backlog --no-open\` in a project, then open [http://localhost:5173](http://localhost:5173).
`,
  [`${ROOT}\\backlog\\add-supersets.md`]: `---
title: Add supersets
status: open
area: training
priority: p2
source: docs/surfaces/workout.md
order: 3
branch: feat/supersets   # optional: pins the branch chip
tags: [training, ui]
---

# Add supersets

Anything in markdown.
`,
  [`${ROOT}\\backlog\\onboarding-redesign.md`]: `# Onboarding redesign\n\nNotes go here.\n`,
  [`${ROOT}\\docs\\surfaces\\workout.md`]: `# Workout surface\n\nDescribe it.\n`,
  [`${ROOT}\\CHANGELOG.md`]: `# Changelog\n\n## 0.1.0\n\n- First release\n`,
};

mockWindows("main");
mockIPC(
  (cmd, args) => {
    const a = (args ?? {}) as Record<string, unknown>;
    switch (cmd) {
      case "initial_file":
        return `${ROOT}\\README.md`;
      case "read_text": {
        const v = fsMem[a.path as string];
        if (v === undefined) throw new Error("not found");
        return v;
      }
      case "write_text":
        fsMem[a.path as string] = a.content as string;
        console.debug("[mock] saved", a.path, a.content);
        return null;
      case "create_file":
        fsMem[a.path as string] = a.content as string;
        return a.path;
      case "find_root":
        return ROOT;
      case "list_markdown":
        return Object.keys(fsMem)
          .map((p) => ({ path: p, rel: p.slice(ROOT.length + 1).replace(/\\/g, "/"), mtime: Date.now() }))
          .sort((x, y) => x.rel.localeCompare(y.rel));
      default:
        return null;
    }
  },
  { shouldMockEvents: true },
);
