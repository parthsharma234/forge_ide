/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { IStatusbarService, StatusbarAlignment, IStatusbarEntryAccessor } from '../../../services/statusbar/browser/statusbar.js';
import { registerSingleton, InstantiationType } from '../../../../platform/instantiation/common/extensions.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { localize } from '../../../../nls.js';

// State types for the Forge State Bar
export type ForgeTaskState = 'idle' | 'running' | 'blocked' | 'complete' | 'error';

export interface IForgeTask {
	id: string;
	name: string;
	state: ForgeTaskState;
	progress?: number; // 0-100
	message?: string;
	startTime?: number;
}

export interface IForgeSystemState {
	tasks: IForgeTask[];
	runningCount: number;
	blockedCount: number;
	completeCount: number;
	errorCount: number;
}

export const IForgeStateBarService = createDecorator<IForgeStateBarService>('forgeStateBarService');

export interface IForgeStateBarService {
	readonly _serviceBrand: undefined;

	// Events
	readonly onDidStateChange: Event<IForgeSystemState>;

	// Task management
	registerTask(id: string, name: string): void;
	updateTaskState(id: string, state: ForgeTaskState, message?: string): void;
	updateTaskProgress(id: string, progress: number): void;
	removeTask(id: string): void;

	// State queries
	getSystemState(): IForgeSystemState;
	getTask(id: string): IForgeTask | undefined;
}

export class ForgeStateBarService extends Disposable implements IForgeStateBarService {
	declare readonly _serviceBrand: undefined;

	private readonly tasks = new Map<string, IForgeTask>();

	private readonly _onDidStateChange = this._register(new Emitter<IForgeSystemState>());
	readonly onDidStateChange = this._onDidStateChange.event;

	// Status bar entries
	private runningEntry: IStatusbarEntryAccessor | undefined;
	private blockedEntry: IStatusbarEntryAccessor | undefined;
	private completeEntry: IStatusbarEntryAccessor | undefined;

	constructor(
		@IStatusbarService private readonly statusbarService: IStatusbarService
	) {
		super();
		this.initializeStatusBarEntries();
	}

	private initializeStatusBarEntries(): void {
		// Running tasks indicator
		this.runningEntry = this.statusbarService.addEntry(
			{
				name: localize('forgeRunning', 'Running Tasks'),
				text: '',
				ariaLabel: localize('forgeRunningAria', 'No tasks running'),
				tooltip: localize('forgeRunningTooltip', 'Click to view running tasks'),
				command: 'forge.showSystemState',
				showInAllWindows: true
			},
			'forge.state.running',
			StatusbarAlignment.LEFT,
			{ primary: 1000, secondary: 0 } // High priority to appear first
		);

		// Blocked tasks indicator
		this.blockedEntry = this.statusbarService.addEntry(
			{
				name: localize('forgeBlocked', 'Blocked Tasks'),
				text: '',
				ariaLabel: localize('forgeBlockedAria', 'No tasks blocked'),
				tooltip: localize('forgeBlockedTooltip', 'Click to view blocked tasks'),
				command: 'forge.showSystemState',
				showInAllWindows: true
			},
			'forge.state.blocked',
			StatusbarAlignment.LEFT,
			{ primary: 999, secondary: 0 }
		);

		// Complete indicator
		this.completeEntry = this.statusbarService.addEntry(
			{
				name: localize('forgeComplete', 'Completed Tasks'),
				text: '',
				ariaLabel: localize('forgeCompleteAria', 'No tasks completed'),
				tooltip: localize('forgeCompleteTooltip', 'Click to view completed tasks'),
				command: 'forge.showSystemState',
				showInAllWindows: true
			},
			'forge.state.complete',
			StatusbarAlignment.LEFT,
			{ primary: 998, secondary: 0 }
		);

		// Initial update to hide empty states
		this.updateStatusBar();
	}

	registerTask(id: string, name: string): void {
		const task: IForgeTask = {
			id,
			name,
			state: 'idle',
			startTime: Date.now()
		};
		this.tasks.set(id, task);
		this.updateStatusBar();
		this._onDidStateChange.fire(this.getSystemState());
	}

	updateTaskState(id: string, state: ForgeTaskState, message?: string): void {
		const task = this.tasks.get(id);
		if (task) {
			task.state = state;
			task.message = message;
			if (state === 'running') {
				task.startTime = Date.now();
			}
			this.updateStatusBar();
			this._onDidStateChange.fire(this.getSystemState());
		}
	}

	updateTaskProgress(id: string, progress: number): void {
		const task = this.tasks.get(id);
		if (task) {
			task.progress = Math.max(0, Math.min(100, progress));
			this.updateStatusBar();
			this._onDidStateChange.fire(this.getSystemState());
		}
	}

	removeTask(id: string): void {
		this.tasks.delete(id);
		this.updateStatusBar();
		this._onDidStateChange.fire(this.getSystemState());
	}

	getSystemState(): IForgeSystemState {
		const tasks = Array.from(this.tasks.values());
		return {
			tasks,
			runningCount: tasks.filter(t => t.state === 'running').length,
			blockedCount: tasks.filter(t => t.state === 'blocked').length,
			completeCount: tasks.filter(t => t.state === 'complete').length,
			errorCount: tasks.filter(t => t.state === 'error').length
		};
	}

	getTask(id: string): IForgeTask | undefined {
		return this.tasks.get(id);
	}

	private updateStatusBar(): void {
		const state = this.getSystemState();

		// Update running entry
		if (this.runningEntry) {
			if (state.runningCount > 0) {
				this.runningEntry.update({
					name: localize('forgeRunning', 'Running Tasks'),
					text: `$(sync~spin) ${state.runningCount} running`,
					ariaLabel: localize('forgeRunningCount', '{0} tasks running', state.runningCount),
					tooltip: localize('forgeRunningTooltip', 'Click to view running tasks'),
					command: 'forge.showSystemState',
					kind: 'prominent',
					showProgress: 'syncing'
				});
			} else {
				this.runningEntry.update({
					name: localize('forgeRunning', 'Running Tasks'),
					text: '$(check-all) Ready',
					ariaLabel: localize('forgeReady', 'System ready'),
					tooltip: localize('forgeReadyTooltip', 'No tasks running'),
					command: 'forge.showSystemState',
					kind: 'standard',
					showProgress: false
				});
			}
		}

		// Update blocked entry
		if (this.blockedEntry) {
			if (state.blockedCount > 0) {
				this.blockedEntry.update({
					name: localize('forgeBlocked', 'Blocked Tasks'),
					text: `$(warning) ${state.blockedCount} blocked`,
					ariaLabel: localize('forgeBlockedCount', '{0} tasks blocked', state.blockedCount),
					tooltip: localize('forgeBlockedTooltip', 'Click to view blocked tasks'),
					command: 'forge.showSystemState',
					kind: 'warning'
				});
			} else {
				this.blockedEntry.update({
					name: localize('forgeBlocked', 'Blocked Tasks'),
					text: '',
					ariaLabel: '',
					tooltip: ''
				});
			}
		}

		// Update complete entry
		if (this.completeEntry) {
			if (state.completeCount > 0 && state.runningCount === 0) {
				this.completeEntry.update({
					name: localize('forgeComplete', 'Completed Tasks'),
					text: `$(pass) ${state.completeCount} complete`,
					ariaLabel: localize('forgeCompleteCount', '{0} tasks completed', state.completeCount),
					tooltip: localize('forgeCompleteTooltip', 'Click to view completed tasks'),
					command: 'forge.showSystemState',
					kind: 'standard'
				});
			} else if (state.errorCount > 0) {
				this.completeEntry.update({
					name: localize('forgeErrors', 'Failed Tasks'),
					text: `$(error) ${state.errorCount} failed`,
					ariaLabel: localize('forgeErrorCount', '{0} tasks failed', state.errorCount),
					tooltip: localize('forgeErrorTooltip', 'Click to view failed tasks'),
					command: 'forge.showSystemState',
					kind: 'error'
				});
			} else {
				this.completeEntry.update({
					name: localize('forgeComplete', 'Completed Tasks'),
					text: '',
					ariaLabel: '',
					tooltip: ''
				});
			}
		}
	}

	override dispose(): void {
		this.runningEntry?.dispose();
		this.blockedEntry?.dispose();
		this.completeEntry?.dispose();
		super.dispose();
	}
}

registerSingleton(IForgeStateBarService, ForgeStateBarService, InstantiationType.Eager);
