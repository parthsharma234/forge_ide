export type WorkspaceState = {
  root: string | null;
  recent: string[];
};

export type TaskDefinition = {
  id: string;
  label: string;
  command: string;
  args?: string[];
  group?: 'build' | 'test' | 'deploy' | string;
};

export type TaskFile = {
  tasks: TaskDefinition[];
};

export type TaskStatus = {
  id: string;
  label: string;
  state: 'idle' | 'running' | 'success' | 'failed';
  startedAt?: number;
  finishedAt?: number;
  exitCode?: number | null;
};

export type RepoStatus = {
  branch: string | null;
  lastCommitUnix?: number | null;
};

export type RecentFile = {
  path: string;
  modifiedUnix: number;
};

export type SystemSnapshot = {
  workspace: WorkspaceState;
  repo: RepoStatus | null;
  tasks: TaskStatus[];
  recentFiles: RecentFile[];
};

export type TaskOutputChunk = {
  taskId: string;
  text: string;
  isError?: boolean;
};

export type TerminalSession = {
  id: string;
  name: string;
};

export type TerminalChunk = {
  id: string;
  text: string;
};

export type GitStatusEntry = {
  path: string;
  status: string;
};

export type GitCommit = {
  hash: string;
  subject: string;
  author: string;
  date: string;
};

export type SearchResult = {
  file: string;
  line: number;
  column: number;
  preview: string;
};

export type LspMessage = {
  languageId: string;
  message: any;
};

export type DebugMessage = {
  message: any;
};

export type ExtensionManifest = {
  name: string;
  displayName?: string;
  version: string;
  description?: string;
  main: string;
  permissions?: string[];
  contributes?: {
    commands?: { id: string; title: string }[];
    themes?: { id: string; label: string; variables: Record<string, string> }[];
  };
};

export type ExtensionInfo = {
  id: string;
  name: string;
  displayName?: string;
  version: string;
  description?: string;
  location: string;
  permissions: string[];
};

export type ExtensionCommand = {
  id: string;
  title: string;
  extensionId: string;
};

export const ipcChannels = {
  workspaceGet: 'forge:workspace:get',
  workspaceSet: 'forge:workspace:set',
  workspaceOpen: 'forge:workspace:open',
  systemSnapshot: 'forge:system:snapshot',
  tasksList: 'forge:tasks:list',
  tasksRun: 'forge:tasks:run',
  tasksEvent: 'forge:tasks:event',
  tasksOutput: 'forge:tasks:output',
  filesList: 'forge:files:list',
  fileOpen: 'forge:file:open',
  fileSave: 'forge:file:save',
  terminalCreate: 'forge:terminal:create',
  terminalWrite: 'forge:terminal:write',
  terminalResize: 'forge:terminal:resize',
  terminalList: 'forge:terminal:list',
  terminalData: 'forge:terminal:data',
  gitStatus: 'forge:git:status',
  gitDiff: 'forge:git:diff',
  gitCommit: 'forge:git:commit',
  gitStage: 'forge:git:stage',
  gitUnstage: 'forge:git:unstage',
  gitLog: 'forge:git:log',
  gitShow: 'forge:git:show',
  searchRun: 'forge:search:run',
  filesUpdated: 'forge:files:updated',
  lspStart: 'forge:lsp:start',
  lspSend: 'forge:lsp:send',
  lspMessage: 'forge:lsp:message',
  debugSend: 'forge:debug:send',
  debugMessage: 'forge:debug:message',
  extensionsList: 'forge:extensions:list',
  extensionsReload: 'forge:extensions:reload',
  extensionsInstall: 'forge:extensions:install',
  extensionsCommands: 'forge:extensions:commands',
  extensionsCommandRun: 'forge:extensions:commandRun',
} as const;
