/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Forge IDE - Action Bar Contribution
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IInstantiationService, createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { ForgeActionBarPart } from './forgeActionBar.js';

export const IForgeActionBarService = createDecorator<IForgeActionBarService>('forgeActionBarService');

export interface IForgeActionBarService {
	readonly _serviceBrand: undefined;
	getPart(): ForgeActionBarPart | undefined;
	createPart(): ForgeActionBarPart;
}

class ForgeActionBarService implements IForgeActionBarService {
	declare readonly _serviceBrand: undefined;

	private part: ForgeActionBarPart | undefined;

	constructor(
		@IInstantiationService private readonly instantiationService: IInstantiationService
	) {}

	getPart(): ForgeActionBarPart | undefined {
		return this.part;
	}

	createPart(): ForgeActionBarPart {
		if (!this.part) {
			this.part = this.instantiationService.createInstance(ForgeActionBarPart);
		}
		return this.part;
	}
}

registerSingleton(IForgeActionBarService, ForgeActionBarService, InstantiationType.Delayed);
