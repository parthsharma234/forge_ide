/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Forge IDE - State HUD Contribution
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { StateHudPart } from './stateHudPart.js';
import { IStateHudService } from './stateHudService.js';

class StateHudService implements IStateHudService {
	declare readonly _serviceBrand: undefined;

	private part: StateHudPart | undefined;

	constructor(
		@IInstantiationService private readonly instantiationService: IInstantiationService
	) {}

	getPart(): StateHudPart | undefined {
		return this.part;
	}

	createPart(): StateHudPart {
		if (!this.part) {
			this.part = this.instantiationService.createInstance(StateHudPart);
		}
		return this.part;
	}

	updateBuildStatus(status: { state: 'success' | 'warning' | 'error' | 'running'; message: string }): void {
		// TODO: Implement
	}

	updateTimeline(event: { text: string; time: string }): void {
		// TODO: Implement
	}

	updateActorPresence(actor: { name: string; activity: string; progress?: number }): void {
		// TODO: Implement
	}
}

registerSingleton(IStateHudService, StateHudService, InstantiationType.Delayed);
