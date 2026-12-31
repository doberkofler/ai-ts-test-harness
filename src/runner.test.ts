import {describe, expect, it} from 'vitest';
import {runProblem} from './runner.ts';
import {type ChangedFilesArtifact, type Problem} from './types.ts';

const problem: Problem = {
	name: 'sum-case',
	category: 'arithmetic',
	description: 'Add two numbers',
	files: [{path: 'src/sum.ts', content: 'export const sum = (a: number, b: number): number => 0;\n'}],
	tests: [
		{
			path: 'tests/sum.test.ts',
			content:
				"import {describe, expect, it} from 'vitest';\nimport {sum} from '../src/sum.js';\n\ndescribe('sum', () => {\n\ttest('adds values', () => {\n\t\texpect(sum(1, 2)).toBe(3);\n\t});\n});\n",
		},
	],
};

const artifact: ChangedFilesArtifact = {
	kind: 'changed-files-v1',
	files: [{path: 'src/sum.ts', content: 'export const sum = (a: number, b: number): number => a + b;\n'}],
};

const createVitestMock = (options: {
	files?: {result?: {errors?: unknown[]}}[];
	unhandledErrors?: unknown[];
	failedFilepaths?: string[];
	failedTests?: number;
}): {
	state: {
		getCountOfFailedTests: () => number;
		getUnhandledErrors: () => unknown[];
		getFailedFilepaths: () => string[];
		getFiles: () => {result?: {errors?: unknown[]}}[];
	};
	close: () => Promise<void>;
} => ({
	state: {
		getCountOfFailedTests: (): number => options.failedTests ?? 0,
		getUnhandledErrors: (): unknown[] => options.unhandledErrors ?? [],
		getFailedFilepaths: (): string[] => options.failedFilepaths ?? [],
		getFiles: (): {result?: {errors?: unknown[]}}[] => options.files ?? [{}],
	},
	close: async (): Promise<void> => {
		await Promise.resolve();
	},
});

describe('runProblem', () => {
	it('runs changed-file artifacts through vitest', async () => {
		const result = await runProblem(problem, artifact, {
			vitestTimeoutMs: 5000,
			startVitest: async (filters, vitestOptions) => {
				const filterCount = Array.isArray(filters) ? filters.length : 0;
				expect(filterCount).toBe(1);
				expect(vitestOptions).toMatchObject({testTimeout: 5000, root: expect.any(String)});
				await Promise.resolve();
				return createVitestMock({});
			},
		});

		expect(result.passed).toBe(true);
		expect(result.artifact).toStrictEqual(artifact);
	});

	it('uses default vitest timeout when no override is provided', async () => {
		await runProblem(problem, artifact, {
			startVitest: async (_filters, vitestOptions) => {
				expect(vitestOptions).toMatchObject({testTimeout: 60_000, root: expect.any(String)});
				await Promise.resolve();
				return createVitestMock({});
			},
		});
	});

	it('uses vitest failure output when task errors exist', async () => {
		const result = await runProblem(problem, artifact, {
			startVitest: async () => {
				await Promise.resolve();
				return createVitestMock({files: [{result: {errors: [new Error('AssertionError: expected 3')]}}], unhandledErrors: []});
			},
		});

		expect(result.passed).toBe(false);
		expect(result.error).toContain('AssertionError: expected 3');
		expect(result.failure_kind).toBe('assertion');
	});

	it('classifies runtime errors from vitest task output', async () => {
		const result = await runProblem(problem, artifact, {
			startVitest: async () => {
				await Promise.resolve();
				return createVitestMock({files: [{result: {errors: [new Error('Assignment to constant variable.')]}}], unhandledErrors: []});
			},
		});

		expect(result.passed).toBe(false);
		expect(result.error).toContain('Assignment to constant variable.');
		expect(result.failure_kind).toBe('runtime');
	});

	it('fails when vitest executes no files', async () => {
		const result = await runProblem(problem, artifact, {
			startVitest: async () => {
				await Promise.resolve();
				return createVitestMock({files: []});
			},
		});

		expect(result.passed).toBe(false);
		expect(result.error).toBe('No tests were executed by Vitest');
		expect(result.failure_kind).toBe('vitest');
	});

	it('falls back to thrown error message', async () => {
		const result = await runProblem(problem, artifact, {
			startVitest: async () => {
				await Promise.resolve();
				throw new Error('runner crashed');
			},
		});

		expect(result.passed).toBe(false);
		expect(result.error).toBe('runner crashed');
		expect(result.failure_kind).toBe('vitest');
	});
});
