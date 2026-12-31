import {type FailureKind} from './types.ts';

const normalize = (value: string | undefined): string => (typeof value === 'string' ? value.toLowerCase() : '');

const includesAny = (value: string, needles: readonly string[]): boolean => needles.some((needle) => value.includes(needle));

const TIMEOUT_MARKERS = ['timed out', 'timeout', 'abort'];

const ASSERTION_MARKERS = ['assertionerror', 'err_assertion', 'expected values to be', 'did not match the regular expression'];

const CONNECTIVITY_MARKERS = [
	'403',
	'401',
	'forbidden',
	'unauthorized',
	'cloudflare',
	'challenge-platform',
	'too many requests',
	'rate limit',
	'fetch failed',
	'econnrefused',
	'enotfound',
	'unable to verify the first certificate',
	'certificate',
	'socket hang up',
];

const VITEST_MARKERS = ['vitest', 'failed tests:', 'no tests were executed'];

const RUNTIME_MARKERS = ['typeerror', 'referenceerror', 'syntaxerror', 'rangeerror', 'assignment to constant variable', 'is not a function'];

export const isTimeoutErrorText = (error: string | undefined): boolean => includesAny(normalize(error), TIMEOUT_MARKERS);

const isAssertionErrorText = (error: string | undefined): boolean => includesAny(normalize(error), ASSERTION_MARKERS);

export const isConnectivityErrorText = (error: string | undefined): boolean => {
	const normalized = normalize(error);
	if (/^\d{3}\s*<html/iu.test(normalized)) {
		return true;
	}

	return includesAny(normalized, CONNECTIVITY_MARKERS);
};

const isVitestErrorText = (error: string | undefined): boolean => includesAny(normalize(error), VITEST_MARKERS);

const isRuntimeErrorText = (error: string | undefined): boolean => includesAny(normalize(error), RUNTIME_MARKERS);

export const inferFailureKindFromErrorText = (error: string | undefined): FailureKind => {
	if (isTimeoutErrorText(error)) {
		return 'timeout';
	}

	if (isConnectivityErrorText(error)) {
		return 'runtime';
	}

	if (isAssertionErrorText(error)) {
		return 'assertion';
	}

	if (isVitestErrorText(error)) {
		return 'vitest';
	}

	if (isRuntimeErrorText(error)) {
		return 'runtime';
	}

	return 'other';
};
