import { contextBridge, ipcRenderer } from 'electron';
import {
  ipcChannels,
  type SystemSnapshot,
  type TaskDefinition,
  type TaskStatus,
  type WorkspaceState,
  type TaskOutputChunk,
  type TerminalSession,
  type TerminalChunk,
  type GitStatusEntry,
  type SearchResult,
  type GitCommit,
  type LspMessage,
  type DebugMessage,
  type ExtensionInfo,
  type ExtensionCommand,
} from '@forge/protocol';

const api = {
  getSystemSnapshot: (): Promise<SystemSnapshot> => ipcRenderer.invoke(ipcChannels.systemSnapshot),
  onSystemSnapshot: (handler: (snapshot: SystemSnapshot) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: SystemSnapshot) => handler(snapshot);
    ipcRenderer.on(ipcChannels.systemSnapshot, listener);
    return () => ipcRenderer.removeListener(ipcChannels.systemSnapshot, listener);
  },
  getWorkspace: (): Promise<WorkspaceState> => ipcRenderer.invoke(ipcChannels.workspaceGet),
  openWorkspace: (): Promise<WorkspaceState> => ipcRenderer.invoke(ipcChannels.workspaceOpen),
  setWorkspace: (root: string): Promise<WorkspaceState> => ipcRenderer.invoke(ipcChannels.workspaceSet, root),
  listFiles: (): Promise<string[]> => ipcRenderer.invoke(ipcChannels.filesList),
  openFile: (filePath: string): Promise<string> => ipcRenderer.invoke(ipcChannels.fileOpen, filePath),
  saveFile: (filePath: string, content: string): Promise<boolean> =>
    ipcRenderer.invoke(ipcChannels.fileSave, filePath, content),
  listTasks: (): Promise<TaskDefinition[]> => ipcRenderer.invoke(ipcChannels.tasksList),
  runTask: (taskId: string): Promise<TaskStatus | null> => ipcRenderer.invoke(ipcChannels.tasksRun, taskId),
  onTaskEvent: (handler: (status: TaskStatus) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: TaskStatus) => handler(status);
    ipcRenderer.on(ipcChannels.tasksEvent, listener);
    return () => ipcRenderer.removeListener(ipcChannels.tasksEvent, listener);
  },
  onTaskOutput: (handler: (chunk: TaskOutputChunk) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, chunk: TaskOutputChunk) => handler(chunk);
    ipcRenderer.on(ipcChannels.tasksOutput, listener);
    return () => ipcRenderer.removeListener(ipcChannels.tasksOutput, listener);
  },
  createTerminal: (name?: string): Promise<TerminalSession> => ipcRenderer.invoke(ipcChannels.terminalCreate, name),
  listTerminals: (): Promise<TerminalSession[]> => ipcRenderer.invoke(ipcChannels.terminalList),
  writeTerminal: (id: string, data: string): Promise<boolean> => ipcRenderer.invoke(ipcChannels.terminalWrite, id, data),
  resizeTerminal: (id: string, cols: number, rows: number): Promise<boolean> =>
    ipcRenderer.invoke(ipcChannels.terminalResize, id, cols, rows),
  onTerminalData: (handler: (chunk: TerminalChunk) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, chunk: TerminalChunk) => handler(chunk);
    ipcRenderer.on(ipcChannels.terminalData, listener);
    return () => ipcRenderer.removeListener(ipcChannels.terminalData, listener);
  },
  gitStatus: (): Promise<GitStatusEntry[]> => ipcRenderer.invoke(ipcChannels.gitStatus),
  gitDiff: (filePath: string, staged?: boolean): Promise<string> =>
    ipcRenderer.invoke(ipcChannels.gitDiff, filePath, staged),
  gitCommit: (message: string): Promise<boolean> => ipcRenderer.invoke(ipcChannels.gitCommit, message),
  gitStage: (filePath: string): Promise<boolean> => ipcRenderer.invoke(ipcChannels.gitStage, filePath),
  gitUnstage: (filePath: string): Promise<boolean> => ipcRenderer.invoke(ipcChannels.gitUnstage, filePath),
  gitLog: (): Promise<GitCommit[]> => ipcRenderer.invoke(ipcChannels.gitLog),
  gitShow: (hash: string): Promise<string> => ipcRenderer.invoke(ipcChannels.gitShow, hash),
  search: (query: string): Promise<SearchResult[]> => ipcRenderer.invoke(ipcChannels.searchRun, query),
  lspStart: (languageId: string): Promise<boolean> => ipcRenderer.invoke(ipcChannels.lspStart, languageId),
  lspSend: (languageId: string, message: any): Promise<boolean> =>
    ipcRenderer.invoke(ipcChannels.lspSend, { languageId, message }),
  onLspMessage: (handler: (payload: LspMessage) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: LspMessage) => handler(payload);
    ipcRenderer.on(ipcChannels.lspMessage, listener);
    return () => ipcRenderer.removeListener(ipcChannels.lspMessage, listener);
  },
  debugSend: (message: any): Promise<boolean> => ipcRenderer.invoke(ipcChannels.debugSend, { message }),
  onDebugMessage: (handler: (payload: DebugMessage) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: DebugMessage) => handler(payload);
    ipcRenderer.on(ipcChannels.debugMessage, listener);
    return () => ipcRenderer.removeListener(ipcChannels.debugMessage, listener);
  },
  listExtensions: (): Promise<ExtensionInfo[]> => ipcRenderer.invoke(ipcChannels.extensionsList),
  reloadExtensions: (): Promise<boolean> => ipcRenderer.invoke(ipcChannels.extensionsReload),
  installExtension: (): Promise<ExtensionInfo[] | null> => ipcRenderer.invoke(ipcChannels.extensionsInstall),
  listExtensionCommands: (): Promise<ExtensionCommand[]> => ipcRenderer.invoke(ipcChannels.extensionsCommands),
  runExtensionCommand: (id: string): Promise<any> => ipcRenderer.invoke(ipcChannels.extensionsCommandRun, id),
  onFilesUpdated: (handler: () => void): (() => void) => {
    const listener = () => handler();
    ipcRenderer.on(ipcChannels.filesUpdated, listener);
    return () => ipcRenderer.removeListener(ipcChannels.filesUpdated, listener);
  },
};

contextBridge.exposeInMainWorld('forge', api);

export type ForgeAPI = typeof api;
