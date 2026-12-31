import {defineConfig} from 'vitest/config';

export default defineConfig({
	test: {
		environment: 'node',
		include: ['src/**/*.test.ts'],
		exclude: ['src/problems/**', 'src/problems.prepare/**'],
		coverage: {
			enabled: false,
			provider: 'v8',
			reporter: ['text', 'json', 'html', 'lcov'],
			include: ['src/**/*.ts'],
			exclude: ['src/**/*.test.ts', 'src/problems/**', 'src/problems.prepare/**'],
		},
	},
});
