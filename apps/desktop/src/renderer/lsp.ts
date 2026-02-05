import * as monaco from 'monaco-editor';
import type { ForgeAPI } from '../preload/index';
import type {
  CompletionItem,
  CompletionList,
  Diagnostic,
  DiagnosticSeverity,
  Hover,
  SymbolInformation,
  Location,
  LocationLink,
  MarkupContent,
  Position,
  Range,
  TextEdit,
  WorkspaceEdit,
} from 'vscode-languageserver-protocol';

type ForgeApi = ForgeAPI;

type PendingRequest = {
  resolve: (value: any) => void;
  reject: (error: any) => void;
};

type LspMessage = {
  languageId: string;
  message: any;
};

const completionKindMap: Record<number, monaco.languages.CompletionItemKind> = {
  1: monaco.languages.CompletionItemKind.Text,
  2: monaco.languages.CompletionItemKind.Method,
  3: monaco.languages.CompletionItemKind.Function,
  4: monaco.languages.CompletionItemKind.Constructor,
  5: monaco.languages.CompletionItemKind.Field,
  6: monaco.languages.CompletionItemKind.Variable,
  7: monaco.languages.CompletionItemKind.Class,
  8: monaco.languages.CompletionItemKind.Interface,
  9: monaco.languages.CompletionItemKind.Module,
  10: monaco.languages.CompletionItemKind.Property,
  11: monaco.languages.CompletionItemKind.Unit,
  12: monaco.languages.CompletionItemKind.Value,
  13: monaco.languages.CompletionItemKind.Enum,
  14: monaco.languages.CompletionItemKind.Keyword,
  15: monaco.languages.CompletionItemKind.Snippet,
  16: monaco.languages.CompletionItemKind.Color,
  17: monaco.languages.CompletionItemKind.File,
  18: monaco.languages.CompletionItemKind.Reference,
  19: monaco.languages.CompletionItemKind.Folder,
  20: monaco.languages.CompletionItemKind.EnumMember,
  21: monaco.languages.CompletionItemKind.Constant,
  22: monaco.languages.CompletionItemKind.Struct,
  23: monaco.languages.CompletionItemKind.Event,
  24: monaco.languages.CompletionItemKind.Operator,
  25: monaco.languages.CompletionItemKind.TypeParameter,
};

const lspSeverityMap: Record<DiagnosticSeverity, monaco.MarkerSeverity> = {
  1: monaco.MarkerSeverity.Error,
  2: monaco.MarkerSeverity.Warning,
  3: monaco.MarkerSeverity.Info,
  4: monaco.MarkerSeverity.Hint,
};

const toLspPosition = (position: monaco.Position): Position => ({
  line: position.lineNumber - 1,
  character: position.column - 1,
});

const toLspRange = (range: monaco.Range): Range => ({
  start: { line: range.startLineNumber - 1, character: range.startColumn - 1 },
  end: { line: range.endLineNumber - 1, character: range.endColumn - 1 },
});

const toMonacoRange = (range: Range): monaco.Range =>
  new monaco.Range(range.start.line + 1, range.start.character + 1, range.end.line + 1, range.end.character + 1);

const toMonacoEdits = (edits: TextEdit[]): monaco.editor.ISingleEditOperation[] =>
  edits.map((edit) => ({
    range: toMonacoRange(edit.range),
    text: edit.newText,
  }));

const getMarkupText = (content: MarkupContent | string | Array<string | MarkupContent>): string => {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((item) => (typeof item === 'string' ? item : item.value)).join('\n');
  return content.value;
};

const toFileUri = (filePath: string | null): string | null => {
  if (!filePath) return null;
  return monaco.Uri.file(filePath).toString();
};

const getServerId = (languageId: string): string | null => {
  if (languageId === 'typescript' || languageId === 'javascript') return 'tsserver';
  if (languageId === 'json') return 'json';
  if (languageId === 'markdown') return 'markdown';
  if (languageId === 'yaml') return 'yaml';
  return null;
};

class LspClient {
  private forge: ForgeApi;
  private serverId: string;
  private workspaceRoot: string | null;
  private pending = new Map<number, PendingRequest>();
  private nextId = 0;
  private initialized = false;
  private initializing: Promise<void> | null = null;

  constructor(forge: ForgeApi, serverId: string, workspaceRoot: string | null) {
    this.forge = forge;
    this.serverId = serverId;
    this.workspaceRoot = workspaceRoot;
  }

  updateWorkspaceRoot(root: string | null): void {
    this.workspaceRoot = root;
  }

  async ensureStarted(): Promise<void> {
    await this.forge.lspStart(this.serverId);
    if (!this.initialized) {
      if (!this.initializing) {
        this.initializing = this.initialize();
      }
      await this.initializing;
    }
  }

  handleMessage(message: any): void {
    if (message.id !== undefined && (message.result !== undefined || message.error !== undefined) && !message.method) {
      const pending = this.pending.get(message.id);
      if (pending) {
        this.pending.delete(message.id);
        if (message.error) pending.reject(message.error);
        else pending.resolve(message.result);
      }
      return;
    }

    if (message.method && message.id !== undefined) {
      this.handleServerRequest(message.id, message.method, message.params);
      return;
    }

    if (message.method) {
      this.handleServerNotification(message.method, message.params);
    }
  }

  async sendRequest(method: string, params: any): Promise<any> {
    await this.ensureStarted();
    const id = ++this.nextId;
    const request = { jsonrpc: '2.0', id, method, params };
    await this.forge.lspSend(this.serverId, request);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
  }

  async sendNotification(method: string, params: any): Promise<void> {
    await this.ensureStarted();
    const notification = { jsonrpc: '2.0', method, params };
    await this.forge.lspSend(this.serverId, notification);
  }

  private async initialize(): Promise<void> {
    const rootUri = toFileUri(this.workspaceRoot);
    const params = {
      processId: null,
      rootUri,
      workspaceFolders: rootUri ? [{ uri: rootUri, name: this.workspaceRoot?.split(/[\\/]/).pop() ?? 'Workspace' }] : [],
      capabilities: {
        textDocument: {
          completion: { completionItem: { snippetSupport: true } },
          hover: {},
          definition: {},
          references: {},
          rename: { prepareSupport: true },
          formatting: {},
        },
        workspace: { configuration: true, workspaceFolders: true },
      },
      clientInfo: { name: 'Forge', version: '1.0' },
    };
    await this.sendRequest('initialize', params);
    await this.sendNotification('initialized', {});
    this.initialized = true;
  }

  private async handleServerRequest(id: number, method: string, params: any): Promise<void> {
    let result: any = null;
    if (method === 'workspace/configuration') {
      const items = Array.isArray(params?.items) ? params.items : [];
      result = items.map(() => ({}));
    } else if (method === 'workspace/workspaceFolders') {
      const rootUri = toFileUri(this.workspaceRoot);
      result = rootUri ? [{ uri: rootUri, name: this.workspaceRoot?.split(/[\\/]/).pop() ?? 'Workspace' }] : [];
    } else if (method === 'window/showMessageRequest') {
      result = null;
    } else if (method === 'client/registerCapability') {
      result = null;
    }
    await this.forge.lspSend(this.serverId, { jsonrpc: '2.0', id, result });
  }

  private handleServerNotification(method: string, params: any): void {
    if (method === 'textDocument/publishDiagnostics') {
      const uri = params?.uri as string;
      const diagnostics = (params?.diagnostics ?? []) as Diagnostic[];
      const model = monaco.editor.getModel(monaco.Uri.parse(uri));
      if (!model) return;
      const markers = diagnostics.map((diag) => ({
        severity: lspSeverityMap[diag.severity ?? 3],
        message: diag.message,
        startLineNumber: diag.range.start.line + 1,
        startColumn: diag.range.start.character + 1,
        endLineNumber: diag.range.end.line + 1,
        endColumn: diag.range.end.character + 1,
        source: diag.source ?? 'LSP',
      }));
      monaco.editor.setModelMarkers(model, this.serverId, markers);
    }
  }
}

export class LspManager {
  private forge: ForgeApi;
  private workspaceRoot: string | null;
  private clients = new Map<string, LspClient>();
  private disposables: monaco.IDisposable[] = [];

  constructor(forge: ForgeApi, workspaceRoot: string | null) {
    this.forge = forge;
    this.workspaceRoot = workspaceRoot;
  }

  setWorkspaceRoot(root: string | null): void {
    this.workspaceRoot = root;
    this.clients.forEach((client) => client.updateWorkspaceRoot(root));
  }

  attach(): void {
    const attachModel = (model: monaco.editor.ITextModel) => {
      const languageId = model.getLanguageId();
      const serverId = getServerId(languageId);
      if (!serverId) return;
      const client = this.getClient(serverId);
      void client.sendNotification('textDocument/didOpen', {
        textDocument: {
          uri: model.uri.toString(),
          languageId,
          version: model.getVersionId(),
          text: model.getValue(),
        },
      });
      const changeDisposable = model.onDidChangeContent(() => {
        void client.sendNotification('textDocument/didChange', {
          textDocument: { uri: model.uri.toString(), version: model.getVersionId() },
          contentChanges: [{ text: model.getValue() }],
        });
      });
      const disposeDisposable = model.onWillDispose(() => {
        void client.sendNotification('textDocument/didClose', { textDocument: { uri: model.uri.toString() } });
        changeDisposable.dispose();
        disposeDisposable.dispose();
      });
    };

    const modelDisposable = monaco.editor.onDidCreateModel((model) => attachModel(model));
    this.disposables.push(modelDisposable);

    monaco.editor.getModels().forEach((model) => attachModel(model));

    const lspListener = this.forge.onLspMessage((payload: LspMessage) => {
      const client = this.clients.get(payload.languageId);
      if (client) client.handleMessage(payload.message);
    });

    this.disposables.push({ dispose: lspListener });
    this.registerProviders();
  }

  dispose(): void {
    this.disposables.forEach((disposable) => disposable.dispose());
    this.disposables = [];
  }

  async workspaceSymbols(query: string): Promise<SymbolInformation[]> {
    const client = this.getClient('tsserver');
    await client.ensureStarted();
    const response = await client.sendRequest('workspace/symbol', { query });
    return Array.isArray(response) ? response : [];
  }

  private getClient(serverId: string): LspClient {
    const existing = this.clients.get(serverId);
    if (existing) return existing;
    const client = new LspClient(this.forge, serverId, this.workspaceRoot);
    this.clients.set(serverId, client);
    return client;
  }

  private registerProviders(): void {
    const languages = ['typescript', 'javascript', 'json', 'markdown', 'yaml'];
    languages.forEach((languageId) => {
      const serverId = getServerId(languageId);
      if (!serverId) return;
      const client = this.getClient(serverId);
      const completionProvider = monaco.languages.registerCompletionItemProvider(languageId, {
        triggerCharacters: ['.', '"', ':', '<', '/', ' '],
        provideCompletionItems: async (model, position) => {
          await client.ensureStarted();
          const response = await client.sendRequest('textDocument/completion', {
            textDocument: { uri: model.uri.toString() },
            position: toLspPosition(position),
          });
          const list = (response?.items ? response : { items: response ?? [] }) as CompletionList;
          const suggestions = (list.items ?? []).map((item: CompletionItem) => ({
            label: item.label,
            kind: completionKindMap[item.kind ?? 1] ?? monaco.languages.CompletionItemKind.Text,
            insertText: item.insertText ?? item.label,
            detail: item.detail,
            documentation: item.documentation ? getMarkupText(item.documentation as any) : undefined,
          }));
          return { suggestions };
        },
      });

      const hoverProvider = monaco.languages.registerHoverProvider(languageId, {
        provideHover: async (model, position) => {
          await client.ensureStarted();
          const hover = (await client.sendRequest('textDocument/hover', {
            textDocument: { uri: model.uri.toString() },
            position: toLspPosition(position),
          })) as Hover | null;
          if (!hover) return null;
          return {
            contents: [{ value: getMarkupText(hover.contents as any) }],
            range: hover.range ? toMonacoRange(hover.range) : undefined,
          };
        },
      });

      const definitionProvider = monaco.languages.registerDefinitionProvider(languageId, {
        provideDefinition: async (model, position) => {
          await client.ensureStarted();
          const response = await client.sendRequest('textDocument/definition', {
            textDocument: { uri: model.uri.toString() },
            position: toLspPosition(position),
          });
          const locations = Array.isArray(response) ? response : response ? [response] : [];
          return locations.map((loc: Location | LocationLink) => {
            const uri = 'targetUri' in loc ? loc.targetUri : loc.uri;
            const range = 'targetSelectionRange' in loc ? loc.targetSelectionRange : loc.range;
            return {
              uri: monaco.Uri.parse(uri),
              range: toMonacoRange(range),
            };
          });
        },
      });

      const referenceProvider = monaco.languages.registerReferenceProvider(languageId, {
        provideReferences: async (model, position) => {
          await client.ensureStarted();
          const response = await client.sendRequest('textDocument/references', {
            textDocument: { uri: model.uri.toString() },
            position: toLspPosition(position),
            context: { includeDeclaration: true },
          });
          const locations = Array.isArray(response) ? response : [];
          return locations.map((loc: Location) => ({
            uri: monaco.Uri.parse(loc.uri),
            range: toMonacoRange(loc.range),
          }));
        },
      });

      const renameProvider = monaco.languages.registerRenameProvider(languageId, {
        provideRenameEdits: async (model, position, newName) => {
          await client.ensureStarted();
          const response = (await client.sendRequest('textDocument/rename', {
            textDocument: { uri: model.uri.toString() },
            position: toLspPosition(position),
            newName,
          })) as WorkspaceEdit | null;
          if (!response) return null;
          const edits: monaco.languages.WorkspaceEdit = { edits: [] };
          if (response.changes) {
            Object.entries(response.changes).forEach(([uri, textEdits]) => {
              edits.edits!.push({
                resource: monaco.Uri.parse(uri),
                edits: toMonacoEdits(textEdits),
              });
            });
          }
          return edits;
        },
      });

      const formatProvider = monaco.languages.registerDocumentFormattingEditProvider(languageId, {
        provideDocumentFormattingEdits: async (model) => {
          await client.ensureStarted();
          const response = (await client.sendRequest('textDocument/formatting', {
            textDocument: { uri: model.uri.toString() },
            options: { tabSize: model.getOptions().tabSize, insertSpaces: model.getOptions().insertSpaces },
          })) as TextEdit[] | null;
          if (!response) return [];
          return response.map((edit) => ({
            range: toMonacoRange(edit.range),
            text: edit.newText,
          }));
        },
      });

      this.disposables.push(completionProvider, hoverProvider, definitionProvider, referenceProvider, renameProvider, formatProvider);
    });
  }
}
