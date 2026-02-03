/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Forge IDE - Context Rail Service Interface
 *--------------------------------------------------------------------------------------------*/

import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { ContextRailPart } from './contextRailPart.js';

export const IContextRailService = createDecorator<IContextRailService>('contextRailService');

export interface IContextRailService {
	readonly _serviceBrand: undefined;

	/**
	 * Get the context rail part instance
	 */
	getPart(): ContextRailPart | undefined;

	/**
	 * Create the context rail part
	 */
	createPart(): ContextRailPart;
}
