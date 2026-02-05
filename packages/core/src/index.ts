import { readFile, writeFile, stat, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { WorkspaceState, TaskFile, TaskDefinition, RecentFile } from '@forge/protocol';

export const WORKSPACE_STATE_FILE = 'forge.workspace.json';
export const TASKS_FILE = 'forge.tasks.json';

export async function loadWorkspaceState(userDataDir: string): Promise<WorkspaceState> {
  const statePath = path.join(userDataDir, WORKSPACE_STATE_FILE);
  try {
    const raw = await readFile(statePath, 'utf-8');
    const parsed = JSON.parse(raw) as WorkspaceState;
    return {
      root: parsed.root ?? null,
      recent: Array.isArray(parsed.recent) ? parsed.recent : [],
    };
  } catch {
    return { root: null, recent: [] };
  }
}

export async function saveWorkspaceState(userDataDir: string, state: WorkspaceState): Promise<void> {
  const statePath = path.join(userDataDir, WORKSPACE_STATE_FILE);
  await writeFile(statePath, JSON.stringify(state, null, 2), 'utf-8');
}

export async function loadTasksFile(workspaceRoot: string): Promise<TaskDefinition[]> {
  const tasksPath = path.join(workspaceRoot, TASKS_FILE);
  try {
    const raw = await readFile(tasksPath, 'utf-8');
    const parsed = JSON.parse(raw) as TaskFile;
    if (!parsed.tasks || !Array.isArray(parsed.tasks)) return [];
    return parsed.tasks.filter((task) => task.id && task.command && task.label);
  } catch {
    return [];
  }
}

export async function listTopFiles(workspaceRoot: string, max = 200): Promise<string[]> {
  const entries = await readdir(workspaceRoot, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (files.length >= max) break;
    if (entry.isFile()) files.push(entry.name);
  }
  return files;
}

export async function listRecentFiles(workspaceRoot: string, max = 6): Promise<RecentFile[]> {
  const entries = await readdir(workspaceRoot, { withFileTypes: true });
  const candidates: RecentFile[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const fullPath = path.join(workspaceRoot, entry.name);
    try {
      const info = await stat(fullPath);
      candidates.push({ path: fullPath, modifiedUnix: info.mtimeMs });
    } catch {
      // ignore
    }
  }
  return candidates.sort((a, b) => b.modifiedUnix - a.modifiedUnix).slice(0, max);
}
