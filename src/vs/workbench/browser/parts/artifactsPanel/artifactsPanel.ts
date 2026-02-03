/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Forge IDE - Artifacts Panel
 *  Right panel showing recent files, TODOs, and pending changes
 *--------------------------------------------------------------------------------------------*/

import './artifactsPanel.css';
import { localize } from '../../../../nls.js';
import { Part } from '../../part.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { IStorageService } from '../../../../platform/storage/common/storage.js';
import { IWorkbenchLayoutService, Parts } from '../../../services/layout/browser/layoutService.js';
import { append, $, addDisposableListener, EventType } from '../../../../base/browser/dom.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { ISCMService } from '../../../contrib/scm/common/scm.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
import { ISearchService, QueryType, ISearchQuery } from '../../../services/search/common/search.js';
import { basename } from '../../../../base/common/resources.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { EditorsOrder } from '../../../common/editor.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { URI } from '../../../../base/common/uri.js';
import { RunOnceScheduler } from '../../../../base/common/async.js';

interface TodoItem {
	file: string;
	line: number;
	text: string;
	uri: URI;
}

interface PendingChange {
	file: string;
	additions: number;
	deletions: number;
	status: 'modified' | 'added' | 'deleted' | 'renamed';
	uri: URI;
}

export class ArtifactsPanelPart extends Part {

	static readonly ID = 'workbench.parts.artifactsPanel';

	readonly minimumWidth: number = 260;
	readonly maximumWidth: number = 400;
	readonly minimumHeight: number = 0;
	readonly maximumHeight: number = Number.POSITIVE_INFINITY;

	private contentContainer: HTMLElement | undefined;
	private recentFilesSection: HTMLElement | undefined;
	private todosSection: HTMLElement | undefined;
	private pendingChangesSection: HTMLElement | undefined;

	private refreshScheduler: RunOnceScheduler;
	private todos: TodoItem[] = [];
	private pendingChanges: PendingChange[] = [];

	constructor(
		@IThemeService themeService: IThemeService,
		@IStorageService storageService: IStorageService,
		@IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IEditorService private readonly editorService: IEditorService,
		@ISCMService private readonly scmService: ISCMService,
		@IWorkspaceContextService private readonly workspaceContextService: IWorkspaceContextService,
		@ICommandService private readonly commandService: ICommandService,
		@IFileService private readonly fileService: IFileService
	) {
		super(
			ArtifactsPanelPart.ID,
			{ hasTitle: false },
			themeService,
			storageService,
			layoutService
		);

		// Refresh periodically
		this.refreshScheduler = this._register(new RunOnceScheduler(() => {
			this.updatePendingChanges();
			this.refreshScheduler.schedule(30000); // Refresh every 30s
		}, 5000));

		this.registerListeners();
	}

	private registerListeners(): void {
		// Listen to editor changes
		this._register(this.editorService.onDidActiveEditorChange(() => {
			this.updateRecentFiles();
		}));

		// Listen to SCM changes
		this._register(this.scmService.onDidAddRepository(() => this.updatePendingChanges()));
		this._register(this.scmService.onDidRemoveRepository(() => this.updatePendingChanges()));

		// Start refresh scheduler
		this.refreshScheduler.schedule();
	}

	protected override createContentArea(parent: HTMLElement): HTMLElement {
		this.contentContainer = append(parent, $('.forge-artifacts-panel'));

		// Header
		this.createHeader();

		// Recent Files Section
		const recentContainer = this.createSection('Recent Files');
		this.contentContainer.appendChild(recentContainer);
		this.recentFilesSection = append(recentContainer, $('.forge-section-content'));

		// TODOs Section
		const todosContainer = this.createSection('TODOs');
		this.contentContainer.appendChild(todosContainer);
		this.todosSection = append(todosContainer, $('.forge-section-content'));

		// Pending Changes Section
		const pendingContainer = this.createSection('Pending Changes');
		this.contentContainer.appendChild(pendingContainer);
		this.pendingChangesSection = append(pendingContainer, $('.forge-section-content'));

		// Commit Button
		this.createCommitButton();

		// Initial render
		this.updateRecentFiles();
		this.scanForTodos();
		this.updatePendingChanges();

		return this.contentContainer;
	}

	private createHeader(): void {
		if (!this.contentContainer) return;

		const header = append(this.contentContainer, $('.forge-artifacts-header'));
		const title = append(header, $('.forge-artifacts-title'));
		title.textContent = 'ARTIFACTS';

		const refreshBtn = append(header, $('.forge-refresh-btn'));
		refreshBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
			<polyline points="23 4 23 10 17 10"/>
			<polyline points="1 20 1 14 7 14"/>
			<path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
		</svg>`;
		refreshBtn.title = 'Refresh';
		refreshBtn.onclick = () => {
			this.updateRecentFiles();
			this.scanForTodos();
			this.updatePendingChanges();
		};
	}

	private createSection(title: string): HTMLElement {
		const section = $('.forge-artifacts-section');
		const header = append(section, $('.forge-artifacts-section-header'));

		const arrow = append(header, $('.forge-section-arrow'));
		arrow.innerHTML = '&#9662;';

		const titleEl = append(header, $('.forge-section-title'));
		titleEl.textContent = title;

		let collapsed = false;
		header.onclick = () => {
			collapsed = !collapsed;
			section.classList.toggle('collapsed', collapsed);
			arrow.innerHTML = collapsed ? '&#9656;' : '&#9662;';
		};

		return section;
	}

	private updateRecentFiles(): void {
		if (!this.recentFilesSection) return;

		this.recentFilesSection.innerHTML = '';

		// Get recent editors
		const editors = this.editorService.getEditors(EditorsOrder.MOST_RECENTLY_ACTIVE, { excludeSticky: false });
		const recentEditors = editors.slice(0, 5);

		if (recentEditors.length === 0) {
			const empty = append(this.recentFilesSection, $('.forge-empty-state'));
			empty.textContent = 'No recent files';
			return;
		}

		recentEditors.forEach((editorIdentifier, index) => {
			const editor = editorIdentifier.editor;
			const resource = editor.resource;

			if (!resource) return;

			const item = append(this.recentFilesSection!, $('.forge-recent-file'));

			const icon = append(item, $('.forge-file-icon'));
			icon.innerHTML = this.getFileIcon(resource.path);

			const info = append(item, $('.forge-file-info'));
			const name = append(info, $('.forge-file-name'));
			name.textContent = basename(resource);

			const path = append(info, $('.forge-file-path'));
			path.textContent = this.getRelativePath(resource);

			item.onclick = () => {
				this.editorService.openEditor(editor);
			};
		});
	}

	private async scanForTodos(): Promise<void> {
		if (!this.todosSection) return;

		this.todosSection.innerHTML = '';

		// Simple TODO detection - in a real implementation, you'd use the search service
		// For now, we'll show placeholder that can be expanded
		const workspace = this.workspaceContextService.getWorkspace();
		const folders = workspace.folders;

		if (folders.length === 0) {
			const empty = append(this.todosSection, $('.forge-empty-state'));
			empty.textContent = 'No TODOs found';
			return;
		}

		// Show some sample TODOs - in production, you'd scan files
		// We'll scan a few common locations for TODO comments
		const sampleTodos: TodoItem[] = [];

		try {
			// Look for TODOs in recently opened files
			const editors = this.editorService.getEditors(EditorsOrder.MOST_RECENTLY_ACTIVE);

			for (const editorId of editors.slice(0, 10)) {
				const resource = editorId.editor.resource;
				if (!resource) continue;

				try {
					const content = await this.fileService.readFile(resource);
					const text = content.value.toString();
					const lines = text.split('\n');

					lines.forEach((line, index) => {
						const todoMatch = line.match(/\/\/\s*(TODO|FIXME|HACK|XXX)[:.]?\s*(.+)/i);
						if (todoMatch) {
							sampleTodos.push({
								file: basename(resource),
								line: index + 1,
								text: todoMatch[2].trim(),
								uri: resource
							});
						}
					});
				} catch (e) {
					// File might not be readable
				}
			}
		} catch (e) {
			// Ignore errors
		}

		this.todos = sampleTodos.slice(0, 10); // Limit to 10

		if (this.todos.length === 0) {
			const empty = append(this.todosSection, $('.forge-empty-state'));
			empty.textContent = 'No TODOs found';
			return;
		}

		this.todos.forEach(todo => {
			const item = append(this.todosSection!, $('.forge-todo-item'));

			const checkbox = append(item, $('.forge-todo-checkbox'));

			const content = append(item, $('.forge-todo-content'));

			const location = append(content, $('.forge-todo-location'));
			location.textContent = `[${todo.file}:${todo.line}]`;

			const text = append(content, $('.forge-todo-text'));
			text.textContent = todo.text;

			item.onclick = () => {
				this.commandService.executeCommand('vscode.open', todo.uri, {
					selection: { startLineNumber: todo.line, startColumn: 1 }
				});
			};
		});
	}

	private updatePendingChanges(): void {
		if (!this.pendingChangesSection) return;

		this.pendingChangesSection.innerHTML = '';

		const repositories = this.scmService.repositories;

		if (repositories.length === 0) {
			const empty = append(this.pendingChangesSection, $('.forge-empty-state'));
			empty.textContent = 'No pending changes';
			return;
		}

		// Get changes from SCM
		let hasChanges = false;

		repositories.forEach(repo => {
			const provider = repo.provider;
			const groups = provider.groups;

			groups.forEach(group => {
				group.resources.forEach(resource => {
					hasChanges = true;

					const item = append(this.pendingChangesSection!, $('.forge-change-item'));

					const icon = append(item, $('.forge-change-icon'));
					icon.classList.add(this.getChangeStatusClass(resource.decorations.tooltip || ''));
					icon.innerHTML = this.getChangeIcon(resource.decorations.tooltip || '');

					const info = append(item, $('.forge-change-info'));
					const name = append(info, $('.forge-change-name'));
					name.textContent = basename(resource.sourceUri);

					const stats = append(item, $('.forge-change-stats'));
					// Stats would come from diff - showing placeholder
					const additions = append(stats, $('.forge-stat-add'));
					additions.textContent = '+';
					const deletions = append(stats, $('.forge-stat-del'));
					deletions.textContent = '-';

					item.onclick = () => {
						resource.open(false);
					};
				});
			});
		});

		if (!hasChanges) {
			const empty = append(this.pendingChangesSection, $('.forge-empty-state'));
			empty.textContent = 'No pending changes';
		}

		// Show last edited time if we have changes
		if (hasChanges) {
			const footer = append(this.pendingChangesSection, $('.forge-changes-footer'));
			const time = append(footer, $('.forge-changes-time'));
			time.textContent = 'Last edited just now';

			const viewDiff = append(footer, $('.forge-view-diff'));
			viewDiff.textContent = 'View Diff';
			viewDiff.onclick = (e) => {
				e.stopPropagation();
				this.commandService.executeCommand('git.openChange');
			};
		}
	}

	private createCommitButton(): void {
		if (!this.contentContainer) return;

		const buttonContainer = append(this.contentContainer, $('.forge-commit-container'));
		const button = append(buttonContainer, $('button.forge-commit-button'));
		button.textContent = 'Commit';
		button.onclick = () => {
			this.commandService.executeCommand('git.commit');
		};
	}

	private getFileIcon(path: string): string {
		const ext = path.split('.').pop()?.toLowerCase() || '';
		const icons: Record<string, string> = {
			'ts': `<svg viewBox="0 0 24 24" fill="#3178C6"><rect width="24" height="24" rx="2"/><text x="3" y="17" fill="white" font-size="10" font-weight="bold">TS</text></svg>`,
			'tsx': `<svg viewBox="0 0 24 24" fill="#3178C6"><rect width="24" height="24" rx="2"/><text x="1" y="17" fill="white" font-size="9" font-weight="bold">TSX</text></svg>`,
			'js': `<svg viewBox="0 0 24 24" fill="#F7DF1E"><rect width="24" height="24" rx="2"/><text x="4" y="17" fill="black" font-size="10" font-weight="bold">JS</text></svg>`,
			'json': `<svg viewBox="0 0 24 24" fill="#F7DF1E"><rect width="24" height="24" rx="2"/><text x="1" y="17" fill="black" font-size="8" font-weight="bold">{ }</text></svg>`,
			'css': `<svg viewBox="0 0 24 24" fill="#264DE4"><rect width="24" height="24" rx="2"/><text x="1" y="17" fill="white" font-size="9" font-weight="bold">CSS</text></svg>`,
			'html': `<svg viewBox="0 0 24 24" fill="#E34F26"><rect width="24" height="24" rx="2"/><text x="0" y="17" fill="white" font-size="7" font-weight="bold">HTML</text></svg>`,
			'md': `<svg viewBox="0 0 24 24" fill="#083FA1"><rect width="24" height="24" rx="2"/><text x="1" y="17" fill="white" font-size="9" font-weight="bold">MD</text></svg>`,
		};

		return icons[ext] || `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
			<path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/>
			<polyline points="13 2 13 9 20 9"/>
		</svg>`;
	}

	private getRelativePath(uri: URI): string {
		const workspace = this.workspaceContextService.getWorkspace();
		if (workspace.folders.length === 0) return uri.path;

		const workspaceRoot = workspace.folders[0].uri.path;
		if (uri.path.startsWith(workspaceRoot)) {
			return uri.path.substring(workspaceRoot.length + 1);
		}
		return uri.path;
	}

	private getChangeStatusClass(tooltip: string): string {
		const lower = tooltip.toLowerCase();
		if (lower.includes('modified') || lower.includes('changed')) return 'modified';
		if (lower.includes('added') || lower.includes('untracked') || lower.includes('new')) return 'added';
		if (lower.includes('deleted') || lower.includes('removed')) return 'deleted';
		if (lower.includes('renamed')) return 'renamed';
		return 'modified';
	}

	private getChangeIcon(tooltip: string): string {
		const status = this.getChangeStatusClass(tooltip);
		const icons: Record<string, string> = {
			'modified': `<svg viewBox="0 0 24 24" fill="none" stroke="#F59E0B" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
			'added': `<svg viewBox="0 0 24 24" fill="none" stroke="#10B981" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>`,
			'deleted': `<svg viewBox="0 0 24 24" fill="none" stroke="#EF4444" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="8" y1="12" x2="16" y2="12"/></svg>`,
			'renamed': `<svg viewBox="0 0 24 24" fill="none" stroke="#8B5CF6" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`
		};
		return icons[status] || icons['modified'];
	}

	override layout(width: number, height: number, top: number, left: number): void {
		super.layout(width, height, top, left);

		if (this.contentContainer) {
			this.contentContainer.style.width = `${width}px`;
			this.contentContainer.style.height = `${height}px`;
		}
	}

	toJSON(): object {
		return {
			type: Parts.ARTIFACTS_PANEL_PART
		};
	}
}
