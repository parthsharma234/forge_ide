import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, crashReporter } from 'electron';
import { autoUpdater } from 'electron-updater';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, mkdir, cp, stat, readdir } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import { createRequire } from 'node:module';
import pty from 'node-pty';
import * as chokidar from 'chokidar';
import {
  ipcChannels,
  type WorkspaceState,
  type TaskStatus,
  type TaskDefinition,
  type TaskOutputChunk,
  type SystemSnapshot,
  type RepoStatus,
  type TerminalSession,
  type TerminalChunk,
  type GitStatusEntry,
  type SearchResult,
  type GitCommit,
  type LspMessage,
  type DebugMessage,
  type ExtensionInfo,
  type ExtensionManifest,
  type ExtensionCommand,
} from '@forge/protocol';
import { loadWorkspaceState, saveWorkspaceState, loadTasksFile, listRecentFiles } from '@forge/core';

const execFileAsync = promisify(execFile);
const requireCjs = createRequire(import.meta.url);
const WebSocket = requireCjs('ws') as typeof import('ws');

let mainWindow: BrowserWindow | null = null;
let workspaceState: WorkspaceState = { root: null, recent: [] };
let taskDefinitions: TaskDefinition[] = [];
let taskStatuses: TaskStatus[] = [];
const taskOutputs = new Map<string, string>();

type PtyEntry = {
  session: TerminalSession;
  pty: pty.IPty;
};
const terminals = new Map<string, PtyEntry>();
let watcher: chokidar.FSWatcher | null = null;
let refreshTimer: NodeJS.Timeout | null = null;
const lspServers = new Map<string, LspServer>();
let debugSession: DebugSession | null = null;
const extensions = new Map<string, ExtensionRuntime>();
const extensionCommands = new Map<string, ExtensionCommand & { handler: () => Promise<any> | any }>();
const extensionTaskProviders = new Map<string, () => Promise<TaskDefinition[]> | TaskDefinition[]>();

type ExtensionRuntime = {
  info: ExtensionInfo;
  manifest: ExtensionManifest;
  location: string;
  permissions: Set<string>;
};

type LspServerConfig = {
  serverId: string;
  packageName: string;
  bin: string;
  args: string[];
};

type DapRequest = {
  seq: number;
  type: 'request';
  command: string;
  arguments?: any;
};

type DapResponse = {
  seq: number;
  type: 'response';
  request_seq: number;
  command: string;
  success: boolean;
  message?: string;
  body?: any;
};

type DapEvent = {
  seq: number;
  type: 'event';
  event: string;
  body?: any;
};

type CdpMessage = {
  id?: number;
  method?: string;
  params?: any;
  result?: any;
};

const EXTENSION_MANIFEST = 'forge.extension.json';
const EXTENSIONS_DIR_NAME = 'extensions';

class LspServer {
  serverId: string;
  child: ReturnType<typeof spawn>;
  buffer: Buffer;
  onMessage: (message: any) => void;

  constructor(command: string, args: string[], cwd: string, serverId: string, onMessage: (message: any) => void) {
    this.serverId = serverId;
    this.onMessage = onMessage;
    this.buffer = Buffer.alloc(0);
    this.child = spawn(command, args, {
      cwd,
      stdio: 'pipe',
      env: process.env,
    });
    this.child.stdout?.on('data', (data) => this.handleData(data));
    this.child.stderr?.on('data', () => {
      // keep stderr available for debugging without crashing
    });
  }

  send(message: any): void {
    if (!this.child.stdin) return;
    const json = JSON.stringify(message);
    const payload = `Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n${json}`;
    this.child.stdin.write(payload, 'utf8');
  }

  dispose(): void {
    this.child.kill();
  }

  private handleData(data: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, data]);
    while (true) {
      const headerEnd = this.buffer.indexOf('\r\n\r\n');
      if (headerEnd === -1) return;
      const headerText = this.buffer.slice(0, headerEnd).toString('utf8');
      const match = headerText.match(/Content-Length:\s*(\d+)/i);
      if (!match) {
        this.buffer = this.buffer.slice(headerEnd + 4);
        continue;
      }
      const length = Number.parseInt(match[1], 10);
      const messageEnd = headerEnd + 4 + length;
      if (this.buffer.length < messageEnd) return;
      const payload = this.buffer.slice(headerEnd + 4, messageEnd).toString('utf8');
      this.buffer = this.buffer.slice(messageEnd);
      try {
        const message = JSON.parse(payload);
        this.onMessage(message);
      } catch {
        // ignore malformed messages
      }
    }
  }
}

function resolveBin(packageName: string, binName?: string): string {
  const packageJsonPath = requireCjs.resolve(`${packageName}/package.json`);
  const raw = readFileSync(packageJsonPath, 'utf8');
  const pkg = JSON.parse(raw) as { bin?: string | Record<string, string> };
  if (!pkg.bin) throw new Error(`Package ${packageName} has no bin entry.`);
  let relative = '';
  if (typeof pkg.bin === 'string') {
    relative = pkg.bin;
  } else if (binName && pkg.bin[binName]) {
    relative = pkg.bin[binName];
  } else {
    const firstKey = Object.keys(pkg.bin)[0];
    relative = pkg.bin[firstKey];
  }
  return path.resolve(path.dirname(packageJsonPath), relative);
}

function getLspConfig(serverId: string): LspServerConfig | null {
  switch (serverId) {
    case 'tsserver':
      return {
        serverId,
        packageName: 'typescript-language-server',
        bin: 'typescript-language-server',
        args: ['--stdio'],
      };
    case 'json':
      return {
        serverId,
        packageName: 'vscode-langservers-extracted',
        bin: 'vscode-json-language-server',
        args: ['--stdio'],
      };
    case 'markdown':
      return {
        serverId,
        packageName: 'vscode-langservers-extracted',
        bin: 'vscode-markdown-language-server',
        args: ['--stdio'],
      };
    case 'yaml':
      return {
        serverId,
        packageName: 'yaml-language-server',
        bin: 'yaml-language-server',
        args: ['--stdio'],
      };
    default:
      return null;
  }
}

function ensureLspServer(serverId: string): LspServer | null {
  const existing = lspServers.get(serverId);
  if (existing) return existing;
  const config = getLspConfig(serverId);
  if (!config) return null;
  let binPath: string;
  try {
    binPath = resolveBin(config.packageName, config.bin);
  } catch {
    return null;
  }
  const cwd = workspaceState.root ?? process.cwd();
  const server = new LspServer(process.execPath, [binPath, ...config.args], cwd, serverId, (message) => {
    if (!mainWindow) return;
    const payload: LspMessage = { languageId: serverId, message };
    mainWindow.webContents.send(ipcChannels.lspMessage, payload);
  });
  lspServers.set(serverId, server);
  return server;
}

async function loadExtensionFromPath(location: string): Promise<ExtensionRuntime | null> {
  const manifestPath = path.join(location, EXTENSION_MANIFEST);
  if (!existsSync(manifestPath)) return null;
  const raw = await readFile(manifestPath, 'utf-8');
  const manifest = JSON.parse(raw) as ExtensionManifest;
  const id = manifest.name;
  if (!id || !manifest.main) return null;
  const info: ExtensionInfo = {
    id,
    name: manifest.name,
    displayName: manifest.displayName,
    version: manifest.version,
    description: manifest.description,
    location,
    permissions: manifest.permissions ?? [],
  };
  const runtime: ExtensionRuntime = {
    info,
    manifest,
    location,
    permissions: new Set(manifest.permissions ?? []),
  };

  const guard = (permission: string) => {
    if (!runtime.permissions.has(permission)) {
      throw new Error(`Extension ${id} requires permission: ${permission}`);
    }
  };

  const api = {
    registerCommand: (commandId: string, handler: () => any, title?: string) => {
      guard('commands');
      const displayTitle = title ?? manifest.contributes?.commands?.find((cmd) => cmd.id === commandId)?.title ?? commandId;
      extensionCommands.set(commandId, { id: commandId, title: displayTitle, extensionId: id, handler });
    },
    registerTaskProvider: (providerId: string, provider: () => TaskDefinition[] | Promise<TaskDefinition[]>) => {
      guard('tasks');
      extensionTaskProviders.set(`${id}:${providerId}`, provider);
    },
    registerTheme: (_themeId: string, _variables: Record<string, string>) => {
      guard('themes');
    },
    getWorkspaceRoot: () => {
      guard('filesystem');
      return workspaceState.root;
    },
    log: (...args: any[]) => {
      console.log(`[ext:${id}]`, ...args);
    },
  };

  try {
    const mainPath = path.resolve(location, manifest.main);
    const code = await readFile(mainPath, 'utf-8');
    const vm = requireCjs('node:vm') as typeof import('node:vm');
    const context = vm.createContext({
      console,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      forge: api,
    });
    vm.runInContext(code, context, { filename: mainPath });
    extensions.set(id, runtime);
    return runtime;
  } catch (error) {
    console.error(`Failed to load extension ${id}`, error);
    return null;
  }
}

async function collectExtensions(): Promise<void> {
  extensions.clear();
  extensionCommands.clear();
  extensionTaskProviders.clear();
  const roots: string[] = [];
  const userExtRoot = path.join(app.getPath('userData'), EXTENSIONS_DIR_NAME);
  roots.push(userExtRoot);
  if (workspaceState.root) {
    roots.push(path.join(workspaceState.root, '.forge', EXTENSIONS_DIR_NAME));
  }
  for (const root of roots) {
    try {
      await mkdir(root, { recursive: true });
      const entries = await readdir(root, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const fullPath = path.join(root, entry.name);
        await loadExtensionFromPath(fullPath);
      }
    } catch {
      // ignore
    }
  }
}

async function installExtensionFromDialog(): Promise<ExtensionInfo[] | null> {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'openFile'],
    filters: [{ name: 'Forge Extensions', extensions: ['zip'] }],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const targetPath = result.filePaths[0];
  const userExtRoot = path.join(app.getPath('userData'), EXTENSIONS_DIR_NAME);
  await mkdir(userExtRoot, { recursive: true });
  const info = await stat(targetPath);
  if (info.isDirectory()) {
    const manifestPath = path.join(targetPath, EXTENSION_MANIFEST);
    if (!existsSync(manifestPath)) return null;
    const raw = await readFile(manifestPath, 'utf-8');
    const manifest = JSON.parse(raw) as ExtensionManifest;
    const dest = path.join(userExtRoot, manifest.name);
    await cp(targetPath, dest, { recursive: true });
  } else {
    const AdmZip = requireCjs('adm-zip') as typeof import('adm-zip');
    const zip = new AdmZip(targetPath);
    const entries = zip.getEntries();
    const manifestEntry = entries.find((entry) => entry.entryName.endsWith(EXTENSION_MANIFEST));
    if (!manifestEntry) return null;
    const manifestRaw = manifestEntry.getData().toString('utf-8');
    const manifest = JSON.parse(manifestRaw) as ExtensionManifest;
    const dest = path.join(userExtRoot, manifest.name);
    await mkdir(dest, { recursive: true });
    zip.extractAllTo(dest, true);
  }
  await collectExtensions();
  return Array.from(extensions.values()).map((ext) => ext.info);
}

class DebugSession {
  private seq = 1;
  private pending = new Map<number, (value: any) => void>();
  private cdpSeq = 1;
  private cdpPending = new Map<number, (value: any) => void>();
  private ws: WebSocket | null = null;
  private process: ReturnType<typeof spawn> | null = null;
  private callFrames: any[] = [];
  private frameMap = new Map<number, any>();
  private variableHandles = new Map<number, { objectId?: string; value?: string }>();
  private objectHandleMap = new Map<string, number>();
  private nextVarRef = 1;
  private breakpoints = new Map<string, number[]>();
  private initialized = false;
  private config: any = null;

  private emit(message: DapResponse | DapEvent): void {
    if (!mainWindow) return;
    const payload: DebugMessage = { message };
    mainWindow.webContents.send(ipcChannels.debugMessage, payload);
  }

  private sendResponse(request: DapRequest, body?: any): void {
    const response: DapResponse = {
      seq: this.seq++,
      type: 'response',
      request_seq: request.seq,
      command: request.command,
      success: true,
      body,
    };
    this.emit(response);
  }

  private sendError(request: DapRequest, message: string): void {
    const response: DapResponse = {
      seq: this.seq++,
      type: 'response',
      request_seq: request.seq,
      command: request.command,
      success: false,
      message,
    };
    this.emit(response);
  }

  private sendEvent(event: string, body?: any): void {
    const payload: DapEvent = { seq: this.seq++, type: 'event', event, body };
    this.emit(payload);
  }

  async handleRequest(request: DapRequest): Promise<void> {
    switch (request.command) {
      case 'initialize':
        this.initialized = true;
        this.sendResponse(request, {
          supportsConfigurationDoneRequest: true,
          supportsSetVariable: false,
          supportsRestartRequest: false,
          supportsTerminateRequest: true,
          supportsConditionalBreakpoints: false,
        });
        this.sendEvent('initialized');
        break;
      case 'launch':
        await this.launch(request);
        break;
      case 'setBreakpoints':
        await this.setBreakpoints(request);
        break;
      case 'configurationDone':
        await this.cdpCommand('Debugger.resume', {});
        this.sendResponse(request);
        break;
      case 'threads':
        this.sendResponse(request, { threads: [{ id: 1, name: 'Main' }] });
        break;
      case 'stackTrace':
        this.sendResponse(request, { stackFrames: this.buildStackFrames(), totalFrames: this.callFrames.length });
        break;
      case 'scopes':
        this.sendResponse(request, { scopes: this.buildScopes(request.arguments?.frameId ?? 0) });
        break;
      case 'variables':
        this.sendResponse(request, { variables: await this.buildVariables(request.arguments?.variablesReference) });
        break;
      case 'continue':
        await this.cdpCommand('Debugger.resume', {});
        this.sendResponse(request, { allThreadsContinued: true });
        break;
      case 'next':
        await this.cdpCommand('Debugger.stepOver', {});
        this.sendResponse(request);
        break;
      case 'stepIn':
        await this.cdpCommand('Debugger.stepInto', {});
        this.sendResponse(request);
        break;
      case 'stepOut':
        await this.cdpCommand('Debugger.stepOut', {});
        this.sendResponse(request);
        break;
      case 'pause':
        await this.cdpCommand('Debugger.pause', {});
        this.sendResponse(request);
        break;
      case 'disconnect':
        await this.stop();
        this.sendResponse(request);
        break;
      default:
        this.sendResponse(request);
        break;
    }
  }

  async launch(request: DapRequest): Promise<void> {
    if (!workspaceState.root) {
      this.sendError(request, 'No workspace root');
      return;
    }
    const config = request.arguments ?? {};
    const program = config.program ? this.resolvePath(config.program) : null;
    if (!program) {
      this.sendError(request, 'Missing program path');
      return;
    }
    const cwd = config.cwd ? this.resolvePath(config.cwd) : workspaceState.root;
    const args = Array.isArray(config.args) ? config.args : [];
    const runtimeArgs = Array.isArray(config.runtimeArgs) ? config.runtimeArgs : [];
    const env = { ...process.env, ...(config.env ?? {}) };

    this.config = config;
    this.process?.kill();
    this.process = spawn(process.execPath, [...runtimeArgs, '--inspect-brk=0', program, ...args], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    this.process.on('exit', () => {
      this.sendEvent('terminated');
      this.cleanup();
    });

    this.process.stderr?.on('data', (data) => {
      const text = data.toString();
      const match = text.match(/ws:\/\/[^\s]+/);
      if (match && !this.ws) {
        void this.connect(match[0]);
      }
    });

    this.sendResponse(request);
  }

  async setBreakpoints(request: DapRequest): Promise<void> {
    const sourcePath = request.arguments?.source?.path;
    if (!sourcePath) {
      this.sendResponse(request, { breakpoints: [] });
      return;
    }
    const lines = (request.arguments?.breakpoints ?? []).map((bp: any) => bp.line);
    this.breakpoints.set(sourcePath, lines);
    const breakpoints = await this.applyBreakpoints(sourcePath, lines);
    this.sendResponse(request, { breakpoints });
  }

  private resolvePath(target: string): string {
    if (path.isAbsolute(target)) return target;
    return path.join(workspaceState.root ?? process.cwd(), target);
  }

  private toFileUrl(filePath: string): string {
    const normalized = filePath.replace(/\\/g, '/');
    if (normalized.startsWith('/')) return `file://${normalized}`;
    return `file:///${normalized}`;
  }

  private async connect(wsUrl: string): Promise<void> {
    this.ws = new WebSocket(wsUrl);
    this.ws.on('message', (raw) => {
      try {
        const message = JSON.parse(raw.toString()) as CdpMessage;
        if (message.id && this.cdpPending.has(message.id)) {
          const handler = this.cdpPending.get(message.id);
          this.cdpPending.delete(message.id);
          if (handler) handler(message.result);
          return;
        }
        if (message.method === 'Debugger.paused') {
          this.callFrames = message.params?.callFrames ?? [];
          this.sendEvent('stopped', { reason: message.params?.reason ?? 'breakpoint', threadId: 1 });
          return;
        }
        if (message.method === 'Debugger.resumed') {
          this.callFrames = [];
        }
      } catch {
        // ignore
      }
    });
    this.ws.on('open', async () => {
      await this.cdpCommand('Debugger.enable', {});
      await this.cdpCommand('Runtime.enable', {});
      await this.applyAllBreakpoints();
    });
  }

  private cdpCommand(method: string, params: any): Promise<any> {
    if (!this.ws) return Promise.resolve(null);
    const id = this.cdpSeq++;
    const payload = { id, method, params };
    this.ws.send(JSON.stringify(payload));
    return new Promise((resolve) => {
      this.cdpPending.set(id, resolve);
    });
  }

  private async applyAllBreakpoints(): Promise<void> {
    for (const [filePath, lines] of this.breakpoints.entries()) {
      await this.applyBreakpoints(filePath, lines);
    }
  }

  private async applyBreakpoints(filePath: string, lines: number[]): Promise<any[]> {
    if (!this.ws) return lines.map((line) => ({ verified: false, line }));
    const url = this.toFileUrl(filePath);
    const result = [];
    for (const line of lines) {
      const response = await this.cdpCommand('Debugger.setBreakpointByUrl', {
        url,
        lineNumber: Math.max(0, line - 1),
      });
      if (response?.locations?.[0]) {
        const location = response.locations[0];
        result.push({ verified: true, line: location.lineNumber + 1 });
      } else {
        result.push({ verified: true, line });
      }
    }
    return result;
  }

  private buildStackFrames(): any[] {
    this.frameMap.clear();
    return this.callFrames.map((frame, index) => {
      const id = index + 1;
      this.frameMap.set(id, frame);
      const location = frame.location ?? {};
      const url = frame.url ?? '';
      return {
        id,
        name: frame.functionName || '(anonymous)',
        source: url.startsWith('file://') ? { path: url.replace('file://', '') } : { path: url },
        line: (location.lineNumber ?? 0) + 1,
        column: (location.columnNumber ?? 0) + 1,
      };
    });
  }

  private buildScopes(frameId: number): any[] {
    const frame = this.frameMap.get(frameId);
    if (!frame) return [];
    return (frame.scopeChain ?? []).map((scope: any) => ({
      name: scope.name,
      variablesReference: this.getHandle(scope.object?.objectId),
      expensive: scope.type === 'global',
    }));
  }

  private async buildVariables(reference: number): Promise<any[]> {
    if (!reference) return [];
    const entry = this.variableHandles.get(reference);
    if (!entry?.objectId) return [];
    const response = await this.cdpCommand('Runtime.getProperties', {
      objectId: entry.objectId,
      ownProperties: true,
    });
    const props = response?.result ?? [];
    return props.map((prop: any) => {
      const value = prop.value ?? {};
      const variablesReference = value.objectId ? this.getHandle(value.objectId) : 0;
      const displayValue =
        value.type === 'object' && value.subtype === 'null'
          ? 'null'
          : value.type === 'object'
            ? value.description ?? 'Object'
            : value.value?.toString() ?? value.description ?? '';
      return {
        name: prop.name,
        value: displayValue,
        variablesReference,
      };
    });
  }

  private getHandle(objectId?: string): number {
    if (!objectId) return 0;
    const existing = this.objectHandleMap.get(objectId);
    if (existing) return existing;
    const handle = this.nextVarRef++;
    this.objectHandleMap.set(objectId, handle);
    this.variableHandles.set(handle, { objectId });
    return handle;
  }

  async stop(): Promise<void> {
    this.process?.kill();
    this.ws?.close();
    this.cleanup();
  }

  private cleanup(): void {
    this.ws = null;
    this.process = null;
    this.callFrames = [];
    this.frameMap.clear();
    this.variableHandles.clear();
    this.objectHandleMap.clear();
    this.nextVarRef = 1;
  }
}

const isDev = !app.isPackaged;

function getAppIconPath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'forge-transparent.png');
  }
  return path.resolve(app.getAppPath(), '../../resources/forge-transparent.svg');
}

async function getRepoStatus(workspaceRoot: string | null): Promise<RepoStatus | null> {
  if (!workspaceRoot) return null;
  try {
    const branchResult = await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: workspaceRoot });
    const lastCommitResult = await execFileAsync('git', ['log', '-1', '--format=%ct'], { cwd: workspaceRoot });
    const branch = branchResult.stdout.trim();
    const lastCommitUnix = Number.parseInt(lastCommitResult.stdout.trim(), 10);
    return { branch: branch || null, lastCommitUnix: Number.isNaN(lastCommitUnix) ? null : lastCommitUnix * 1000 };
  } catch {
    return null;
  }
}

async function buildSystemSnapshot(): Promise<SystemSnapshot> {
  const repo = await getRepoStatus(workspaceState.root);
  const recentFiles = workspaceState.root ? await listRecentFiles(workspaceState.root) : [];
  return {
    workspace: workspaceState,
    repo,
    tasks: taskStatuses,
    recentFiles,
  };
}

async function refreshTasks(): Promise<void> {
  if (!workspaceState.root) {
    taskDefinitions = [];
    taskStatuses = [];
    return;
  }
  taskDefinitions = await loadTasksFile(workspaceState.root);
  const extensionTasks: TaskDefinition[] = [];
  for (const provider of extensionTaskProviders.values()) {
    try {
      const tasks = await provider();
      if (Array.isArray(tasks)) extensionTasks.push(...tasks);
    } catch {
      // ignore provider errors
    }
  }
  taskDefinitions = [...taskDefinitions, ...extensionTasks];
  taskStatuses = taskDefinitions.map((task) => ({
    id: task.id,
    label: task.label,
    state: 'idle',
  }));
  taskOutputs.clear();
}

function emitTaskEvent(status: TaskStatus): void {
  if (!mainWindow) return;
  mainWindow.webContents.send(ipcChannels.tasksEvent, status);
}

function emitTaskOutput(chunk: TaskOutputChunk): void {
  if (!mainWindow) return;
  mainWindow.webContents.send(ipcChannels.tasksOutput, chunk);
}

function emitTerminalData(chunk: TerminalChunk): void {
  if (!mainWindow) return;
  mainWindow.webContents.send(ipcChannels.terminalData, chunk);
}

function emitFilesUpdated(): void {
  if (!mainWindow) return;
  mainWindow.webContents.send(ipcChannels.filesUpdated);
}

function scheduleWorkspaceRefresh(): void {
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    emitSystemSnapshot();
    emitFilesUpdated();
  }, 250);
}

function stopWatcher(): void {
  if (!watcher) return;
  watcher.close();
  watcher = null;
}

function startWatcher(root: string): void {
  stopWatcher();
  watcher = chokidar.watch(root, {
    ignored: ['**/node_modules/**', '**/.git/**', '**/dist/**', '**/build/**'],
    ignoreInitial: true,
  });
  watcher.on('add', scheduleWorkspaceRefresh);
  watcher.on('change', scheduleWorkspaceRefresh);
  watcher.on('unlink', scheduleWorkspaceRefresh);
  watcher.on('addDir', scheduleWorkspaceRefresh);
  watcher.on('unlinkDir', scheduleWorkspaceRefresh);
}

async function setWorkspaceRoot(root: string): Promise<void> {
  workspaceState = {
    root,
    recent: [root, ...workspaceState.recent.filter((entry) => entry !== root)].slice(0, 8),
  };
  await saveWorkspaceState(app.getPath('userData'), workspaceState);
  await collectExtensions();
  await refreshTasks();
  startWatcher(root);
  await emitSystemSnapshot();
}

async function emitSystemSnapshot(): Promise<void> {
  if (!mainWindow) return;
  const snapshot = await buildSystemSnapshot();
  mainWindow.webContents.send(ipcChannels.systemSnapshot, snapshot);
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#0b0d10',
    titleBarStyle: 'hiddenInset',
    icon: getAppIconPath(),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL || process.env.ELECTRON_RENDERER_URL;
  if (isDev && devServerUrl) {
    mainWindow.loadURL(devServerUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
}

function setupAppMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'Forge',
      submenu: [
        {
          label: 'About Forge',
          click: () => {
            if (!mainWindow) return;
            dialog.showMessageBox(mainWindow, {
              title: 'Forge Dev IDE',
              message: 'Forge Dev IDE v1 (prototype)',
              detail: 'System-first IDE built for fast-moving teams.',
              icon: getAppIconPath(),
            });
          },
        },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'File',
      submenu: [
        {
          label: 'Open Workspace',
          accelerator: 'CmdOrCtrl+O',
          click: async () => {
            if (!mainWindow) return;
            const result = await dialog.showOpenDialog(mainWindow, {
              properties: ['openDirectory'],
            });
            if (!result.canceled && result.filePaths[0]) {
              await setWorkspaceRoot(result.filePaths[0]);
            }
          },
        },
        { role: 'close' },
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function setupAutoUpdater(): void {
  if (!app.isPackaged) return;
  const feedUrl = process.env.FORGE_UPDATE_URL;
  if (!feedUrl) return;
  autoUpdater.setFeedURL({ provider: 'generic', url: feedUrl });
  autoUpdater.checkForUpdatesAndNotify();
}

function setupCrashReporting(): void {
  const submitURL = process.env.FORGE_CRASH_URL ?? '';
  crashReporter.start({
    companyName: 'Forge',
    productName: 'Forge Dev IDE',
    submitURL,
    uploadToServer: Boolean(submitURL),
  });
}

async function initState(): Promise<void> {
  workspaceState = await loadWorkspaceState(app.getPath('userData'));
  await collectExtensions();
  await refreshTasks();
  if (workspaceState.root) startWatcher(workspaceState.root);
}

function setupIpcHandlers(): void {
  ipcMain.handle(ipcChannels.workspaceGet, async () => workspaceState);
  ipcMain.handle(ipcChannels.workspaceSet, async (_event, root: string) => {
    await setWorkspaceRoot(root);
    return workspaceState;
  });
  ipcMain.handle(ipcChannels.workspaceOpen, async () => {
    if (!mainWindow) return workspaceState;
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory'],
    });
    if (!result.canceled && result.filePaths[0]) {
      await setWorkspaceRoot(result.filePaths[0]);
    }
    return workspaceState;
  });
  ipcMain.handle(ipcChannels.systemSnapshot, async () => buildSystemSnapshot());
  ipcMain.handle(ipcChannels.tasksList, async () => taskDefinitions);
  ipcMain.handle(ipcChannels.tasksRun, async (_event, taskId: string) => {
    if (!workspaceState.root) return null;
    const task = taskDefinitions.find((definition) => definition.id === taskId);
    if (!task) return null;

    const statusIndex = taskStatuses.findIndex((entry) => entry.id === task.id);
    const status: TaskStatus = {
      id: task.id,
      label: task.label,
      state: 'running',
      startedAt: Date.now(),
    };
    if (statusIndex >= 0) {
      taskStatuses[statusIndex] = status;
    } else {
      taskStatuses.push(status);
    }
    emitTaskEvent(status);
    emitSystemSnapshot();

    const child = spawn(task.command, task.args ?? [], {
      cwd: workspaceState.root,
      shell: true,
      env: process.env,
    });

    const capture = (data: Buffer, isError = false) => {
      const text = data.toString();
      const existing = taskOutputs.get(task.id) ?? '';
      taskOutputs.set(task.id, existing + text);
      emitTaskOutput({ taskId: task.id, text, isError });
    };

    child.stdout?.on('data', (data) => capture(data, false));
    child.stderr?.on('data', (data) => capture(data, true));

    child.on('close', (code) => {
      const finishedStatus: TaskStatus = {
        ...status,
        state: code === 0 ? 'success' : 'failed',
        finishedAt: Date.now(),
        exitCode: code,
      };
      if (statusIndex >= 0) {
        taskStatuses[statusIndex] = finishedStatus;
      } else {
        taskStatuses.push(finishedStatus);
      }
      emitTaskEvent(finishedStatus);
      emitSystemSnapshot();
    });

    return status;
  });
  ipcMain.handle(ipcChannels.filesList, async () => {
    if (!workspaceState.root) return [];
    try {
      const result = await execFileAsync('rg', ['--files'], { cwd: workspaceState.root });
      return result.stdout.split(/\r?\n/).filter(Boolean);
    } catch {
      return [];
    }
  });
  ipcMain.handle(ipcChannels.fileOpen, async (_event, filePath: string) => {
    try {
      const content = await readFile(filePath, 'utf-8');
      return content;
    } catch {
      return '';
    }
  });
  ipcMain.handle(ipcChannels.fileSave, async (_event, filePath: string, content: string) => {
    await writeFile(filePath, content, 'utf-8');
    return true;
  });

  ipcMain.handle(ipcChannels.terminalCreate, async (_event, name?: string) => {
    const id = `term_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const shell = process.env.SHELL ?? (process.platform === 'win32' ? 'powershell.exe' : 'bash');
    const cwd = workspaceState.root ?? os.homedir();
    const ptyProcess = pty.spawn(shell, [], {
      name: 'xterm-color',
      cols: 120,
      rows: 30,
      cwd,
      env: process.env,
    });

    const session: TerminalSession = { id, name: name ?? `Terminal ${terminals.size + 1}` };
    terminals.set(id, { session, pty: ptyProcess });
    ptyProcess.onData((data) => emitTerminalData({ id, text: data }));
    return session;
  });

  ipcMain.handle(ipcChannels.terminalList, async () => {
    return Array.from(terminals.values()).map((entry) => entry.session);
  });

  ipcMain.handle(ipcChannels.terminalWrite, async (_event, id: string, data: string) => {
    const entry = terminals.get(id);
    if (!entry) return false;
    entry.pty.write(data);
    return true;
  });

  ipcMain.handle(ipcChannels.terminalResize, async (_event, id: string, cols: number, rows: number) => {
    const entry = terminals.get(id);
    if (!entry) return false;
    entry.pty.resize(cols, rows);
    return true;
  });

  ipcMain.handle(ipcChannels.gitStatus, async () => {
    if (!workspaceState.root) return [] as GitStatusEntry[];
    try {
      const result = await execFileAsync('git', ['status', '--porcelain=v1'], { cwd: workspaceState.root });
      return result.stdout
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => {
          const status = line.slice(0, 2).trim();
          const path = line.slice(3).trim();
          return { status, path };
        });
    } catch {
      return [] as GitStatusEntry[];
    }
  });

  ipcMain.handle(ipcChannels.gitDiff, async (_event, filePath: string, staged?: boolean) => {
    if (!workspaceState.root) return '';
    try {
      const args = staged ? ['diff', '--cached', '--', filePath] : ['diff', '--', filePath];
      const result = await execFileAsync('git', args, { cwd: workspaceState.root });
      return result.stdout;
    } catch {
      return '';
    }
  });

  ipcMain.handle(ipcChannels.gitCommit, async (_event, message: string) => {
    if (!workspaceState.root) return false;
    try {
      await execFileAsync('git', ['commit', '-m', message], { cwd: workspaceState.root });
      await emitSystemSnapshot();
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle(ipcChannels.gitLog, async () => {
    if (!workspaceState.root) return [] as GitCommit[];
    try {
      const result = await execFileAsync(
        'git',
        ['log', '-n', '50', '--date=short', '--pretty=format:%H|%an|%ad|%s'],
        { cwd: workspaceState.root }
      );
      return result.stdout
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => {
          const [hash, author, date, subject] = line.split('|');
          return { hash, author, date, subject } as GitCommit;
        });
    } catch {
      return [] as GitCommit[];
    }
  });

  ipcMain.handle(ipcChannels.gitShow, async (_event, hash: string) => {
    if (!workspaceState.root) return '';
    try {
      const result = await execFileAsync('git', ['show', hash, '--stat', '--oneline', '--patch'], { cwd: workspaceState.root });
      return result.stdout;
    } catch {
      return '';
    }
  });

  ipcMain.handle(ipcChannels.gitStage, async (_event, filePath: string) => {
    if (!workspaceState.root) return false;
    try {
      await execFileAsync('git', ['add', '--', filePath], { cwd: workspaceState.root });
      await emitSystemSnapshot();
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle(ipcChannels.gitUnstage, async (_event, filePath: string) => {
    if (!workspaceState.root) return false;
    try {
      await execFileAsync('git', ['restore', '--staged', '--', filePath], { cwd: workspaceState.root });
      await emitSystemSnapshot();
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle(ipcChannels.searchRun, async (_event, query: string) => {
    if (!workspaceState.root) return [] as SearchResult[];
    if (!query.trim()) return [] as SearchResult[];
    try {
      const result = await execFileAsync(
        'rg',
        ['--vimgrep', '--fixed-strings', query],
        { cwd: workspaceState.root }
      );
      return result.stdout
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => {
          const match = line.match(/^(.+?):(\d+):(\d+):(.*)$/);
          if (!match) return null;
          return {
            file: match[1],
            line: Number.parseInt(match[2], 10),
            column: Number.parseInt(match[3], 10),
            preview: match[4],
          } as SearchResult;
        })
        .filter(Boolean)
        .slice(0, 200) as SearchResult[];
    } catch (error) {
      return [] as SearchResult[];
    }
  });

  ipcMain.handle(ipcChannels.lspStart, async (_event, languageId: string) => {
    const server = ensureLspServer(languageId);
    return Boolean(server);
  });

  ipcMain.handle(ipcChannels.lspSend, async (_event, payload: LspMessage) => {
    const server = ensureLspServer(payload.languageId);
    if (!server) return false;
    server.send(payload.message);
    return true;
  });

  ipcMain.handle(ipcChannels.debugSend, async (_event, payload: DebugMessage) => {
    if (!debugSession) debugSession = new DebugSession();
    await debugSession.handleRequest(payload.message as DapRequest);
    return true;
  });

  ipcMain.handle(ipcChannels.extensionsList, async () => {
    return Array.from(extensions.values()).map((ext) => ext.info);
  });

  ipcMain.handle(ipcChannels.extensionsReload, async () => {
    await collectExtensions();
    await refreshTasks();
    return true;
  });

  ipcMain.handle(ipcChannels.extensionsInstall, async () => {
    return installExtensionFromDialog();
  });

  ipcMain.handle(ipcChannels.extensionsCommands, async () => {
    return Array.from(extensionCommands.values()).map((cmd) => ({
      id: cmd.id,
      title: cmd.title,
      extensionId: cmd.extensionId,
    }));
  });

  ipcMain.handle(ipcChannels.extensionsCommandRun, async (_event, commandId: string) => {
    const command = extensionCommands.get(commandId);
    if (!command) return null;
    return command.handler();
  });
}

app.whenReady().then(async () => {
  nativeTheme.themeSource = 'dark';
  setupCrashReporting();
  await initState();
  createMainWindow();
  setupAppMenu();
  setupAutoUpdater();
  setupIpcHandlers();
  await emitSystemSnapshot();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
});

app.on('before-quit', () => {
  stopWatcher();
  lspServers.forEach((server) => server.dispose());
  lspServers.clear();
  void debugSession?.stop();
  debugSession = null;
});
