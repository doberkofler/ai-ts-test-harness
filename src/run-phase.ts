export type RunPhase = 'running' | 'testing';

export const RUN_PHASE_LABELS: Record<RunPhase, string> = {
	running: 'Running',
	testing: 'Testing',
};
