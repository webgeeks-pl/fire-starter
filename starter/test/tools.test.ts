import { describe, expect, it } from 'vitest';
import { commandLine, quoteForCmd } from '../src/execute.ts';
import { atLeast, installSteps, nodeUpgradeHint } from '../src/tools.ts';

const has = (...commands: string[]) => new Set(commands);

describe('installing tools', () => {
	it("uses the machine's own package manager", () => {
		expect(installSteps('gh', 'darwin', has('brew'), false)).toEqual([
			['brew', 'install', 'gh'],
		]);
		expect(installSteps('docker', 'darwin', has('brew'), false)).toEqual([
			['brew', 'install', '--cask', 'docker-desktop'],
		]);
		expect(installSteps('just', 'win32', has('winget'), false)?.[0]?.slice(0, 4)).toEqual([
			'winget',
			'install',
			'--id',
			'Casey.Just',
		]);
		expect(installSteps('gh', 'linux', has('sudo', 'dnf'), false)).toEqual([
			['sudo', 'dnf', 'install', '-y', 'gh'],
		]);
		expect(installSteps('dotnet', 'linux', has('sudo', 'apt-get'), false)).toEqual([
			['sudo', 'apt-get', 'update'],
			['sudo', 'apt-get', 'install', '-y', 'dotnet-sdk-10.0'],
		]);
		expect(installSteps('gh', 'linux', has('sudo', 'pacman'), false)).toEqual([
			['sudo', 'pacman', '-S', '--noconfirm', 'github-cli'],
		]);
	});

	it('needs no sudo as root', () => {
		expect(installSteps('just', 'linux', has('dnf'), true)).toEqual([
			['dnf', 'install', '-y', 'just'],
		]);
	});

	it('sends people to the website when it has no one-command install', () => {
		expect(installSteps('gh', 'darwin', has(), false)).toBeUndefined();
		expect(installSteps('gh', 'win32', has(), false)).toBeUndefined();
		expect(installSteps('gh', 'linux', has('dnf'), false)).toBeUndefined();
		expect(installSteps('gh', 'linux', has('sudo', 'zypper'), false)).toBeUndefined();
		expect(installSteps('docker', 'linux', has('sudo', 'dnf'), false)).toBeUndefined();
	});
});

describe('versions', () => {
	it('compares them part by part', () => {
		expect(atLeast([24, 15, 0], [24, 15])).toBe(true);
		expect(atLeast([24, 14, 9], [24, 15])).toBe(false);
		expect(atLeast([25, 0, 0], [24, 15])).toBe(true);
		expect(atLeast([1, 43, 9], [1, 44])).toBe(false);
	});

	it('says how to get a newer Node the way this one was installed', () => {
		expect(nodeUpgradeHint({ NVM_DIR: '/x' }, 'linux')).toContain('nvm install 24');
		expect(nodeUpgradeHint({ VOLTA_HOME: '/x' }, 'darwin')).toContain('volta');
		expect(nodeUpgradeHint({}, 'darwin')).toContain('brew upgrade node');
	});
});

describe('commands on Windows', () => {
	it('quote each argument for the program and for cmd.exe', () => {
		expect(commandLine('git', ['commit', '-m', 'chore: start demo'], 'win32')).toEqual([
			'git ^"commit^" ^"-m^" ^"chore: start demo^"',
			[],
			{ shell: true },
		]);
		expect(quoteForCmd('a "b" & c')).toBe('^"a \\^"b\\^" ^& c^"');
		expect(quoteForCmd('C:\\dir\\')).toBe('^"C:\\dir\\\\^"');
		expect(commandLine('C:\\Users\\Jan Kowalski\\demo\\geek.cmd', ['doctor'], 'win32')[0]).toBe(
			'"C:\\Users\\Jan Kowalski\\demo\\geek.cmd" ^"doctor^"',
		);
	});

	it('pass arguments as they are elsewhere', () => {
		expect(commandLine('git', ['commit', '-m', 'a b'], 'linux')).toEqual([
			'git',
			['commit', '-m', 'a b'],
			{ shell: false },
		]);
	});
});
