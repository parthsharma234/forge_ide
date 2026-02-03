/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Forge IDE - Action Bar
 *  Bottom action bar with BUILD, TEST, DEPLOY, FORGERS buttons
 *--------------------------------------------------------------------------------------------*/

import './forgeActionBar.css';
import { Part } from '../../part.js';
import { IThemeService } from '../../../../platform/theme/common/themeService.js';
import { IStorageService } from '../../../../platform/storage/common/storage.js';
import { IWorkbenchLayoutService, Parts } from '../../../services/layout/browser/layoutService.js';
import { append, $ } from '../../../../base/browser/dom.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { INotificationService, Severity } from '../../../../platform/notification/common/notification.js';

interface ActionButton {
	id: string;
	label: string;
	icon: string;
	command?: string;
	onClick?: () => void;
}

export class ForgeActionBarPart extends Part {

	static readonly ID = 'workbench.parts.forgeActionBar';

	readonly minimumWidth: number = 0;
	readonly maximumWidth: number = Number.POSITIVE_INFINITY;
	readonly minimumHeight: number = 56;
	readonly maximumHeight: number = 56;

	private contentContainer: HTMLElement | undefined;
	private buttonsContainer: HTMLElement | undefined;

	constructor(
		@IThemeService themeService: IThemeService,
		@IStorageService storageService: IStorageService,
		@IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@ICommandService private readonly commandService: ICommandService,
		@INotificationService private readonly notificationService: INotificationService
	) {
		super(
			ForgeActionBarPart.ID,
			{ hasTitle: false },
			themeService,
			storageService,
			layoutService
		);
	}

	protected override createContentArea(parent: HTMLElement): HTMLElement {
		this.contentContainer = append(parent, $('.forge-action-bar'));

		// Create the buttons container (centered)
		this.buttonsContainer = append(this.contentContainer, $('.forge-action-buttons'));

		// Create action buttons
		this.createButtons();

		return this.contentContainer;
	}

	private createButtons(): void {
		if (!this.buttonsContainer) return;

		const actions: ActionButton[] = [
			{
				id: 'build',
				label: 'BUILD',
				icon: this.getBuildIcon(),
				command: 'workbench.action.tasks.build'
			},
			{
				id: 'test',
				label: 'TEST',
				icon: this.getTestIcon(),
				command: 'workbench.action.tasks.test'
			},
			{
				id: 'deploy',
				label: 'DEPLOY',
				icon: this.getDeployIcon(),
				onClick: () => this.handleDeploy()
			},
			{
				id: 'forgers',
				label: 'FORGERS',
				icon: this.getForgersIcon(),
				onClick: () => this.handleForgers()
			}
		];

		actions.forEach((action, index) => {
			const button = append(this.buttonsContainer!, $(`.forge-action-button.${action.id}`));

			const iconContainer = append(button, $('.forge-action-button-icon'));
			iconContainer.innerHTML = action.icon;

			const label = append(button, $('.forge-action-button-label'));
			label.textContent = action.label;

			button.onclick = () => {
				if (action.command) {
					this.commandService.executeCommand(action.command).catch(() => {
						this.notificationService.notify({
							severity: Severity.Info,
							message: `No ${action.label.toLowerCase()} task configured. Configure a task in tasks.json.`
						});
					});
				} else if (action.onClick) {
					action.onClick();
				}
			};

			// Add active animation on click
			button.onmousedown = () => button.classList.add('active');
			button.onmouseup = () => button.classList.remove('active');
			button.onmouseleave = () => button.classList.remove('active');
		});
	}

	private handleDeploy(): void {
		this.notificationService.notify({
			severity: Severity.Info,
			message: 'Deploy functionality coming soon. Configure deployment in your project settings.'
		});
	}

	private handleForgers(): void {
		// Open the AI assistant / Forgers panel
		this.commandService.executeCommand('workbench.action.chat.open').catch(() => {
			this.notificationService.notify({
				severity: Severity.Info,
				message: 'Forgers AI assistant ready. Press Ctrl+Shift+I to start.'
			});
		});
	}

	private getBuildIcon(): string {
		return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<path d="M12 2L2 7l10 5 10-5-10-5z"/>
			<path d="M2 17l10 5 10-5"/>
			<path d="M2 12l10 5 10-5"/>
		</svg>`;
	}

	private getTestIcon(): string {
		return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
		</svg>`;
	}

	private getDeployIcon(): string {
		return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<path d="M22 2L11 13"/>
			<path d="M22 2L15 22l-4-9-9-4 20-7z"/>
		</svg>`;
	}

	private getForgersIcon(): string {
		return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
			<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
			<path d="M8 10h.01"/>
			<path d="M12 10h.01"/>
			<path d="M16 10h.01"/>
		</svg>`;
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
			type: Parts.FORGE_ACTION_BAR_PART
		};
	}
}
