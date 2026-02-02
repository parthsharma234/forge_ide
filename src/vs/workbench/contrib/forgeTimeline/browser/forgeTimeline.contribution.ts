/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/forgeTimeline.css';

import { localize, localize2 } from '../../../../nls.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { Extensions as ViewExtensions, IViewsRegistry, ViewContainerLocation, IViewContainersRegistry, Extensions as ViewContainerExtensions } from '../../../common/views.js';
import { ViewPaneContainer } from '../../../browser/parts/views/viewPaneContainer.js';
import { SyncDescriptor } from '../../../../platform/instantiation/common/descriptors.js';
import { ForgeTimelineView } from './forgeTimelineView.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { registerIcon } from '../../../../platform/theme/common/iconRegistry.js';
import { registerAction2, Action2 } from '../../../../platform/actions/common/actions.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { IForgeTimelineService } from './forgeTimeline.js';
import { Categories } from '../../../../platform/action/common/actionCommonCategories.js';
import { IQuickInputService, IQuickPickItem } from '../../../../platform/quickinput/common/quickInput.js';
import { basename } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { ISession } from './forgeTimeline.js';

// Extended quick pick item types for timeline
interface ITimelineQuickPickItem extends IQuickPickItem {
	uri?: URI;
	session?: ISession;
}

// Import the service to ensure it's registered
import './forgeTimeline.js';

// Register the Forge Timeline icon
const forgeTimelineIcon = registerIcon('forge-timeline-view-icon', Codicon.history, localize('forgeTimelineIcon', 'View icon for the Forge Timeline view.'));

// Register the view container in the sidebar
const VIEW_CONTAINER = Registry.as<IViewContainersRegistry>(ViewContainerExtensions.ViewContainersRegistry).registerViewContainer({
	id: 'workbench.view.forgeTimeline',
	title: localize2('forgeTimeline', 'Timeline'),
	icon: forgeTimelineIcon,
	order: 6,
	ctorDescriptor: new SyncDescriptor(ViewPaneContainer, ['workbench.view.forgeTimeline', { mergeViewWithContainerWhenSingleView: true }]),
	storageId: 'workbench.view.forgeTimeline',
	hideIfEmpty: false
}, ViewContainerLocation.Sidebar, { isDefault: false });

// Register the view
Registry.as<IViewsRegistry>(ViewExtensions.ViewsRegistry).registerViews([{
	id: ForgeTimelineView.ID,
	name: localize2('timeline', 'Timeline'),
	containerIcon: forgeTimelineIcon,
	ctorDescriptor: new SyncDescriptor(ForgeTimelineView),
	canToggleVisibility: true,
	canMoveView: true,
	order: 0
}], VIEW_CONTAINER);

// Command: Show Recent Files (Timeline-based)
registerAction2(class extends Action2 {
	constructor() {
		super({
			id: 'forge.showRecentTimeline',
			title: localize2('showRecentTimeline', 'Recent Files (Timeline)'),
			category: Categories.View,
			f1: true
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const forgeTimelineService = accessor.get(IForgeTimelineService);
		const editorService = accessor.get(IEditorService);
		const quickInputService = accessor.get(IQuickInputService);

		const recentUris = forgeTimelineService.getRecentUris(20);

		if (recentUris.length === 0) {
			quickInputService.pick([{
				label: '$(history) No recent files',
				description: 'Open some files to build your timeline'
			}], {
				placeHolder: localize('recentTimeline', 'Recent Files')
			});
			return;
		}

		const items: ITimelineQuickPickItem[] = recentUris.map(uri => ({
			label: `$(file) ${basename(uri)}`,
			description: uri.fsPath,
			uri
		}));

		const selected = await quickInputService.pick(items, {
			placeHolder: localize('recentTimeline', 'Recent Files'),
			canPickMany: false
		}) as ITimelineQuickPickItem | undefined;

		if (selected?.uri) {
			await editorService.openEditor({ resource: selected.uri });
		}
	}
});

// Command: Show Session History
registerAction2(class extends Action2 {
	constructor() {
		super({
			id: 'forge.showSessionHistory',
			title: localize2('showSessionHistory', 'Show Session History'),
			category: Categories.View,
			f1: true
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const forgeTimelineService = accessor.get(IForgeTimelineService);
		const quickInputService = accessor.get(IQuickInputService);

		const sessions = forgeTimelineService.getSessions();

		if (sessions.length === 0) {
			quickInputService.pick([{
				label: '$(calendar) No sessions',
				description: 'Start working to create a session'
			}], {
				placeHolder: localize('sessionHistory', 'Session History')
			});
			return;
		}

		const items: ITimelineQuickPickItem[] = sessions.reverse().map(session => ({
			label: `$(calendar) ${session.label}`,
			description: `${session.entries.length} files`,
			detail: session.endTime
				? `Ended at ${new Date(session.endTime).toLocaleTimeString()}`
				: 'Current session',
			session
		}));

		const selected = await quickInputService.pick(items, {
			placeHolder: localize('sessionHistory', 'Session History'),
			canPickMany: false
		}) as ITimelineQuickPickItem | undefined;

		if (selected?.session) {
			// Show files in this session
			const session = selected.session;
			const uniqueUris = new Set<string>();
			const fileItems: ITimelineQuickPickItem[] = [];

			for (const entry of session.entries) {
				const key = entry.uri.toString();
				if (!uniqueUris.has(key)) {
					uniqueUris.add(key);
					fileItems.push({
						label: `$(file) ${basename(entry.uri)}`,
						description: entry.uri.fsPath,
						uri: entry.uri
					});
				}
			}

			const fileSelected = await quickInputService.pick(fileItems, {
				placeHolder: `Files from: ${session.label}`,
				canPickMany: false
			}) as ITimelineQuickPickItem | undefined;

			if (fileSelected?.uri) {
				const editorService = accessor.get(IEditorService);
				await editorService.openEditor({ resource: fileSelected.uri });
			}
		}
	}
});

// Command: What Changed Since Last Session
registerAction2(class extends Action2 {
	constructor() {
		super({
			id: 'forge.whatChanged',
			title: localize2('whatChanged', 'What Changed Since Last Session'),
			category: Categories.View,
			f1: true
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const forgeTimelineService = accessor.get(IForgeTimelineService);
		const editorService = accessor.get(IEditorService);
		const quickInputService = accessor.get(IQuickInputService);

		const changedUris = forgeTimelineService.getChangedSinceLastSession();

		if (changedUris.length === 0) {
			quickInputService.pick([{
				label: '$(check) No changes',
				description: 'No files have been modified in this session'
			}], {
				placeHolder: localize('whatChanged', 'What Changed')
			});
			return;
		}

		const items: ITimelineQuickPickItem[] = changedUris.map(uri => ({
			label: `$(edit) ${basename(uri)}`,
			description: uri.fsPath,
			uri
		}));

		const selected = await quickInputService.pick(items, {
			placeHolder: localize('whatChanged', 'What Changed Since Last Session'),
			canPickMany: false
		}) as ITimelineQuickPickItem | undefined;

		if (selected?.uri) {
			await editorService.openEditor({ resource: selected.uri });
		}
	}
});

// Command: Start New Session
registerAction2(class extends Action2 {
	constructor() {
		super({
			id: 'forge.startNewSession',
			title: localize2('startNewSession', 'Start New Session'),
			category: Categories.Developer,
			f1: true
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const forgeTimelineService = accessor.get(IForgeTimelineService);
		const quickInputService = accessor.get(IQuickInputService);

		const name = await quickInputService.input({
			prompt: localize('sessionName', 'Session name (optional)'),
			placeHolder: localize('sessionNamePlaceholder', 'e.g., "Feature X implementation"')
		});

		forgeTimelineService.startNewSession(name || undefined);
	}
});
