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
import { IForgeTimelineService, ITimelineEntry } from './forgeTimeline.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { $, append, clearNode } from '../../../../base/browser/dom.js';
import { localize } from '../../../../nls.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { basename } from '../../../../base/common/resources.js';

/**
 * Forge Timeline View
 * Shows a temporal view of your work session - files you've touched, organized by time
 */
export class ForgeTimelineView extends ViewPane {

	static readonly ID = 'workbench.view.forgeTimeline';
	static readonly TITLE = localize('forgeTimeline', 'Timeline');

	private container: HTMLElement | undefined;
	private timelineContainer: HTMLElement | undefined;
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
		@IForgeTimelineService private readonly forgeTimelineService: IForgeTimelineService,
		@IEditorService private readonly editorService: IEditorService
	) {
		super(options, keybindingService, contextMenuService, configurationService, contextKeyService, viewDescriptorService, instantiationService, openerService, themeService, hoverService);
	}

	protected override renderBody(container: HTMLElement): void {
		super.renderBody(container);

		this.container = container;
		this.container.classList.add('forge-timeline-view');

		// Timeline container
		this.timelineContainer = append(this.container, $('.forge-timeline-content'));

		// Listen for timeline changes
		this._register(this.forgeTimelineService.onDidTimelineChange(() => {
			this.renderTimeline();
		}));

		// Initial render
		this.renderTimeline();
	}

	private renderTimeline(): void {
		if (!this.timelineContainer) {
			return;
		}

		this.elementDisposables.clear();
		clearNode(this.timelineContainer);

		const entries = this.forgeTimelineService.getTimeline();

		if (entries.length === 0) {
			this.renderEmptyState();
			return;
		}

		// Group entries by time period
		const groups = this.groupEntriesByTime(entries);

		for (const group of groups) {
			this.renderTimeGroup(group);
		}
	}

	private groupEntriesByTime(entries: ITimelineEntry[]): { label: string; entries: ITimelineEntry[] }[] {
		const now = Date.now();
		const fiveMinutes = 5 * 60 * 1000;
		const oneHour = 60 * 60 * 1000;
		const oneDay = 24 * 60 * 60 * 1000;

		const groups: Map<string, ITimelineEntry[]> = new Map();

		// Process entries in reverse (most recent first)
		const reversed = [...entries].reverse();

		for (const entry of reversed) {
			const age = now - entry.timestamp;
			let groupKey: string;

			if (age < fiveMinutes) {
				groupKey = 'Just now';
			} else if (age < oneHour) {
				const minutes = Math.floor(age / 60000);
				groupKey = `${minutes} minutes ago`;
			} else if (age < oneDay) {
				const hours = Math.floor(age / oneHour);
				groupKey = hours === 1 ? '1 hour ago' : `${hours} hours ago`;
			} else {
				const days = Math.floor(age / oneDay);
				groupKey = days === 1 ? 'Yesterday' : `${days} days ago`;
			}

			if (!groups.has(groupKey)) {
				groups.set(groupKey, []);
			}
			groups.get(groupKey)!.push(entry);
		}

		// Convert to array and deduplicate files within groups
		const result: { label: string; entries: ITimelineEntry[] }[] = [];
		for (const [label, groupEntries] of groups) {
			// Keep only the most recent entry per URI within each group
			const seen = new Set<string>();
			const dedupedEntries: ITimelineEntry[] = [];

			for (const entry of groupEntries) {
				const key = entry.uri.toString();
				if (!seen.has(key)) {
					seen.add(key);
					dedupedEntries.push(entry);
				}
			}

			result.push({ label, entries: dedupedEntries });
		}

		return result;
	}

	private renderEmptyState(): void {
		if (!this.timelineContainer) {
			return;
		}

		const empty = append(this.timelineContainer, $('.forge-timeline-empty'));
		const icon = append(empty, $('.forge-timeline-empty-icon'));
		icon.classList.add(...ThemeIcon.asClassNameArray(Codicon.history));
		append(empty, $('p')).textContent = localize('noTimeline', 'No recent activity');
		append(empty, $('p.description')).textContent = localize('startWorking', 'Open files to start building your timeline');
	}

	private renderTimeGroup(group: { label: string; entries: ITimelineEntry[] }): void {
		if (!this.timelineContainer) {
			return;
		}

		const groupElement = append(this.timelineContainer, $('.forge-timeline-group'));

		// Group header with time
		const header = append(groupElement, $('.forge-timeline-group-header'));
		const timeIcon = append(header, $('.forge-timeline-time-icon'));
		timeIcon.classList.add(...ThemeIcon.asClassNameArray(Codicon.clock));
		append(header, $('span.time-label')).textContent = group.label;

		// Timeline line
		const timeline = append(groupElement, $('.forge-timeline-line'));

		// Entries
		for (const entry of group.entries) {
			this.renderTimelineEntry(timeline, entry);
		}
	}

	private renderTimelineEntry(container: HTMLElement, entry: ITimelineEntry): void {
		const item = append(container, $('.forge-timeline-entry'));

		// Timeline dot
		const dot = append(item, $('.forge-timeline-dot'));
		const dotIcon = this.getEntryIcon(entry.type);
		dot.classList.add(...ThemeIcon.asClassNameArray(dotIcon));

		// Entry content
		const content = append(item, $('.forge-timeline-entry-content'));

		// File name
		const fileName = append(content, $('span.file-name'));
		fileName.textContent = basename(entry.uri);

		// Action type
		const actionType = append(content, $('span.action-type'));
		actionType.textContent = this.getActionLabel(entry.type);

		// Time
		const time = append(content, $('span.time'));
		time.textContent = new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

		// Click to open file
		item.addEventListener('click', () => {
			this.editorService.openEditor({ resource: entry.uri });
		});

		item.style.cursor = 'pointer';
	}

	private getEntryIcon(type: ITimelineEntry['type']): ThemeIcon {
		switch (type) {
			case 'open':
				return Codicon.file;
			case 'edit':
				return Codicon.edit;
			case 'save':
				return Codicon.save;
			case 'close':
				return Codicon.close;
			default:
				return Codicon.circle;
		}
	}

	private getActionLabel(type: ITimelineEntry['type']): string {
		switch (type) {
			case 'open':
				return 'opened';
			case 'edit':
				return 'edited';
			case 'save':
				return 'saved';
			case 'close':
				return 'closed';
			default:
				return '';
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
