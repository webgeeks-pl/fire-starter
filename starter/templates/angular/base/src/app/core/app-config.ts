import { Injectable } from '@angular/core';

/** The shape of /config.json. Add a field here whenever you add a key to .env.example. */
export interface AppConfig {
	environment: string;<%= authConfigType %>
}

/**
 * Settings come from /config.json at runtime instead of being compiled in, so the same build can be deployed to
 * every environment. Locally, `just secrets-sync` writes the file.
 */
@Injectable({ providedIn: 'root' })
export class AppConfigService {
	private config?: AppConfig;

	get value(): AppConfig {
		if (!this.config) {
			throw new Error('AppConfig was read before it was loaded.');
		}
		return this.config;
	}

	async load(): Promise<void> {
		// Plain fetch, not HttpClient: interceptors (e.g. auth) may themselves need this config.
		const response = await fetch('/config.json', { cache: 'no-cache' });
		if (!response.ok) {
			throw new Error(`Couldn't load /config.json (${response.status}). Locally: run just secrets-sync.`);
		}
		this.config = (await response.json()) as AppConfig;
	}
}
