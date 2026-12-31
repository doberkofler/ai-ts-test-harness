export const RESULTS_HTML_STYLES = `:root {
	--bg-start: #f4f7fb;
	--bg-end: #e8f2ff;
	--text-main: #0f172a;
	--text-muted: #475569;
	--surface: rgba(255, 255, 255, 0.88);
	--surface-strong: #ffffff;
	--stroke: #d8e0ee;
	--accent: #0369a1;
	--pass: #047857;
	--fail: #b91c1c;
	--warn: #b45309;
}

* {
	box-sizing: border-box;
}

body {
	margin: 0;
	min-height: 100vh;
	font-family: 'Space Grotesk', 'Avenir Next', 'Segoe UI', sans-serif;
	color: var(--text-main);
	background:
		radial-gradient(circle at 8% 14%, rgba(14, 116, 144, 0.14), transparent 40%),
		radial-gradient(circle at 90% 18%, rgba(5, 150, 105, 0.15), transparent 34%),
		linear-gradient(180deg, var(--bg-start), var(--bg-end));
	padding: 24px;
}

.shell {
	max-width: 1100px;
	margin: 0 auto;
	animation: fadeIn 420ms ease-out;
}

.hero {
	background: linear-gradient(130deg, #0f172a, #0b4f75);
	color: #f8fafc;
	border-radius: 22px;
	padding: 24px;
	box-shadow: 0 20px 45px rgba(15, 23, 42, 0.22);
	position: relative;
	overflow: hidden;
}

.hero::after {
	content: '';
	position: absolute;
	width: 260px;
	height: 260px;
	border-radius: 999px;
	background: radial-gradient(circle, rgba(125, 211, 252, 0.36), transparent 70%);
	right: -70px;
	top: -80px;
}

h1 {
	margin: 0;
	font-size: clamp(1.5rem, 2.8vw, 2.2rem);
	letter-spacing: -0.02em;
	position: relative;
	z-index: 1;
}

.meta {
	display: flex;
	gap: 14px;
	flex-wrap: wrap;
	margin-top: 10px;
	position: relative;
	z-index: 1;
	font-size: 0.92rem;
	color: #bfdbfe;
}

.cards {
	margin-top: 18px;
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
	gap: 12px;
	position: relative;
	z-index: 1;
}

.card {
	background: rgba(255, 255, 255, 0.12);
	backdrop-filter: blur(6px);
	border: 1px solid rgba(255, 255, 255, 0.2);
	border-radius: 14px;
	padding: 12px 14px;
	min-width: 0;
	overflow: hidden;
}

.label {
	font-size: 0.78rem;
	color: #dbeafe;
	text-transform: uppercase;
	letter-spacing: 0.08em;
}

.value {
	margin-top: 6px;
	font-size: 1.3rem;
	font-weight: 700;
	letter-spacing: -0.02em;
	overflow-wrap: anywhere;
}

.panel {
	margin-top: 18px;
	background: var(--surface);
	border: 1px solid var(--stroke);
	border-radius: 18px;
	padding: 16px;
	box-shadow: 0 10px 24px rgba(15, 23, 42, 0.08);
}

.toolbar {
	display: flex;
	gap: 12px;
	flex-wrap: wrap;
	align-items: center;
	margin-bottom: 12px;
}

.segmented {
	display: inline-flex;
	padding: 4px;
	border: 1px solid var(--stroke);
	border-radius: 12px;
	background: #eef4fb;
	gap: 4px;
}

.segmented button {
	border: 0;
	background: transparent;
	padding: 7px 10px;
	border-radius: 9px;
	cursor: pointer;
	font-weight: 600;
	color: var(--text-muted);
}

.segmented button.active {
	background: var(--surface-strong);
	color: var(--text-main);
	box-shadow: 0 2px 6px rgba(15, 23, 42, 0.1);
}

input[type='search'] {
	flex: 1;
	min-width: 220px;
	border-radius: 11px;
	border: 1px solid var(--stroke);
	padding: 10px 12px;
	font: inherit;
	background: var(--surface-strong);
}

table {
	width: 100%;
	border-collapse: collapse;
	background: var(--surface-strong);
	border-radius: 14px;
	overflow: hidden;
}

.table-wrap {
	overflow-x: auto;
	border-radius: 14px;
	border: 1px solid #e7edf7;
}

th, td {
	padding: 11px 12px;
	border-bottom: 1px solid #e7edf7;
	text-align: left;
	vertical-align: top;
}

th {
	font-size: 0.82rem;
	text-transform: uppercase;
	letter-spacing: 0.08em;
	color: #334155;
	background: #f6f9ff;
}

tbody tr:hover {
	background: #f8fbff;
}

.badge {
	font-size: 0.78rem;
	font-weight: 700;
	letter-spacing: 0.05em;
	border-radius: 999px;
	padding: 3px 8px;
	display: inline-block;
	color: #fff;
	text-transform: uppercase;
}

.badge.pass {
	background: var(--pass);
}

.badge.fail {
	background: var(--fail);
}

.error {
	white-space: pre-wrap;
	font-family: 'IBM Plex Mono', 'SFMono-Regular', Consolas, monospace;
	font-size: 0.78rem;
	color: #7f1d1d;
	background: #fff6f6;
	border: 1px solid #fecaca;
	padding: 8px;
	border-radius: 9px;
	max-width: 100%;
	overflow-wrap: anywhere;
	max-height: 320px;
	overflow: auto;
}

.program-label {
	font-size: 0.82rem;
	font-weight: 600;
	color: var(--text-muted);
	margin-top: 12px;
	margin-bottom: 6px;
}

.program {
	white-space: pre-wrap;
	font-family: 'IBM Plex Mono', 'SFMono-Regular', Consolas, monospace;
	font-size: 0.78rem;
	color: var(--text-main);
	background: #f8fafc;
	border: 1px solid var(--stroke);
	padding: 8px;
	border-radius: 9px;
	max-width: 100%;
	overflow-wrap: anywhere;
	max-height: 400px;
	overflow: auto;
}

.details-actions {
	white-space: nowrap;
}


.detail-tabs {
	display: inline-flex;
	gap: 6px;
	flex-wrap: wrap;
}

.detail-tab {
	width: 30px;
	height: 30px;
	border: 1px solid var(--stroke);
	border-radius: 8px;
	padding: 0;
	background: #f8fbff;
	color: #334155;
	display: inline-flex;
	align-items: center;
	justify-content: center;
	cursor: pointer;
}

.detail-tab:hover {
	background: #eef5ff;
}

.detail-tab.active {
	background: #dbeafe;
	border-color: #93c5fd;
	color: #0f172a;
	box-shadow: 0 2px 6px rgba(15, 23, 42, 0.12);
}

.detail-tab svg {
	width: 16px;
	height: 16px;
	stroke: currentColor;
	fill: none;
	stroke-width: 1.8;
	stroke-linecap: round;
	stroke-linejoin: round;
	pointer-events: none;
}

.drilldown-row td {
	background: #f9fbff;
	padding: 0;
}

.drilldown-content {
	padding: 12px;
	border-top: 1px solid #dce7f8;
}

.drilldown-meta {
	margin-bottom: 8px;
	color: var(--text-muted);
	font-size: 0.9rem;
}

.section-title {
	font-size: 0.82rem;
	font-weight: 700;
	text-transform: uppercase;
	letter-spacing: 0.06em;
	color: #0f172a;
	margin-bottom: 8px;
}

.metrics-grid {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
	gap: 8px;
}

.metric {
	border: 1px solid var(--stroke);
	border-radius: 10px;
	padding: 8px;
	background: #f8fbff;
}

.metric-label {
	font-size: 0.75rem;
	text-transform: uppercase;
	letter-spacing: 0.05em;
	color: #64748b;
}

.metric-value {
	margin-top: 4px;
	font-size: 0.95rem;
	font-weight: 700;
	color: #0f172a;
}

.empty {
	padding: 18px;
	text-align: center;
	color: var(--text-muted);
	font-weight: 600;
}

@keyframes fadeIn {
	from {
		opacity: 0;
		transform: translateY(8px);
	}
	to {
		opacity: 1;
		transform: translateY(0);
	}
}

@media (max-width: 700px) {
	body {
		padding: 14px;
	}

	.hero {
		padding: 18px;
	}

	th:nth-child(5),
	td:nth-child(5) {
		text-align: right;
	}

	.detail-tabs {
		justify-content: flex-end;
	}
}
`;
