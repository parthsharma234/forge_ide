/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Forge IDE - Structure Panel Contribution
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IInstantiationService, createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { StructurePanelPart } from './structurePanel.js';

export const IStructurePanelService = createDecorator<IStructurePanelService>('structurePanelService');

export interface IStructurePanelService {
	readonly _serviceBrand: undefined;
	getPart(): StructurePanelPart | undefined;
	createPart(): StructurePanelPart;
}

class StructurePanelService implements IStructurePanelService {
	declare readonly _serviceBrand: undefined;

	private part: StructurePanelPart | undefined;

	constructor(
		@IInstantiationService private readonly instantiationService: IInstantiationService
	) {}

	getPart(): StructurePanelPart | undefined {
		return this.part;
	}

	createPart(): StructurePanelPart {
		if (!this.part) {
			this.part = this.instantiationService.createInstance(StructurePanelPart);
		}
		return this.part;
	}
}

registerSingleton(IStructurePanelService, StructurePanelService, InstantiationType.Delayed);
