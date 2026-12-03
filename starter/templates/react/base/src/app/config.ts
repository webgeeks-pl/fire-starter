/** The shape of /config.json. Add a field here whenever you add a key to config.example.json. */
export interface AppConfig {
	environment: string;<%= authConfigType %>
}

let config: AppConfig | undefined;

/**
 * Settings come from /config.json at runtime instead of being compiled in, so the same build can be deployed to
 * every environment. Locally, `just secrets-sync` writes the file.
 */
export async function loadConfig(): Promise<void> {
	const response = await fetch('/config.json', { cache: 'no-cache' });
	if (!response.ok) {
		throw new Error(`Couldn't load /config.json (${response.status}). Locally: run just secrets-sync.`);
	}
	config = (await response.json()) as AppConfig;
}

export function appConfig(): AppConfig {
	if (!config) {
		throw new Error('The config was read before it was loaded.');
	}
	return config;
}
