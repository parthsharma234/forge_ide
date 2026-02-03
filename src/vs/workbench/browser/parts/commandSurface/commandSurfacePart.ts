/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Forge IDE - Command Surface Part
 *  Floating command bar with intent-based search
 *--------------------------------------------------------------------------------------------*/

import './commandSurface.css';
import { localize } from '../../../../nls.js';
import { Part } from '../../part.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { IStorageService } from '../../../../platform/storage/common/storage.js';
import { IWorkbenchLayoutService, Parts } from '../../../services/layout/browser/layoutService.js';
import { Dimension, append, $, addDisposableListener, EventType } from '../../../../base/browser/dom.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IQuickInputService, IQuickPickItem } from '../../../../platform/quickinput/common/quickInput.js';
import { Emitter } from '../../../../base/common/event.js';

export class CommandSurfacePart extends Part {

	static readonly ID = 'workbench.parts.commandSurface';

	//#region IView

	readonly minimumWidth: number = 0;
	readonly maximumWidth: number = Number.POSITIVE_INFINITY;
	readonly minimumHeight: number = 60;
	readonly maximumHeight: number = 60;

	//#endregion

	private contentContainer: HTMLElement | undefined;
	private commandInput: HTMLInputElement | undefined;
	private resultsContainer: HTMLElement | undefined;
	private backdropElement: HTMLElement | undefined;

	private isVisible: boolean = false;

	private readonly _onDidChangeVisibility = this._register(new Emitter<boolean>());
	readonly onDidChangeVisibility = this._onDidChangeVisibility.event;

	constructor(
		@IThemeService themeService: IThemeService,
		@IStorageService storageService: IStorageService,
		@IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IQuickInputService private readonly quickInputService: IQuickInputService
	) {
		super(
			CommandSurfacePart.ID,
			{ hasTitle: false },
			themeService,
			storageService,
			layoutService
		);
	}

	protected override createContentArea(parent: HTMLElement): HTMLElement {
		// Create backdrop
		this.backdropElement = append(parent, $('.forge-command-backdrop'));
		this.backdropElement.style.display = 'none';

		this._register(addDisposableListener(this.backdropElement, EventType.CLICK, () => {
			this.hide();
		}));

		// Create command surface
		this.contentContainer = append(parent, $('.forge-command-surface'));
		this.contentContainer.style.display = 'none';

		// Create input container
		const inputContainer = append(this.contentContainer, $('.forge-command-input-container'));
		const inputWrapper = append(inputContainer, $('.forge-command-input-wrapper'));

		// Icon
		const icon = append(inputWrapper, $('.forge-command-icon'));
		icon.textContent = '🔍';

		// Input
		this.commandInput = append(inputWrapper, $('input.forge-command-input')) as HTMLInputElement;
		this.commandInput.placeholder = localize('commandSurfacePlaceholder', 'What would you like to do?');
		this.commandInput.type = 'text';

		// Keyboard hints
		const kbd = append(inputWrapper, $('.forge-command-kbd'));
		const escKey = append(kbd, $('.forge-command-kbd-key'));
		escKey.textContent = 'esc';
		const escText = document.createTextNode(' to close');
		kbd.appendChild(escText);

		// Results container
		this.resultsContainer = append(inputContainer, $('.forge-command-results'));
		this.resultsContainer.style.display = 'none';

		// Register input listeners
		this._register(addDisposableListener(this.commandInput, EventType.INPUT, () => {
			this.onInputChange();
		}));

		this._register(addDisposableListener(this.commandInput, EventType.KEY_DOWN, (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				this.hide();
				e.preventDefault();
			} else if (e.key === 'Enter') {
				this.executeCommand();
				e.preventDefault();
			}
		}));

		return this.contentContainer;
	}

	show(): void {
		if (this.isVisible) {
			return;
		}

		this.isVisible = true;

		if (this.backdropElement) {
			this.backdropElement.style.display = 'block';
		}

		if (this.contentContainer) {
			this.contentContainer.style.display = 'block';
		}

		// Focus input
		setTimeout(() => {
			this.commandInput?.focus();
		}, 100);

		this._onDidChangeVisibility.fire(true);
	}

	hide(): void {
		if (!this.isVisible) {
			return;
		}

		this.isVisible = false;

		if (this.backdropElement) {
			this.backdropElement.style.display = 'none';
		}

		if (this.contentContainer) {
			this.contentContainer.style.display = 'none';
		}

		if (this.resultsContainer) {
			this.resultsContainer.style.display = 'none';
		}

		// Clear input
		if (this.commandInput) {
			this.commandInput.value = '';
		}

		this._onDidChangeVisibility.fire(false);
	}

	toggle(): void {
		if (this.isVisible) {
			this.hide();
		} else {
			this.show();
		}
	}

	private onInputChange(): void {
		const query = this.commandInput?.value || '';

		if (query.length === 0) {
			if (this.resultsContainer) {
				this.resultsContainer.style.display = 'none';
			}
			return;
		}

		// Show results
		if (this.resultsContainer) {
			this.resultsContainer.style.display = 'block';
			this.renderResults(query);
		}
	}

	private renderResults(query: string): void {
		if (!this.resultsContainer) {
			return;
		}

		this.resultsContainer.innerHTML = '';

		// Mock intent-based results
		const results = this.getIntentBasedResults(query);

		if (results.length === 0) {
			const empty = append(this.resultsContainer, $('.forge-command-empty'));
			const emptyIcon = append(empty, $('.forge-command-empty-icon'));
			emptyIcon.textContent = '🔍';
			const emptyText = append(empty, $('.forge-command-empty-text'));
			emptyText.textContent = localize('noResults', 'No results found');
			return;
		}

		// Group results by category
		const groups = new Map<string, typeof results>();
		results.forEach(result => {
			if (!groups.has(result.category)) {
				groups.set(result.category, []);
			}
			groups.get(result.category)!.push(result);
		});

		// Render groups
		groups.forEach((items, category) => {
			const group = append(this.resultsContainer!, $('.forge-command-result-group'));
			const header = append(group, $('.forge-command-result-group-header'));
			header.textContent = category;

			items.forEach(item => {
				const resultItem = append(group, $('.forge-command-result-item'));

				const icon = append(resultItem, $('.forge-command-result-icon'));
				icon.textContent = item.icon;

				const content = append(resultItem, $('.forge-command-result-content'));
				const title = append(content, $('.forge-command-result-title'));
				title.textContent = item.label;

				const description = append(content, $('.forge-command-result-description'));
				description.textContent = item.description;

				resultItem.onclick = () => {
					this.executeResult(item);
				};
			});
		});
	}

	private getIntentBasedResults(query: string): Array<{ label: string; description: string; icon: string; category: string; action: () => void }> {
		const lowerQuery = query.toLowerCase();
		const results: Array<{ label: string; description: string; icon: string; category: string; action: () => void }> = [];

		// Search intent
		if (lowerQuery.includes('search') || lowerQuery.includes('find')) {
			results.push({
				label: 'Search in Files',
				description: 'Find text across all files in workspace',
				icon: '🔍',
				category: 'Search',
				action: () => { /* TODO */ }
			});
		}

		// Build intent
		if (lowerQuery.includes('build') || lowerQuery.includes('compile')) {
			results.push({
				label: 'Run Build',
				description: 'Build the project',
				icon: '🔨',
				category: 'Build',
				action: () => { /* TODO */ }
			});
		}

		// Debug intent
		if (lowerQuery.includes('debug') || lowerQuery.includes('breakpoint')) {
			results.push({
				label: 'Start Debugging',
				description: 'Launch debugger',
				icon: '🐛',
				category: 'Debug',
				action: () => { /* TODO */ }
			});
		}

		// Deploy intent
		if (lowerQuery.includes('deploy') || lowerQuery.includes('ship') || lowerQuery.includes('publish')) {
			results.push({
				label: 'Deploy to Production',
				description: 'Ship your changes',
				icon: '🚀',
				category: 'Deploy',
				action: () => { /* TODO */ }
			});
		}

		return results;
	}

	private executeCommand(): void {
		// For now, just hide
		this.hide();
	}

	private executeResult(result: { action: () => void }): void {
		result.action();
		this.hide();
	}

	override layout(width: number, height: number, top: number, left: number): void {
		super.layout(width, height, top, left);

		// Command surface is floating, so we don't need to adjust size
		// But we might want to center it horizontally
	}

	toJSON(): object {
		return {
			type: Parts.COMMAND_SURFACE_PART
		};
	}
}
