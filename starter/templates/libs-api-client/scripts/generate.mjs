import { spawnSync } from 'node:child_process';

// Spawned rather than imported so `node --watch-path` can rerun it as a whole whenever openapi.json changes.
const result = spawnSync(
	'openapi-typescript',
	[
		'openapi.json',
		'--output',
		'src/schema.ts',
		'--root-types',
		'--root-types-no-schema-prefix',
		'--default-non-nullable',
		'false',
	],
	{ stdio: 'inherit', shell: process.platform === 'win32' },
);
process.exitCode = result.status ?? 1;
