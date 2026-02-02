/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DisposableStore } from '../../../../base/common/lifecycle.js';
import { IViewPaneOptions, ViewPane } from '../../../browser/parts/views/viewPane.js';
import { IKeybindingService } from '../../../../platform/keybinding/common/keybinding.js';
import { IContextMenuService } from '../../../../platform/contextview/browser/contextView.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { IViewDescriptorService } from '../../../common/views.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { IOpenerService } from '../../../../platform/opener/common/opener.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { IHoverService } from '../../../../platform/hover/browser/hover.js';
import { IForgeStateBarService, IForgeTask, ForgeTaskState } from './forgeStateBar.js';
import { $, append, clearNode } from '../../../../base/browser/dom.js';
import { localize } from '../../../../nls.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { Codicon } from '../../../../base/common/codicons.js';

/**
 * Forge System State Panel
 * Shows real-time view of all system tasks: running, blocked, complete
 */
export class ForgeStatePanel extends ViewPane {

	static readonly ID = 'workbench.panel.forgeState';
	static readonly TITLE = localize('forgeState', 'System State');

	private container: HTMLElement | undefined;
	private tasksContainer: HTMLElement | undefined;
	private readonly elementDisposables = this._register(new DisposableStore());

	constructor(
		options: IViewPaneOptions,
		@IKeybindingService keybindingService: IKeybindingService,
		@IContextMenuService contextMenuService: IContextMenuService,
		@IConfigurationService configurationService: IConfigurationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IViewDescriptorService viewDescriptorService: IViewDescriptorService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IOpenerService openerService: IOpenerService,
		@IThemeService themeService: IThemeService,
		@IHoverService hoverService: IHoverService,
		@IForgeStateBarService private readonly forgeStateBarService: IForgeStateBarService
	) {
		super(options, keybindingService, contextMenuService, configurationService, contextKeyService, viewDescriptorService, instantiationService, openerService, themeService, hoverService);
	}

	protected override renderBody(container: HTMLElement): void {
		super.renderBody(container);

		this.container = container;
		this.container.classList.add('forge-state-panel');

		// Header
		const header = append(this.container, $('.forge-state-header'));
		append(header, $('h3')).textContent = localize('systemState', 'System State');

		// Tasks container
		this.tasksContainer = append(this.container, $('.forge-state-tasks'));

		// Listen for state changes
		this._register(this.forgeStateBarService.onDidStateChange(() => {
			this.renderTasks();
		}));

		// Initial render
		this.renderTasks();
	}

	private renderTasks(): void {
		if (!this.tasksContainer) {
			return;
		}

		this.elementDisposables.clear();
		clearNode(this.tasksContainer);

		const state = this.forgeStateBarService.getSystemState();

		if (state.tasks.length === 0) {
			this.renderEmptyState();
			return;
		}

		// Group tasks by state
		const running = state.tasks.filter(t => t.state === 'running');
		const blocked = state.tasks.filter(t => t.state === 'blocked');
		const errors = state.tasks.filter(t => t.state === 'error');
		const complete = state.tasks.filter(t => t.state === 'complete');
		const idle = state.tasks.filter(t => t.state === 'idle');

		// Render each group
		if (running.length > 0) {
			this.renderTaskGroup(localize('running', 'Running'), running, Codicon.sync);
		}
		if (blocked.length > 0) {
			this.renderTaskGroup(localize('blocked', 'Blocked'), blocked, Codicon.warning);
		}
		if (errors.length > 0) {
			this.renderTaskGroup(localize('failed', 'Failed'), errors, Codicon.error);
		}
		if (complete.length > 0) {
			this.renderTaskGroup(localize('complete', 'Complete'), complete, Codicon.pass);
		}
		if (idle.length > 0) {
			this.renderTaskGroup(localize('queued', 'Queued'), idle, Codicon.circleOutline);
		}
	}

	private renderEmptyState(): void {
		if (!this.tasksContainer) {
			return;
		}

		const empty = append(this.tasksContainer, $('.forge-state-empty'));
		const icon = append(empty, $('.forge-state-empty-icon'));
		icon.classList.add(...ThemeIcon.asClassNameArray(Codicon.checkAll));
		append(empty, $('p')).textContent = localize('noTasks', 'No active tasks');
		append(empty, $('p.description')).textContent = localize('systemReady', 'System is ready');
	}

	private renderTaskGroup(title: string, tasks: IForgeTask[], icon: ThemeIcon): void {
		if (!this.tasksContainer) {
			return;
		}

		const group = append(this.tasksContainer, $('.forge-state-group'));

		// Group header
		const header = append(group, $('.forge-state-group-header'));
		const headerIcon = append(header, $('.forge-state-group-icon'));
		headerIcon.classList.add(...ThemeIcon.asClassNameArray(icon));
		append(header, $('span.title')).textContent = `${title} (${tasks.length})`;

		// Task items
		const list = append(group, $('.forge-state-group-list'));
		for (const task of tasks) {
			this.renderTaskItem(list, task);
		}
	}

	private renderTaskItem(container: HTMLElement, task: IForgeTask): void {
		const item = append(container, $('.forge-state-task-item'));

		// Icon based on state
		const icon = append(item, $('.forge-state-task-icon'));
		const iconClass = this.getTaskIcon(task.state);
		icon.classList.add(...ThemeIcon.asClassNameArray(iconClass));

		// Add spin animation for running tasks
		if (task.state === 'running') {
			icon.classList.add('codicon-modifier-spin');
		}

		// Task info
		const info = append(item, $('.forge-state-task-info'));
		append(info, $('span.name')).textContent = task.name;

		if (task.message) {
			append(info, $('span.message')).textContent = task.message;
		}

		// Progress bar for running tasks
		if (task.state === 'running' && task.progress !== undefined) {
			const progressContainer = append(info, $('.forge-state-progress'));
			const progressBar = append(progressContainer, $('.forge-state-progress-bar'));
			progressBar.style.width = `${task.progress}%`;
			append(info, $('span.progress-text')).textContent = `${task.progress}%`;
		}

		// Time elapsed for running tasks
		if (task.state === 'running' && task.startTime) {
			const elapsed = Date.now() - task.startTime;
			const seconds = Math.floor(elapsed / 1000);
			append(info, $('span.elapsed')).textContent = `${seconds}s`;
		}
	}

	private getTaskIcon(state: ForgeTaskState): ThemeIcon {
		switch (state) {
			case 'running':
				return Codicon.sync;
			case 'blocked':
				return Codicon.warning;
			case 'error':
				return Codicon.error;
			case 'complete':
				return Codicon.pass;
			default:
				return Codicon.circleOutline;
		}
	}

	protected override layoutBody(height: number, width: number): void {
		super.layoutBody(height, width);
		if (this.container) {
			this.container.style.height = `${height}px`;
			this.container.style.width = `${width}px`;
		}
	}
}
