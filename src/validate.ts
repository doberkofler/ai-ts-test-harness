import {parseCategoryFilter, selectProblemsByFilters} from './core/problem-selection.ts';
import {clearLiveLine, replaceLiveLine, supportsLiveLine, writeLiveLine} from './core/tty-live-line.ts';
import {loadProblems} from './load-problems.ts';
import {formatCompletedProblemLine, formatProblemDisplayName, formatProblemStartLine, formatRunningLiveLine} from './run-progress.ts';
import {runProblem} from './runner.ts';
import {type ChangedFilesArtifact, type Problem, type ProblemExecutionResult} from './types.ts';
import {writeLine} from './output.ts';

const createInvalidSolution = (problem: Problem): ChangedFilesArtifact => {
	const [firstFile] = Array.isArray(problem.files) ? problem.files : [];
	return {
		kind: 'changed-files-v1',
		files: firstFile ? [{path: firstFile.path, content: 'export const __invalid_solution__ = true;\n'}] : [],
	};
};

const formatFailure = (problemName: string, issue: string): string => `- ${problemName}: ${issue}`;

const hasSolution = (problem: Problem): problem is Problem & {solution: NonNullable<Problem['solution']>} => typeof problem.solution !== 'undefined';

type ValidationStatus = 'passed' | 'failed' | 'missing-solution';

type ValidationTableRow = {
	problem: string;
	category: string;
	kind: 'workspace';
	status: ValidationStatus;
	details: string;
};

const VALIDATION_TABLE_COLUMNS: readonly (keyof ValidationTableRow)[] = ['problem', 'category', 'kind', 'status', 'details'];

const padCell = (value: string, width: number): string => value.padEnd(width, ' ');

const createHorizontalRule = (widths: readonly number[]): string => `+${widths.map((width) => '-'.repeat(width + 2)).join('+')}+`;

const createRow = (values: readonly string[], widths: readonly number[]): string => {
	const cells = values.map((value, index) => ` ${padCell(value, widths[index] ?? value.length)} `);
	return `|${cells.join('|')}|`;
};

const printValidationTable = (rows: readonly ValidationTableRow[]): void => {
	const headers = [...VALIDATION_TABLE_COLUMNS];
	const widths = headers.map((header) => {
		const widestCell = rows.reduce((max, row) => Math.max(max, row[header].length), header.length);
		return widestCell;
	});

	const horizontalRule = createHorizontalRule(widths);
	writeLine(horizontalRule);
	writeLine(createRow(headers, widths));
	writeLine(horizontalRule);
	for (const row of rows) {
		const values = headers.map((header) => row[header]);
		writeLine(createRow(values, widths));
	}
	writeLine(horizontalRule);
};

const createProvidedSolution = (problem: Problem): ChangedFilesArtifact => {
	if (typeof problem.solution === 'undefined' || typeof problem.solution === 'function') {
		throw new TypeError(`Problem "${problem.name}" is missing a solution artifact`);
	}

	return problem.solution;
};

export type ValidateCommandOptions = {
	test: string | undefined;
	category: string | undefined;
	debug: boolean;
	loadProblemsFn?: typeof loadProblems;
	runProblemFn?: typeof runProblem;
	stream?: NodeJS.WriteStream;
	log?: (message: string) => void;
	now?: () => number;
	setIntervalFn?: (callback: () => void, delayMs: number) => ReturnType<typeof setInterval>;
	clearIntervalFn?: (timerId: ReturnType<typeof setInterval>) => void;
};

type ValidateRuntimeDeps = {
	stream: NodeJS.WriteStream;
	log: (message: string) => void;
	now: () => number;
	setIntervalFn: (callback: () => void, delayMs: number) => ReturnType<typeof setInterval>;
	clearIntervalFn: (timerId: ReturnType<typeof setInterval>) => void;
	showLiveTimer: boolean;
	debug: boolean;
	runProblemFn: typeof runProblem;
};

type LiveTimerHandle = {
	stop: () => void;
};

const startLiveTimer = (input: {
	showLiveTimer: boolean;
	stream: NodeJS.WriteStream;
	problemDisplayName: string;
	now: () => number;
	setIntervalFn: (callback: () => void, delayMs: number) => ReturnType<typeof setInterval>;
	clearIntervalFn: (timerId: ReturnType<typeof setInterval>) => void;
}): LiveTimerHandle => {
	if (!input.showLiveTimer) {
		return {stop: (): void => undefined};
	}

	const startedAtMs = input.now();
	writeLiveLine(input.stream, formatRunningLiveLine(input.problemDisplayName, 0));
	const timerId = input.setIntervalFn(() => {
		replaceLiveLine(input.stream, formatRunningLiveLine(input.problemDisplayName, input.now() - startedAtMs));
	}, 1000);

	return {
		stop: (): void => {
			input.clearIntervalFn(timerId);
			clearLiveLine(input.stream);
		},
	};
};

const runWithLiveTimer = async <ResultType>(timer: LiveTimerHandle, operation: Promise<ResultType>): Promise<ResultType> => {
	try {
		return await operation;
	} finally {
		timer.stop();
	}
};

type AttemptOutcome = {
	result: ProblemExecutionResult;
	durationMs: number;
};

const runValidationAttempt = async (problem: Problem, artifact: ChangedFilesArtifact, deps: ValidateRuntimeDeps): Promise<AttemptOutcome> => {
	const startedAtMs = deps.now();
	const result = await deps.runProblemFn(problem, artifact, {debug: deps.debug});
	return {result, durationMs: Math.max(0, deps.now() - startedAtMs)};
};

type ProblemCheckOutcome = {
	checks: number;
	issueMessages: string[];
	failures: string[];
	durationMs: number;
};

const checkProblemSolutions = async (problem: Problem, deps: ValidateRuntimeDeps): Promise<ProblemCheckOutcome> => {
	const solution = createProvidedSolution(problem);
	const issueMessages: string[] = [];
	const failures: string[] = [];

	const solutionOutcome = await runValidationAttempt(problem, solution, deps);
	if (!solutionOutcome.result.passed) {
		const issue = `provided solution failed tests (${solutionOutcome.result.error ?? 'unknown error'})`;
		failures.push(formatFailure(problem.name, issue));
		issueMessages.push(issue);
	}

	const invalidOutcome = await runValidationAttempt(problem, createInvalidSolution(problem), deps);
	if (invalidOutcome.result.passed) {
		const issue = 'tests accepted an intentionally invalid solution';
		failures.push(formatFailure(problem.name, issue));
		issueMessages.push(issue);
	}

	return {
		checks: 2,
		issueMessages,
		failures,
		durationMs: solutionOutcome.durationMs + invalidOutcome.durationMs,
	};
};

const validateSolvedProblem = async (input: {
	problem: Problem & {solution: NonNullable<Problem['solution']>};
	index: number;
	total: number;
	deps: ValidateRuntimeDeps;
}): Promise<ProblemCheckOutcome> => {
	const {problem, index, total, deps} = input;
	const problemDisplayName = formatProblemDisplayName(problem.category, problem.name);
	if (!deps.showLiveTimer) {
		deps.log(formatProblemStartLine(index, total, problemDisplayName));
	}

	const startedAtMs = deps.now();
	const timer = startLiveTimer({
		showLiveTimer: deps.showLiveTimer,
		stream: deps.stream,
		problemDisplayName,
		now: deps.now,
		setIntervalFn: deps.setIntervalFn,
		clearIntervalFn: deps.clearIntervalFn,
	});
	const outcome = await runWithLiveTimer(timer, checkProblemSolutions(problem, deps));
	const passed = outcome.issueMessages.length === 0;
	deps.log(
		formatCompletedProblemLine({
			index,
			total,
			name: problemDisplayName,
			passed,
			durationMs: Math.max(outcome.durationMs, deps.now() - startedAtMs),
			preferUnicode: deps.stream.isTTY,
		}),
	);
	return outcome;
};

export const validateCommand = async (options: ValidateCommandOptions): Promise<void> => {
	const stream = options.stream ?? process.stdout;
	const deps: ValidateRuntimeDeps = {
		stream,
		log: options.log ?? writeLine,
		now: options.now ?? Date.now,
		setIntervalFn: options.setIntervalFn ?? setInterval,
		clearIntervalFn: options.clearIntervalFn ?? clearInterval,
		showLiveTimer: supportsLiveLine(stream) && !options.debug,
		debug: options.debug,
		runProblemFn: options.runProblemFn ?? runProblem,
	};

	const allProblems = (options.loadProblemsFn ?? loadProblems)('./src/problems');
	const selectedCategories = parseCategoryFilter(options.category);
	const selectedProblems = selectProblemsByFilters(allProblems, options.test, selectedCategories);
	const solvedProblems = selectedProblems.filter((problem): problem is Problem & {solution: NonNullable<Problem['solution']>} => hasSolution(problem));
	const solvedCount = solvedProblems.length;
	const validationTable: ValidationTableRow[] = selectedProblems.map((problem) => ({
		problem: problem.name,
		category: problem.category,
		kind: 'workspace',
		status: hasSolution(problem) ? 'passed' : 'missing-solution',
		details: hasSolution(problem) ? 'Validation pending' : 'No solution provided yet',
	}));

	let checks = 0;
	const failures: string[] = [];

	for (const [index, problem] of solvedProblems.entries()) {
		const tableRow = validationTable.find((row) => row.problem === problem.name);
		if (typeof tableRow === 'undefined') {
			throw new TypeError(`Unable to find validation row for problem "${problem.name}"`);
		}

		// oxlint-disable-next-line no-await-in-loop
		const outcome = await validateSolvedProblem({problem, index, total: solvedProblems.length, deps});
		checks += outcome.checks;
		failures.push(...outcome.failures);
		tableRow.status = outcome.issueMessages.length === 0 ? 'passed' : 'failed';
		tableRow.details = outcome.issueMessages.length === 0 ? '' : outcome.issueMessages.join('; ');
	}

	printValidationTable(validationTable);

	if (failures.length > 0) {
		throw new Error(`Problem validation failed:\n${failures.join('\n')}`);
	}

	process.exitCode = 0;
	writeLine(`Validation passed for ${solvedCount}/${selectedProblems.length} problems with solutions (${checks} checks).`);
};
