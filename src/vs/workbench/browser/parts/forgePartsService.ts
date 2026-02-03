/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Forge IDE - Parts Service
 *  Creates and manages Forge IDE custom parts
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../base/common/lifecycle.js';
import { InstantiationType, registerSingleton } from '../../../platform/instantiation/common/extensions.js';
import { IInstantiationService, createDecorator } from '../../../platform/instantiation/common/instantiation.js';
import { StructurePanelPart } from './structurePanel/structurePanel.js';
import { ArtifactsPanelPart } from './artifactsPanel/artifactsPanel.js';
import { ForgeActionBarPart } from './forgeActionBar/forgeActionBar.js';

export const IForgePartsService = createDecorator<IForgePartsService>('forgePartsService');

export interface IForgePartsService {
	readonly _serviceBrand: undefined;
	readonly structurePanel: StructurePanelPart;
	readonly artifactsPanel: ArtifactsPanelPart;
	readonly forgeActionBar: ForgeActionBarPart;
}

export class ForgePartsService extends Disposable implements IForgePartsService {

	declare readonly _serviceBrand: undefined;

	readonly structurePanel: StructurePanelPart;
	readonly artifactsPanel: ArtifactsPanelPart;
	readonly forgeActionBar: ForgeActionBarPart;

	constructor(
		@IInstantiationService instantiationService: IInstantiationService,
	) {
		super();

		// Create Forge IDE custom parts
		this.structurePanel = instantiationService.createInstance(StructurePanelPart);
		this.artifactsPanel = instantiationService.createInstance(ArtifactsPanelPart);
		this.forgeActionBar = instantiationService.createInstance(ForgeActionBarPart);

		// Register disposables
		this._register(this.structurePanel);
		this._register(this.artifactsPanel);
		this._register(this.forgeActionBar);
	}
}

registerSingleton(IForgePartsService, ForgePartsService, InstantiationType.Eager);
