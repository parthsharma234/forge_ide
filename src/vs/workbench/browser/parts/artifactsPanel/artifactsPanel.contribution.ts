/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Forge IDE - Artifacts Panel Contribution
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IInstantiationService, createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { ArtifactsPanelPart } from './artifactsPanel.js';

export const IArtifactsPanelService = createDecorator<IArtifactsPanelService>('artifactsPanelService');

export interface IArtifactsPanelService {
	readonly _serviceBrand: undefined;
	getPart(): ArtifactsPanelPart | undefined;
	createPart(): ArtifactsPanelPart;
	refresh(): void;
}

class ArtifactsPanelService implements IArtifactsPanelService {
	declare readonly _serviceBrand: undefined;

	private part: ArtifactsPanelPart | undefined;

	constructor(
		@IInstantiationService private readonly instantiationService: IInstantiationService
	) {}

	getPart(): ArtifactsPanelPart | undefined {
		return this.part;
	}

	createPart(): ArtifactsPanelPart {
		if (!this.part) {
			this.part = this.instantiationService.createInstance(ArtifactsPanelPart);
		}
		return this.part;
	}

	refresh(): void {
		// Trigger refresh of artifacts panel
		// The part handles its own refresh logic
	}
}

registerSingleton(IArtifactsPanelService, ArtifactsPanelService, InstantiationType.Delayed);
