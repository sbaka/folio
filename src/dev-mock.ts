// Development-only: lets the UI run in a plain browser (vite dev) without the
// native backend, using an in-memory folder of sample pages.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";

const ROOT = "C:\\demo\\trail-notes";
const fence = "```";
const fsMem: Record<string, string> = {
  [`${ROOT}\\README.md`]: `# Trail Notes

A small demo folder. Every page here is a plain \`.md\` file on disk, edited right where you read it.

## This weekend

- [x] Check the weather
- [x] Charge the headlamp
- [ ] Print the map
- [ ] Pack **two litres** of water

## Route planner

${fence}js
// Naismith's rule: 5 km an hour, plus 1 hour per 600 m climbed
function walkingHours(km, climb) {
  return km / 5 + climb / 600;
}

walkingHours(14, 900); // 4.3
${fence}

| Route | Distance | Climb | Grade |
| --- | --- | --- | --- |
| Lake loop | 8 km | 120 m | Easy |
| Ridge walk | 14 km | 900 m | Hard |
| Old mill path | 5 km | 60 m | Easy |

> Turn back while it is still a choice.

Type \`/\` on an empty line to add a heading, list, table or code block.
`,
  [`${ROOT}\\trips\\ridge-walk.md`]: `---
title: Ridge walk
status: planned
date: 2027-04-17
distance: 14 km
tags: [hiking, spring]
---

# Ridge walk

Start early from the north car park and follow the ridge east.

## Kit

- Waterproof jacket
- Map and compass
- Spare socks
`,
  [`${ROOT}\\trips\\lake-loop.md`]: `# Lake loop\n\nFlat and quiet.\n`,
  [`${ROOT}\\gear\\boots.md`]: `# Boots\n\nRe-wax before spring.\n`,
  [`${ROOT}\\CHANGELOG.md`]: `# Changelog\n\n- Added the ridge walk\n`,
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
