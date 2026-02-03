/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Forge IDE - State HUD Part
 *  Right panel with live build status, timeline, and actor presence
 *--------------------------------------------------------------------------------------------*/

import './stateHud.css';
import { localize } from '../../../../nls.js';
import { Part } from '../../part.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { IStorageService } from '../../../../platform/storage/common/storage.js';
import { IWorkbenchLayoutService, Parts } from '../../../services/layout/browser/layoutService.js';
import { Dimension, append, $ } from '../../../../base/browser/dom.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { RunOnceScheduler } from '../../../../base/common/async.js';

export class StateHudPart extends Part {

	static readonly ID = 'workbench.parts.stateHud';

	//#region IView

	readonly minimumWidth: number = 250;
	readonly maximumWidth: number = 400;
	readonly minimumHeight: number = 0;
	readonly maximumHeight: number = Number.POSITIVE_INFINITY;

	//#endregion

	private contentContainer: HTMLElement | undefined;
	private buildStatusCard: HTMLElement | undefined;
	private timelineCard: HTMLElement | undefined;
	private actorPresenceCard: HTMLElement | undefined;
	private quickActionsCard: HTMLElement | undefined;

	private sessionStartTime: number = Date.now();
	private timelineUpdateScheduler: RunOnceScheduler;

	constructor(
		@IThemeService themeService: IThemeService,
		@IStorageService storageService: IStorageService,
		@IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
		@IInstantiationService private readonly instantiationService: IInstantiationService
	) {
		super(
			StateHudPart.ID,
			{ hasTitle: false },
			themeService,
			storageService,
			layoutService
		);

		// Update timeline every minute
		this.timelineUpdateScheduler = this._register(new RunOnceScheduler(() => {
			this.updateTimeline();
			this.timelineUpdateScheduler.schedule(60000); // Re-schedule for next minute
		}, 60000));

		this.timelineUpdateScheduler.schedule();
	}

	protected override createContentArea(parent: HTMLElement): HTMLElement {
		this.contentContainer = append(parent, $('.forge-state-hud'));

		// Create Build Status Card
		this.buildStatusCard = this.createCard(
			this.contentContainer,
			'forge-build-status-card',
			localize('buildStatus', 'Build Status'),
			'🔨'
		);
		this.renderBuildStatus();

		// Create Timeline Card
		this.timelineCard = this.createCard(
			this.contentContainer,
			'forge-timeline-card',
			localize('timeline', 'Timeline'),
			'⏱'
		);
		this.renderTimeline();

		// Create Actor Presence Card
		this.actorPresenceCard = this.createCard(
			this.contentContainer,
			'forge-actor-presence-card',
			localize('actorPresence', 'Active'),
			'🤖'
		);
		this.renderActorPresence();

		// Create Quick Actions Card
		this.quickActionsCard = this.createCard(
			this.contentContainer,
			'forge-quick-actions-card',
			localize('quickActions', 'Quick Actions'),
			'⚡'
		);
		this.renderQuickActions();

		return this.contentContainer;
	}

	private createCard(parent: HTMLElement, className: string, title: string, icon: string): HTMLElement {
		const card = append(parent, $('.forge-hud-card'));

		const header = append(card, $('.forge-hud-card-header'));
		const iconEl = append(header, $('.forge-hud-card-icon'));
		iconEl.textContent = icon;

		const titleEl = append(header, $('.forge-hud-card-title'));
		titleEl.textContent = title;

		const content = append(card, $(`.forge-hud-card-content.${className}`));
		return content;
	}

	private renderBuildStatus(): void {
		if (!this.buildStatusCard) {
			return;
		}

		this.buildStatusCard.innerHTML = '';

		const status = append(this.buildStatusCard, $('.forge-build-status'));

		// Build indicator
		const indicator = append(status, $('.forge-build-indicator'));
		const dot = append(indicator, $('.forge-build-dot.success'));
		const text = append(indicator, $('.forge-build-text'));
		text.textContent = 'Build Passing';

		// Metrics
		const metrics = [
			{ label: 'Tests', value: '142 passed' },
			{ label: 'Coverage', value: '85%' },
			{ label: 'Build Time', value: '1.2s' }
		];

		metrics.forEach(metric => {
			const metricEl = append(status, $('.forge-build-metric'));
			const label = append(metricEl, $('.forge-build-metric-label'));
			label.textContent = metric.label;
			const value = append(metricEl, $('.forge-build-metric-value'));
			value.textContent = metric.value;
		});
	}

	private renderTimeline(): void {
		if (!this.timelineCard) {
			return;
		}

		this.updateTimeline();
	}

	private updateTimeline(): void {
		if (!this.timelineCard) {
			return;
		}

		this.timelineCard.innerHTML = '';

		const timeline = append(this.timelineCard, $('.forge-timeline'));

		// Progress bar
		const progress = append(timeline, $('.forge-timeline-progress'));
		const label = append(progress, $('.forge-timeline-label'));

		const labelText = append(label, $('span'));
		labelText.textContent = 'Current Session';

		const duration = append(label, $('.forge-timeline-duration'));
		const elapsed = Date.now() - this.sessionStartTime;
		const minutes = Math.floor(elapsed / 60000);
		const hours = Math.floor(minutes / 60);
		const remainingMinutes = minutes % 60;
		duration.textContent = hours > 0 ? `${hours}h ${remainingMinutes}m` : `${minutes}m`;

		const bar = append(progress, $('.forge-timeline-bar'));
		const fill = append(bar, $('.forge-timeline-bar-fill'));
		// Mock progress (could be based on task completion)
		fill.style.width = '65%';

		// Recent events
		const events = append(timeline, $('.forge-timeline-events'));

		const mockEvents = [
			{ text: 'Created StateHudPart', time: '5m ago' },
			{ text: 'Created ContextRailPart', time: '12m ago' },
			{ text: 'Updated design system', time: '30m ago' },
			{ text: 'Session started', time: `${minutes}m ago` }
		];

		mockEvents.forEach(event => {
			const eventEl = append(events, $('.forge-timeline-event'));
			const dot = append(eventEl, $('.forge-timeline-event-dot'));
			const text = append(eventEl, $('.forge-timeline-event-text'));
			text.textContent = event.text;
			const time = append(eventEl, $('.forge-timeline-event-time'));
			time.textContent = event.time;
		});
	}

	private renderActorPresence(): void {
		if (!this.actorPresenceCard) {
			return;
		}

		this.actorPresenceCard.innerHTML = '';

		const presence = append(this.actorPresenceCard, $('.forge-presence'));

		// Mock actors
		const actors = [
			{ name: 'Claude AI', activity: 'Ready to assist', progress: 0, type: 'ai' }
		];

		actors.forEach(actor => {
			const actorEl = append(presence, $('.forge-presence-actor', actor.type));

			const header = append(actorEl, $('.forge-presence-header'));
			const name = append(header, $('.forge-presence-name'));
			name.textContent = actor.name;

			const activity = append(actorEl, $('.forge-presence-activity'));
			activity.textContent = actor.activity;

			if (actor.progress > 0) {
				const progressContainer = append(actorEl, $('.forge-presence-progress'));
				const bar = append(progressContainer, $('.forge-presence-progress-bar'));
				const fill = append(bar, $('.forge-presence-progress-fill'));
				fill.style.width = `${actor.progress}%`;

				const text = append(progressContainer, $('.forge-presence-progress-text'));
				text.textContent = `${actor.progress}%`;
			}
		});
	}

	private renderQuickActions(): void {
		if (!this.quickActionsCard) {
			return;
		}

		this.quickActionsCard.innerHTML = '';

		const actions = append(this.quickActionsCard, $('.forge-quick-actions'));

		// Ask Claude button
		const askButton = append(actions, $('button.forge-quick-action-button'));
		const askIcon = append(askButton, $('.forge-quick-action-icon'));
		askIcon.textContent = '💬';
		const askText = document.createTextNode('Ask Claude');
		askButton.appendChild(askText);

		askButton.onclick = () => {
			// TODO: Open Claude chat
		};

		// Quick input
		const inputContainer = append(actions, $('.forge-quick-input'));
		const input = append(inputContainer, $('input'));
		input.placeholder = 'Quick command...';
		input.type = 'text';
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
			type: Parts.STATE_HUD_PART
		};
	}
}
