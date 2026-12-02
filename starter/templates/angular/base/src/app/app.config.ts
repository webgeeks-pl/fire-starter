import {
	type ApplicationConfig,
	inject,
	provideAppInitializer,
	provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { routes } from './app.routes';
import { AppConfigService } from './core/app-config';

export const appConfig: ApplicationConfig = {
	providers: [
		provideAppInitializer(() => inject(AppConfigService).load()),
		provideBrowserGlobalErrorListeners(),
		provideHttpClient(withFetch()),
		provideRouter(routes, withComponentInputBinding()),
	],
};
