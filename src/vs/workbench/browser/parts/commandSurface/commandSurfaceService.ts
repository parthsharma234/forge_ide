/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Forge IDE - Command Surface Service Interface
 *--------------------------------------------------------------------------------------------*/

import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { CommandSurfacePart } from './commandSurfacePart.js';

export const ICommandSurfaceService = createDecorator<ICommandSurfaceService>('commandSurfaceService');

export interface ICommandSurfaceService {
	readonly _serviceBrand: undefined;

	/**
	 * Get the command surface part instance
	 */
	getPart(): CommandSurfacePart | undefined;

	/**
	 * Create the command surface part
	 */
	createPart(): CommandSurfacePart;

	/**
	 * Show the command surface
	 */
	show(): void;

	/**
	 * Hide the command surface
	 */
	hide(): void;

	/**
	 * Toggle the command surface visibility
	 */
	toggle(): void;
}
