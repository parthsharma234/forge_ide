/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Forge IDE - Context Rail Part
 *  Left rail with recent files, intent actions, and actors
 *--------------------------------------------------------------------------------------------*/

import './contextRail.css';
import { localize } from '../../../../nls.js';
import { Part } from '../../part.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { IStorageService } from '../../../../platform/storage/common/storage.js';
import { IWorkbenchLayoutService, Parts } from '../../../services/layout/browser/layoutService.js';
import { Dimension, append, $ } from '../../../../base/browser/dom.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { IDisposable } from '../../../../base/common/lifecycle.js';

export class ContextRailPart extends Part {

	static readonly ID = 'workbench.parts.contextRail';

	//#region IView

	readonly minimumWidth: number = 200;
	readonly maximumWidth: number = 300;
	readonly minimumHeight: number = 0;
	readonly maximumHeight: number = Number.POSITIVE_INFINITY;

	//#endregion

	private contentContainer: HTMLElement | undefined;
	private recentFilesSection: HTMLElement | undefined;
	private intentActionsSection: HTMLElement | undefined;
	private actorsSection: HTMLElement | undefined;

	constructor(
		@IThemeService themeService: IThemeService,
		@IStorageService storageService: IStorageService,
		@IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IEditorService private readonly editorService: IEditorService
	) {
		super(
			ContextRailPart.ID,
			{ hasTitle: false },
			themeService,
			storageService,
			layoutService
		);

		this.registerListeners();
	}

	private registerListeners(): void {
		// Listen to editor changes to update recent files
		this._register(this.editorService.onDidActiveEditorChange(() => {
			this.updateRecentFiles();
		}));
	}

	protected override createContentArea(parent: HTMLElement): HTMLElement {
		this.contentContainer = append(parent, $('.forge-context-rail'));

		// Create Recent Files Section
		this.recentFilesSection = this.createSection(
			this.contentContainer,
			'forge-recent-files-section',
			localize('recentFiles', 'RECENT')
		);

		// Create Intent Actions Section
		this.intentActionsSection = this.createSection(
			this.contentContainer,
			'forge-intent-actions-section',
			localize('intentActions', 'ACTIONS')
		);

		// Create Actors Section
		this.actorsSection = this.createSection(
			this.contentContainer,
			'forge-actors-section',
			localize('actors', 'ACTORS')
		);

		// Initial render
		this.updateRecentFiles();
		this.updateIntentActions();
		this.updateActors();

		return this.contentContainer;
	}

	private createSection(parent: HTMLElement, className: string, title: string): HTMLElement {
		const section = append(parent, $('.forge-context-section'));
		const header = append(section, $('.forge-context-section-header'));
		header.textContent = title;

		const content = append(section, $(`.${className}`));
		return content;
	}

	private updateRecentFiles(): void {
		if (!this.recentFilesSection) {
			return;
		}

		// Clear existing content
		this.recentFilesSection.innerHTML = '';

		// Get recent editors (simplified for now - will enhance later)
		const recentFiles = append(this.recentFilesSection, $('.forge-recent-files'));

		// Mock data for demonstration
		const mockFiles = [
			{ name: 'contextRailPart.ts', time: '2m ago', icon: '📄' },
			{ name: 'stateHudPart.ts', time: '5m ago', icon: '📄' },
			{ name: 'commandSurface.ts', time: '12m ago', icon: '📄' },
			{ name: 'forge-design-system.css', time: '30m ago', icon: '🎨' },
			{ name: 'layout.ts', time: '1h ago', icon: '📄' }
		];

		mockFiles.forEach(file => {
			const item = append(recentFiles, $('.forge-recent-file-item'));

			const icon = append(item, $('.forge-recent-file-icon'));
			icon.textContent = file.icon;

			const name = append(item, $('.forge-recent-file-name'));
			name.textContent = file.name;

			const time = append(item, $('.forge-recent-file-time'));
			time.textContent = file.time;

			item.onclick = () => {
				// TODO: Open file
			};
		});
	}

	private updateIntentActions(): void {
		if (!this.intentActionsSection) {
			return;
		}

		this.intentActionsSection.innerHTML = '';

		const actions = append(this.intentActionsSection, $('.forge-intent-actions'));

		// Mock intent actions
		const mockActions = [
			{ label: 'Search Project', icon: '🔍', kbd: '⌘K' },
			{ label: 'Debug File', icon: '🐛', kbd: 'F5' },
			{ label: 'Run Build', icon: '🔨', kbd: '⌘B' },
			{ label: 'Deploy', icon: '🚀', kbd: '⌘D' }
		];

		mockActions.forEach(action => {
			const item = append(actions, $('.forge-intent-action-item'));

			const icon = append(item, $('.forge-intent-action-icon'));
			icon.textContent = action.icon;

			const label = append(item, $('.forge-intent-action-label'));
			label.textContent = action.label;

			const kbd = append(item, $('.forge-intent-action-kbd'));
			kbd.textContent = action.kbd;

			item.onclick = () => {
				// TODO: Execute action
			};
		});
	}

	private updateActors(): void {
		if (!this.actorsSection) {
			return;
		}

		this.actorsSection.innerHTML = '';

		const actors = append(this.actorsSection, $('.forge-actors'));

		// Mock actors
		const mockActors = [
			{ name: 'You', status: 'Editing contextRail.ts', type: 'you' },
			{ name: 'Claude', status: 'Ready to assist', type: 'ai' }
		];

		mockActors.forEach(actor => {
			const item = append(actors, $('.forge-actor-item'));

			const avatar = append(item, $('.forge-actor-avatar', actor.type));
			avatar.textContent = actor.name[0];

			const info = append(item, $('.forge-actor-info'));
			const name = append(info, $('.forge-actor-name'));
			name.textContent = actor.name;

			const status = append(info, $('.forge-actor-status'));
			status.textContent = actor.status;

			const indicator = append(item, $('.forge-actor-indicator'));
		});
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
			type: Parts.CONTEXT_RAIL_PART
		};
	}
}
