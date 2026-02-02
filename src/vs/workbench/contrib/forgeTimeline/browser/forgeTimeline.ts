/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Anthropic. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { registerSingleton, InstantiationType } from '../../../../platform/instantiation/common/extensions.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { IEditorService } from '../../../services/editor/common/editorService.js';
import { URI } from '../../../../base/common/uri.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';

/**
 * Represents a point in the editor timeline
 */
export interface ITimelineEntry {
	id: string;
	uri: URI;
	label: string;
	description?: string;
	timestamp: number;
	type: 'open' | 'edit' | 'save' | 'close';
	groupId?: number;
}

/**
 * Represents a session - a period of work
 */
export interface ISession {
	id: string;
	startTime: number;
	endTime?: number;
	entries: ITimelineEntry[];
	label: string;
}

export const IForgeTimelineService = createDecorator<IForgeTimelineService>('forgeTimelineService');

export interface IForgeTimelineService {
	readonly _serviceBrand: undefined;

	// Events
	readonly onDidTimelineChange: Event<void>;
	readonly onDidSessionChange: Event<ISession>;

	// Timeline entries
	getTimeline(): ITimelineEntry[];
	getRecentEntries(count: number): ITimelineEntry[];
	getEntriesForUri(uri: URI): ITimelineEntry[];

	// Sessions
	getCurrentSession(): ISession;
	getSessions(): ISession[];
	getSessionsSince(timestamp: number): ISession[];

	// Actions
	recordEntry(uri: URI, type: ITimelineEntry['type'], label: string, description?: string): void;
	startNewSession(label?: string): void;
	endCurrentSession(): void;

	// Queries
	getRecentUris(count: number): URI[];
	getChangedSinceLastSession(): URI[];
}

const STORAGE_KEY_SESSIONS = 'forge.timeline.sessions';
const STORAGE_KEY_CURRENT_SESSION = 'forge.timeline.currentSession';
const MAX_TIMELINE_ENTRIES = 1000;
const MAX_SESSIONS = 50;

export class ForgeTimelineService extends Disposable implements IForgeTimelineService {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidTimelineChange = this._register(new Emitter<void>());
	readonly onDidTimelineChange = this._onDidTimelineChange.event;

	private readonly _onDidSessionChange = this._register(new Emitter<ISession>());
	readonly onDidSessionChange = this._onDidSessionChange.event;

	private currentSession: ISession;
	private sessions: ISession[] = [];
	private lastActiveUri: URI | undefined;

	constructor(
		@IEditorService private readonly editorService: IEditorService,
		@IStorageService private readonly storageService: IStorageService
	) {
		super();

		// Load persisted sessions
		this.loadSessions();

		// Start or resume session
		this.currentSession = this.loadCurrentSession() || this.createNewSession();

		// Listen to editor events
		this.registerEditorListeners();
	}

	private loadSessions(): void {
		try {
			const stored = this.storageService.get(STORAGE_KEY_SESSIONS, StorageScope.WORKSPACE);
			if (stored) {
				const parsed = JSON.parse(stored);
				this.sessions = parsed.map((s: any) => ({
					...s,
					entries: s.entries.map((e: any) => ({
						...e,
						uri: URI.parse(e.uri)
					}))
				}));
			}
		} catch {
			this.sessions = [];
		}
	}

	private loadCurrentSession(): ISession | undefined {
		try {
			const stored = this.storageService.get(STORAGE_KEY_CURRENT_SESSION, StorageScope.WORKSPACE);
			if (stored) {
				const parsed = JSON.parse(stored);
				return {
					...parsed,
					entries: parsed.entries.map((e: any) => ({
						...e,
						uri: URI.parse(e.uri)
					}))
				};
			}
		} catch {
			// Ignore
		}
		return undefined;
	}

	private saveSessions(): void {
		const toStore = this.sessions.slice(-MAX_SESSIONS).map(s => ({
			...s,
			entries: s.entries.map(e => ({
				...e,
				uri: e.uri.toString()
			}))
		}));
		this.storageService.store(STORAGE_KEY_SESSIONS, JSON.stringify(toStore), StorageScope.WORKSPACE, StorageTarget.MACHINE);
	}

	private saveCurrentSession(): void {
		const toStore = {
			...this.currentSession,
			entries: this.currentSession.entries.slice(-MAX_TIMELINE_ENTRIES).map(e => ({
				...e,
				uri: e.uri.toString()
			}))
		};
		this.storageService.store(STORAGE_KEY_CURRENT_SESSION, JSON.stringify(toStore), StorageScope.WORKSPACE, StorageTarget.MACHINE);
	}

	private createNewSession(label?: string): ISession {
		const now = Date.now();
		return {
			id: `session-${now}`,
			startTime: now,
			entries: [],
			label: label || this.generateSessionLabel(now)
		};
	}

	private generateSessionLabel(timestamp: number): string {
		const date = new Date(timestamp);
		const today = new Date();
		const isToday = date.toDateString() === today.toDateString();

		if (isToday) {
			return `Today at ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
		}

		const yesterday = new Date(today);
		yesterday.setDate(yesterday.getDate() - 1);
		const isYesterday = date.toDateString() === yesterday.toDateString();

		if (isYesterday) {
			return `Yesterday at ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
		}

		return date.toLocaleString([], {
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	private registerEditorListeners(): void {
		// Track when editors are opened
		this._register(this.editorService.onDidActiveEditorChange(() => {
			const activeEditor = this.editorService.activeEditor;
			if (activeEditor) {
				const uri = activeEditor.resource;
				if (uri && (!this.lastActiveUri || !uri.toString().startsWith(this.lastActiveUri.toString()))) {
					this.recordEntry(uri, 'open', activeEditor.getName() || uri.fsPath);
					this.lastActiveUri = uri;
				}
			}
		}));

		// Track when editors are closed
		this._register(this.editorService.onDidCloseEditor(event => {
			const uri = event.editor.resource;
			if (uri) {
				this.recordEntry(uri, 'close', event.editor.getName() || uri.fsPath);
			}
		}));
	}

	// Public API

	getTimeline(): ITimelineEntry[] {
		return [...this.currentSession.entries];
	}

	getRecentEntries(count: number): ITimelineEntry[] {
		return this.currentSession.entries.slice(-count);
	}

	getEntriesForUri(uri: URI): ITimelineEntry[] {
		return this.currentSession.entries.filter(e => e.uri.toString() === uri.toString());
	}

	getCurrentSession(): ISession {
		return { ...this.currentSession };
	}

	getSessions(): ISession[] {
		return [...this.sessions, this.currentSession];
	}

	getSessionsSince(timestamp: number): ISession[] {
		return this.getSessions().filter(s => s.startTime >= timestamp);
	}

	recordEntry(uri: URI, type: ITimelineEntry['type'], label: string, description?: string): void {
		const entry: ITimelineEntry = {
			id: `entry-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
			uri,
			label,
			description,
			timestamp: Date.now(),
			type
		};

		this.currentSession.entries.push(entry);

		// Trim if too many entries
		if (this.currentSession.entries.length > MAX_TIMELINE_ENTRIES) {
			this.currentSession.entries = this.currentSession.entries.slice(-MAX_TIMELINE_ENTRIES);
		}

		this.saveCurrentSession();
		this._onDidTimelineChange.fire();
	}

	startNewSession(label?: string): void {
		// End current session
		this.endCurrentSession();

		// Create new session
		this.currentSession = this.createNewSession(label);
		this.saveCurrentSession();
		this._onDidSessionChange.fire(this.currentSession);
	}

	endCurrentSession(): void {
		this.currentSession.endTime = Date.now();
		this.sessions.push(this.currentSession);
		this.saveSessions();
	}

	getRecentUris(count: number): URI[] {
		const seen = new Set<string>();
		const result: URI[] = [];

		// Walk backwards through entries
		for (let i = this.currentSession.entries.length - 1; i >= 0 && result.length < count; i--) {
			const entry = this.currentSession.entries[i];
			const key = entry.uri.toString();
			if (!seen.has(key)) {
				seen.add(key);
				result.push(entry.uri);
			}
		}

		return result;
	}

	getChangedSinceLastSession(): URI[] {
		// Get files that have edit/save entries in current session
		const edited = new Set<string>();

		for (const entry of this.currentSession.entries) {
			if (entry.type === 'edit' || entry.type === 'save') {
				edited.add(entry.uri.toString());
			}
		}

		return Array.from(edited).map(s => URI.parse(s));
	}

	override dispose(): void {
		this.saveCurrentSession();
		super.dispose();
	}
}

registerSingleton(IForgeTimelineService, ForgeTimelineService, InstantiationType.Eager);
