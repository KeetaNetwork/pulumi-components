import { defineConfig } from 'vitest/config';

function isCI() {
	return(process.env.CI === 'true');
}

export default defineConfig({
	test: {
		// Long timeout for infrastructure tests (Cloud SQL + networking can take 20+ min)
		testTimeout: 1_800_000, // 30 minutes
		hookTimeout: 900_000, // 15 minutes for setup/teardown

		// Run tests sequentially to avoid resource conflicts
		pool: 'forks',
		poolOptions: {
			forks: {
				singleFork: true
			}
		},

		// Include integration tests
		include: ['tests/**/*.test.ts'],

		// Reporter for CI visibility
		reporters: ['verbose'],

		// Fail fast on first error
		bail: 1,

		/*
		 * Coverage is only collected by "make test-unit" (it passes
		 * "--coverage"): the integration tests run the code in Pulumi's
		 * own processes, where it cannot be measured
		 */
		coverage: {
			provider: 'v8',
			/*
			 * "json-summary" and "json" feed the coverage comment on pull
			 * requests (see ".github/workflows/lint.yaml")
			 */
			reporter: ['text-summary', 'lcov', 'json-summary', 'json'],
			reportsDirectory: '.coverage',
			/*
			 * Only enforced in CI, which runs every unit test: running a
			 * subset of the tests locally would always fall below them.
			 *
			 * They sit at today's coverage rounded down to a multiple of 5,
			 * under the 80% of the other repositories, because the totals
			 * are undercounted: the tests that build dynamic resources
			 * load "src" a second time through
			 * Node's own loader ("tests/unit/harness/load-sources.ts"), and
			 * that copy's counts do not merge with Vitest's. Raise them to
			 * 80 once that is fixed.
			 */
			thresholds: isCI() ? {
				lines: 75,
				statements: 75,
				functions: 75
			} : undefined,
			include: ['src/**/*.ts']
		}
	}
});
