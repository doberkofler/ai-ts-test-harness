import {readdirSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {gunzipSync} from 'node:zlib';
import {DEFAULT_RESULTS_DIR} from './config.ts';
import {summarizeResults} from './core/results-summary.ts';
import {type Result, type ResultsFile, type RuntimeConfig} from './types.ts';
import {STYLES, styleText} from './utils.ts';
import {formatMs, formatIsoToLocal} from './core/time-format.ts';
import {type RunReportEntry} from './report-core.ts';
import {writeComparisonHtml} from './report-comparison-html.ts';
import {writeIndexHtml} from './report-index-html.ts';
import {parseResultsFile} from './results-file.ts';
import {RESULTS_HTML_STYLES} from './report-results-styles.ts';
import {renderResultsScript} from './report-results-script.ts';
import {writeLine} from './output.ts';

export {parseResultsFile} from './results-file.ts';

const formatMetricValue = (value: number, fractionDigits = 0): string =>
	Number.isFinite(value)
		? value.toLocaleString(undefined, {
				maximumFractionDigits: fractionDigits,
				minimumFractionDigits: fractionDigits,
			})
		: 'n/a';

export const printSummary = (results: Result[]): void => {
	const summary = summarizeResults(results);
	const totalDurationMs = results.reduce((sum, result) => sum + result.llm_metrics.llm_duration_ms, 0);
	const totalTokensReceived = results.reduce((sum, result) => sum + result.llm_metrics.tokens_received, 0);
	const averageTokensPerSecond = totalDurationMs > 0 ? (totalTokensReceived * 1000) / totalDurationMs : 0;

	writeLine(styleText('Results', STYLES.bold));
	writeLine(styleText('─'.repeat(64), STYLES.dim));
	for (const r of results) {
		const status = r.passed ? styleText('PASS', STYLES.green) : styleText('FAIL', STYLES.red);
		writeLine(`${status}  ${r.problem.padEnd(30)} ${formatMs(r.llm_metrics.llm_duration_ms).padStart(8)}`);
		if (!r.passed && typeof r.error === 'string') {
			const firstLine = r.error.split('\n')[0] ?? r.error;
			writeLine(`${styleText('      ->', STYLES.dim)} ${firstLine}`);
		}
	}
	writeLine(styleText('─'.repeat(64), STYLES.dim));
	writeLine(`Pass@1: ${styleText(`${summary.passed}/${summary.total}`, STYLES.bold)} (${summary.passRatePercent}%)  Failed: ${summary.failed}\n`);
	writeLine(
		`Total LLM Time: ${styleText(formatMs(totalDurationMs), STYLES.bold)}  Avg Tokens/Sec: ${styleText(formatMetricValue(averageTokensPerSecond, 2), STYLES.bold)}\n`,
	);
};

export const deriveHtmlOutputPath = (jsonOutputPath: string): string => {
	const resolvedJsonOutputPath = path.resolve(jsonOutputPath);
	const lowerCased = resolvedJsonOutputPath.toLowerCase();
	const withoutExtension = lowerCased.endsWith('.json.gz')
		? resolvedJsonOutputPath.slice(0, -'.json.gz'.length)
		: lowerCased.endsWith('.json')
			? resolvedJsonOutputPath.slice(0, -'.json'.length)
			: resolvedJsonOutputPath;
	return `${withoutExtension}.html`;
};

const renderResultsHtml = (payload: ResultsFile): string => {
	const summary = summarizeResults(payload.results);
	const totalDurationMs = payload.results.reduce((sum, result) => sum + result.llm_metrics.llm_duration_ms, 0);
	const totalTokensReceived = payload.results.reduce((sum, result) => sum + result.llm_metrics.tokens_received, 0);
	const averageTokensPerSecond = totalDurationMs > 0 ? (totalTokensReceived * 1000) / totalDurationMs : 0;
	const escapedPayload = JSON.stringify(payload)
		.replaceAll('<', String.raw`\u003c`)
		.replaceAll('>', String.raw`\u003e`)
		.replaceAll('&', String.raw`\u0026`);

	const hardwareInfo = payload.system_info
		? `<span>Host: ${payload.system_info.hostname}</span>
		   <span>OS: ${payload.system_info.os}</span>
		   <span>CPU: ${payload.system_info.cpu} (${payload.system_info.ram_gb}GB RAM)${typeof payload.system_info.cpu_temp === 'number' ? ` • ${payload.system_info.cpu_temp}°C` : ''}</span>
		   ${typeof payload.system_info.gpu === 'string' && payload.system_info.gpu.length > 0 ? `<span>GPU: ${payload.system_info.gpu}${typeof payload.system_info.gpu_temp === 'number' ? ` • ${payload.system_info.gpu_temp}°C` : ''}</span>` : ''}`
		: '';

	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>AI Test Harness Results</title>
<style>
${RESULTS_HTML_STYLES}</style>
</head>
<body>
<main class="shell">
	<section class="hero">
		<h1>AI Test Harness Results</h1>
		<div class="meta">
			<span>Generated: ${formatIsoToLocal(payload.generated_at)}</span>
			<span>Model: ${payload.model}</span>
			<span>Categories: ${Array.isArray(payload.selected_categories) && payload.selected_categories.length > 0 ? payload.selected_categories.join(', ') : 'all'}</span>
			<span>Timeout: ${typeof payload.llm_timeout_secs === 'number' ? payload.llm_timeout_secs : 'n/a'}${typeof payload.llm_timeout_secs === 'number' ? 's' : ''}</span>
			${hardwareInfo}
		</div>
		<div class="cards">
			<div class="card"><div class="label">Pass Rate</div><div class="value">${summary.passRatePercent}%</div></div>
			<div class="card"><div class="label">Passed</div><div class="value">${summary.passed}</div></div>
			<div class="card"><div class="label">Failed</div><div class="value">${summary.failed}</div></div>
			<div class="card"><div class="label">Total</div><div class="value">${summary.total}</div></div>
			<div class="card"><div class="label">Total LLM Duration</div><div class="value">${formatMs(totalDurationMs)}</div></div>
			<div class="card"><div class="label">Avg Tokens/Sec</div><div class="value">${formatMetricValue(averageTokensPerSecond, 2)}</div></div>
		</div>
	</section>

	<section class="panel">
		<div class="toolbar">
			<div class="segmented" role="tablist" aria-label="Result filter">
				<button type="button" class="active" data-filter="all">All</button>
				<button type="button" data-filter="pass">Pass</button>
				<button type="button" data-filter="fail">Fail</button>
			</div>
			<input id="search" type="search" placeholder="Search by problem or category..." />
		</div>
		<div class="table-wrap">
			<table aria-label="Problem results">
				<thead>
					<tr>
						<th>Status</th>
						<th>Problem</th>
						<th>Category</th>
						<th>Duration</th>
						<th>Details</th>
					</tr>
				</thead>
				<tbody id="results-body"></tbody>
			</table>
		</div>
		<div id="empty-state" class="empty" hidden>No results match this filter.</div>
	</section>
</main>

<script>
${renderResultsScript(escapedPayload)}</script>
</body>
</html>
`;
};

export const formatResultsHtmlFile = (results: Result[], config: RuntimeConfig): string => {
	const payload: ResultsFile = {
		generated_at: new Date().toISOString(),
		model: config.model,
		ollama_url: config.ollamaUrl,
		llm_timeout_secs: config.llmTimeoutSecs,
		...(Array.isArray(config.selectedCategories) ? {selected_categories: config.selectedCategories} : {}),
		...(config.systemInfo ? {system_info: config.systemInfo} : {}),
		results,
	};
	return renderResultsHtml(payload);
};

export const writeResultsHtmlFile = (results: Result[], jsonOutputPath: string, htmlOutputPath: string | undefined, config: RuntimeConfig): string => {
	const resolvedOutputPath = typeof htmlOutputPath === 'string' ? path.resolve(htmlOutputPath) : deriveHtmlOutputPath(jsonOutputPath);
	const html = formatResultsHtmlFile(results, config);
	writeFileSync(resolvedOutputPath, html, 'utf8');
	return resolvedOutputPath;
};

const writeResultsPayloadHtmlFile = (payload: ResultsFile, jsonOutputPath: string, htmlOutputPath: string | undefined): string => {
	const resolvedOutputPath = typeof htmlOutputPath === 'string' ? path.resolve(htmlOutputPath) : deriveHtmlOutputPath(jsonOutputPath);
	const html = renderResultsHtml(payload);
	writeFileSync(resolvedOutputPath, html, 'utf8');
	return resolvedOutputPath;
};

export type ReportCommandOptions = {
	model: string;
	htmlOutput: string | undefined;
	allModels?: boolean;
};

const toSafeModelName = (model: string): string => model.replaceAll(/[^a-z0-9.-]/giu, '_');

const safeStat = (pathValue: string): ReturnType<typeof statSync> | undefined => {
	try {
		return statSync(pathValue);
	} catch {
		return undefined;
	}
};

const stripResultsExtension = (fileName: string): string | undefined => {
	const lowerCased = fileName.toLowerCase();
	if (lowerCased.endsWith('.json.gz')) {
		return fileName.slice(0, -'.json.gz'.length);
	}

	if (lowerCased.endsWith('.json')) {
		return fileName.slice(0, -'.json'.length);
	}

	return undefined;
};

const collectLatestJsonFilesForModel = (model: string): string[] => {
	const outputDir = path.resolve(DEFAULT_RESULTS_DIR);
	const baseName = toSafeModelName(model);
	const jsonPath = path.resolve(path.join(outputDir, `${baseName}.json`));
	const gzPath = `${jsonPath}.gz`;
	const candidates = [jsonPath, gzPath]
		.map((pathValue) => ({path: pathValue, stats: safeStat(pathValue)}))
		.filter((candidate): candidate is {path: string; stats: NonNullable<ReturnType<typeof safeStat>>} => {
			const {stats} = candidate;
			if (typeof stats === 'undefined') {
				return false;
			}
			return stats.isFile();
		})
		.sort((left, right) => Number(right.stats.mtimeMs) - Number(left.stats.mtimeMs));

	const [latest] = candidates;
	if (typeof latest === 'undefined') {
		throw new TypeError(`No .json/.json.gz result file found for model ${model} in ${outputDir}`);
	}

	return [latest.path];
};

const collectLatestJsonFilesForAllModels = (): string[] => {
	const outputDir = path.resolve(DEFAULT_RESULTS_DIR);
	const directoryStats = safeStat(outputDir);
	if (typeof directoryStats === 'undefined' || !directoryStats.isDirectory()) {
		throw new TypeError(`No results directory found at ${outputDir}`);
	}

	type Candidate = {
		modelKey: string;
		path: string;
		stats: NonNullable<ReturnType<typeof safeStat>>;
	};

	const latestByModel = new Map<string, Candidate>();
	for (const directoryEntry of readdirSync(outputDir, {withFileTypes: true})) {
		if (!directoryEntry.isFile()) {
			continue;
		}

		const modelKey = stripResultsExtension(directoryEntry.name);
		if (typeof modelKey !== 'string' || modelKey.length === 0) {
			continue;
		}

		const pathValue = path.resolve(path.join(outputDir, directoryEntry.name));
		const stats = safeStat(pathValue);
		if (typeof stats === 'undefined' || !stats.isFile()) {
			continue;
		}

		const candidate: Candidate = {modelKey, path: pathValue, stats};
		const existing = latestByModel.get(modelKey);
		if (typeof existing === 'undefined' || Number(candidate.stats.mtimeMs) > Number(existing.stats.mtimeMs)) {
			latestByModel.set(modelKey, candidate);
		}
	}

	const latestFiles = [...latestByModel.values()].sort((left, right) => Number(right.stats.mtimeMs) - Number(left.stats.mtimeMs));
	if (latestFiles.length === 0) {
		throw new TypeError(`No .json/.json.gz result files found in ${outputDir}`);
	}

	return latestFiles.map((entry) => entry.path);
};

const collectJsonFiles = (options: ReportCommandOptions): string[] => {
	const shouldCollectAllModels = options.allModels === true || options.model.toLowerCase() === 'all';
	return shouldCollectAllModels ? collectLatestJsonFilesForAllModels() : collectLatestJsonFilesForModel(options.model);
};

const readRunPayload = (jsonPath: string): ResultsFile => {
	const jsonContent = jsonPath.toLowerCase().endsWith('.gz') ? gunzipSync(readFileSync(jsonPath)).toString('utf8') : readFileSync(jsonPath, 'utf8');
	return parseResultsFile(jsonContent);
};

export const reportCommand = (options: ReportCommandOptions): void => {
	const jsonPaths = collectJsonFiles(options);
	if (jsonPaths.length > 1 && typeof options.htmlOutput === 'string') {
		throw new TypeError('--html-output can only be used when a single .json/.json.gz file is selected');
	}

	const runEntries: RunReportEntry[] = [];
	for (const jsonPath of jsonPaths) {
		const payload = readRunPayload(jsonPath);
		const htmlPath = writeResultsPayloadHtmlFile(payload, jsonPath, options.htmlOutput);
		runEntries.push({jsonPath, htmlPath, payload});
	}

	runEntries.sort((a, b) => Date.parse(b.payload.generated_at) - Date.parse(a.payload.generated_at));
	const [latest] = runEntries;
	if (latest) {
		printSummary(latest.payload.results);
	}
	if (typeof latest === 'undefined') {
		throw new TypeError(`No .json/.json.gz result files found in ${path.resolve(DEFAULT_RESULTS_DIR)}`);
	}

	const outputDir = path.resolve(path.parse(latest.jsonPath).dir);
	const indexPath = writeIndexHtml(runEntries, outputDir);
	const comparisonPath = writeComparisonHtml(runEntries, outputDir);

	if (jsonPaths.length === 1) {
		writeLine(`Saved HTML report to file://${latest.htmlPath}`);
	} else {
		writeLine(`Rebuilt ${jsonPaths.length} HTML reports in ${outputDir}`);
	}
	writeLine(`Saved HTML index to file://${indexPath}`);
	writeLine(`Saved HTML comparison to file://${comparisonPath}`);
};
