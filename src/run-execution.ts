import {setTimeout as sleep} from 'node:timers/promises';
import {getCpuTemperature, getGpuTemperature} from './system-info.ts';
import {
	formatCompletedProblemLine,
	formatCooldownLiveLine,
	formatProblemDisplayName,
	formatCooldownStaticLine,
	formatLlmMetricsSummary,
	formatProblemStartLine,
	formatRunFooterLines,
	formatRunningLiveLine,
} from './run-progress.ts';
import {type RunPhase} from './run-phase.ts';
import {type RunTransferStats} from './run-transfer.ts';
import {clearLiveLine, replaceLiveLine, supportsLiveLine, writeLiveLine} from './core/tty-live-line.ts';
import {inferFailureKindFromErrorText, isConnectivityErrorText} from './failure-kind.ts';
import {solveProblem} from './solveProblem.ts';
import {type Problem, type Result} from './types.ts';
import {writeLine} from './output.ts';

export type ExecuteRunOptions = {
	model: string;
	provider?: string;
	thinking?: 'on' | 'off';
	debug: boolean;
	llmTimeoutSecs: number;
	vitestTimeoutSecs: number;
	cooldownTempThreshold: number;
	ollamaUrl: string;
	apiKey?: string;
	oauthToken?: string;
};

const MAX_COOLDOWN_WAIT_MS = 10 * 60 * 1000; // 10 minutes safety timeout
const COOLDOWN_POLL_INTERVAL_MS = 2000;

const waitForCooldown = async (
	thresholdTemp: number,
	deps: {
		stream: NodeJS.WriteStream;
		log: (message: string) => void;
		sleepMs: (durationMs: number) => Promise<void>;
		showLiveTimer: boolean;
		now: () => number;
	},
): Promise<void> => {
	if (thresholdTemp <= 0) {
		return;
	}

	const startedAt = deps.now();

	while (deps.now() >= 0) {
		// oxlint-disable-next-line no-await-in-loop
		const [cpuTemp, gpuTemp] = await Promise.all([getCpuTemperature(), getGpuTemperature()]);

		if (cpuTemp === undefined && gpuTemp === undefined) {
			throw new Error('Could not read system temperature sensors. Temperature-based cooldown is impossible on this hardware.');
		}

		const currentTemp = Math.max(cpuTemp ?? -1, gpuTemp ?? -1);

		if (currentTemp <= thresholdTemp) {
			break;
		}

		if (deps.now() - startedAt > MAX_COOLDOWN_WAIT_MS) {
			throw new Error(`System failed to cool down to ${thresholdTemp}°C within ${MAX_COOLDOWN_WAIT_MS / 60_000} minutes (Current: ${currentTemp}°C).`);
		}

		if (deps.showLiveTimer) {
			replaceLiveLine(deps.stream, formatCooldownLiveLine(currentTemp, thresholdTemp));
		} else {
			deps.log(formatCooldownStaticLine(currentTemp, thresholdTemp));
		}

		// oxlint-disable-next-line no-await-in-loop
		await deps.sleepMs(COOLDOWN_POLL_INTERVAL_MS);
	}
};

const classifyFailureKind = (result: Pick<Result, 'failure_kind' | 'error'>): string => result.failure_kind ?? inferFailureKindFromErrorText(result.error);

const summarizeErrorForDisplay = (error: string | undefined): string | undefined => {
	if (typeof error !== 'string') {
		return undefined;
	}

	const normalized = error.replaceAll(/\s+/gu, ' ').trim();
	if (normalized.length === 0) {
		return undefined;
	}

	if (/^\d{3}\s*<html/iu.test(normalized) || normalized.includes('challenge-platform')) {
		const statusMatch = /^(?<status>\d{3})\b/u.exec(normalized);
		const statusCode = statusMatch?.groups?.['status'] ?? 'HTTP error';
		return `${statusCode} provider challenge page (auth/session rejected)`;
	}

	return normalized.length > 180 ? `${normalized.slice(0, 177)}...` : normalized;
};

type ExecuteProblemsDeps = {
	stream?: NodeJS.WriteStream;
	log?: (message: string) => void;
	now?: () => number;
	sleepMs?: (durationMs: number) => Promise<void>;
	setIntervalFn?: (callback: () => void, delayMs: number) => ReturnType<typeof setInterval>;
	clearIntervalFn?: (timerId: ReturnType<typeof setInterval>) => void;
	initialResults?: Result[];
	onProblemComplete?: (results: Result[]) => void | Promise<void>;
};

const buildSolveProblemOptions = (options: ExecuteRunOptions): Omit<Parameters<typeof solveProblem>[1], 'onPhaseChange' | 'onTransferProgress'> => ({
	model: options.model,
	...(typeof options.provider === 'string' ? {provider: options.provider} : {}),
	thinking: options.thinking ?? 'off',
	ollamaUrl: options.ollamaUrl,
	...(typeof options.apiKey === 'string' ? {apiKey: options.apiKey} : {}),
	...(typeof options.oauthToken === 'string' ? {oauthToken: options.oauthToken} : {}),
	debug: options.debug,
	llmTimeoutSecs: options.llmTimeoutSecs,
	vitestTimeoutSecs: options.vitestTimeoutSecs,
});

const computeEstimatedRemainingMs = (input: {observedDurationsMs: readonly number[]; remainingProblemCount: number; elapsedMs: number}): number | undefined => {
	const {observedDurationsMs, remainingProblemCount, elapsedMs} = input;
	if (observedDurationsMs.length === 0) {
		return undefined;
	}

	const completedSum = observedDurationsMs.reduce((sum, durationMs) => sum + durationMs, 0);
	const averageProblemDurationMs = completedSum / observedDurationsMs.length;
	if (!Number.isFinite(averageProblemDurationMs) || averageProblemDurationMs <= 0) {
		return undefined;
	}

	const estimatedCurrentRemainingMs = Math.max(0, averageProblemDurationMs - elapsedMs);
	const estimatedFutureProblemsMs = averageProblemDurationMs * remainingProblemCount;
	return Math.max(0, Math.round(estimatedCurrentRemainingMs + estimatedFutureProblemsMs));
};

type SolveProblemWithProgressInput = {
	problem: Problem;
	options: ExecuteRunOptions;
	problemDisplayName: string;
	showLiveTimer: boolean;
	stream: NodeJS.WriteStream;
	now: () => number;
	setIntervalFn: (callback: () => void, delayMs: number) => ReturnType<typeof setInterval>;
	clearIntervalFn: (timerId: ReturnType<typeof setInterval>) => void;
	observedProblemDurationsMs: readonly number[];
	remainingProblemCount: number;
};

const solveProblemWithProgress = async (input: SolveProblemWithProgressInput): Promise<Result> => {
	const startedAt = input.now();
	let currentPhase: RunPhase = 'running';
	let currentTransferStats: RunTransferStats = {promptChars: 0, responseChars: 0};
	const buildLiveLine = (): string => {
		const elapsedMs = input.now() - startedAt;
		return formatRunningLiveLine(input.problemDisplayName, elapsedMs, {
			phase: currentPhase,
			transferStats: currentPhase === 'testing' ? undefined : currentTransferStats,
			etaMs: computeEstimatedRemainingMs({
				observedDurationsMs: input.observedProblemDurationsMs,
				remainingProblemCount: input.remainingProblemCount,
				elapsedMs,
			}),
		});
	};

	let timerId: ReturnType<typeof setInterval> | undefined;
	if (input.showLiveTimer) {
		writeLiveLine(input.stream, buildLiveLine());
		timerId = input.setIntervalFn(() => {
			replaceLiveLine(input.stream, buildLiveLine());
		}, 1000);
	}

	try {
		return await solveProblem(input.problem, {
			...buildSolveProblemOptions(input.options),
			onPhaseChange: (phase) => {
				currentPhase = phase;
				if (input.showLiveTimer) {
					replaceLiveLine(input.stream, buildLiveLine());
				}
			},
			onTransferProgress: (stats) => {
				currentTransferStats = stats;
			},
		});
	} finally {
		if (typeof timerId !== 'undefined') {
			input.clearIntervalFn(timerId);
			clearLiveLine(input.stream);
		}
	}
};

type CompletedProblemLogInput = {
	log: (message: string) => void;
	result: Result;
	problemDisplayName: string;
	index: number;
	total: number;
	preferUnicode: boolean;
};

const logCompletedProblem = ({log, result, problemDisplayName, index, total, preferUnicode}: CompletedProblemLogInput): string | undefined => {
	const failureKind = classifyFailureKind(result);
	const errorSummary = summarizeErrorForDisplay(result.error);
	const detail = result.passed ? formatLlmMetricsSummary(result.llm_metrics) : `[${failureKind}]`;
	log(
		formatCompletedProblemLine({
			index,
			total,
			name: problemDisplayName,
			passed: result.passed,
			durationMs: result.llm_metrics.llm_duration_ms,
			preferUnicode,
			detail,
		}),
	);
	if (!result.passed && typeof errorSummary === 'string') {
		log(`Error: ${errorSummary}`);
	}
	return errorSummary;
};

type CooldownStepInput = {
	cooldownTempThreshold: number;
	hasRemainingUnfinishedProblem: boolean;
	showLiveTimer: boolean;
	stream: NodeJS.WriteStream;
	log: (message: string) => void;
	sleepMs: (durationMs: number) => Promise<void>;
	now: () => number;
};

const maybeWaitForCooldown = async (input: CooldownStepInput): Promise<void> => {
	if (input.cooldownTempThreshold <= 0 || !input.hasRemainingUnfinishedProblem) {
		return;
	}

	if (input.showLiveTimer) {
		const [currentCpuTemp, currentGpuTemp] = await Promise.all([getCpuTemperature(), getGpuTemperature()]);
		writeLiveLine(input.stream, formatCooldownLiveLine(Math.max(currentCpuTemp ?? -1, currentGpuTemp ?? -1), input.cooldownTempThreshold));
	}

	await waitForCooldown(input.cooldownTempThreshold, {
		stream: input.stream,
		log: input.log,
		sleepMs: input.sleepMs,
		showLiveTimer: input.showLiveTimer,
		now: input.now,
	});

	if (input.showLiveTimer) {
		clearLiveLine(input.stream);
	}
};

type ResolvedExecuteDeps = {
	initialResults: Result[];
	onProblemComplete: ExecuteProblemsDeps['onProblemComplete'];
	stream: NodeJS.WriteStream;
	log: (message: string) => void;
	now: () => number;
	sleepMs: (durationMs: number) => Promise<void>;
	setIntervalFn: (callback: () => void, delayMs: number) => ReturnType<typeof setInterval>;
	clearIntervalFn: (timerId: ReturnType<typeof setInterval>) => void;
};

const resolveExecuteDeps = (deps: ExecuteProblemsDeps): ResolvedExecuteDeps => ({
	initialResults: deps.initialResults ?? [],
	onProblemComplete: deps.onProblemComplete,
	stream: deps.stream ?? process.stdout,
	log: deps.log ?? writeLine,
	now: deps.now ?? Date.now,
	sleepMs: deps.sleepMs ?? sleep,
	setIntervalFn: deps.setIntervalFn ?? setInterval,
	clearIntervalFn: deps.clearIntervalFn ?? clearInterval,
});

const collectObservedDurations = (results: readonly Result[]): number[] =>
	results.map((result) => result.llm_metrics.llm_duration_ms).filter((durationMs) => Number.isFinite(durationMs) && durationMs >= 0);

const isFatalConnectivityFailure = (result: Result): boolean => !result.passed && isConnectivityErrorText(result.error);

export const executeProblems = async (problems: Problem[], options: ExecuteRunOptions, deps: ExecuteProblemsDeps = {}): Promise<Result[]> => {
	const {initialResults, onProblemComplete, stream, log, now, sleepMs, setIntervalFn, clearIntervalFn} = resolveExecuteDeps(deps);
	const results: Result[] = [...initialResults];
	const startedAtMs = now();
	const preferUnicode = stream.isTTY;
	const showLiveTimer = supportsLiveLine(stream) && !options.debug;
	const completedProblemResults = new Map(initialResults.map((result) => [result.problem, result]));
	const pendingProblems = problems.filter((problem) => !completedProblemResults.has(problem.name));
	const observedProblemDurationsMs = collectObservedDurations(initialResults);

	for (const [index, problem] of pendingProblems.entries()) {
		const problemDisplayName = formatProblemDisplayName(problem.category, problem.name);

		if (!showLiveTimer) {
			log(formatProblemStartLine(index, pendingProblems.length, problemDisplayName));
		}

		// oxlint-disable-next-line no-await-in-loop
		const result = await solveProblemWithProgress({
			problem,
			options,
			problemDisplayName,
			showLiveTimer,
			stream,
			now,
			setIntervalFn,
			clearIntervalFn,
			observedProblemDurationsMs,
			remainingProblemCount: pendingProblems.length - (index + 1),
		});

		const errorSummary = logCompletedProblem({
			log,
			result,
			problemDisplayName,
			index,
			total: pendingProblems.length,
			preferUnicode,
		});
		results.push(result);
		completedProblemResults.set(problem.name, result);
		observedProblemDurationsMs.push(result.llm_metrics.llm_duration_ms);
		// oxlint-disable-next-line no-await-in-loop
		await onProblemComplete?.([...results]);

		if (isFatalConnectivityFailure(result)) {
			throw new TypeError(`Model connection failed while solving ${problemDisplayName}: ${errorSummary ?? 'provider authentication or connectivity error'}`);
		}

		// oxlint-disable-next-line no-await-in-loop
		await maybeWaitForCooldown({
			cooldownTempThreshold: options.cooldownTempThreshold,
			hasRemainingUnfinishedProblem: index < pendingProblems.length - 1,
			showLiveTimer,
			stream,
			log,
			sleepMs,
			now,
		});
	}

	log('');
	for (const footerLine of formatRunFooterLines(results, startedAtMs, now())) {
		log(footerLine);
	}

	return results;
};
