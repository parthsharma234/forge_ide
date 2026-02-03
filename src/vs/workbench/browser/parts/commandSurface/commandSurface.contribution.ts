/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Forge IDE - Command Surface Contribution
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { IInstantiationService } from '../../../../platform/instantiation/common/instantiation.js';
import { CommandSurfacePart } from './commandSurfacePart.js';
import { ICommandSurfaceService } from './commandSurfaceService.js';
import { registerAction2, Action2 } from '../../../../platform/actions/common/actions.js';
import { KeyCode, KeyMod } from '../../../../base/common/keyCodes.js';
import { KeybindingWeight } from '../../../../platform/keybinding/common/keybindingsRegistry.js';
import { localize2 } from '../../../../nls.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';

class CommandSurfaceService implements ICommandSurfaceService {
	declare readonly _serviceBrand: undefined;

	private part: CommandSurfacePart | undefined;

	constructor(
		@IInstantiationService private readonly instantiationService: IInstantiationService
	) {}

	getPart(): CommandSurfacePart | undefined {
		return this.part;
	}

	createPart(): CommandSurfacePart {
		if (!this.part) {
			this.part = this.instantiationService.createInstance(CommandSurfacePart);
		}
		return this.part;
	}

	show(): void {
		this.part?.show();
	}

	hide(): void {
		this.part?.hide();
	}

	toggle(): void {
		this.part?.toggle();
	}
}

registerSingleton(ICommandSurfaceService, CommandSurfaceService, InstantiationType.Delayed);

// Register command to open command surface
registerAction2(class extends Action2 {
	constructor() {
		super({
			id: 'workbench.action.showForgeCommandSurface',
			title: localize2('showForgeCommandSurface', "Show Forge Command Surface"),
			keybinding: {
				primary: KeyMod.CtrlCmd | KeyCode.KeyK,
				weight: KeybindingWeight.WorkbenchContrib
			}
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const commandSurfaceService = accessor.get(ICommandSurfaceService);
		commandSurfaceService.toggle();
	}
});
