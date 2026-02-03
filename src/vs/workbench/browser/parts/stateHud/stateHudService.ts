/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Forge IDE - State HUD Service Interface
 *--------------------------------------------------------------------------------------------*/

import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { StateHudPart } from './stateHudPart.js';

export const IStateHudService = createDecorator<IStateHudService>('stateHudService');

export interface IStateHudService {
	readonly _serviceBrand: undefined;

	/**
	 * Get the state HUD part instance
	 */
	getPart(): StateHudPart | undefined;

	/**
	 * Create the state HUD part
	 */
	createPart(): StateHudPart;

	/**
	 * Update build status
	 */
	updateBuildStatus(status: { state: 'success' | 'warning' | 'error' | 'running'; message: string }): void;

	/**
	 * Update timeline with a new event
	 */
	updateTimeline(event: { text: string; time: string }): void;

	/**
	 * Update actor presence information
	 */
	updateActorPresence(actor: { name: string; activity: string; progress?: number }): void;
}
