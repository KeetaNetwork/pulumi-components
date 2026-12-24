import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { promisifyExec } from '../../src/utils';

describe('promisifyExec', function() {
	it('resolves with the output of a command that succeeds', async function() {
		const result = await promisifyExec(process.execPath, [ '-e', 'console.log("out"); console.error("err")' ]);

		expect(result.exitCode).toBe(0);
		expect(result.stdout.join('')).toBe('out\n');
		expect(result.stderr.join('')).toBe('err\n');
	});

	it('rejects with the output of a command that fails', async function() {
		await expect(promisifyExec(process.execPath, [ '-e', 'console.error("broken"); process.exit(3)' ])).rejects.toThrow(/exit code 3\nbroken/);
	});

	/*
	 * Both fail before the program starts. The timeout is short because the
	 * default of this repository is made for deployments.
	 */
	it('rejects when the program is not installed', async function() {
		await expect(promisifyExec('no-such-program')).rejects.toThrow('spawn no-such-program ENOENT');
	}, 10_000);

	it('rejects when the working directory does not exist', async function() {
		await expect(promisifyExec(process.execPath, [ '--version' ], undefined, path.join(import.meta.dirname, 'no-such-directory'))).rejects.toThrow('ENOENT');
	}, 10_000);
});
