import {mkdtempSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {loadProblems} from './load-problems.ts';

const createTempProblemsDir = (): string => mkdtempSync(path.join(tmpdir(), 'problem-loader-'));

const writeJson = (filePath: string, value: unknown): void => {
	writeFileSync(filePath, `${JSON.stringify(value, undefined, 2)}\n`, 'utf8');
};

describe('loadProblems', () => {
	it('loads problem directories recursively and sorts by path', () => {
		const root = createTempProblemsDir();

		try {
			const addDir = path.join(root, 'algorithms', 'add');
			const fizzbuzzDir = path.join(root, 'logic', 'fizzbuzz');
			mkdirSync(path.join(addDir, 'files', 'src'), {recursive: true});
			mkdirSync(path.join(addDir, 'tests'), {recursive: true});
			mkdirSync(path.join(fizzbuzzDir, 'files', 'src'), {recursive: true});
			mkdirSync(path.join(fizzbuzzDir, 'tests'), {recursive: true});

			writeJson(path.join(addDir, 'problem.json'), {version: 1, description: 'add two values'});
			writeFileSync(path.join(addDir, 'files', 'src', 'sum.ts'), 'export const sum = (a: number, b: number): number => a + b;\n', 'utf8');
			writeFileSync(path.join(addDir, 'tests', 'sum.test.ts'), "import {expect, it} from 'vitest';\n", 'utf8');

			writeJson(path.join(fizzbuzzDir, 'problem.json'), {version: 1, description: 'fizzbuzz', llm_timeout: 7});
			writeFileSync(path.join(fizzbuzzDir, 'files', 'src', 'fizzbuzz.ts'), 'export const fizzbuzz = (): string => "ok";\n', 'utf8');
			writeFileSync(path.join(fizzbuzzDir, 'tests', 'fizzbuzz.test.ts'), "import {expect, it} from 'vitest';\n", 'utf8');

			const loaded = loadProblems(root);
			expect(loaded.map((problem) => problem.name)).toStrictEqual(['add', 'fizzbuzz']);
			expect(loaded.map((problem) => problem.category)).toStrictEqual(['algorithms', 'logic']);
			if (typeof loaded[0] === 'undefined') {
				throw new TypeError('expected first problem');
			}
			if (!Array.isArray(loaded[0].tests)) {
				throw new TypeError('expected test files array');
			}
			if (!Array.isArray(loaded[0].files)) {
				throw new TypeError('expected source files array');
			}
			expect(loaded[0].files[0]).toMatchObject({path: 'src/sum.ts'});
			expect(loaded[0].tests[0]).toMatchObject({path: 'sum.test.ts'});
			expect(loaded[1]).toMatchObject({llm_timeout: 7});
		} finally {
			rmSync(root, {recursive: true, force: true});
		}
	});

	it('throws when a problem has no category directory', () => {
		const root = createTempProblemsDir();

		try {
			const problemDir = path.join(root, 'no-category-problem');
			mkdirSync(path.join(problemDir, 'files'), {recursive: true});
			mkdirSync(path.join(problemDir, 'tests'), {recursive: true});
			writeJson(path.join(problemDir, 'problem.json'), {version: 1, description: 'bad'});

			expect(() => loadProblems(root)).toThrow('nested under a category');
		} finally {
			rmSync(root, {recursive: true, force: true});
		}
	});

	it('loads optional solution artifact from solution directory', () => {
		const root = createTempProblemsDir();

		try {
			const problemDir = path.join(root, 'logic', 'with-solution');
			mkdirSync(path.join(problemDir, 'files'), {recursive: true});
			mkdirSync(path.join(problemDir, 'tests'), {recursive: true});
			mkdirSync(path.join(problemDir, 'solution'), {recursive: true});
			writeJson(path.join(problemDir, 'problem.json'), {version: 1, description: 'desc'});
			writeFileSync(path.join(problemDir, 'files', 'index.ts'), 'export const value = 1;\n', 'utf8');
			writeFileSync(path.join(problemDir, 'tests', 'index.test.ts'), "import {expect, it} from 'vitest';\n", 'utf8');
			writeFileSync(path.join(problemDir, 'solution', 'index.ts'), 'export const value = 2;\n', 'utf8');

			const [loaded] = loadProblems(root);
			if (typeof loaded === 'undefined') {
				throw new TypeError('expected loaded problem');
			}
			expect(loaded.solution).toStrictEqual({
				kind: 'changed-files-v1',
				files: [{path: 'index.ts', content: 'export const value = 2;\n'}],
			});
		} finally {
			rmSync(root, {recursive: true, force: true});
		}
	});
});
