/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Forge IDE - Context Rail Contribution
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { ContextRailPart } from './contextRailPart.js';
import { IContextRailService } from './contextRailService.js';

class ContextRailService implements IContextRailService {
	declare readonly _serviceBrand: undefined;

	private part: ContextRailPart | undefined;

	constructor(
		@IInstantiationService private readonly instantiationService: IInstantiationService
	) {}

	getPart(): ContextRailPart | undefined {
		return this.part;
	}

	createPart(): ContextRailPart {
		if (!this.part) {
			this.part = this.instantiationService.createInstance(ContextRailPart);
		}
		return this.part;
	}
}

registerSingleton(IContextRailService, ContextRailService, InstantiationType.Delayed);
