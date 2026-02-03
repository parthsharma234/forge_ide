/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Forge IDE - Structure Panel
 *  Left panel showing workspace structure, branches, and actions
 *--------------------------------------------------------------------------------------------*/

import './structurePanel.css';
import { localize } from '../../../../nls.js';
import { Part } from '../../part.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { IStorageService } from '../../../../platform/storage/common/storage.js';
import { IWorkbenchLayoutService, Parts } from '../../../services/layout/browser/layoutService.js';
import { append, $, addDisposableListener, EventType } from '../../../../base/browser/dom.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IWorkspaceContextService, WorkbenchState } from '../../../../platform/workspace/common/workspace.js';
import { ISCMService, ISCMRepository } from '../../../contrib/scm/common/scm.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { basename, dirname } from '../../../../base/common/resources.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { Disposable, IDisposable } from '../../../../base/common/lifecycle.js';

export class StructurePanelPart extends Part {

	static readonly ID = 'workbench.parts.structurePanel';

	readonly minimumWidth: number = 240;
	readonly maximumWidth: number = 400;
	readonly minimumHeight: number = 0;
	readonly maximumHeight: number = Number.POSITIVE_INFINITY;

	private contentContainer: HTMLElement | undefined;
	private workspaceSection: HTMLElement | undefined;
	private structureSection: HTMLElement | undefined;
	private actionsSection: HTMLElement | undefined;
	private scmListener: IDisposable | undefined;

	constructor(
		@IThemeService themeService: IThemeService,
		@IStorageService storageService: IStorageService,
		@IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IWorkspaceContextService private readonly workspaceContextService: IWorkspaceContextService,
		@ISCMService private readonly scmService: ISCMService,
		@IFileService private readonly fileService: IFileService,
		@ICommandService private readonly commandService: ICommandService
	) {
		super(
			StructurePanelPart.ID,
			{ hasTitle: false },
			themeService,
			storageService,
			layoutService
		);

		this.registerListeners();
	}

	private registerListeners(): void {
		// Listen to SCM changes
		this._register(this.scmService.onDidAddRepository(() => this.updateStructure()));
		this._register(this.scmService.onDidRemoveRepository(() => this.updateStructure()));

		// Listen to workspace changes
		this._register(this.workspaceContextService.onDidChangeWorkspaceFolders(() => this.updateWorkspace()));
	}

	protected override createContentArea(parent: HTMLElement): HTMLElement {
		this.contentContainer = append(parent, $('.forge-structure-panel'));

		// Create header with logo
		this.createHeader();

		// Create workspace section
		this.workspaceSection = this.createSection('STRUCTURE');
		this.contentContainer.appendChild(this.workspaceSection);

		// Create structure tree section
		this.structureSection = append(this.workspaceSection, $('.forge-structure-content'));

		// Create actions section
		const actionsContainer = this.createSection('ACTIONS');
		this.contentContainer.appendChild(actionsContainer);
		this.actionsSection = append(actionsContainer, $('.forge-actions-content'));

		// Initial render
		this.updateWorkspace();
		this.updateStructure();
		this.updateActions();

		return this.contentContainer;
	}

	private createHeader(): void {
		if (!this.contentContainer) return;

		const header = append(this.contentContainer, $('.forge-structure-header'));

		// Logo - Forge Rune Symbol
		const logoContainer = append(header, $('.forge-structure-logo'));
		logoContainer.innerHTML = `<svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
			<path d="M16 2L4 9v14l12 7 12-7V9L16 2z" fill="#FF6B35"/>
			<path d="M16 6l8 4.5v9L16 24l-8-4.5v-9L16 6z" fill="#0A0A0A"/>
			<path d="M16 10l4 2.25v4.5L16 19l-4-2.25v-4.5L16 10z" fill="#FF6B35"/>
		</svg>`;

		// Title
		const title = append(header, $('.forge-structure-title'));
		title.textContent = 'STRUCTURE';
	}

	private createSection(title: string): HTMLElement {
		const section = $('.forge-structure-section');
		const header = append(section, $('.forge-section-header'));

		const arrow = append(header, $('.forge-section-arrow'));
		arrow.innerHTML = '&#9662;'; // Down arrow

		const titleEl = append(header, $('.forge-section-title'));
		titleEl.textContent = title;

		// Toggle collapse
		let collapsed = false;
		header.onclick = () => {
			collapsed = !collapsed;
			section.classList.toggle('collapsed', collapsed);
			arrow.innerHTML = collapsed ? '&#9656;' : '&#9662;';
		};

		return section;
	}

	private updateWorkspace(): void {
		if (!this.structureSection) return;

		this.structureSection.innerHTML = '';

		const workspace = this.workspaceContextService.getWorkspace();
		const folders = workspace.folders;

		if (folders.length === 0) {
			const empty = append(this.structureSection, $('.forge-empty-state'));
			empty.textContent = 'No workspace open';
			return;
		}

		// Get the primary folder
		const primaryFolder = folders[0];
		const workspaceName = basename(primaryFolder.uri);

		// Workspace card
		const workspaceCard = append(this.structureSection, $('.forge-workspace-card'));

		// Workspace icon and name
		const workspaceHeader = append(workspaceCard, $('.forge-workspace-header'));
		const icon = append(workspaceHeader, $('.forge-workspace-icon'));
		icon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
			<path d="M3 3h7l2 2h9a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/>
		</svg>`;

		const nameContainer = append(workspaceHeader, $('.forge-workspace-name-container'));
		const name = append(nameContainer, $('.forge-workspace-name'));
		name.textContent = workspaceName;

		// Tech badges (detect from package.json, etc.)
		this.detectTechStack(primaryFolder.uri).then(techStack => {
			if (techStack.length > 0) {
				const badges = append(nameContainer, $('.forge-tech-badges'));
				techStack.forEach(tech => {
					const badge = append(badges, $('.forge-tech-badge'));
					badge.textContent = tech;
				});
			}
		});

		// Branch info from SCM
		this.updateBranchInfo(workspaceCard);
	}

	private async detectTechStack(folderUri: any): Promise<string[]> {
		const techStack: string[] = [];

		try {
			// Check for package.json (Node.js/JavaScript)
			const packageJsonUri = folderUri.with({ path: folderUri.path + '/package.json' });
			const packageJsonStat = await this.fileService.exists(packageJsonUri);
			if (packageJsonStat) {
				techStack.push('Node');
				// Could parse package.json for more specific info
			}

			// Check for tsconfig.json (TypeScript)
			const tsconfigUri = folderUri.with({ path: folderUri.path + '/tsconfig.json' });
			const tsconfigStat = await this.fileService.exists(tsconfigUri);
			if (tsconfigStat) {
				techStack.push('TypeScript');
			}

			// Check for Cargo.toml (Rust)
			const cargoUri = folderUri.with({ path: folderUri.path + '/Cargo.toml' });
			const cargoStat = await this.fileService.exists(cargoUri);
			if (cargoStat) {
				techStack.push('Rust');
			}

			// Check for go.mod (Go)
			const goModUri = folderUri.with({ path: folderUri.path + '/go.mod' });
			const goModStat = await this.fileService.exists(goModUri);
			if (goModStat) {
				techStack.push('Go');
			}

			// Check for requirements.txt or pyproject.toml (Python)
			const requirementsUri = folderUri.with({ path: folderUri.path + '/requirements.txt' });
			const requirementsStat = await this.fileService.exists(requirementsUri);
			if (requirementsStat) {
				techStack.push('Python');
			}
		} catch (e) {
			// Ignore errors in tech detection
		}

		return techStack;
	}

	private updateBranchInfo(container: HTMLElement): void {
		const repositories = this.scmService.repositories;

		if (repositories.length === 0) {
			return;
		}

		const repo = repositories[0];
		const branchContainer = append(container, $('.forge-branch-info'));

		const branchIcon = append(branchContainer, $('.forge-branch-icon'));
		branchIcon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
			<line x1="6" y1="3" x2="6" y2="15"/>
			<circle cx="18" cy="6" r="3"/>
			<circle cx="6" cy="18" r="3"/>
			<path d="M18 9a9 9 0 0 1-9 9"/>
		</svg>`;

		const branchName = append(branchContainer, $('.forge-branch-name'));

		// Get branch from repository
		const provider = repo.provider;
		if (provider.historyProvider) {
			provider.historyProvider.get()?.then(historyProvider => {
				if (historyProvider?.currentHistoryItemGroup) {
					const currentItem = historyProvider.currentHistoryItemGroup.get();
					if (currentItem) {
						branchName.textContent = `Branch: ${currentItem.name || 'main'}`;
					}
				}
			});
		}

		branchName.textContent = 'Branch: main'; // Default fallback

		// Last activity
		const activity = append(branchContainer, $('.forge-branch-activity'));
		const dot = append(activity, $('.forge-activity-dot'));
		const text = append(activity, $('span'));
		text.textContent = 'Active now';
	}

	private updateStructure(): void {
		// This updates the tree structure - we can expand this later
		// For now, the workspace card handles the main display
	}

	private updateActions(): void {
		if (!this.actionsSection) return;

		this.actionsSection.innerHTML = '';

		const actions = [
			{ icon: 'play', label: 'Resume Activity', command: 'workbench.action.debug.continue' },
			{ icon: 'add', label: 'New Change', command: 'workbench.action.files.newUntitledFile' },
			{ icon: 'package', label: 'Open Artifact', command: 'workbench.action.quickOpen' }
		];

		actions.forEach(action => {
			const item = append(this.actionsSection!, $('.forge-action-item'));

			const icon = append(item, $('.forge-action-icon'));
			icon.innerHTML = this.getActionIcon(action.icon);

			const label = append(item, $('.forge-action-label'));
			label.textContent = action.label;

			item.onclick = () => {
				this.commandService.executeCommand(action.command);
			};
		});
	}

	private getActionIcon(name: string): string {
		const icons: Record<string, string> = {
			'play': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="5 3 19 12 5 21 5 3"/></svg>`,
			'add': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
			'package': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16.5 9.4l-9-5.19M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>`
		};
		return icons[name] || '';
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
			type: Parts.STRUCTURE_PANEL_PART
		};
	}
}
