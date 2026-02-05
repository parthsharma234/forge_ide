# Forge Dev IDE (Prototype)

This repo is a greenfield scaffold for Forge Dev IDE v1. It includes the Electron + React + TypeScript shell, a Live System home view, Monaco editor, task runner wiring, and the Forge logo integration.

## Run

```
cd apps/desktop
npm install
npm run generate-icons
npm run dev
```

From repo root you can also do:

```
npm --prefix apps/desktop install
npm run dev
```

## Requirements

- `git` in PATH
- `rg` (ripgrep) in PATH for file lists and search
- Build tools for native modules (node-pty) on Windows/macOS

## Tasks

Place a `forge.tasks.json` in your workspace root to wire the BUILD/TEST/DEPLOY actions.

Example:

```json
{
  "tasks": [
    { "id": "build", "label": "Build", "command": "npm", "args": ["run", "build"], "group": "build" },
    { "id": "test", "label": "Test", "command": "npm", "args": ["run", "test"], "group": "test" },
    { "id": "deploy", "label": "Deploy", "command": "npm", "args": ["run", "deploy"], "group": "deploy" }
  ]
}
```

The Actions Dock buttons enable automatically when matching task groups exist.

## Shortcuts

- `Ctrl/Cmd+P`: Quick Open
- `Ctrl/Cmd+Shift+P`: Command Palette
- `Ctrl/Cmd+Shift+F`: Search
- `Ctrl/Cmd+S`: Save active file
- Command Palette: includes Find, Go to Line, Go to Symbol, Rename, Format, Minimap toggle
