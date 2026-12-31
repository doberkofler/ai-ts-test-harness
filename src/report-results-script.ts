const SCRIPT_PREFIX = 'const data = ';

const SCRIPT_SUFFIX = `;\nconst body = document.getElementById('results-body');
const searchInput = document.getElementById('search');
const emptyState = document.getElementById('empty-state');
const filterButtons = Array.from(document.querySelectorAll('[data-filter]'));
let activeFilter = 'all';
const expandedResultKeys = new Set();
const selectedDetailByKey = new Map();

const DETAIL_SECTIONS = Object.freeze({
	details: 'details',
	error: 'error',
	vitestInputs: 'vitest-inputs',
	referenceSolution: 'reference-solution',
});

const BASE_DETAIL_BUTTONS = [
	{
		section: DETAIL_SECTIONS.details,
		label: 'Details and metrics',
		icon:
			'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><line x1="12" y1="10" x2="12" y2="16"></line><circle cx="12" cy="7" r="1"></circle></svg>',
	},
	{
		section: DETAIL_SECTIONS.error,
		label: 'Error output',
		icon:
			'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><line x1="12" y1="8" x2="12" y2="13"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>',
	},
	{
		section: DETAIL_SECTIONS.vitestInputs,
		label: 'Vitest inputs',
		icon:
			'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5h8l3 3v11H5V8z"></path><path d="M8 5v3h8V5"></path><line x1="9" y1="13" x2="15" y2="13"></line><line x1="9" y1="16" x2="13" y2="16"></line></svg>',
	},
	{
		section: DETAIL_SECTIONS.referenceSolution,
		label: 'Reference solution',
		icon:
			'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6h10l4 4v8a2 2 0 0 1-2 2H5z"></path><path d="M15 6v4h4"></path><line x1="8" y1="13" x2="16" y2="13"></line><line x1="8" y1="16" x2="13" y2="16"></line></svg>',
	},
];

const getDetailButtons = () => BASE_DETAIL_BUTTONS;

const escapeHtml = (value) => value
	.replaceAll('&', '&amp;')
	.replaceAll('<', '&lt;')
	.replaceAll('>', '&gt;')
	.replaceAll('"', '&quot;')
	.replaceAll("'", '&#39;');

const formatDuration = (durationMs) => durationMs < 1000
	? durationMs + 'ms'
	: (durationMs / 1000).toFixed(2) + 's';

const formatMetric = (value, fractionDigits = 0) =>
	Number.isFinite(value)
		? Number(value).toLocaleString(undefined, {
			maximumFractionDigits: fractionDigits,
			minimumFractionDigits: fractionDigits,
		})
		: 'n/a';

const getResultKey = (result) => result.problem + '::' + result.category;

const getSectionTitle = (section) => {
	if (section === DETAIL_SECTIONS.error) {
		return 'Error Output';
	}

	if (section === DETAIL_SECTIONS.vitestInputs) {
		return 'Vitest Inputs';
	}

	if (section === DETAIL_SECTIONS.referenceSolution) {
		return 'Reference Solution';
	}

	return 'Details and Metrics';
};

const renderMetrics = (metrics) => '<div class="metrics-grid">'
	+ '<div class="metric"><div class="metric-label">Duration</div><div class="metric-value">' + formatDuration(metrics.llm_duration_ms) + '</div></div>'
	+ '<div class="metric"><div class="metric-label">Tokens Sent</div><div class="metric-value">' + formatMetric(metrics.tokens_sent) + '</div></div>'
	+ '<div class="metric"><div class="metric-label">Tokens Received</div><div class="metric-value">' + formatMetric(metrics.tokens_received) + '</div></div>'
	+ '<div class="metric"><div class="metric-label">Avg Tokens/Sec</div><div class="metric-value">' + formatMetric(metrics.average_tokens_per_second, 2) + '</div></div>'
	+ '</div>';

const renderDetailSection = (result, section) => {
	if (section === DETAIL_SECTIONS.error) {
		return '<div class="error">' + escapeHtml(typeof result.error === 'string' && result.error.length > 0 ? result.error : 'No error output.') + '</div>';
	}

	if (section === DETAIL_SECTIONS.vitestInputs) {
		const testedWorkspace = !result.tested_workspace || result.tested_workspace.kind !== 'changed-files-v1'
			? '<div class="program">No tested workspace snapshot captured for this result.</div>'
			: renderArtifact(result.tested_workspace);
		const testsSnapshot = !Array.isArray(result.tests_snapshot) || result.tests_snapshot.length === 0
			? '<div class="program">No test snapshot captured for this result.</div>'
			: result.tests_snapshot
				.map((file) => '<div class="program-label">' + escapeHtml(file.path) + ':</div>' + '<div class="program">' + escapeHtml(file.content) + '</div>')
				.join('');

		return '<div class="program-label">Model output:</div>'
			+ renderArtifact(result.artifact, result.program)
			+ '<div class="program-label">Workspace under test:</div>'
			+ testedWorkspace
			+ '<div class="program-label">Tests used by Vitest:</div>'
			+ testsSnapshot;
	}

	if (section === DETAIL_SECTIONS.referenceSolution) {
		if (!result.reference_solution || result.reference_solution.kind !== 'changed-files-v1' || result.reference_solution.files.length === 0) {
			return '<div class="program">No reference solution is defined for this problem.</div>';
		}
		return renderArtifact(result.reference_solution);
	}

	return renderMetrics(result.llm_metrics);
};

const renderArtifact = (artifact, program) => {
	if (!artifact || artifact.kind !== 'changed-files-v1' || !Array.isArray(artifact.files) || artifact.files.length === 0) {
		if (typeof program === 'string' && program.length > 0) {
			return '<div class="program">' + escapeHtml(program) + '</div>';
		}
		return '<div class="program">No artifact output.</div>';
	}

	return artifact.files
		.map((file) => '<div class="program-label">' + escapeHtml(file.path) + ':</div>' + '<div class="program">' + escapeHtml(file.content) + '</div>')
		.join('');
};

const render = () => {
	const query = searchInput.value.trim().toLowerCase();
	const filtered = data.results.filter((result) => {
		if (activeFilter === 'pass' && !result.passed) {
			return false;
		}

		if (activeFilter === 'fail' && result.passed) {
			return false;
		}

		if (query.length > 0 && !result.problem.toLowerCase().includes(query) && !result.category.toLowerCase().includes(query)) {
			return false;
		}

		return true;
	});

	if (filtered.length === 0) {
		body.innerHTML = '';
		emptyState.hidden = false;
		return;
	}

	emptyState.hidden = true;
	body.innerHTML = filtered
		.map((result) => {
			const resultKey = getResultKey(result);
			const detailButtons = getDetailButtons(result);
			const statusClass = result.passed ? 'pass' : 'fail';
			const statusText = result.passed ? 'PASS' : 'FAIL';
			const isExpanded = expandedResultKeys.has(resultKey);
			const selectedSection = selectedDetailByKey.get(resultKey) ?? DETAIL_SECTIONS.details;
			const sectionTitle = getSectionTitle(selectedSection);
			const tabActions = '<div class="detail-tabs">'
				+ detailButtons.map((buttonConfig) => {
					const isActive = isExpanded && selectedSection === buttonConfig.section;
					return '<button type="button" class="detail-tab ' + (isActive ? 'active' : '') + '"'
						+ ' data-detail-key="' + escapeHtml(resultKey) + '"'
						+ ' data-detail-section="' + buttonConfig.section + '"'
						+ ' aria-label="' + buttonConfig.label + '"'
						+ ' title="' + buttonConfig.label + '"'
						+ ' aria-pressed="' + (isActive ? 'true' : 'false') + '">'
						+ buttonConfig.icon
						+ '</button>';
				}).join('')
				+ '</div>';
			const detailsRow = isExpanded
				? '<tr class="drilldown-row" data-parent-key="' + escapeHtml(resultKey) + '">'
					+ '<td colspan="5">'
					+ '<div class="drilldown-content">'
					+ '<div class="drilldown-meta">' + statusText + ' • ' + escapeHtml(result.category) + ' • ' + formatDuration(result.llm_metrics.llm_duration_ms) + '</div>'
					+ '<div class="section-title">' + sectionTitle + '</div>'
					+ renderDetailSection(result, selectedSection)
					+ '</div>'
					+ '</td>'
					+ '</tr>'
				: '';

			return '<tr data-key="' + escapeHtml(resultKey) + '" data-expanded="' + (isExpanded ? 'true' : 'false') + '">'
				+ '<td><span class="badge ' + statusClass + '">' + statusText + '</span></td>'
				+ '<td>' + escapeHtml(result.problem) + '</td>'
				+ '<td>' + escapeHtml(result.category) + '</td>'
				+ '<td>' + formatDuration(result.llm_metrics.llm_duration_ms) + '</td>'
				+ '<td class="details-actions">' + tabActions + '</td>'
				+ '</tr>'
				+ detailsRow;
		})
		.join('');

	for (const trigger of Array.from(document.querySelectorAll('[data-detail-key]'))) {
		trigger.addEventListener('click', () => {
			const key = trigger.getAttribute('data-detail-key') ?? '';
			const section = trigger.getAttribute('data-detail-section') ?? DETAIL_SECTIONS.details;
			if (key.length === 0) {
				return;
			}

			const currentSection = selectedDetailByKey.get(key) ?? DETAIL_SECTIONS.details;
			if (expandedResultKeys.has(key) && currentSection === section) {
				expandedResultKeys.delete(key);
			} else {
				expandedResultKeys.add(key);
				selectedDetailByKey.set(key, section);
			}
			render();
		});
	}
};

for (const button of filterButtons) {
	button.addEventListener('click', () => {
		activeFilter = button.dataset.filter ?? 'all';
		for (const item of filterButtons) {
			item.classList.toggle('active', item === button);
		}
		render();
	});
}

searchInput.addEventListener('input', render);
render();
`;

export const renderResultsScript = (escapedPayload: string): string => `${SCRIPT_PREFIX}${escapedPayload}${SCRIPT_SUFFIX}`;
