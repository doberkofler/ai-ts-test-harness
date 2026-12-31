import {summarizeResults} from './core/results-summary.ts';
import {formatMs, formatClockTime} from './core/time-format.ts';
import {RUN_PHASE_LABELS, type RunPhase} from './run-phase.ts';
import {calculateAverageTokensPerSecond, estimateTokensFromChars, type RunTransferStats} from './run-transfer.ts';
import {type LlmMetrics} from './types.ts';
import {STYLES, styleText} from './utils.ts';

type CompletedProblemLineInput = {
	index: number;
	total: number;
	name: string;
	passed: boolean;
	durationMs: number;
	preferUnicode: boolean;
	detail?: string;
};

const formatStep = (index: number, total: number): string => `[${String(index + 1).padStart(2, ' ')}/${total}]`;

export const formatProblemDisplayName = (category: string, name: string): string => `${category}/${name}`;

const formatCompactCount = (value: number): string => {
	if (value >= 1e6) {
		const millions = value / 1e6;
		const rounded = Math.round(millions * 10) / 10;
		return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded}m`;
	}

	if (value >= 1e3) {
		const thousands = value / 1e3;
		const rounded = Math.round(thousands * 10) / 10;
		return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded}k`;
	}

	return String(Math.max(0, value));
};

const formatEstimatedTokensPerSecond = (responseChars: number, elapsedMs: number): string => {
	const tokensPerSecond = calculateAverageTokensPerSecond(estimateTokensFromChars(responseChars), elapsedMs);
	return `${formatCompactCount(tokensPerSecond)} tok/s`;
};

const formatEstimatedTransferSummary = (transferStats: RunTransferStats, elapsedMs: number): string => {
	const promptTokens = estimateTokensFromChars(transferStats.promptChars);
	const responseTokens = estimateTokensFromChars(transferStats.responseChars);
	return `↑${formatCompactCount(promptTokens)}t ↓${formatCompactCount(responseTokens)}t ~${formatEstimatedTokensPerSecond(transferStats.responseChars, elapsedMs)}`;
};

export const formatLlmMetricsSummary = (llmMetrics: LlmMetrics): string =>
	`↑${formatCompactCount(llmMetrics.tokens_sent)}t ↓${formatCompactCount(llmMetrics.tokens_received)}t ~${formatCompactCount(llmMetrics.average_tokens_per_second)} tok/s`;

export const formatProblemStartLine = (index: number, total: number, name: string): string =>
	`${styleText(formatStep(index, total), STYLES.dim)} ${styleText(name, STYLES.bold)}`;

type RunningLiveLineOptions = {
	phase?: RunPhase;
	transferStats?: RunTransferStats | undefined;
	etaMs?: number | undefined;
};

export const formatRunningLiveLine = (name: string, elapsedMs: number, options: RunningLiveLineOptions = {}): string => {
	const {phase = 'running', transferStats, etaMs} = options;
	const elapsedLabel = styleText(formatMs(elapsedMs, {style: 'timer'}), STYLES.dim);
	const etaLabel = typeof etaMs === 'number' && Number.isFinite(etaMs) ? styleText(`ETA ${formatMs(Math.max(0, etaMs), {style: 'timer'})}`, STYLES.dim) : '';
	if (phase === 'testing' || typeof transferStats === 'undefined') {
		return `${RUN_PHASE_LABELS[phase]} ${styleText(name, STYLES.bold)} ${elapsedLabel}${etaLabel.length > 0 ? ` ${etaLabel}` : ''}`;
	}

	const transferLabel = styleText(formatEstimatedTransferSummary(transferStats, elapsedMs), STYLES.dim);

	return `${RUN_PHASE_LABELS[phase]} ${styleText(name, STYLES.bold)} ${elapsedLabel} ${transferLabel}${etaLabel.length > 0 ? ` ${etaLabel}` : ''}`;
};

export const formatCooldownLiveLine = (currentTemp: number, thresholdTemp: number): string =>
	`Cooldown: ${styleText(`${Math.round(currentTemp)}°C`, STYLES.bold)} / ${thresholdTemp}°C`;

export const formatCooldownStaticLine = (currentTemp: number, thresholdTemp: number): string => `Cooldown: ${Math.round(currentTemp)}°C / ${thresholdTemp}°C`;

export const formatCompletedProblemLine = (input: CompletedProblemLineInput): string => {
	const statusSymbol = input.preferUnicode ? (input.passed ? '✓' : '✗') : input.passed ? 'PASS' : 'FAIL';
	const statusStyle = input.passed ? STYLES.green : STYLES.red;
	const detailLabel = typeof input.detail === 'string' && input.detail.length > 0 ? ` ${styleText(input.detail, STYLES.dim)}` : '';
	return `${styleText(statusSymbol, statusStyle)} ${styleText(formatStep(input.index, input.total), STYLES.dim)} ${styleText(input.name, STYLES.bold)} ${styleText(`(${formatMs(input.durationMs)})`, STYLES.dim)}${detailLabel}`;
};

export const formatRunFooterLines = (results: readonly {passed: boolean}[], startedAtMs: number, endedAtMs: number): string[] => {
	const summary = summarizeResults(results);
	return [
		styleText('Run Summary', STYLES.bold),
		`Problems   : ${summary.total}`,
		`Passed     : ${styleText(String(summary.passed), STYLES.green)}`,
		`Failed     : ${summary.failed > 0 ? styleText(String(summary.failed), STYLES.red) : summary.failed}`,
		`Start at   : ${formatClockTime(new Date(startedAtMs))}`,
		`Duration   : ${formatMs(Math.max(0, endedAtMs - startedAtMs))}`,
	];
};
