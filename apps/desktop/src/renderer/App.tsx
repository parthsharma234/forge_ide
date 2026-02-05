import React, { useEffect, useMemo, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import { Terminal as XTerm } from 'xterm';
import { FitAddon } from 'xterm-addon-fit';
import 'xterm/css/xterm.css';
import { LspManager } from './lsp';
import { DapClient } from './dap';
import type {
  SystemSnapshot,
  TaskDefinition,
  TaskStatus,
  TaskOutputChunk,
  GitStatusEntry,
  SearchResult,
  GitCommit,
} from '@forge/protocol';

const forge = window.forge;
const isRendererReady = Boolean(forge);

type OpenTab = {
  path: string;
  name: string;
  content: string;
  dirty: boolean;
};

type CommandEntry = {
  id: string;
  label: string;
  hint?: string;
  shortcut?: string;
  action: () => void;
};

type DebugConfiguration = {
  name: string;
  type: string;
  request: string;
  program?: string;
  cwd?: string;
  args?: string[];
  runtimeArgs?: string[];
  env?: Record<string, string>;
};

// Monaco theme - VS Code Dark+ exact colors
const forgeMonacoTheme = {
  base: 'vs-dark' as const,
  inherit: true,
  rules: [
    { token: '', foreground: 'd4d4d4', background: '1e1e1e' },
    { token: 'comment', foreground: '6a9955', fontStyle: 'italic' },
    { token: 'keyword', foreground: '569cd6' },
    { token: 'keyword.control', foreground: 'c586c0' },
    { token: 'storage', foreground: '569cd6' },
    { token: 'storage.type', foreground: '569cd6' },
    { token: 'string', foreground: 'ce9178' },
    { token: 'string.escape', foreground: 'd7ba7d' },
    { token: 'number', foreground: 'b5cea8' },
    { token: 'constant', foreground: '569cd6' },
    { token: 'variable', foreground: '9cdcfe' },
    { token: 'variable.parameter', foreground: '9cdcfe' },
    { token: 'type', foreground: '4ec9b0' },
    { token: 'type.identifier', foreground: '4ec9b0' },
    { token: 'class', foreground: '4ec9b0' },
    { token: 'interface', foreground: '4ec9b0' },
    { token: 'function', foreground: 'dcdcaa' },
    { token: 'method', foreground: 'dcdcaa' },
    { token: 'property', foreground: '9cdcfe' },
    { token: 'operator', foreground: 'd4d4d4' },
    { token: 'delimiter', foreground: 'd4d4d4' },
    { token: 'tag', foreground: '569cd6' },
    { token: 'attribute.name', foreground: '9cdcfe' },
    { token: 'attribute.value', foreground: 'ce9178' },
  ],
  colors: {
    'editor.background': '#0f0f11',
    'editor.foreground': '#ededed',
    'editor.lineHighlightBackground': '#161618',
    'editor.lineHighlightBorder': '#00000000',
    'editor.selectionBackground': '#2b2b2f',
    'editor.selectionHighlightBackground': '#2b2b2f',
    'editor.inactiveSelectionBackground': '#1f1f23',
    'editorCursor.foreground': '#ff7f3f',
    'editorWhitespace.foreground': '#2b2b2f',
    'editorIndentGuide.background': '#2b2b2f',
    'editorIndentGuide.activeBackground': '#3a3a40',
    'editorLineNumber.foreground': '#52525b',
    'editorLineNumber.activeForeground': '#a1a1aa',
    'editorGutter.background': '#0f0f11',
    'scrollbar.shadow': '#000000',
    'scrollbarSlider.background': '#2b2b2f66',
    'scrollbarSlider.hoverBackground': '#3a3a40b3',
    'scrollbarSlider.activeBackground': '#52525b66',
    'minimap.background': '#0f0f11',
    'editorWidget.background': '#161618',
    'editorWidget.border': '#2b2b2f',
    'editorSuggestWidget.background': '#161618',
    'editorSuggestWidget.border': '#2b2b2f',
    'editorSuggestWidget.selectedBackground': '#1f1f23',
    'editorHoverWidget.background': '#161618',
    'editorHoverWidget.border': '#2b2b2f',
  },
};

const languageFromPath = (filePath: string): string => {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
  if (lower.endsWith('.js') || lower.endsWith('.jsx')) return 'javascript';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.md')) return 'markdown';
  if (lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'yaml';
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return 'css';
  if (lower.endsWith('.html')) return 'html';
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.go')) return 'go';
  if (lower.endsWith('.rs')) return 'rust';
  return 'plaintext';
};

const getFileIconClass = (filePath: string): string => {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.ts')) return 'ts';
  if (lower.endsWith('.tsx')) return 'tsx';
  if (lower.endsWith('.js')) return 'js';
  if (lower.endsWith('.jsx')) return 'jsx';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.css') || lower.endsWith('.scss')) return 'css';
  if (lower.endsWith('.html')) return 'html';
  if (lower.endsWith('.md')) return 'md';
  if (lower.endsWith('.env') || lower.includes('.env.')) return 'env';
  if (lower.includes('config') || lower.includes('rc') || lower.endsWith('.yaml') || lower.endsWith('.yml')) return 'config';
  return 'default';
};

// File icon labels removed - CSS ::before handles icons now
const getFileIconLabel = (_filePath: string): string => '';

const formatAge = (unixMs?: number | null): string => {
  if (!unixMs) return 'Unknown';
  const deltaSec = Math.floor((Date.now() - unixMs) / 1000);
  if (deltaSec < 60) return `${deltaSec}s ago`;
  const deltaMin = Math.floor(deltaSec / 60);
  if (deltaMin < 60) return `${deltaMin}m ago`;
  const deltaHr = Math.floor(deltaMin / 60);
  return `${deltaHr}h ago`;
};

const normalizeStatus = (status: string) => status.padEnd(2, ' ');

const isAbsolutePath = (path: string) => /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('/');

const storageKey = (root: string) => `forge:workspace:${root}:tabs`;
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

const parseDiagnostics = (text: string) => {
  if (!text) return [];
  return text
    .split(/\r?\n/)
    .map((line) => {
      const match = line.match(/^(.+?):(\d+):(\d+):\s?(.*)$/);
      if (!match) return null;
      return {
        file: match[1],
        line: Number.parseInt(match[2], 10),
        column: Number.parseInt(match[3], 10),
        message: match[4],
      };
    })
    .filter(Boolean) as { file: string; line: number; column: number; message: string }[];
};

const formatDuration = (start?: number, end?: number) => {
  if (!start) return '';
  const finish = end ?? Date.now();
  const totalSeconds = Math.max(0, Math.round((finish - start) / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return `${minutes}m ${seconds}s`;
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  return `${hours}h ${remMinutes}m`;
};

const statusTone = (status?: TaskStatus | null) => {
  if (!status) return 'unwired';
  if (status.state === 'running') return 'running';
  if (status.state === 'success') return 'success';
  if (status.state === 'failed') return 'failed';
  return 'idle';
};

const statusLabel = (status?: TaskStatus | null) => {
  if (!status) return 'Unwired';
  if (status.state === 'running') return 'Running';
  if (status.state === 'success') return 'Success';
  if (status.state === 'failed') return 'Failed';
  return 'Idle';
};

const App: React.FC = () => {
  const [snapshot, setSnapshot] = useState<SystemSnapshot | null>(null);
  const [tasks, setTasks] = useState<TaskDefinition[]>([]);
  const [taskStatuses, setTaskStatuses] = useState<TaskStatus[]>([]);
  const [taskOutput, setTaskOutput] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<string[]>([]);
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [secondaryPath, setSecondaryPath] = useState<string | null>(null);
  const [splitMode, setSplitMode] = useState<'single' | 'vertical' | 'horizontal'>('single');
  const [activePane, setActivePane] = useState<'primary' | 'secondary'>('primary');
  const [pendingRevealSecondary, setPendingRevealSecondary] = useState<{ path: string; line: number; column: number } | null>(null);
  const tabsRef = useRef<OpenTab[]>([]);

  const [quickOpenOpen, setQuickOpenOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [query, setQuery] = useState('');

  const [bottomTab, setBottomTab] = useState<'terminal' | 'tasks' | 'git' | 'search' | 'debug'>('terminal');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);

  const [terminals, setTerminals] = useState<{ id: string; name: string }[]>([]);
  const [activeTerminalId, setActiveTerminalId] = useState<string | null>(null);
  const terminalRef = useRef<XTerm | null>(null);
  const terminalContainerRef = useRef<HTMLDivElement | null>(null);
  const refreshTabsTimer = useRef<number | null>(null);

  const [gitStatus, setGitStatus] = useState<GitStatusEntry[]>([]);
  const [selectedGitFile, setSelectedGitFile] = useState<string | null>(null);
  const [gitDiff, setGitDiff] = useState('');
  const [gitDiffMode, setGitDiffMode] = useState<'working' | 'staged'>('working');
  const [gitLog, setGitLog] = useState<GitCommit[]>([]);
  const [selectedCommit, setSelectedCommit] = useState<string | null>(null);
  const [gitCommitDiff, setGitCommitDiff] = useState('');
  const [commitMessage, setCommitMessage] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchMode, setSearchMode] = useState<'text' | 'symbols'>('text');
  const [symbolQuery, setSymbolQuery] = useState('');
  const [symbolResults, setSymbolResults] = useState<any[]>([]);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [debugConfig, setDebugConfig] = useState<DebugConfiguration[]>([]);
  const [activeDebugConfig, setActiveDebugConfig] = useState<string | null>(null);
  const [debugging, setDebugging] = useState(false);
  const [debugCallStack, setDebugCallStack] = useState<any[]>([]);
  const [debugScopes, setDebugScopes] = useState<any[]>([]);
  const [debugVariables, setDebugVariables] = useState<Record<number, any[]>>({});
  const [breakpoints, setBreakpoints] = useState<Record<string, number[]>>({});
  const [extensions, setExtensions] = useState<{ id: string; name: string; version: string }[]>([]);
  const [extensionCommands, setExtensionCommands] = useState<{ id: string; title: string }[]>([]);
  const monacoConfigured = useRef(false);
  const editorRef = useRef<any>(null);
  const monacoRef = useRef<any>(null);
  const editorRefs = useRef<{ primary: any | null; secondary: any | null }>({ primary: null, secondary: null });
  const dapRef = useRef<DapClient | null>(null);
  const breakpointDecorations = useRef<{ primary: string[]; secondary: string[] }>({ primary: [], secondary: [] });
  const [pendingReveal, setPendingReveal] = useState<{ path: string; line: number; column: number } | null>(null);
  const [uiLoadMs, setUiLoadMs] = useState<number | null>(null);
  const [minimapEnabled, setMinimapEnabled] = useState(true);
  const [activeRail, setActiveRail] = useState<'home' | 'explorer' | 'search' | 'git' | 'tasks' | 'debug' | 'terminal'>('home');
  const [projectStack, setProjectStack] = useState<string[]>([]);
  const [todoItems, setTodoItems] = useState<SearchResult[]>([]);
  const [loadingTodos, setLoadingTodos] = useState(false);
  const [omniboxQuery, setOmniboxQuery] = useState('');
  const [bottomPanelOpen, setBottomPanelOpen] = useState(true);
  const [executionFocus, setExecutionFocus] = useState<'build' | 'test' | 'deploy' | null>(null);
  const [selectedStage, setSelectedStage] = useState<'sequence' | 'build' | 'tests' | 'deploy'>('tests');
  const [testExpanded, setTestExpanded] = useState(false);
  const [scrubValue, setScrubValue] = useState(62);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [expandedNode, setExpandedNode] = useState<'sequence' | 'build' | 'tests' | 'deploy' | null>('tests');
  const [focusedNode, setFocusedNode] = useState<'sequence' | 'build' | 'tests' | 'deploy'>('tests');
  const [nodeOrder, setNodeOrder] = useState<Array<'sequence' | 'build' | 'tests' | 'deploy'>>([
    'sequence',
    'build',
    'tests',
    'deploy',
  ]);
  const dragNodeRef = useRef<'sequence' | 'build' | 'tests' | 'deploy' | null>(null);
  const [showWelcome, setShowWelcome] = useState(false);
  const [structureWidth, setStructureWidth] = useState(260);
  const [artifactsWidth, setArtifactsWidth] = useState(260);
  const [draggingPanel, setDraggingPanel] = useState<'structure' | 'artifacts' | null>(null);
  const [showStructure, setShowStructure] = useState(true);
  const [showArtifacts, setShowArtifacts] = useState(true);
  const [uiMode, setUiMode] = useState<'forge' | 'ide'>('forge');
  const [modeTransition, setModeTransition] = useState(false);
  const mainGridRef = useRef<HTMLDivElement | null>(null);
  const structureRef = useRef<HTMLDivElement | null>(null);
  const artifactsRef = useRef<HTMLDivElement | null>(null);
  const lspManagerRef = useRef<LspManager | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const drawerDragRef = useRef<{ dragging: boolean; offsetX: number; offsetY: number }>({
    dragging: false,
    offsetX: 0,
    offsetY: 0,
  });
  const [drawerPos, setDrawerPos] = useState<{ x: number; y: number } | null>(null);
  const [drawerSize, setDrawerSize] = useState<{ width: number; height: number }>({ width: 860, height: 560 });
  const [drawerExpanded, setDrawerExpanded] = useState(false);
  const drawerResizeRef = useRef<{
    resizing: boolean;
    originX: number;
    originY: number;
    startW: number;
    startH: number;
    startLeft: number;
    startTop: number;
  }>({
    resizing: false,
    originX: 0,
    originY: 0,
    startW: 860,
    startH: 560,
    startLeft: 0,
    startTop: 0,
  });

  const activeTab = tabs.find((tab) => tab.path === activePath) ?? null;
  const secondaryTab = tabs.find((tab) => tab.path === secondaryPath) ?? null;
  const activeEditorPath = activePane === 'secondary' ? secondaryPath : activePath;
  const activeEditorTab = tabs.find((tab) => tab.path === activeEditorPath) ?? null;

  useEffect(() => {
    if (!isRendererReady) return;
    if (uiLoadMs === null) {
      setUiLoadMs(Math.round(performance.now()));
    }
    forge.getSystemSnapshot().then((data) => {
      setSnapshot(data);
      setTaskStatuses(data.tasks ?? []);
    });

    forge.listTasks().then(setTasks);

    const unsubscribeSnapshot = forge.onSystemSnapshot((data) => {
      setSnapshot(data);
      setTaskStatuses(data.tasks ?? []);
    });

    const unsubscribeFiles = forge.onFilesUpdated(() => {
      forge.listFiles().then(setFiles);
      forge.gitStatus().then(setGitStatus);
      refreshOpenTabs();
    });

    const unsubscribeTasks = forge.onTaskEvent((status) => {
      setTaskStatuses((current) => {
        const next = [...current];
        const index = next.findIndex((entry) => entry.id === status.id);
        if (index >= 0) next[index] = status;
        else next.push(status);
        return next;
      });
    });

    const unsubscribeOutput = forge.onTaskOutput((chunk: TaskOutputChunk) => {
      setTaskOutput((current) => ({
        ...current,
        [chunk.taskId]: `${current[chunk.taskId] ?? ''}${chunk.text}`,
      }));
    });

    const unsubscribeTerminal = forge.onTerminalData((chunk) => {
      if (chunk.id !== activeTerminalId) return;
      terminalRef.current?.write(chunk.text);
    });

    return () => {
      unsubscribeSnapshot();
      unsubscribeFiles();
      unsubscribeTasks();
      unsubscribeOutput();
      unsubscribeTerminal();
    };
  }, [activeTerminalId]);

  useEffect(() => {
    tabsRef.current = tabs;
  }, [tabs]);

  useEffect(() => {
    if (!isRendererReady) return;
    if (snapshot?.workspace.root) {
      forge.listFiles().then(setFiles);
      forge.gitStatus().then(setGitStatus);
      forge.gitLog().then(setGitLog);
      loadDebugConfig();
      loadProjectStack();
      loadTodos();
    }
  }, [snapshot?.workspace.root]);

  useEffect(() => {
    if (!isRendererReady) return;
    forge.listExtensions().then((list) => {
      setExtensions(list.map((ext) => ({ id: ext.id, name: ext.displayName ?? ext.name, version: ext.version })));
    });
    forge.listExtensionCommands().then((list) => {
      setExtensionCommands(list.map((cmd) => ({ id: cmd.id, title: cmd.title })));
    });
  }, []);

  useEffect(() => {
    if (!isRendererReady) return;
    const dap = ensureDapClient();
    const unsubscribe = dap.onEvent((event) => {
      if (event.event === 'stopped') {
        void refreshStack();
      }
      if (event.event === 'terminated') {
        setDebugging(false);
        setDebugCallStack([]);
        setDebugScopes([]);
        setDebugVariables({});
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!lspManagerRef.current) return;
    lspManagerRef.current.setWorkspaceRoot(snapshot?.workspace.root ?? null);
  }, [snapshot?.workspace.root]);

  useEffect(() => {
    renderBreakpointsFor('primary', activePath);
    renderBreakpointsFor('secondary', secondaryPath);
  }, [activePath, secondaryPath, breakpoints]);

  useEffect(() => {
    if (!isRendererReady) return;
    if (!snapshot?.workspace.root) return;
    const key = storageKey(snapshot.workspace.root);
    const raw = localStorage.getItem(key);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as { paths: string[]; active?: string };
      if (!parsed.paths || !Array.isArray(parsed.paths)) return;
      parsed.paths.slice(0, 10).forEach((path) => {
        openFile(path, undefined, undefined, false);
      });
      if (parsed.active) {
        openFile(parsed.active, undefined, undefined, true);
      }
    } catch {
      // ignore
    }
  }, [snapshot?.workspace.root]);

  useEffect(() => {
    if (!isRendererReady) return;
    const stored = localStorage.getItem('forge:settings:minimap');
    if (stored === null) return;
    setMinimapEnabled(stored === 'true');
  }, []);

  useEffect(() => {
    if (!isRendererReady) return;
    localStorage.setItem('forge:settings:minimap', String(minimapEnabled));
  }, [minimapEnabled]);

  useEffect(() => {
    if (!isRendererReady) return;
    const stored = localStorage.getItem('forge:settings:bottomTab');
    if (stored && ['terminal', 'tasks', 'git', 'search', 'debug'].includes(stored)) {
      setBottomTab(stored as typeof bottomTab);
    }
  }, []);

  useEffect(() => {
    if (!isRendererReady) return;
    localStorage.setItem('forge:settings:bottomTab', bottomTab);
  }, [bottomTab]);

  useEffect(() => {
    if (!isRendererReady) return;
    const stored = localStorage.getItem('forge:ui-mode');
    if (stored === 'forge' || stored === 'ide') {
      setUiMode(stored);
    }
  }, []);

  useEffect(() => {
    if (!isRendererReady) return;
    localStorage.setItem('forge:ui-mode', uiMode);
  }, [uiMode]);

  useEffect(() => {
    if (!isRendererReady) return;
    const seen = localStorage.getItem('forge:welcome:v1');
    if (seen !== 'seen') {
      setShowWelcome(true);
    }
  }, []);

  useEffect(() => {
    if (!pendingReveal || pendingReveal.path !== activePath || !editorRefs.current.primary) return;
    const editor = editorRefs.current.primary;
    editor.revealLineInCenter(pendingReveal.line);
    editor.setPosition({ lineNumber: pendingReveal.line, column: pendingReveal.column });
    editor.focus();
    setPendingReveal(null);
  }, [pendingReveal, activePath]);

  useEffect(() => {
    if (!pendingRevealSecondary || pendingRevealSecondary.path !== secondaryPath || !editorRefs.current.secondary) return;
    const editor = editorRefs.current.secondary;
    editor.revealLineInCenter(pendingRevealSecondary.line);
    editor.setPosition({ lineNumber: pendingRevealSecondary.line, column: pendingRevealSecondary.column });
    editor.focus();
    setPendingRevealSecondary(null);
  }, [pendingRevealSecondary, secondaryPath]);

  useEffect(() => {
    const handleMove = (event: MouseEvent) => {
      if (!draggingPanel) return;
      const mainRect = mainGridRef.current?.getBoundingClientRect();
      if (!mainRect) return;
      if (draggingPanel === 'structure' && structureRef.current) {
        const left = structureRef.current.getBoundingClientRect().left;
        const nextWidth = clamp(event.clientX - left, 220, 420);
        setStructureWidth(nextWidth);
      }
      if (draggingPanel === 'artifacts' && artifactsRef.current) {
        const nextWidth = clamp(mainRect.right - event.clientX, 240, 440);
        setArtifactsWidth(nextWidth);
      }
    };
    const handleUp = () => {
      setDraggingPanel(null);
    };
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [draggingPanel]);

  useEffect(() => {
    const handleMove = (event: MouseEvent) => {
      if (drawerResizeRef.current.resizing && drawerRef.current) {
        const { originX, originY, startW, startH, startLeft, startTop } = drawerResizeRef.current;
        const deltaX = event.clientX - originX;
        const deltaY = event.clientY - originY;
        const minW = 520;
        const minH = 320;
        const maxW = Math.max(minW, window.innerWidth - startLeft - 12);
        const maxH = Math.max(minH, window.innerHeight - startTop - 12);
        const nextW = Math.min(Math.max(minW, startW + deltaX), maxW);
        const nextH = Math.min(Math.max(minH, startH + deltaY), maxH);
        setDrawerSize({ width: nextW, height: nextH });
        return;
      }
      if (!drawerDragRef.current.dragging || !drawerRef.current) return;
      const rect = drawerRef.current.getBoundingClientRect();
      const width = rect.width;
      const height = rect.height;
      let x = event.clientX - drawerDragRef.current.offsetX;
      let y = event.clientY - drawerDragRef.current.offsetY;
      const maxX = Math.max(8, window.innerWidth - width - 8);
      const maxY = Math.max(8, window.innerHeight - height - 8);
      x = Math.min(Math.max(8, x), maxX);
      y = Math.min(Math.max(8, y), maxY);
      setDrawerPos({ x, y });
    };
    const handleUp = () => {
      drawerDragRef.current.dragging = false;
      drawerResizeRef.current.resizing = false;
    };
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, []);

  useEffect(() => {
    const handleResize = () => {
      setDrawerSize((current) => {
        const left = drawerPos?.x ?? 16;
        const top = drawerPos?.y ?? 16;
        return clampDrawerSize(current.width, current.height, left, top);
      });
    };
    window.addEventListener('resize', handleResize);
    handleResize();
    return () => window.removeEventListener('resize', handleResize);
  }, [drawerPos]);

  useEffect(() => {
    if (!isRendererReady) return;
    const handler = (event: KeyboardEvent) => {
      if (uiMode === 'forge' && !quickOpenOpen && !commandOpen) {
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          setScrubValue((value) => Math.max(0, value - 2));
        }
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          setScrubValue((value) => Math.min(100, value + 2));
        }
        if (event.key.toLowerCase() === 'b') {
          setFocusedNode('build');
        }
        if (event.key.toLowerCase() === 't') {
          setFocusedNode('tests');
        }
        if (event.key.toLowerCase() === 'd') {
          setFocusedNode('deploy');
        }
        if (event.key.toLowerCase() === 's') {
          setFocusedNode('sequence');
        }
        if (event.key === 'Enter') {
          setExpandedNode((current) => (current === focusedNode ? null : focusedNode));
        }
        if (event.key === 'Escape') {
          setExpandedNode(null);
        }
      }
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === 's') {
        event.preventDefault();
        if (activeEditorTab) {
          forge.saveFile(activeEditorTab.path, activeEditorTab.content).then(() => {
            setTabs((current) =>
              current.map((tab) =>
                tab.path === activeEditorTab.path ? { ...tab, dirty: false } : tab
              )
            );
          });
        }
      }
      if ((event.ctrlKey || event.metaKey) && key === 'p' && event.shiftKey) {
        event.preventDefault();
        setCommandOpen(true);
        setQuickOpenOpen(false);
        setQuery('');
      } else if ((event.ctrlKey || event.metaKey) && key === 'p') {
        event.preventDefault();
        setQuickOpenOpen(true);
        setCommandOpen(false);
        setQuery('');
      }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && key === 'f') {
        event.preventDefault();
        setActiveRail('search');
        setBottomTab('search');
        setTimeout(() => searchInputRef.current?.focus(), 0);
      }
      if (event.key === 'Escape') {
        setQuickOpenOpen(false);
        setCommandOpen(false);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [activeEditorTab, uiMode, quickOpenOpen, commandOpen, focusedNode]);

  useEffect(() => {
    if (!isRendererReady) return;
    if (!terminalContainerRef.current || !activeTerminalId) return;
    terminalRef.current?.dispose();
    terminalRef.current = null;
    terminalContainerRef.current.innerHTML = '';

    const term = new XTerm({
      fontFamily: "'JetBrains Mono', 'SF Mono', 'Cascadia Code', 'Fira Code', Consolas, monospace",
      fontSize: 12,
      lineHeight: 1.4,
      cursorStyle: 'block',
      cursorBlink: true,
      theme: {
        background: '#0f0f11',
        foreground: '#ededed',
        cursor: '#ff7f3f',
        cursorAccent: '#0f0f11',
        selectionBackground: '#2b2b2f',
        black: '#0a0a0c',
        red: '#ef4444',
        green: '#22c55e',
        yellow: '#eab308',
        blue: '#3b82f6',
        magenta: '#ff7f3f',
        cyan: '#38bdf8',
        white: '#ededed',
        brightBlack: '#52525b',
        brightRed: '#f87171',
        brightGreen: '#4ade80',
        brightYellow: '#facc15',
        brightBlue: '#60a5fa',
        brightMagenta: '#ff9b66',
        brightCyan: '#7dd3fc',
        brightWhite: '#ffffff',
      },
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(terminalContainerRef.current);

    // Defer fit() to next frame to ensure terminal is fully initialized
    requestAnimationFrame(() => {
      try {
        fitAddon.fit();
      } catch (e) {
        // Terminal may not be fully ready yet, ignore
      }
    });

    term.onData((data) => {
      forge.writeTerminal(activeTerminalId, data);
    });

    const resizeObserver = new ResizeObserver(() => {
      try {
        fitAddon.fit();
        forge.resizeTerminal(activeTerminalId, term.cols, term.rows);
      } catch (e) {
        // Terminal may have been disposed, ignore
      }
    });
    resizeObserver.observe(terminalContainerRef.current);

    terminalRef.current = term;

    return () => {
      resizeObserver.disconnect();
      term.dispose();
    };
  }, [activeTerminalId]);


  useEffect(() => {
    if (!isRendererReady) return;
    forge.listTerminals().then((list) => {
      if (list.length === 0) {
        forge.createTerminal().then((session) => {
          setTerminals([session]);
          setActiveTerminalId(session.id);
        });
      } else {
        setTerminals(list);
        setActiveTerminalId(list[0].id);
      }
    });
  }, []);

  const loadDebugConfig = async () => {
    if (!snapshot?.workspace.root) return;
    try {
      const separator = snapshot.workspace.root.includes('\\') ? '\\' : '/';
      const fullPath = `${snapshot.workspace.root}${snapshot.workspace.root.endsWith('\\') || snapshot.workspace.root.endsWith('/') ? '' : separator}forge.launch.json`;
      const raw = await forge.openFile(fullPath);
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.configurations)) {
        setDebugConfig(parsed.configurations);
        if (parsed.configurations.length > 0) {
          setActiveDebugConfig((current) => current ?? parsed.configurations[0].name);
        }
      } else {
        setDebugConfig([]);
      }
    } catch {
      setDebugConfig([]);
    }
  };

  const ensureDapClient = () => {
    if (!dapRef.current) dapRef.current = new DapClient(forge);
    return dapRef.current;
  };

  const applyBreakpoints = async (pathKey: string, lines: number[]) => {
    if (!debugging) return;
    const dap = ensureDapClient();
    await dap.sendRequest('setBreakpoints', {
      source: { path: pathKey },
      breakpoints: lines.map((line) => ({ line })),
    });
  };

  const applyAllBreakpoints = async () => {
    if (!debugging) return;
    const dap = ensureDapClient();
    const entries = Object.entries(breakpoints);
    for (const [pathKey, lines] of entries) {
      await dap.sendRequest('setBreakpoints', {
        source: { path: pathKey },
        breakpoints: lines.map((line) => ({ line })),
      });
    }
  };

  const refreshStack = async () => {
    const dap = ensureDapClient();
    const response = await dap.sendRequest('stackTrace', { threadId: 1 });
    const frames = response?.stackFrames ?? [];
    setDebugCallStack(frames);
    if (frames[0]) {
      await loadScopes(frames[0].id);
    }
  };

  const loadScopes = async (frameId: number) => {
    const dap = ensureDapClient();
    const response = await dap.sendRequest('scopes', { frameId });
    const scopes = response?.scopes ?? [];
    setDebugScopes(scopes);
    const variablesMap: Record<number, any[]> = {};
    for (const scope of scopes) {
      if (scope.variablesReference) {
        const vars = await dap.sendRequest('variables', { variablesReference: scope.variablesReference });
        variablesMap[scope.variablesReference] = vars?.variables ?? [];
      }
    }
    setDebugVariables(variablesMap);
  };

  const startDebugSession = async () => {
    const config = debugConfig.find((entry) => entry.name === activeDebugConfig) ?? debugConfig[0];
    if (!config) return;
    const dap = ensureDapClient();
    setDebugging(true);
    setDebugCallStack([]);
    setDebugScopes([]);
    setDebugVariables({});
    await dap.sendRequest('initialize', {
      clientID: 'forge',
      adapterID: 'node',
      linesStartAt1: true,
      columnsStartAt1: true,
      pathFormat: 'path',
    });
    await dap.sendRequest('launch', config);
    await applyAllBreakpoints();
    await dap.sendRequest('configurationDone', {});
  };

  const stopDebugSession = async () => {
    const dap = ensureDapClient();
    await dap.sendRequest('disconnect', { restart: false });
    setDebugging(false);
    setDebugCallStack([]);
    setDebugScopes([]);
    setDebugVariables({});
  };

  const sendDebugCommand = async (command: string) => {
    const dap = ensureDapClient();
    await dap.sendRequest(command, { threadId: 1 });
  };

  const selectStackFrame = async (frameId: number) => {
    const frame = debugCallStack.find((entry) => entry.id === frameId);
    if (frame?.source?.path) {
      openFile(frame.source.path, frame.line, frame.column, true);
    }
    await loadScopes(frameId);
  };

  const renderEditorPane = (
    pane: 'primary' | 'secondary',
    currentPath: string | null,
    tab: OpenTab | null
  ) => (
    <div className={`editor-pane ${pane} ${activePane === pane ? 'active' : ''}`}>
      <div className="editor-tabs">
        <div className="editor-tab-list">
          {tabs.length === 0 && <div className="empty">No open artifacts</div>}
          {tabs.map((entry) => (
            <button
              key={`${pane}-${entry.path}`}
              className={`tab ${entry.path === currentPath ? 'active' : ''} ${entry.dirty ? 'dirty' : ''}`}
              onClick={() => {
                setActivePane(pane);
                if (pane === 'primary') setActivePath(entry.path);
                else setSecondaryPath(entry.path);
              }}
            >
              <span className={`file-icon ${getFileIconClass(entry.path)}`}></span>
              <span className="tab-name">{entry.name}</span>
              <span className="tab-close" onClick={(e) => closeTab(entry.path, e)} title="Close">
                {entry.dirty ? '' : 'x'}
              </span>
            </button>
          ))}
        </div>
        {pane === 'secondary' && splitMode !== 'single' && (
          <button
            className="pane-close"
            onClick={() => {
              setSplitMode('single');
              setSecondaryPath(null);
              setActivePane('primary');
            }}
            title="Close Split"
          >
            x
          </button>
        )}
      </div>
      <div className="editor-body">
        {tab && (
          <Editor
            theme="forge-dark"
            language={languageFromPath(tab.path)}
            path={tab.path}
            value={tab.content}
            beforeMount={(monaco) => {
              monaco.editor.defineTheme('forge-dark', forgeMonacoTheme);
            }}
            onMount={(editor, monaco) => {
              editorRefs.current[pane] = editor;
              monacoRef.current = monaco;
              if (activePane === pane) {
                editorRef.current = editor;
              }
              if (!lspManagerRef.current) {
                lspManagerRef.current = new LspManager(forge, snapshot?.workspace.root ?? null);
                lspManagerRef.current.attach();
              }
              editor.onDidFocusEditorWidget(() => {
                setActivePane(pane);
                editorRef.current = editor;
              });
              editor.onMouseDown((event) => {
                if (event.target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN) {
                  const lineNumber = event.target.position?.lineNumber;
                  if (lineNumber) toggleBreakpoint(lineNumber, tab.path);
                }
              });
              renderBreakpointsFor(pane, tab.path);
              if (monacoConfigured.current) return;
              monacoConfigured.current = true;
              monaco.languages.register({ id: 'yaml' });
              monaco.languages.typescript.typescriptDefaults.setCompilerOptions({
                target: monaco.languages.typescript.ScriptTarget.ES2020,
                module: monaco.languages.typescript.ModuleKind.ESNext,
                allowNonTsExtensions: true,
                moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
                jsx: monaco.languages.typescript.JsxEmit.ReactJSX,
              });
              monaco.languages.typescript.javascriptDefaults.setCompilerOptions({
                target: monaco.languages.typescript.ScriptTarget.ES2020,
                allowNonTsExtensions: true,
              });
            }}
            onChange={(value) => {
              setTabs((current) =>
                current.map((entry) =>
                  entry.path === tab.path ? { ...entry, content: value ?? '', dirty: true } : entry
                )
              );
            }}
            options={{
              minimap: { enabled: minimapEnabled },
              fontFamily: "'JetBrains Mono', 'SF Mono', 'Cascadia Code', 'Fira Code', Consolas, monospace",
              fontSize: 13,
              lineHeight: 19,
              scrollBeyondLastLine: true,
              tabSize: 2,
              renderLineHighlight: 'line',
              cursorBlinking: 'blink',
              cursorStyle: 'line',
              smoothScrolling: true,
              padding: { top: 2, bottom: 2 },
              folding: true,
              glyphMargin: true,
              lineDecorationsWidth: 0,
              lineNumbersMinChars: 4,
            }}
          />
        )}
      </div>
    </div>
  );

  const renderBreakpointsFor = (pane: 'primary' | 'secondary', path: string | null) => {
    if (!monacoRef.current) return;
    const editor = editorRefs.current[pane];
    if (!editor || !path) return;
    const lines = breakpoints[path] ?? [];
    const decorations = lines.map((line) => ({
      range: new monacoRef.current.Range(line, 1, line, 1),
      options: { isWholeLine: false, glyphMarginClassName: 'breakpoint-glyph' },
    }));
    breakpointDecorations.current[pane] = editor.deltaDecorations(
      breakpointDecorations.current[pane],
      decorations
    );
  };

  const toggleBreakpoint = (lineNumber: number, targetPath?: string | null) => {
    const path = targetPath ?? activePath;
    if (!path) return;
    setBreakpoints((current) => {
      const existing = new Set(current[path] ?? []);
      if (existing.has(lineNumber)) {
        existing.delete(lineNumber);
      } else {
        existing.add(lineNumber);
      }
      const next = { ...current, [path]: Array.from(existing).sort((a, b) => a - b) };
      void applyBreakpoints(path, next[path]);
      return next;
    });
  };

  const refreshOpenTabs = () => {
    if (refreshTabsTimer.current) {
      window.clearTimeout(refreshTabsTimer.current);
    }
    refreshTabsTimer.current = window.setTimeout(async () => {
      const openTabs = [...tabsRef.current];
      if (openTabs.length === 0) return;
      const updates: OpenTab[] = [];
      for (const tab of openTabs) {
        if (tab.dirty) continue;
        try {
          const content = await forge.openFile(tab.path);
          if (content !== tab.content) {
            updates.push({ ...tab, content });
          }
        } catch {
          // ignore missing files
        }
      }
      if (updates.length > 0) {
        setTabs((current) =>
          current.map((tab) => updates.find((item) => item.path === tab.path) ?? tab)
        );
      }
    }, 250);
  };

  const openFile = async (filePath: string, line?: number, column?: number, activate = true) => {
    if (uiMode === 'forge') {
      toggleUiMode();
    }
    if (!snapshot?.workspace.root) return;
    const separator = snapshot.workspace.root.includes('\\') ? '\\' : '/';
    const normalizedPath = separator === '\\' ? filePath.replace(/\//g, '\\') : filePath;
    const fullPath = isAbsolutePath(filePath)
      ? filePath
      : `${snapshot.workspace.root}${snapshot.workspace.root.endsWith('\\') || snapshot.workspace.root.endsWith('/') ? '' : separator}${normalizedPath}`;
    const existing = tabs.find((tab) => tab.path === fullPath);
    if (existing) {
      if (activate || line) {
        if (activePane === 'secondary' && splitMode !== 'single') {
          setSecondaryPath(existing.path);
          setActivePane('secondary');
        } else {
          setActivePath(existing.path);
          setActivePane('primary');
        }
        setActiveRail('explorer');
      }
      if (line) {
        if (activePane === 'secondary' && splitMode !== 'single') {
          setPendingRevealSecondary({ path: existing.path, line, column: column ?? 1 });
        } else {
          setPendingReveal({ path: existing.path, line, column: column ?? 1 });
        }
      }
      return;
    }
    const content = await forge.openFile(fullPath);
    const nextTab: OpenTab = {
      path: fullPath,
      name: fullPath.split(/[/\\]/).pop() ?? filePath,
      content,
      dirty: false,
    };
    setTabs((current) => [...current, nextTab]);
    if (activate || line) {
      if (activePane === 'secondary' && splitMode !== 'single') {
        setSecondaryPath(fullPath);
        setActivePane('secondary');
      } else {
        setActivePath(fullPath);
        setActivePane('primary');
      }
      setActiveRail('explorer');
    }
    if (line) {
      if (activePane === 'secondary' && splitMode !== 'single') {
        setPendingRevealSecondary({ path: fullPath, line, column: column ?? 1 });
      } else {
        setPendingReveal({ path: fullPath, line, column: column ?? 1 });
      }
    }
  };

  const toRelativePath = (filePath: string) => {
    if (!snapshot?.workspace.root) return filePath;
    const root = snapshot.workspace.root;
    const separator = root.includes('\\') ? '\\' : '/';
    const rootPrefix = root.endsWith('\\') || root.endsWith('/') ? root : `${root}${separator}`;
    const normalized = separator === '\\' ? filePath.replace(/\//g, '\\') : filePath;
    return normalized.startsWith(rootPrefix) ? normalized.slice(rootPrefix.length) : filePath;
  };

  const loadProjectStack = async () => {
    if (!snapshot?.workspace.root) {
      setProjectStack([]);
      return;
    }
    try {
      const separator = snapshot.workspace.root.includes('\\') ? '\\' : '/';
      const fullPath = `${snapshot.workspace.root}${snapshot.workspace.root.endsWith('\\') || snapshot.workspace.root.endsWith('/') ? '' : separator}package.json`;
      const raw = await forge.openFile(fullPath);
      const parsed = JSON.parse(raw);
      const deps = { ...(parsed.dependencies ?? {}), ...(parsed.devDependencies ?? {}) } as Record<string, string>;
      const stack: string[] = [];
      const add = (label: string) => {
        if (!stack.includes(label)) stack.push(label);
      };
      if (deps.next) add('Next.js');
      if (deps.react) add('React');
      if (deps['@supabase/supabase-js'] || deps.supabase) add('Supabase');
      if (deps.vite) add('Vite');
      if (deps.electron) add('Electron');
      if (deps.express) add('Express');
      if (deps.prisma) add('Prisma');
      if (deps['drizzle-orm']) add('Drizzle');
      if (stack.length === 0 && parsed.name) add('Node');
      setProjectStack(stack);
    } catch {
      setProjectStack([]);
    }
  };

  const loadTodos = async () => {
    if (!snapshot?.workspace.root) {
      setTodoItems([]);
      return;
    }
    setLoadingTodos(true);
    try {
      const results = await forge.search('TODO');
      setTodoItems(results.slice(0, 6));
    } catch {
      setTodoItems([]);
    } finally {
      setLoadingTodos(false);
    }
  };

  useEffect(() => {
    if (!snapshot?.workspace.root) return;
    const root = snapshot.workspace.root;
    const separator = root.includes('\\') ? '\\' : '/';
    const rootPrefix = root.endsWith('\\') || root.endsWith('/') ? root : `${root}${separator}`;
    const paths = tabs.map((tab) =>
      tab.path.startsWith(rootPrefix) ? tab.path.slice(rootPrefix.length) : tab.path
    );
    const active = activePath
      ? activePath.startsWith(rootPrefix) ? activePath.slice(rootPrefix.length) : activePath
      : undefined;
    localStorage.setItem(storageKey(root), JSON.stringify({ paths, active }));
  }, [tabs, activePath, snapshot?.workspace.root]);

  const taskByGroup = useMemo(() => {
    const map = new Map<string, TaskDefinition>();
    tasks.forEach((task) => {
      if (task.group && !map.has(task.group)) map.set(task.group, task);
    });
    return map;
  }, [tasks]);

  const runTask = (group: 'build' | 'test' | 'deploy') => {
    const task = taskByGroup.get(group);
    if (!task) return;
    forge.runTask(task.id);
    setExecutionFocus(group);
    setActiveRail('home');
    setBottomPanelOpen(true);
  };

  const uriToPath = (uri: string) => {
    if (!uri.startsWith('file://')) return uri;
    const normalized = uri.replace('file://', '').replace(/^\/+/, '');
    return normalized.includes(':') ? normalized : `/${normalized}`;
  };

  const runSymbolSearch = async () => {
    if (!lspManagerRef.current) return;
    if (!symbolQuery.trim()) {
      setSymbolResults([]);
      return;
    }
    try {
      const results = await lspManagerRef.current.workspaceSymbols(symbolQuery.trim());
      setSymbolResults(results);
    } catch {
      setSymbolResults([]);
    }
  };

  const statusForGroup = (group: string): TaskStatus | undefined => {
    const task = taskByGroup.get(group);
    if (!task) return undefined;
    return taskStatuses.find((status) => status.id === task.id);
  };

  const closeTab = (path: string, event?: React.MouseEvent) => {
    event?.stopPropagation();
    const tabIndex = tabs.findIndex((tab) => tab.path === path);
    const newTabs = tabs.filter((tab) => tab.path !== path);
    setTabs(newTabs);
    if (activePath === path) {
      if (newTabs.length > 0) {
        const newIndex = Math.min(tabIndex, newTabs.length - 1);
        setActivePath(newTabs[newIndex].path);
      } else {
        setActivePath(null);
      }
    }
    if (secondaryPath === path) {
      if (newTabs.length > 0) {
        const newIndex = Math.min(tabIndex, newTabs.length - 1);
        setSecondaryPath(newTabs[newIndex].path);
      } else {
        setSecondaryPath(null);
      }
    }
  };

  const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;
  const modKey = isMac ? '?' : 'Ctrl';

  const commands: CommandEntry[] = useMemo(() => [
    { id: 'view-toggle-ide', label: 'View: Toggle IDE Mode', action: () => toggleUiMode() },
    { id: 'open-workspace', label: 'File: Open System', action: () => dismissWelcome(true) },
    { id: 'switch-workspace', label: 'File: Switch Project', action: () => forge.openWorkspace() },
    {
      id: 'file-save',
      label: 'File: Save',
      shortcut: `${modKey}+S`,
      action: () => {
        if (activeEditorTab) {
          forge.saveFile(activeEditorTab.path, activeEditorTab.content).then(() => {
            setTabs((current) =>
              current.map((tab) =>
                tab.path === activeEditorTab.path ? { ...tab, dirty: false } : tab
              )
            );
          });
        }
      },
    },
    { id: 'edit-find', label: 'Edit: Find', shortcut: `${modKey}+F`, action: () => editorRef.current?.getAction('actions.find')?.run() },
    { id: 'edit-replace', label: 'Edit: Replace', shortcut: `${modKey}+H`, action: () => editorRef.current?.getAction('editor.action.startFindReplaceAction')?.run() },
    { id: 'view-project', label: showStructure ? 'View: Hide Project' : 'View: Show Project', action: () => setShowStructure((current) => !current) },
    { id: 'view-artifacts', label: showArtifacts ? 'View: Hide Artifacts' : 'View: Show Artifacts', action: () => setShowArtifacts((current) => !current) },
    { id: 'run-build', label: 'Run: Build', action: () => runTask('build') },
    { id: 'run-test', label: 'Run: Test', action: () => runTask('test') },
    { id: 'run-deploy', label: 'Run: Deploy', action: () => runTask('deploy') },
    { id: 'help-commands', label: 'Help: Command Palette', action: () => { setCommandOpen(true); setQuery(''); } },
    { id: 'quick-open', label: 'Quick Open', shortcut: `${modKey}+P`, action: () => { setCommandOpen(false); setQuickOpenOpen(true); } },
    { id: 'extensions-install', label: 'Extensions: Install', action: async () => {
      await forge.installExtension();
      const list = await forge.listExtensions();
      setExtensions(list.map((ext) => ({ id: ext.id, name: ext.displayName ?? ext.name, version: ext.version })));
      const commands = await forge.listExtensionCommands();
      setExtensionCommands(commands.map((cmd) => ({ id: cmd.id, title: cmd.title })));
    } },
    { id: 'extensions-reload', label: 'Extensions: Reload', action: async () => {
      await forge.reloadExtensions();
      const list = await forge.listExtensions();
      setExtensions(list.map((ext) => ({ id: ext.id, name: ext.displayName ?? ext.name, version: ext.version })));
      const commands = await forge.listExtensionCommands();
      setExtensionCommands(commands.map((cmd) => ({ id: cmd.id, title: cmd.title })));
    } },
    { id: 'task-build', label: 'Execution: Build', hint: 'forge.tasks.json', action: () => runTask('build') },
    { id: 'task-test', label: 'Execution: Test', hint: 'forge.tasks.json', action: () => runTask('test') },
    { id: 'task-deploy', label: 'Execution: Deploy', hint: 'forge.tasks.json', action: () => runTask('deploy') },
    {
      id: 'view-terminal',
      label: 'View: Terminal',
      shortcut: `${modKey}+\``,
      action: () => {
        setActiveRail('terminal');
        setBottomTab('terminal');
      },
    },
    {
      id: 'view-tasks',
      label: 'View: Execution Output',
      action: () => {
        setActiveRail('tasks');
        setBottomTab('tasks');
      },
    },
    {
      id: 'view-git',
      label: 'View: Git',
      action: () => {
        setActiveRail('git');
        setBottomTab('git');
      },
    },
    {
      id: 'view-search',
      label: 'View: Search (Artifacts)',
      shortcut: `${modKey}+Shift+F`,
      action: () => {
        setActiveRail('search');
        setBottomTab('search');
        setSearchMode('text');
      },
    },
    {
      id: 'view-symbols',
      label: 'View: Symbol Search (Artifacts)',
      action: () => {
        setActiveRail('search');
        setBottomTab('search');
        setSearchMode('symbols');
        setTimeout(() => searchInputRef.current?.focus(), 0);
      },
    },
    {
      id: 'view-split-vertical',
      label: 'View: Split Vertical',
      action: () => {
        setSplitMode('vertical');
        if (!secondaryPath) setSecondaryPath(activePath);
      },
    },
    {
      id: 'view-split-horizontal',
      label: 'View: Split Horizontal',
      action: () => {
        setSplitMode('horizontal');
        if (!secondaryPath) setSecondaryPath(activePath);
      },
    },
    {
      id: 'view-split-single',
      label: 'View: Single Pane',
      action: () => {
        setSplitMode('single');
        setSecondaryPath(null);
        setActivePane('primary');
      },
    },
    {
      id: 'editor-move-pane',
      label: 'Editor: Move to Other Pane',
      action: () => {
        if (splitMode === 'single') {
          setSplitMode('vertical');
        }
        if (activePane === 'primary') {
          setSecondaryPath(activePath);
          setActivePane('secondary');
        } else {
          setActivePath(secondaryPath);
          setActivePane('primary');
        }
      },
    },
    {
      id: 'view-debug',
      label: 'View: Debug',
      action: () => {
        setActiveRail('debug');
        setBottomTab('debug');
      },
    },
    {
      id: 'view-structure',
      label: showStructure ? 'View: Hide Structure' : 'View: Show Structure',
      action: () => setShowStructure((current) => !current),
    },
    {
      id: 'view-artifacts',
      label: showArtifacts ? 'View: Hide Artifacts' : 'View: Show Artifacts',
      action: () => setShowArtifacts((current) => !current),
    },
    {
      id: 'editor-find',
      label: 'Editor: Find',
      shortcut: `${modKey}+F`,
      action: () => editorRef.current?.getAction('actions.find')?.run(),
    },
    {
      id: 'editor-go-line',
      label: 'Editor: Go to Line',
      shortcut: `${modKey}+G`,
      action: () => editorRef.current?.getAction('editor.action.gotoLine')?.run(),
    },
    {
      id: 'editor-go-symbol',
      label: 'Editor: Go to Symbol',
      shortcut: `${modKey}+Shift+O`,
      action: () => editorRef.current?.getAction('editor.action.gotoSymbol')?.run(),
    },
    {
      id: 'editor-rename',
      label: 'Editor: Rename Symbol',
      shortcut: 'F2',
      action: () => editorRef.current?.getAction('editor.action.rename')?.run(),
    },
    {
      id: 'editor-format',
      label: 'Editor: Format Document',
      shortcut: `${modKey}+Shift+F`,
      action: () => editorRef.current?.getAction('editor.action.formatDocument')?.run(),
    },
    {
      id: 'editor-definition',
      label: 'Editor: Go to Definition',
      shortcut: 'F12',
      action: () => editorRef.current?.getAction('editor.action.revealDefinition')?.run(),
    },
    {
      id: 'editor-references',
      label: 'Editor: Find References',
      shortcut: 'Shift+F12',
      action: () => editorRef.current?.getAction('editor.action.referenceSearch.trigger')?.run(),
    },
    {
      id: 'editor-minimap',
      label: 'Editor: Toggle Minimap',
      action: () => setMinimapEnabled((current) => !current),
    },
    {
      id: 'file-save',
      label: 'Artifact: Save',
      shortcut: `${modKey}+S`,
      action: () => {
        if (activeEditorTab) {
          forge.saveFile(activeEditorTab.path, activeEditorTab.content).then(() => {
            setTabs((current) =>
              current.map((tab) =>
                tab.path === activeEditorTab.path ? { ...tab, dirty: false } : tab
              )
            );
          });
        }
      },
    },
    ...extensionCommands.map((command) => ({
      id: command.id,
      label: command.title,
      hint: 'Extension',
      action: () => forge.runExtensionCommand(command.id),
    })),
  ], [tasks, activeEditorTab, modKey, extensionCommands, activePath, secondaryPath, splitMode, activePane, showStructure, showArtifacts, uiMode]);

  const filteredFiles = query
    ? files.filter((file) => file.toLowerCase().includes(query.toLowerCase())).slice(0, 20)
    : files.slice(0, 20);

  const filteredCommands = query
    ? commands.filter((command) => command.label.toLowerCase().includes(query.toLowerCase())).slice(0, 20)
    : commands.slice(0, 20);

  const filteredSymbols = symbolResults.slice(0, 50);

  const activeTaskId = selectedTaskId
    ?? taskStatuses.find((status) => status.state === 'running')?.id
    ?? taskStatuses[0]?.id
    ?? null;

  const diagnostics = useMemo(() => {
    if (!activeTaskId) return [];
    return parseDiagnostics(taskOutput[activeTaskId] ?? '').slice(0, 20);
  }, [activeTaskId, taskOutput]);

  const workspaceName = snapshot?.workspace.root
    ? snapshot.workspace.root.split(/[/\\]/).pop() ?? 'System'
    : 'No System';

  const branchLabel = snapshot?.repo?.branch ?? '';
  const lastCommitLabel = snapshot?.repo?.lastCommitUnix ? formatAge(snapshot.repo.lastCommitUnix) : '';
  const stackLabel = projectStack.length > 0 ? projectStack.join(' / ') : 'Stack not detected';

  const pendingChanges = gitStatus.slice(0, 6);
  const newChangesCount = gitStatus.filter((entry) => entry.status.startsWith('??')).length;

  const buildStatus = statusForGroup('build');
  const testStatus = statusForGroup('test');
  const deployStatus = statusForGroup('deploy');
  const councilTask = tasks.find((task) => task.group === 'council');
  const hasWiredPipeline = Boolean(taskByGroup.get('build') || taskByGroup.get('test') || taskByGroup.get('deploy'));

  const overallState = useMemo(() => {
    if (taskStatuses.some((status) => status.state === 'failed')) return 'failed';
    if (taskStatuses.some((status) => status.state === 'running')) return 'running';
    if (taskStatuses.some((status) => status.state === 'success')) return 'success';
    return 'idle';
  }, [taskStatuses]);

  const sequenceState = taskStatuses.some((status) => status.state !== 'idle') ? 'success' : 'idle';

  const timelineSteps = [
    { id: 'sequence', label: 'Sequence Initiated', tone: sequenceState, duration: '' },
    { id: 'build', label: 'Build', tone: statusTone(buildStatus), duration: formatDuration(buildStatus?.startedAt, buildStatus?.finishedAt) },
    { id: 'tests', label: 'Tests', tone: statusTone(testStatus), duration: formatDuration(testStatus?.startedAt, testStatus?.finishedAt) },
    { id: 'deploy', label: 'Deploy', tone: statusTone(deployStatus), duration: formatDuration(deployStatus?.startedAt, deployStatus?.finishedAt) },
  ];

  const overallLabel = overallState === 'failed'
    ? 'Critical'
    : overallState === 'running'
      ? 'Running'
      : overallState === 'success'
        ? 'Success'
        : 'Idle';

  const stepMeta = (stepId: string, duration: string) => {
    if (duration) return duration;
    if (stepId === 'sequence') return sequenceState === 'success' ? 'Initiated' : 'Idle';
    if (stepId === 'build') return statusLabel(buildStatus);
    if (stepId === 'tests') return statusLabel(testStatus);
    if (stepId === 'deploy') return statusLabel(deployStatus);
    return 'Idle';
  };


  const clampDrawerSize = (width: number, height: number, left = 16, top = 16) => {
    const minW = 520;
    const minH = 320;
    const maxW = Math.max(minW, window.innerWidth - left - 16);
    const maxH = Math.max(minH, window.innerHeight - top - 16);
    return {
      width: Math.min(Math.max(minW, width), maxW),
      height: Math.min(Math.max(minH, height), maxH),
    };
  };

  const drawerOpen = activeRail !== 'home';
  const drawerStyle = drawerExpanded
    ? undefined
    : {
        width: `${drawerSize.width}px`,
        height: `${drawerSize.height}px`,
        ...(drawerPos ? { left: `${drawerPos.x}px`, top: `${drawerPos.y}px`, right: 'auto', bottom: 'auto' } : {}),
      };

  const startDrawerDrag = (event: React.MouseEvent) => {
    if (event.button !== 0) return;
    if (!drawerRef.current) return;
    const rect = drawerRef.current.getBoundingClientRect();
    if (drawerExpanded) {
      setDrawerExpanded(false);
      setDrawerSize({ width: rect.width, height: rect.height });
    }
    drawerDragRef.current.dragging = true;
    drawerDragRef.current.offsetX = event.clientX - rect.left;
    drawerDragRef.current.offsetY = event.clientY - rect.top;
    setDrawerPos({ x: rect.left, y: rect.top });
  };

  const startDrawerResize = (event: React.MouseEvent) => {
    if (event.button !== 0) return;
    if (!drawerRef.current) return;
    event.stopPropagation();
    const rect = drawerRef.current.getBoundingClientRect();
    if (drawerExpanded) {
      setDrawerExpanded(false);
      setDrawerSize({ width: rect.width, height: rect.height });
    }
    drawerResizeRef.current.resizing = true;
    drawerResizeRef.current.originX = event.clientX;
    drawerResizeRef.current.originY = event.clientY;
    drawerResizeRef.current.startW = rect.width;
    drawerResizeRef.current.startH = rect.height;
    drawerResizeRef.current.startLeft = rect.left;
    drawerResizeRef.current.startTop = rect.top;
    setDrawerPos({ x: rect.left, y: rect.top });
  };

  const toggleDrawerExpanded = () => {
    setDrawerExpanded((current) => !current);
  };

  const toggleUiMode = () => {
    setModeTransition(true);
    const nextMode = uiMode === 'forge' ? 'ide' : 'forge';
    window.setTimeout(() => setUiMode(nextMode), 1700);
    window.setTimeout(() => setModeTransition(false), 2400);
  };

  const openMenuCommands = (label: string) => {
    setQuickOpenOpen(false);
    setCommandOpen(true);
    setQuery(`${label}: `);
  };

  const dismissWelcome = (openSystem = false) => {
    setShowWelcome(false);
    localStorage.setItem('forge:welcome:v1', 'seen');
    if (openSystem) {
      forge.openWorkspace();
    }
  };

  const renderBottomPanel = () => (
    bottomPanelOpen ? (
      <div className="bottom-panel">
        <div className="bottom-tabs">
          <div className="bottom-tabs-left">
            {['terminal', 'tasks', 'git', 'search', 'debug'].map((tab) => (
              <button
                key={tab}
                className={`bottom-tab ${bottomTab === tab ? 'active' : ''}`}
                onClick={() => setBottomTab(tab as typeof bottomTab)}
              >
                {tab === 'tasks' ? 'EXECUTION' : tab.toUpperCase()}
              </button>
            ))}
          </div>
          <button
            className="panel-close"
            onClick={() => setBottomPanelOpen(false)}
            title="Close Panel"
          >
            x
          </button>
        </div>
        <div className="bottom-body">
          {bottomTab === 'terminal' && (
            <div className="terminal-wrap">
              <div className="terminal-header">
                <div className="terminal-tabs">
                  {terminals.map((terminal) => (
                    <button
                      key={terminal.id}
                      className={`terminal-tab ${terminal.id === activeTerminalId ? 'active' : ''}`}
                      onClick={() => setActiveTerminalId(terminal.id)}
                    >
                      {terminal.name}
                    </button>
                  ))}
                </div>
                <button
                  className="ghost"
                  onClick={async () => {
                    const session = await forge.createTerminal();
                    setTerminals((current) => [...current, session]);
                    setActiveTerminalId(session.id);
                  }}
                >
                  New Terminal
                </button>
              </div>
              <div ref={terminalContainerRef} className="terminal-container" />
            </div>
          )}
          {bottomTab === 'tasks' && (
            <div className="tasks-output">
              <div className="tasks-list">
                {taskStatuses.map((status) => (
                  <button
                    key={status.id}
                    className={`file-item ${status.id === activeTaskId ? 'active' : ''}`}
                    onClick={() => setSelectedTaskId(status.id)}
                  >
                    {status.label} / {status.state}
                  </button>
                ))}
              </div>
              <div className="output-stack">
                <div className="diagnostics">
                  {diagnostics.length === 0 && <div className="empty">No diagnostics parsed.</div>}
                  {diagnostics.map((item, index) => (
                    <button
                      key={`${item.file}-${item.line}-${index}`}
                      className="diagnostic-item"
                      onClick={() => openFile(item.file, item.line, item.column)}
                    >
                      {item.file}:{item.line}:{item.column} / {item.message}
                    </button>
                  ))}
                </div>
                <pre className="output-view">
                  {activeTaskId ? taskOutput[activeTaskId] ?? '' : 'Trigger an execution to see output.'}
                </pre>
              </div>
            </div>
          )}
          {bottomTab === 'git' && (
            <div className="git-panel">
              <div className="git-actions">
                <button className="ghost" onClick={refreshGit}>Refresh</button>
              </div>
              <div className="git-grid">
                <div className="git-files">
                  {gitStatus.length === 0 && <div className="empty">Working tree clean.</div>}
                  {stagedEntries.length > 0 && (
                    <div className="git-section">
                      <div className="section-label">Staged</div>
                      {stagedEntries.map((entry) => (
                        <div key={`staged-${entry.path}`} className="git-row">
                          <button
                            className={`file-item ${selectedGitFile === entry.path ? 'active' : ''}`}
                            onClick={() => openGitDiff(entry.path, 'staged')}
                          >
                            [{entry.status || 'M'}] {entry.path}
                          </button>
                          <button
                            className="ghost small"
                            onClick={async () => {
                              await forge.gitUnstage(entry.path);
                              refreshGit();
                            }}
                          >
                            Unstage
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {unstagedEntries.length > 0 && (
                    <div className="git-section">
                      <div className="section-label">Changes</div>
                      {unstagedEntries.map((entry) => (
                        <div key={`unstaged-${entry.path}`} className="git-row">
                          <button
                            className={`file-item ${selectedGitFile === entry.path ? 'active' : ''}`}
                            onClick={() => openGitDiff(entry.path, 'working')}
                          >
                            [{entry.status || 'M'}] {entry.path}
                          </button>
                          <button
                            className="ghost small"
                            onClick={async () => {
                              await forge.gitStage(entry.path);
                              refreshGit();
                            }}
                          >
                            Stage
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div className="git-diff">
                  {gitDiff ? <pre className="output-view">{gitDiff}</pre> : <div className="empty">Select a file to view diff.</div>}
                </div>
              </div>
              <div className="git-commit">
                <input
                  type="text"
                  placeholder="Commit message"
                  value={commitMessage}
                  onChange={(event) => setCommitMessage(event.target.value)}
                />
                <button className="ghost" onClick={commitChanges} disabled={!commitMessage.trim()}>
                  Commit
                </button>
              </div>
            </div>
          )}
          {bottomTab === 'search' && (
            <div className="search-panel">
              <div className="search-bar">
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder="Search artifacts..."
                  value={searchMode === 'text' ? searchQuery : symbolQuery}
                  onChange={(event) => {
                    if (searchMode === 'text') setSearchQuery(event.target.value);
                    else setSymbolQuery(event.target.value);
                  }}
                />
                <button className="ghost" onClick={searchMode === 'text' ? runSearch : runSymbolSearch} disabled={searching}>
                  {searching ? 'Searching' : 'Search'}
                </button>
              </div>
              <div className="search-mode">
                <button className={`ghost ${searchMode === 'text' ? 'active' : ''}`} onClick={() => setSearchMode('text')}>
                  Text
                </button>
                <button className={`ghost ${searchMode === 'symbols' ? 'active' : ''}`} onClick={() => setSearchMode('symbols')}>
                  Symbols
                </button>
              </div>
              <div className="search-results">
                {searchMode === 'text' && searchResults.length === 0 && <div className="empty">No results yet.</div>}
                {searchMode === 'text' && searchResults.map((result) => (
                  <button
                    key={`${result.file}-${result.line}-${result.column}`}
                    className="file-item"
                    onClick={() => openFile(result.file, result.line, result.column)}
                  >
                    {result.file}:{result.line}:{result.column} / {result.preview}
                  </button>
                ))}
                {searchMode === 'symbols' && filteredSymbols.length === 0 && <div className="empty">No symbols found.</div>}
                {searchMode === 'symbols' && filteredSymbols.map((symbol) => (
                  <button
                    key={`${symbol.name}-${symbol.location?.uri}-${symbol.location?.range?.start?.line}`}
                    className="file-item"
                    onClick={() => openFile(uriToPath(symbol.location.uri ?? ''), (symbol.location.range.start.line ?? 0) + 1, (symbol.location.range.start.character ?? 0) + 1)}
                  >
                    {symbol.name} / {symbol.kind}
                  </button>
                ))}
              </div>
            </div>
          )}
          {bottomTab === 'debug' && (
            <div className="debug-panel">
              {debugConfig.length === 0 ? (
                <div className="empty">No forge.launch.json found.</div>
              ) : (
                <>
                  <div className="debug-toolbar">
                    <div className="debug-configs">
                      {debugConfig.map((config) => (
                        <button
                          key={config.name}
                          className={`debug-config ${activeDebugConfig === config.name ? 'active' : ''}`}
                          onClick={() => setActiveDebugConfig(config.name)}
                        >
                          {config.name}
                          <span className="muted">{config.type} / {config.request}</span>
                        </button>
                      ))}
                    </div>
                    <div className="debug-actions">
                      <button className="ghost" onClick={startDebugSession} disabled={debugging}>
                        Start Debug
                      </button>
                      <button className="ghost" onClick={stopDebugSession} disabled={!debugging}>
                        Stop
                      </button>
                      <button className="ghost" onClick={() => sendDebugCommand('continue')} disabled={!debugging}>
                        Continue
                      </button>
                      <button className="ghost" onClick={() => sendDebugCommand('pause')} disabled={!debugging}>
                        Pause
                      </button>
                      <button className="ghost" onClick={() => sendDebugCommand('next')} disabled={!debugging}>
                        Step Over
                      </button>
                      <button className="ghost" onClick={() => sendDebugCommand('stepIn')} disabled={!debugging}>
                        Step In
                      </button>
                      <button className="ghost" onClick={() => sendDebugCommand('stepOut')} disabled={!debugging}>
                        Step Out
                      </button>
                    </div>
                  </div>
                  <div className="debug-grid">
                    <div className="debug-stack">
                      <div className="section-label">Call Stack</div>
                      {debugCallStack.length === 0 && <div className="empty">No active stack.</div>}
                      {debugCallStack.map((frame) => (
                        <button
                          key={frame.id}
                          className="debug-item"
                          onClick={() => selectStackFrame(frame.id)}
                        >
                          <div>{frame.name}</div>
                          <div className="muted">{frame.source?.path ?? ''}:{frame.line}</div>
                        </button>
                      ))}
                    </div>
                    <div className="debug-vars">
                      <div className="section-label">Variables</div>
                      {debugScopes.length === 0 && <div className="empty">No scopes.</div>}
                      {debugScopes.map((scope) => (
                        <div key={scope.variablesReference} className="debug-scope">
                          <div className="debug-scope-title">{scope.name}</div>
                          {(debugVariables[scope.variablesReference] ?? []).map((variable) => (
                            <div key={`${scope.variablesReference}-${variable.name}`} className="debug-variable">
                              <span className="mono">{variable.name}</span>
                              <span className="muted">{variable.value}</span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    ) : (
      <div className="bottom-collapsed">
        <span>Panel closed</span>
        <button className="panel-toggle" onClick={() => setBottomPanelOpen(true)}>Open Panel</button>
      </div>
    )
  );

  const statusMeta = (status?: TaskStatus | null, fallback = 'Unwired') => {
    if (!status) return fallback;
    if (status.state === 'running') return formatDuration(status.startedAt) || 'Running';
    if (status.state === 'success') return formatDuration(status.startedAt, status.finishedAt) || 'Success';
    if (status.state === 'failed') return 'Failed';
    return 'Idle';
  };

  const deployMeta = deployStatus ? statusMeta(deployStatus) : (hasWiredPipeline ? 'Queued' : '1 queued');
  const pipelineStages = [
    { id: 'sequence', label: 'Sequence Initiated', tone: sequenceState, meta: sequenceState === 'success' ? 'Success' : 'Idle' },
    { id: 'build', label: 'Build', tone: statusTone(buildStatus), meta: statusMeta(buildStatus) },
    { id: 'tests', label: 'Tests', tone: statusTone(testStatus), meta: statusMeta(testStatus) },
    { id: 'deploy', label: 'CI/CD', tone: deployStatus ? statusTone(deployStatus) : 'idle', meta: deployMeta },
  ];

  const testErrorCount = diagnostics.length;
  const testSummary = testErrorCount > 0
    ? `Tests: ${testErrorCount} errors`
    : testStatus?.state === 'running'
      ? 'Tests: running'
      : testStatus?.state === 'success'
        ? 'Tests: success'
        : testStatus?.state === 'failed'
          ? 'Tests: failed'
        : 'Tests: idle';
  const scrubPhase = scrubValue < 25 ? 'sequence' : scrubValue < 55 ? 'build' : scrubValue < 80 ? 'tests' : 'deploy';
  const scrubLabel = `${Math.round((scrubValue / 100) * 60)}s`;
  const signals = diagnostics.slice(0, 6).map((item, index) => ({
    id: `${item.file}-${item.line}-${index}`,
    label: `${toRelativePath(item.file)}:${item.line}`,
    position: 20 + index * 12,
  }));
  const fallbackSignals = [
    { id: 'sig-1', label: 'warm start', position: 22 },
    { id: 'sig-2', label: 'deps resolved', position: 38 },
    { id: 'sig-3', label: 'tests queued', position: 61 },
  ];
  const visibleSignals = signals.length > 0 ? signals : fallbackSignals;
  const replNodes = [
    {
      id: 'sequence' as const,
      label: 'Sequence',
      status: sequenceState,
      summary: sequenceState === 'success' ? 'Sequence initiated' : 'Idle',
      meta: stepMeta('sequence', ''),
    },
    {
      id: 'build' as const,
      label: 'Build',
      status: statusTone(buildStatus),
      summary: buildStatus?.state === 'running' ? 'Build running' : statusLabel(buildStatus),
      meta: formatDuration(buildStatus?.startedAt, buildStatus?.finishedAt) || '—',
    },
    {
      id: 'tests' as const,
      label: 'Tests',
      status: statusTone(testStatus),
      summary: testSummary,
      meta: formatDuration(testStatus?.startedAt, testStatus?.finishedAt) || '—',
    },
    {
      id: 'deploy' as const,
      label: 'Deploy',
      status: statusTone(deployStatus),
      summary: deployStatus?.state === 'running' ? 'Deploy running' : statusLabel(deployStatus),
      meta: formatDuration(deployStatus?.startedAt, deployStatus?.finishedAt) || '—',
    },
  ].sort((a, b) => nodeOrder.indexOf(a.id) - nodeOrder.indexOf(b.id));

  useEffect(() => {
    if (!executionFocus) return;
    const status =
      executionFocus === 'build'
        ? buildStatus
        : executionFocus === 'test'
          ? testStatus
          : deployStatus;
    if (!status || status.state === 'running') return;
    const timer = window.setTimeout(() => setExecutionFocus(null), 1500);
    return () => window.clearTimeout(timer);
  }, [executionFocus, buildStatus, testStatus, deployStatus]);

  const refreshGit = async () => {
    const status = await forge.gitStatus();
    setGitStatus(status);
    const log = await forge.gitLog();
    setGitLog(log);
    if (selectedGitFile) {
      const diff = await forge.gitDiff(selectedGitFile, gitDiffMode === 'staged');
      setGitDiff(diff);
    }
    if (selectedCommit) {
      const diff = await forge.gitShow(selectedCommit);
      setGitCommitDiff(diff);
    }
  };

  const openGitDiff = async (filePath: string, mode: 'working' | 'staged') => {
    setSelectedGitFile(filePath);
    setSelectedCommit(null);
    setGitDiffMode(mode);
    const diff = await forge.gitDiff(filePath, mode === 'staged');
    setGitDiff(diff);
  };

  const openCommit = async (hash: string) => {
    setSelectedCommit(hash);
    setSelectedGitFile(null);
    const diff = await forge.gitShow(hash);
    setGitCommitDiff(diff);
  };

  const runSearch = async () => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    const results = await forge.search(searchQuery.trim());
    setSearchResults(results);
    setSearching(false);
  };

  const submitCommit = async () => {
    if (!commitMessage.trim()) return;
    const success = await forge.gitCommit(commitMessage.trim());
    if (success) {
      setCommitMessage('');
      refreshGit();
    }
  };

  const handleRail = (rail: typeof activeRail) => {
    setActiveRail(rail);
    if (rail === 'home') {
      return;
    }
    if (rail === 'terminal' || rail === 'tasks' || rail === 'git' || rail === 'search' || rail === 'debug') {
      setBottomPanelOpen(true);
    }
    if (rail === 'search') {
      setBottomTab('search');
      setTimeout(() => searchInputRef.current?.focus(), 0);
    }
    if (rail === 'git') setBottomTab('git');
    if (rail === 'tasks') setBottomTab('tasks');
    if (rail === 'debug') setBottomTab('debug');
    if (rail === 'terminal') setBottomTab('terminal');
  };

  const stagedEntries = gitStatus.filter((entry) => {
    const [index] = normalizeStatus(entry.status);
    return index !== ' ' && index !== '?';
  });

  const unstagedEntries = gitStatus.filter((entry) => {
    const [index, working] = normalizeStatus(entry.status);
    return entry.status.startsWith('??') || working !== ' ' || (index === ' ' && working !== ' ');
  });

  if (!isRendererReady) {
    return (
      <div className="boot-screen">
        <img src="/forge-transparent.svg" alt="Forge" className="boot-logo" />
        <div className="boot-loader">
          <div className="boot-loader-bar" />
        </div>
      </div>
    );
  }

  return (
    <div className={`app ui-mode-${uiMode} ${modeTransition ? 'mode-transition' : ''}`}>
      <header className={`top-bar ${uiMode === 'ide' ? 'ide' : ''}`}>
        <div className="top-left">
          <button className="brand" onClick={toggleUiMode} title={uiMode === 'ide' ? 'Return to Live System' : 'Switch to IDE Mode'}>
            <span className="brand-flame" />
            <img src="/forge-transparent.svg" alt="Forge" className="brand-logo" />
            <span className="brand-name">FORGE</span>
          </button>
          {uiMode === 'forge' ? (
            <nav className="top-menu">
              {['File', 'Edit', 'Selection', 'View', 'Go', 'Execution', 'History'].map((item) => (
                <button key={item} className="menu-item" onClick={() => openMenuCommands(item)}>
                  {item}
                </button>
              ))}
            </nav>
          ) : (
            <nav className="ide-toolbar">
              {['File', 'Edit', 'View', 'Run', 'Help'].map((item) => (
                <button key={item} className="menu-item" onClick={() => openMenuCommands(item)}>
                  {item}
                </button>
              ))}
              <div className="ide-toolbar-actions">
                <button className="toolbar-icon" onClick={() => runTask('build')} title="Build">
                  <span className="codicon codicon-tools" />
                </button>
                <button className="toolbar-icon" onClick={() => runTask('test')} title="Run Tests">
                  <span className="codicon codicon-play" />
                </button>
                <button className="toolbar-icon" onClick={() => runTask('deploy')} title="Deploy">
                  <span className="codicon codicon-cloud-upload" />
                </button>
              </div>
            </nav>
          )}
        </div>
        <div className="omnibox">
          <input
            type="text"
            value={omniboxQuery}
            onChange={(event) => setOmniboxQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                setQuery(omniboxQuery);
                setQuickOpenOpen(true);
                setCommandOpen(false);
              }
            }}
            placeholder="Search..."
          />
        </div>
        <div className="top-right">
          <div className="workspace-pill">{workspaceName}</div>
          <button className="ghost" onClick={() => dismissWelcome(true)}>
            Open System
          </button>
          <button className="icon-btn" onClick={() => setCommandOpen(true)} aria-label="Settings">
            CFG
          </button>
          <button className="icon-btn" onClick={() => handleRail('tasks')} aria-label="Notifications">
            NTF
          </button>
        </div>
      </header>

      <div className="view-stack" ref={mainGridRef}>
        <div className={`burn-overlay ${modeTransition ? 'active' : ''}`}>
          <div className="burn-heat" />
          <div className="burn-flames">
            {Array.from({ length: 12 }).map((_, index) => (
              <span key={`flame-${index}`} style={{ '--i': index } as React.CSSProperties} />
            ))}
          </div>
          <div className="burn-embers">
            {Array.from({ length: 24 }).map((_, index) => (
              <span
                key={`ember-${index}`}
                style={{ '--i': index, '--x': `${(index * 4.2) % 100}%` } as React.CSSProperties}
              />
            ))}
          </div>
        </div>
        <div className={`forge-view ${uiMode === 'forge' ? 'active' : ''}`}>
          <main className="main-grid">
        <aside className="activity-bar">
          <button
            className={`rune ${overallState}`}
            onClick={() => handleRail('home')}
            aria-label="Home"
          >
            <img src="/forge-transparent.svg" alt="Forge" />
            {overallState === 'failed' && <span className="rune-alert" />}
          </button>
          <div className="rail-group">
            <button className={`rail-btn ${activeRail === 'explorer' ? 'active' : ''}`} onClick={() => handleRail('explorer')} aria-label="Structure">
              <span className="codicon codicon-files" />
            </button>
            <button className={`rail-btn ${activeRail === 'search' ? 'active' : ''}`} onClick={() => handleRail('search')} aria-label="Search">
              <span className="codicon codicon-search" />
            </button>
            <button className={`rail-btn ${activeRail === 'git' ? 'active' : ''}`} onClick={() => handleRail('git')} aria-label="Source Control">
              <span className="codicon codicon-source-control" />
            </button>
            <button className={`rail-btn ${activeRail === 'tasks' ? 'active' : ''}`} onClick={() => handleRail('tasks')} aria-label="Tasks">
              <span className="codicon codicon-checklist" />
            </button>
            <button className={`rail-btn ${activeRail === 'debug' ? 'active' : ''}`} onClick={() => handleRail('debug')} aria-label="Debug">
              <span className="codicon codicon-debug-alt" />
            </button>
            <button className={`rail-btn ${activeRail === 'terminal' ? 'active' : ''}`} onClick={() => handleRail('terminal')} aria-label="Terminal">
              <span className="codicon codicon-terminal" />
            </button>
          </div>
        </aside>
        {showStructure && (
          <>
            <aside className="panel structure" ref={uiMode === 'forge' ? structureRef : undefined} style={{ width: structureWidth }}>
                  <div className="panel-header">
                    <span>STRUCTURE</span>
                    <span className={`status-pill ${overallState}`}>{overallLabel}</span>
                  </div>
              <div className="panel-section">
                <div className="structure-group">
                  <div className="section-label">System</div>
                  <div className="structure-item primary">
                    <span className="dot" />
                    <span className="file-name">{workspaceName}</span>
                  </div>
                  {branchLabel && <div className="structure-meta">Branch: {branchLabel}</div>}
                  <div className="structure-meta">{stackLabel}</div>
                </div>
                <div className="structure-group">
                  <div className="section-label">Artifacts</div>
                  {files.length === 0 && <div className="empty">No artifacts indexed</div>}
                  {files.length > 0 && (
                    <div className="file-list compact">
                      {files.slice(0, 20).map((file) => {
                        const displayPath = toRelativePath(file);
                        const isActive = activePath ? toRelativePath(activePath) === displayPath : false;
                        return (
                          <button
                            key={file}
                            className={`file-item ${isActive ? 'active' : ''}`}
                            onClick={() => openFile(file)}
                          >
                            <span className={`file-icon ${getFileIconClass(file)}`}></span>
                            <span className="file-name">{displayPath}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {gitStatus.length > 0 && (
                    <div className="structure-meta">
                      Working tree: {gitStatus.length} change{gitStatus.length !== 1 ? 's' : ''} / New: {newChangesCount}
                    </div>
                  )}
                </div>
                <div className="structure-group">
                  <div className="section-label">Execution</div>
                  <div className={`structure-item ${statusTone(buildStatus)}`}>
                    Build: {statusLabel(buildStatus)}
                  </div>
                  <div className={`structure-item ${statusTone(testStatus)}`}>
                    Tests: {statusLabel(testStatus)}
                  </div>
                  <div className={`structure-item ${statusTone(deployStatus)}`}>
                    Deploy: {statusLabel(deployStatus)}
                  </div>
                </div>
                <div className="structure-group">
                  <div className="section-label">Extensions</div>
                  {extensions.length === 0 && <div className="structure-meta">No extensions installed</div>}
                  {extensions.map((ext) => (
                    <div key={ext.id} className="structure-item">
                      {ext.name} <span className="muted">v{ext.version}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="panel-actions">
                <div className="section-label">Execution</div>
                <button className="ghost" onClick={() => dismissWelcome(true)}>
                  Open System
                </button>
                <button className="ghost" onClick={() => runTask('build')} disabled={!taskByGroup.get('build')}>
                  Execute Build
                </button>
                <button className="ghost" onClick={() => runTask('test')} disabled={!taskByGroup.get('test')}>
                  Execute Tests
                </button>
                <button className="ghost" onClick={() => runTask('deploy')} disabled={!taskByGroup.get('deploy')}>
                  Execute Deploy
                </button>
              </div>
            </aside>
            <div
              className={`panel-resizer ${draggingPanel === 'structure' ? 'dragging' : ''}`}
              onMouseDown={(event) => {
                event.preventDefault();
                setDraggingPanel('structure');
              }}
            />
          </>
        )}

        <section className="center">
          {showWelcome && (
            <div className="welcome-overlay">
              <div className="welcome-card">
                <div className="welcome-badge">Forge Live System</div>
                <div className="welcome-title">Run and understand your system.</div>
                <div className="welcome-subtitle">
                  Forge is a time-aware execution canvas. Start by opening a system and running an execution.
                </div>
                <div className="welcome-steps">
                  <div className="welcome-step">
                    <span className="welcome-step-label">1</span>
                    <div>
                      <div className="welcome-step-title">Open a system</div>
                      <div className="welcome-step-body">Pick a workspace to populate artifacts, tasks, and state.</div>
                    </div>
                  </div>
                  <div className="welcome-step">
                    <span className="welcome-step-label">2</span>
                    <div>
                      <div className="welcome-step-title">Trigger execution</div>
                      <div className="welcome-step-body">Use BUILD, TEST, or DEPLOY to light up the timeline.</div>
                    </div>
                  </div>
                  <div className="welcome-step">
                    <span className="welcome-step-label">3</span>
                    <div>
                      <div className="welcome-step-title">Inspect artifacts</div>
                      <div className="welcome-step-body">Follow narrative chains instead of hunting files.</div>
                    </div>
                  </div>
                </div>
                <div className="welcome-actions">
                  <button className="ghost" onClick={() => dismissWelcome(true)}>Open System</button>
                  <button className="ghost" onClick={() => dismissWelcome(false)}>Enter Live System</button>
                </div>
              </div>
            </div>
          )}
          <div className={`home ${executionFocus ? `execution-${executionFocus}` : ''}`}>
            <div className="system-top">
              <div className="system-title">
                <span className={`system-state-dot ${overallState}`} />
                <div>
                  <div className="system-name">{workspaceName}</div>
                  <div className="system-stack">{stackLabel}</div>
                </div>
              </div>
              <div className="system-meta">
                {branchLabel && <div className="system-meta-item">Branch: <span className="mono">{branchLabel}</span></div>}
                {lastCommitLabel && <div className="system-meta-item">Last commit: {lastCommitLabel}</div>}
                <div className="system-meta-item">Artifacts: {files.length}</div>
                <div className="system-meta-item">Changes: {gitStatus.length}</div>
              </div>
              <div className="system-status">
                <div className="system-status-label">System</div>
                <div className={`system-status-pill ${overallState}`}>{overallLabel}</div>
              </div>
            </div>

            <div className="repl-timeline">
              <div className="repl-timeline-line" />
              <div className="repl-timeline-scrub">
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={scrubValue}
                  onMouseDown={() => setIsScrubbing(true)}
                  onMouseUp={() => setIsScrubbing(false)}
                  onChange={(event) => setScrubValue(Number(event.target.value))}
                />
                <div className="repl-timeline-dot" style={{ left: `${scrubValue}%` }} />
                <div className="repl-timeline-label">{scrubLabel}</div>
              </div>
              <div className="repl-signals">
                {visibleSignals.map((signal) => (
                  <button
                    key={signal.id}
                    className="repl-signal"
                    style={{ left: `${signal.position}%` }}
                    onClick={() => setScrubValue(signal.position)}
                    title={signal.label}
                  />
                ))}
              </div>
            </div>

            <div className="repl-nodes">
              {replNodes.map((node) => (
                <div
                  key={node.id}
                  className={`repl-node ${node.status} ${expandedNode === node.id ? 'expanded' : ''} ${focusedNode === node.id ? 'focused' : ''}`}
                  draggable
                  onDragStart={() => { dragNodeRef.current = node.id; }}
                  onDragEnd={() => { dragNodeRef.current = null; }}
                  onDragOver={(event) => {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const source = dragNodeRef.current;
                    if (!source || source === node.id) return;
                    setNodeOrder((current) => {
                      const next = current.filter((id) => id !== source);
                      const targetIndex = next.indexOf(node.id);
                      next.splice(targetIndex, 0, source);
                      return next;
                    });
                  }}
                  onClick={() => {
                    setFocusedNode(node.id);
                    setExpandedNode((current) => (current === node.id ? null : node.id));
                  }}
                >
                  <div className="repl-node-header">
                    <div className="repl-node-title">
                      <span className="repl-node-ring" />
                      {node.label}
                    </div>
                    <div className="repl-node-meta">{node.meta}</div>
                  </div>
                  <div className="repl-node-summary">{node.summary}</div>
                  <div className={`repl-node-indicator ${node.status}`}>
                    <span />
                  </div>
                  {expandedNode === node.id && (
                    <div className="repl-node-body">
                      <div className="repl-node-signal">
                        <div className="repl-node-signal-label">Scrubbed state</div>
                        <div className="repl-node-signal-value">
                          {node.id === scrubPhase ? 'Focused on this step' : `Context: ${scrubPhase}`}
                        </div>
                      </div>
                      {node.id === 'tests' && (
                        <>
                          <div className="repl-node-list">
                            {(diagnostics.length > 0 ? diagnostics.slice(0, 3) : [
                              { file: 'tests/payment.spec.ts', line: 54, message: 'Timeout waiting for refund' },
                              { file: 'tests/checkout.spec.ts', line: 21, message: 'Selector not found' },
                            ]).map((item, index) => (
                              <button
                                key={`${item.file}-${item.line}-${index}`}
                                className="repl-node-item"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openFile(item.file, item.line);
                                }}
                              >
                                {toRelativePath(item.file)}:{item.line} · {item.message}
                              </button>
                            ))}
                          </div>
                          <div className="repl-node-actions">
                            <button className="ghost" onClick={(event) => { event.stopPropagation(); setTestExpanded((current) => !current); }}>
                              {testExpanded ? 'Collapse Output' : 'Inspect Output'}
                            </button>
                            <button className="ghost" onClick={(event) => { event.stopPropagation(); runTask('test'); }} disabled={!taskByGroup.get('test')}>
                              Rerun Failed Tests
                            </button>
                          </div>
                        </>
                      )}
                      {node.id !== 'tests' && (
                        <div className="repl-node-actions">
                          <button className="ghost" onClick={(event) => { event.stopPropagation(); runTask(node.id === 'build' ? 'build' : node.id === 'deploy' ? 'deploy' : 'build'); }}>
                            Execute {node.label}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
              {!hasWiredPipeline && <div className="repl-empty">No pipeline configured</div>}
            </div>
          </div>
          <div
            ref={drawerRef}
            className={`details-drawer ${drawerOpen ? 'open' : ''} ${drawerExpanded ? 'expanded' : ''}`}
            style={drawerStyle}
          >
            <div className="drawer-drag" onMouseDown={startDrawerDrag} onDoubleClick={toggleDrawerExpanded}>
              <div className="drawer-title">DETAILS</div>
              <div className="drawer-grip" />
              <div className="drawer-actions">
                <button
                  className="panel-icon"
                  onClick={(event) => {
                    event.stopPropagation();
                    toggleDrawerExpanded();
                  }}
                  onMouseDown={(event) => event.stopPropagation()}
                  title={drawerExpanded ? 'Restore' : 'Expand'}
                >
                  {drawerExpanded ? 'RST' : 'EXT'}
                </button>
                <button
                  className="panel-close"
                  onClick={(event) => {
                    event.stopPropagation();
                    setActiveRail('home');
                  }}
                  onMouseDown={(event) => event.stopPropagation()}
                  title="Close"
                >
                  x
                </button>
              </div>
            </div>
            <div className={`editor-split ${splitMode}`}>
              {renderEditorPane('primary', activePath, activeTab)}
              {splitMode !== 'single' && renderEditorPane('secondary', secondaryPath, secondaryTab)}
            </div>
          {renderBottomPanel()}
            <div
              className="drawer-resize"
              onMouseDown={startDrawerResize}
              title="Resize"
            />
          </div>
        </section>

        {showArtifacts && (
          <>
            <div
              className={`panel-resizer ${draggingPanel === 'artifacts' ? 'dragging' : ''}`}
              onMouseDown={(event) => {
                event.preventDefault();
                setDraggingPanel('artifacts');
              }}
            />
            <aside className="panel artifacts" ref={uiMode === 'forge' ? artifactsRef : undefined} style={{ width: artifactsWidth }}>
          <div className="panel-header">
            <span>ARTIFACTS</span>
          </div>
          <div className="panel-section">
            <div className="structure-group">
              <div className="section-label">Narratives</div>
              {diagnostics.length === 0 && pendingChanges.length === 0 && (snapshot?.recentFiles ?? []).length === 0 && (
                <div className="empty">No active artifact narrative</div>
              )}
              {diagnostics.length > 0 && (
                <div className="artifact-chain">
                  <div className="artifact-title">Test Failure</div>
                  <div className="artifact-step">Generated logs</div>
                  <button
                    className="artifact-link"
                    onClick={() => {
                      setBottomTab('tasks');
                      setActiveRail('tasks');
                    }}
                  >
                    Inspect execution output
                  </button>
                  <div className="artifact-step">Impacted artifacts</div>
                  <div className="artifact-list">
                    {diagnostics.slice(0, 2).map((item, index) => (
                      <button
                        key={`${item.file}-${item.line}-${index}`}
                        className="artifact-link"
                        onClick={() => openFile(item.file, item.line, item.column)}
                      >
                        {toRelativePath(item.file)}:{item.line}
                      </button>
                    ))}
                  </div>
                  <div className="artifact-step muted">Suggested fix</div>
                  <div className="artifact-muted">Awaiting Forgers</div>
                </div>
              )}
              {pendingChanges.length > 0 && (
                <div className="artifact-chain">
                  <div className="artifact-title">Pending Change</div>
                  <div className="artifact-step">Diff generated</div>
                  <button
                    className="artifact-link"
                    onClick={() => {
                      openGitDiff(pendingChanges[0].path, 'working');
                      setActiveRail('git');
                      setBottomTab('git');
                    }}
                  >
                    Open diff for {pendingChanges[0].path}
                  </button>
                  <div className="artifact-step">Impacted artifacts</div>
                  <div className="artifact-list">
                    {pendingChanges.slice(0, 2).map((entry) => (
                      <button
                        key={entry.path}
                        className="artifact-link"
                        onClick={() => openFile(entry.path)}
                      >
                        {entry.path}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {(snapshot?.recentFiles ?? []).length > 0 && (
                <div className="artifact-chain">
                  <div className="artifact-title">Recent Artifact</div>
                  <div className="artifact-step">Touched recently</div>
                  {(snapshot?.recentFiles ?? []).slice(0, 2).map((file) => (
                    <button
                      key={file.path}
                      className="artifact-link"
                      onClick={() => openFile(file.path)}
                    >
                      {toRelativePath(file.path)} · {formatAge(file.modifiedUnix)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
            </aside>
          </>
        )}
          </main>

          <footer className="actions-dock">
            <div className="dock-center">
              <button
                className={`dock-btn ${statusTone(buildStatus)}`}
                disabled={!taskByGroup.get('build')}
                onClick={() => runTask('build')}
              >
                BUILD
              </button>
              <button
                className={`dock-btn ${statusTone(testStatus)}`}
                disabled={!taskByGroup.get('test')}
                onClick={() => runTask('test')}
              >
                TEST
              </button>
              <button
                className={`dock-btn ${statusTone(deployStatus)}`}
                disabled={!taskByGroup.get('deploy')}
                onClick={() => runTask('deploy')}
              >
                DEPLOY
              </button>
              <button
                className={`dock-btn ${councilTask ? statusTone(statusForGroup('council')) : 'disabled'}`}
                disabled={!councilTask}
              >
                FORGERS
              </button>
            </div>
          </footer>
        </div>

        <div className={`ide-view ${uiMode === 'ide' ? 'active' : ''}`}>
          <div className="ide-root">
            <aside className="tool-window-bar">
              <button className={`tool-btn ${activeRail === 'explorer' ? 'active' : ''}`} onClick={() => handleRail('explorer')}>
                <span className="codicon codicon-files" />
              </button>
              <button className={`tool-btn ${activeRail === 'search' ? 'active' : ''}`} onClick={() => handleRail('search')}>
                <span className="codicon codicon-search" />
              </button>
              <button className={`tool-btn ${activeRail === 'git' ? 'active' : ''}`} onClick={() => handleRail('git')}>
                <span className="codicon codicon-source-control" />
              </button>
              <button className={`tool-btn ${activeRail === 'tasks' ? 'active' : ''}`} onClick={() => handleRail('tasks')}>
                <span className="codicon codicon-run" />
              </button>
              <button className={`tool-btn ${activeRail === 'debug' ? 'active' : ''}`} onClick={() => handleRail('debug')}>
                <span className="codicon codicon-debug-alt" />
              </button>
              <button className={`tool-btn ${activeRail === 'terminal' ? 'active' : ''}`} onClick={() => handleRail('terminal')}>
                <span className="codicon codicon-terminal" />
              </button>
            </aside>
            {showStructure && (
              <aside className="ide-project" ref={uiMode === 'ide' ? structureRef : undefined} style={{ width: structureWidth }}>
                <div className="panel-header">
                  <span>PROJECT</span>
                  <span className={`status-pill ${overallState}`}>{overallLabel}</span>
                </div>
                <div className="panel-section">
                  <div className="structure-group">
                    <div className="section-label">Project</div>
                    {files.length === 0 && <div className="empty">No files indexed</div>}
                    {files.length > 0 && (
                      <div className="file-list">
                        {files.slice(0, 20).map((file) => {
                          const displayPath = toRelativePath(file);
                          const isActive = activePath ? toRelativePath(activePath) === displayPath : false;
                          return (
                            <button
                              key={file}
                              className={`file-item ${isActive ? 'active' : ''}`}
                              onClick={() => openFile(file)}
                            >
                              <span className={`file-icon ${getFileIconClass(file)}`}></span>
                              <span className="file-name">{displayPath}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </aside>
            )}
            {showStructure && (
              <div
                className={`panel-resizer ${draggingPanel === 'structure' ? 'dragging' : ''}`}
                onMouseDown={(event) => {
                  event.preventDefault();
                  setDraggingPanel('structure');
                }}
              />
            )}
            <div className="ide-editor">
              <div className={`editor-split ${splitMode}`}>
                {renderEditorPane('primary', activePath, activeTab)}
                {splitMode !== 'single' && renderEditorPane('secondary', secondaryPath, secondaryTab)}
              </div>
              {renderBottomPanel()}
            </div>
            
          </div>
          <footer className="ide-statusbar">
            <div className="ide-status-left">
              <span className="status-pill">{overallLabel}</span>
              <span className="status-pill mono">{workspaceName}</span>
            </div>
            <div className="ide-status-right">
              {branchLabel && <span className="status-pill mono">{branchLabel}</span>}
            </div>
          </footer>
        </div>
      </div>

      {(quickOpenOpen || commandOpen) && (
        <div className="modal-backdrop" onClick={() => { setQuickOpenOpen(false); setCommandOpen(false); }}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <span className="modal-icon">{quickOpenOpen ? modKey : '>'}</span>
              <input
                className="modal-input"
                autoFocus
                placeholder={quickOpenOpen ? 'Search artifacts by name...' : 'Type a command...'}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    if (quickOpenOpen && filteredFiles.length > 0) {
                      openFile(filteredFiles[0]);
                      setQuickOpenOpen(false);
                    } else if (commandOpen && filteredCommands.length > 0) {
                      filteredCommands[0].action();
                      setCommandOpen(false);
                    }
                  }
                }}
              />
            </div>
            <div className="modal-list">
              {quickOpenOpen && filteredFiles.map((file, index) => (
                <button
                  key={file}
                  className={`modal-item ${index === 0 ? 'first' : ''}`}
                  onClick={() => { openFile(file); setQuickOpenOpen(false); }}
                >
                  <span className={`file-icon ${getFileIconClass(file)}`}></span>
                  <span className="modal-item-label">{file}</span>
                </button>
              ))}
              {commandOpen && filteredCommands.map((command, index) => (
                <button
                  key={command.id}
                  className={`modal-item ${index === 0 ? 'first' : ''}`}
                  onClick={() => {
                    command.action();
                    setCommandOpen(false);
                  }}
                >
                  <div className="modal-item-content">
                    <span className="modal-item-label">{command.label}</span>
                    {command.hint && <span className="modal-item-hint">{command.hint}</span>}
                  </div>
                  {command.shortcut && <kbd className="modal-shortcut">{command.shortcut}</kbd>}
                </button>
              ))}
              {quickOpenOpen && filteredFiles.length === 0 && query && (
                <div className="modal-empty">No files matching "{query}"</div>
              )}
              {commandOpen && filteredCommands.length === 0 && query && (
                <div className="modal-empty">No commands matching "{query}"</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
