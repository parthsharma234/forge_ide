/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/forgeStatePanel.css';

import { Disposable } from '../../../../base/common/lifecycle.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { IForgeStateBarService, ForgeTaskState } from './forgeStateBar.js';
import { ITaskService } from '../../tasks/common/taskService.js';
import { TaskEventKind } from '../../tasks/common/tasks.js';
import { registerAction2, Action2 } from '../../../../platform/actions/common/actions.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IQuickInputService } from '../../../../platform/quickinput/common/quickInput.js';
import { localize, localize2 } from '../../../../nls.js';
import { Categories } from '../../../../platform/action/common/actionCommonCategories.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { Extensions as ViewExtensions, IViewsRegistry } from '../../../common/views.js';
import { ViewPaneContainer } from '../../../browser/parts/views/viewPaneContainer.js';
import { SyncDescriptor } from '../../../../platform/instantiation/common/descriptors.js';
import { ForgeStatePanel } from './forgeStatePanel.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { registerIcon } from '../../../../platform/theme/common/iconRegistry.js';
import { ViewContainerLocation, IViewContainersRegistry, Extensions as ViewContainerExtensions } from '../../../common/views.js';

// Import the service to ensure it's registered
import './forgeStateBar.js';

// Register the Forge State icon
const forgeStateIcon = registerIcon('forge-state-view-icon', Codicon.pulse, localize('forgeStateIcon', 'View icon for the Forge System State view.'));

// Register the view container
const VIEW_CONTAINER = Registry.as<IViewContainersRegistry>(ViewContainerExtensions.ViewContainersRegistry).registerViewContainer({
	id: 'workbench.view.forgeState',
	title: localize2('forgeState', 'System State'),
	icon: forgeStateIcon,
	order: 5,
	ctorDescriptor: new SyncDescriptor(ViewPaneContainer, ['workbench.view.forgeState', { mergeViewWithContainerWhenSingleView: true }]),
	storageId: 'workbench.view.forgeState',
	hideIfEmpty: false
}, ViewContainerLocation.Panel, { isDefault: false });

// Register the view
Registry.as<IViewsRegistry>(ViewExtensions.ViewsRegistry).registerViews([{
	id: ForgeStatePanel.ID,
	name: localize2('systemState', 'System State'),
	containerIcon: forgeStateIcon,
	ctorDescriptor: new SyncDescriptor(ForgeStatePanel),
	canToggleVisibility: true,
	canMoveView: true,
	order: 0
}], VIEW_CONTAINER);

/**
 * Forge State Bar Contribution
 * Integrates with VS Code's task system to show real-time task state
 */
class ForgeStateBarContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.forgeStateBar';

	private readonly taskToForgeId = new Map<string, string>();

	constructor(
		@IForgeStateBarService private readonly forgeStateBarService: IForgeStateBarService,
		@ITaskService private readonly taskService: ITaskService
	) {
		super();
		this.registerTaskListeners();
	}

	private registerTaskListeners(): void {
		// Listen to task events from VS Code's task system
		this._register(this.taskService.onDidStateChange(event => {
			// Skip events without task info (like Changed events)
			if (event.kind === TaskEventKind.Changed) {
				return;
			}

			const taskId = event.taskId || 'unknown';
			const forgeId = `task-${taskId}`;

			switch (event.kind) {
				case TaskEventKind.Start:
					this.taskToForgeId.set(taskId, forgeId);
					this.forgeStateBarService.registerTask(forgeId, event.taskName || 'Task');
					this.forgeStateBarService.updateTaskState(forgeId, 'running');
					break;

				case TaskEventKind.Active:
					if (this.taskToForgeId.has(taskId)) {
						this.forgeStateBarService.updateTaskState(forgeId, 'running');
					}
					break;

				case TaskEventKind.End:
					if (this.taskToForgeId.has(taskId)) {
						this.forgeStateBarService.updateTaskState(forgeId, 'complete');
						// Auto-remove completed tasks after a delay
						setTimeout(() => {
							this.forgeStateBarService.removeTask(forgeId);
							this.taskToForgeId.delete(taskId);
						}, 5000);
					}
					break;

				case TaskEventKind.ProcessStarted:
					if (this.taskToForgeId.has(taskId)) {
						this.forgeStateBarService.updateTaskState(forgeId, 'running', 'Process started');
					}
					break;

				case TaskEventKind.ProcessEnded:
					if (this.taskToForgeId.has(taskId)) {
						// Check exit code if available
						const state: ForgeTaskState = event.exitCode === 0 ? 'complete' : 'error';
						this.forgeStateBarService.updateTaskState(forgeId, state);
					}
					break;
			}
		}));
	}
}

// Register the contribution
registerWorkbenchContribution2(
	ForgeStateBarContribution.ID,
	ForgeStateBarContribution,
	WorkbenchPhase.AfterRestored
);

// Command to show system state
registerAction2(class extends Action2 {
	constructor() {
		super({
			id: 'forge.showSystemState',
			title: localize2('showSystemState', 'Show System State'),
			category: Categories.View,
			f1: true
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const forgeStateBarService = accessor.get(IForgeStateBarService);
		const quickInputService = accessor.get(IQuickInputService);

		const state = forgeStateBarService.getSystemState();

		if (state.tasks.length === 0) {
			quickInputService.pick([{
				label: '$(check) No active tasks',
				description: 'System is idle'
			}], {
				placeHolder: localize('systemState', 'Forge System State')
			});
			return;
		}

		const items = state.tasks.map(task => {
			let icon: string;
			let description: string;

			switch (task.state) {
				case 'running':
					icon = '$(sync~spin)';
					description = task.progress !== undefined ? `${task.progress}%` : 'Running...';
					break;
				case 'blocked':
					icon = '$(warning)';
					description = task.message || 'Blocked';
					break;
				case 'complete':
					icon = '$(pass)';
					description = 'Complete';
					break;
				case 'error':
					icon = '$(error)';
					description = task.message || 'Failed';
					break;
				default:
					icon = '$(circle-outline)';
					description = 'Idle';
			}

			return {
				label: `${icon} ${task.name}`,
				description,
				task
			};
		});

		await quickInputService.pick(items, {
			placeHolder: localize('systemState', 'Forge System State'),
			canPickMany: false
		});
	}
});

// Demo command to simulate tasks (for testing)
registerAction2(class extends Action2 {
	constructor() {
		super({
			id: 'forge.simulateTask',
			title: localize2('simulateTask', 'Simulate Task (Demo)'),
			category: Categories.Developer,
			f1: true
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const forgeStateBarService = accessor.get(IForgeStateBarService);

		const taskId = `demo-${Date.now()}`;
		forgeStateBarService.registerTask(taskId, 'Demo Build Task');
		forgeStateBarService.updateTaskState(taskId, 'running');

		// Simulate progress
		let progress = 0;
		const interval = setInterval(() => {
			progress += 10;
			forgeStateBarService.updateTaskProgress(taskId, progress);

			if (progress >= 100) {
				clearInterval(interval);
				forgeStateBarService.updateTaskState(taskId, 'complete');

				// Clean up after a delay
				setTimeout(() => {
					forgeStateBarService.removeTask(taskId);
				}, 3000);
			}
		}, 500);
	}
});
