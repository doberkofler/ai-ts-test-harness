import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {gzipSync} from 'node:zlib';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {formatResultsFile} from './run.ts';
import {deriveHtmlOutputPath, printSummary, reportCommand, writeResultsHtmlFile} from './report.ts';
import {type Result, type RuntimeConfig} from './types.ts';
import {DEFAULT_COOLDOWN_TEMP_THRESHOLD} from './config.ts';

const llmMetrics = (llmDurationMs: number): Result['llm_metrics'] => ({
	llm_duration_ms: llmDurationMs,
	tokens_sent: 0,
	tokens_received: 0,
	average_tokens_per_second: 0,
});

const runtimeConfig: RuntimeConfig = {
	model: 'test-model',
	debug: false,
	llmTimeoutSecs: 60,
	vitestTimeoutSecs: 60,
	cooldownTempThreshold: DEFAULT_COOLDOWN_TEMP_THRESHOLD,
	ollamaUrl: 'http://localhost:11434/v1',
};

const sampleResults: Result[] = [
	{problem: 'sum', category: 'arithmetic', program: 'return a + b;', passed: true, llm_metrics: llmMetrics(10)},
	{problem: 'max', category: 'arithmetic', program: 'return Math.max(a, b);', passed: false, error: 'first line\nsecond line', llm_metrics: llmMetrics(12)},
];

let tempDir = '';
let originalCwd = '';

type StdoutCapture = {
	output: () => string;
	restore: () => void;
};

const captureStdout = (): StdoutCapture => {
	const chunks: string[] = [];
	const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array): boolean => {
		chunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString());
		return true;
	});
	return {
		output: (): string => chunks.join(''),
		restore: (): void => {
			writeSpy.mockRestore();
		},
	};
};

const beginTempWorkspace = (): void => {
	tempDir = mkdtempSync(path.join(tmpdir(), 'report-command-'));
	originalCwd = process.cwd();
	process.chdir(tempDir);
};

const endTempWorkspace = (): void => {
	process.chdir(originalCwd);
	if (tempDir.length > 0) {
		rmSync(tempDir, {recursive: true, force: true});
	}
};

describe('report helpers', () => {
	beforeEach(() => {
		beginTempWorkspace();
	});

	afterEach(() => {
		endTempWorkspace();
	});

	it('derives html output path from json path', () => {
		const jsonPath = path.join(tempDir, 'nested', 'results.json');
		expect(deriveHtmlOutputPath(jsonPath)).toBe(path.join(tempDir, 'nested', 'results.html'));
	});

	it('derives html output path from compressed json path', () => {
		const jsonPath = path.join(tempDir, 'nested', 'results.json.gz');
		expect(deriveHtmlOutputPath(jsonPath)).toBe(path.join(tempDir, 'nested', 'results.html'));
	});

	it('writes html report to derived path when html output is omitted', () => {
		const jsonPath = path.join(tempDir, 'results.json');
		const htmlPath = writeResultsHtmlFile(sampleResults, jsonPath, undefined, runtimeConfig);

		expect(htmlPath).toBe(path.join(tempDir, 'results.html'));
		expect(existsSync(htmlPath)).toBe(true);
		expect(readFileSync(htmlPath, 'utf8')).toContain('<title>AI Test Harness Results</title>');
	});

	it('runs report command from json and writes html file', () => {
		const payload = formatResultsFile(sampleResults, runtimeConfig);
		const jsonPath = path.join(tempDir, 'results', 'test-model.json');
		mkdirSync(path.join(tempDir, 'results'), {recursive: true});
		const customHtmlPath = path.join(tempDir, 'custom-report.html');
		writeFileSync(jsonPath, `${JSON.stringify(payload, undefined, 2)}\n`, 'utf8');

		const stdoutCapture = captureStdout();

		reportCommand({model: 'test-model', htmlOutput: customHtmlPath});

		expect(existsSync(customHtmlPath)).toBe(true);
		expect(stdoutCapture.output().length).toBeGreaterThan(0);
		expect(stdoutCapture.output()).toContain('Saved HTML report to file://');
		stdoutCapture.restore();
	});

	it('runs report command from compressed json and writes html file', () => {
		const payload = formatResultsFile(sampleResults, runtimeConfig);
		const jsonPath = path.join(tempDir, 'results', 'test-model.json.gz');
		mkdirSync(path.join(tempDir, 'results'), {recursive: true});
		const customHtmlPath = path.join(tempDir, 'compressed-report.html');
		writeFileSync(jsonPath, gzipSync(`${JSON.stringify(payload, undefined, 2)}\n`));

		const stdoutCapture = captureStdout();

		reportCommand({model: 'test-model', htmlOutput: customHtmlPath});

		expect(existsSync(customHtmlPath)).toBe(true);
		expect(stdoutCapture.output().length).toBeGreaterThan(0);
		expect(stdoutCapture.output()).toContain('Saved HTML report to file://');
		stdoutCapture.restore();
	});
});

describe('report command multi-model reports', () => {
	beforeEach(() => {
		beginTempWorkspace();
	});

	afterEach(() => {
		endTempWorkspace();
	});

	it('rebuilds all reports and writes comparison report', () => {
		const firstPayload = formatResultsFile(sampleResults, {
			...runtimeConfig,
			model: 'model-a',
			selectedCategories: ['arithmetic'],
		});
		const secondPayload = formatResultsFile([{problem: 'sum', category: 'arithmetic', program: 'return a + b;', passed: true, llm_metrics: llmMetrics(30)}], {
			...runtimeConfig,
			model: 'model-b',
		});

		const resultsDir = path.join(tempDir, 'results');
		mkdirSync(resultsDir, {recursive: true});
		writeFileSync(path.join(resultsDir, 'model-a.json'), `${JSON.stringify(firstPayload, undefined, 2)}\n`, 'utf8');
		writeFileSync(path.join(resultsDir, 'model-b.json.gz'), gzipSync(`${JSON.stringify(secondPayload, undefined, 2)}\n`));

		const stdoutCapture = captureStdout();

		reportCommand({model: 'unused-default', htmlOutput: undefined, allModels: true});

		expect(stdoutCapture.output().length).toBeGreaterThan(0);
		expect(stdoutCapture.output()).toContain('Rebuilt 2 HTML reports in');
		expect(stdoutCapture.output()).toContain('Saved HTML index to file://');
		expect(stdoutCapture.output()).toContain('Saved HTML comparison to file://');

		expect(existsSync(path.join(resultsDir, 'model-a.html'))).toBe(true);
		expect(existsSync(path.join(resultsDir, 'model-b.html'))).toBe(true);
		expect(existsSync(path.join(resultsDir, 'index.html'))).toBe(true);
		expect(existsSync(path.join(resultsDir, 'comparison.html'))).toBe(true);

		const indexHtml = readFileSync(path.join(resultsDir, 'index.html'), 'utf8');
		expect(indexHtml).toContain('Open model comparison');
		expect(indexHtml).toContain('Total LLM Duration');
		expect(indexHtml).toContain('Avg Tokens/Sec');

		const comparisonHtml = readFileSync(path.join(resultsDir, 'comparison.html'), 'utf8');
		expect(comparisonHtml).toContain('<title>AI Test Harness Model Comparison</title>');
		expect(comparisonHtml).toContain('Pass Rate');
		expect(comparisonHtml).toContain('Total LLM Duration');
		expect(comparisonHtml).toContain('Average Tokens/Sec');
		expect(comparisonHtml).toContain('model-a');
		expect(comparisonHtml).toContain('model-b');
		expect(comparisonHtml).toContain('different scopes');

		stdoutCapture.restore();
	});

	it('rebuilds all reports when model is set to all', () => {
		const firstPayload = formatResultsFile(sampleResults, {
			...runtimeConfig,
			model: 'model-a',
		});
		const secondPayload = formatResultsFile([{problem: 'sum', category: 'arithmetic', program: 'return a + b;', passed: true, llm_metrics: llmMetrics(18)}], {
			...runtimeConfig,
			model: 'model-b',
		});

		const resultsDir = path.join(tempDir, 'results');
		mkdirSync(resultsDir, {recursive: true});
		writeFileSync(path.join(resultsDir, 'model-a.json'), `${JSON.stringify(firstPayload, undefined, 2)}\n`, 'utf8');
		writeFileSync(path.join(resultsDir, 'model-b.json'), `${JSON.stringify(secondPayload, undefined, 2)}\n`, 'utf8');

		const stdoutCapture = captureStdout();

		reportCommand({model: 'all', htmlOutput: undefined});

		expect(stdoutCapture.output()).toContain('Rebuilt 2 HTML reports in');
		stdoutCapture.restore();
	});
});

describe('report command selection', () => {
	beforeEach(() => {
		beginTempWorkspace();
	});

	afterEach(() => {
		endTempWorkspace();
	});

	it('throws when html output is set for multi-model report generation', () => {
		const firstPayload = formatResultsFile(sampleResults, {
			...runtimeConfig,
			model: 'model-a',
		});
		const secondPayload = formatResultsFile([{problem: 'sum', category: 'arithmetic', program: 'return a + b;', passed: true, llm_metrics: llmMetrics(18)}], {
			...runtimeConfig,
			model: 'model-b',
		});

		const resultsDir = path.join(tempDir, 'results');
		mkdirSync(resultsDir, {recursive: true});
		writeFileSync(path.join(resultsDir, 'model-a.json'), `${JSON.stringify(firstPayload, undefined, 2)}\n`, 'utf8');
		writeFileSync(path.join(resultsDir, 'model-b.json'), `${JSON.stringify(secondPayload, undefined, 2)}\n`, 'utf8');

		expect(() => {
			reportCommand({model: 'all', htmlOutput: path.join(tempDir, 'combined.html')});
		}).toThrow('--html-output can only be used when a single .json/.json.gz file is selected');
	});

	it('picks latest result file per model when rebuilding all reports', () => {
		const oldPayload = formatResultsFile(
			[{problem: 'sum', category: 'arithmetic', program: 'return a + b;', passed: false, error: 'old run', llm_metrics: llmMetrics(10)}],
			{
				...runtimeConfig,
				model: 'model-a',
			},
		);
		const newPayload = formatResultsFile([{problem: 'sum', category: 'arithmetic', program: 'return a + b;', passed: true, llm_metrics: llmMetrics(11)}], {
			...runtimeConfig,
			model: 'model-a',
		});
		const secondModelPayload = formatResultsFile(
			[{problem: 'sum', category: 'arithmetic', program: 'return a + b;', passed: true, llm_metrics: llmMetrics(12)}],
			{
				...runtimeConfig,
				model: 'model-b',
			},
		);

		const resultsDir = path.join(tempDir, 'results');
		mkdirSync(resultsDir, {recursive: true});
		const oldPath = path.join(resultsDir, 'model-a.json');
		const newPath = path.join(resultsDir, 'model-a.json.gz');
		writeFileSync(oldPath, `${JSON.stringify(oldPayload, undefined, 2)}\n`, 'utf8');
		writeFileSync(newPath, gzipSync(`${JSON.stringify(newPayload, undefined, 2)}\n`));
		writeFileSync(path.join(resultsDir, 'model-b.json'), `${JSON.stringify(secondModelPayload, undefined, 2)}\n`, 'utf8');

		const oldDate = new Date('2024-01-01T00:00:00.000Z');
		const newDate = new Date('2024-01-01T00:00:10.000Z');
		utimesSync(oldPath, oldDate, oldDate);
		utimesSync(newPath, newDate, newDate);

		const stdoutCapture = captureStdout();

		reportCommand({model: 'all', htmlOutput: undefined});

		expect(stdoutCapture.output()).toContain('Rebuilt 2 HTML reports in');
		const modelAHtml = readFileSync(path.join(resultsDir, 'model-a.html'), 'utf8');
		expect(modelAHtml).toContain('PASS');
		expect(modelAHtml).not.toContain('old run');
		stdoutCapture.restore();
	});
});

describe('report summary output', () => {
	beforeEach(() => {
		beginTempWorkspace();
	});

	afterEach(() => {
		endTempWorkspace();
	});

	it('prints only the first line of failed error output in summary', () => {
		const stdoutCapture = captureStdout();

		printSummary(sampleResults);

		expect(stdoutCapture.output()).toContain('first line');
		expect(stdoutCapture.output()).not.toContain('second line');
		expect(stdoutCapture.output()).toContain('Total LLM Time');
		expect(stdoutCapture.output()).toContain('Avg Tokens/Sec');
		stdoutCapture.restore();
	});
});
