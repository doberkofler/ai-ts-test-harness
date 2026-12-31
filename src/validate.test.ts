import {describe, expect, it, vi} from 'vitest';
import {type ChangedFilesArtifact, type Problem, type ProblemExecutionResult} from './types.ts';
import {validateCommand} from './validate.ts';

type RunProblemFn = (problem: Problem, artifact: ChangedFilesArtifact) => Promise<ProblemExecutionResult>;

const solutionArtifact: ChangedFilesArtifact = {
	kind: 'changed-files-v1',
	files: [{path: 'src/sum.ts', content: 'export const sum = (a: number, b: number): number => a + b;\n'}],
};

const implementProblem: Problem = {
	name: 'sum',
	category: 'arithmetic',
	description: 'Add two numbers',
	files: [{path: 'src/sum.ts', content: 'export const sum = (a: number, b: number): number => 0;\n'}],
	tests: [{path: 'tests/sum.test.ts', content: ''}],
	solution: solutionArtifact,
};

const missingSolutionProblem: Problem = {
	name: 'no-solution-yet',
	category: 'pending',
	description: 'Problem without a provided solution',
	files: [{path: 'src/main.ts', content: 'export const value = 0;\n'}],
	tests: [{path: 'tests/main.test.ts', content: ''}],
};

describe('validateCommand', () => {
	it('runs provided solutions and negative checks', async () => {
		const chunks: string[] = [];
		const logSpy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array): boolean => {
			chunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString());
			return true;
		});
		const runProblemFn = vi.fn<RunProblemFn>(async (_problem: Problem, artifact: ChangedFilesArtifact) => {
			await Promise.resolve();
			const serialized = JSON.stringify(artifact);
			if (serialized.includes('__invalid_solution__')) {
				return {problem: 'x', category: 'x', artifact, passed: false};
			}

			return {problem: 'x', category: 'x', artifact, passed: true};
		});

		await validateCommand({
			test: undefined,
			category: undefined,
			debug: false,
			loadProblemsFn: () => [implementProblem, missingSolutionProblem],
			runProblemFn,
		});

		expect(runProblemFn).toHaveBeenCalledTimes(2);
		const output = chunks.join('');
		expect(output).toContain('[ 1/1] arithmetic/sum');
		expect(output).toContain('no-solution-yet');
		expect(output).toContain('missing-solution');
		expect(output).toContain('Validation passed for 1/2 problems with solutions (2 checks).');
		logSpy.mockRestore();
	});

	it('throws when provided solution fails', async () => {
		const runProblemFn = vi.fn<RunProblemFn>(async (_problem, artifact) => {
			await Promise.resolve();
			return {
				problem: 'sum',
				category: 'arithmetic',
				artifact,
				passed: false,
				error: 'bad',
			};
		});

		await expect(
			validateCommand({
				test: 'sum',
				category: undefined,
				debug: false,
				loadProblemsFn: () => [implementProblem],
				runProblemFn,
			}),
		).rejects.toThrow('provided solution failed tests');
	});

	it('throws when invalid solution is accepted', async () => {
		const runProblemFn = vi.fn<RunProblemFn>(async (_problem, artifact) => {
			await Promise.resolve();
			return {
				problem: 'sum',
				category: 'arithmetic',
				artifact,
				passed: true,
			};
		});

		await expect(
			validateCommand({
				test: 'sum',
				category: undefined,
				debug: false,
				loadProblemsFn: () => [implementProblem],
				runProblemFn,
			}),
		).rejects.toThrow('tests accepted an intentionally invalid solution');
	});
});
