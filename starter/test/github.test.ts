import { describe, expect, it } from 'vitest';
import { gitHubSetup, parseAccounts } from '../src/github.ts';

// The shape of `gh auth status --json hosts`.
const status = JSON.stringify({
	hosts: {
		'github.com': [
			{
				state: 'success',
				active: true,
				host: 'github.com',
				login: 'friend',
				scopes: 'gist, read:org, repo, workflow',
			},
			{
				state: 'success',
				active: false,
				host: 'github.com',
				login: 'Team-Account',
				scopes: 'read:org',
			},
			{ state: 'error', active: false, host: 'github.com', login: 'old', scopes: 'repo' },
		],
		'ghe.example.com': [{ state: 'success', active: true, login: 'elsewhere', scopes: 'repo' }],
	},
});

describe('GitHub setup', () => {
	const accounts = parseAccounts(status);

	it('reads the github.com accounts gh is logged in to', () => {
		expect(accounts).toEqual([
			{ login: 'friend', active: true, usable: true },
			{ login: 'Team-Account', active: false, usable: false },
			{ login: 'old', active: false, usable: false },
		]);
	});

	it('is ready when gh can create private repositories for the owner', () => {
		expect(gitHubSetup('friend', accounts)).toEqual({ kind: 'ready', owner: 'friend' });
	});

	it('asks where repositories go when nobody has said', () => {
		expect(gitHubSetup(undefined, accounts)).toEqual({ kind: 'unset' });
	});

	it("spots an owner gh isn't logged in to, before any question", () => {
		expect(gitHubSetup('webgeeks-pl', accounts)).toEqual({
			kind: 'not-logged-in',
			owner: 'webgeeks-pl',
		});
	});

	it("spots a login that can't create private repositories, or has expired", () => {
		expect(gitHubSetup('team-account', accounts)).toEqual({
			kind: 'cant-create',
			owner: 'team-account',
		});
		expect(gitHubSetup('old', accounts)).toEqual({ kind: 'cant-create', owner: 'old' });
	});

	it('knows when gh is missing', () => {
		expect(gitHubSetup('friend', undefined)).toEqual({ kind: 'no-gh' });
	});
});
