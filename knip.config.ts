import {type KnipConfig} from 'knip';

const config: KnipConfig = {
	treatConfigHintsAsErrors: true,
	entry: ['src/**/*.test.ts'],
	project: ['src/**/*.ts', '*.config.ts'],
	ignore: ['src/problems/**', 'src/problems.prepare/**'],
	ignoreBinaries: ['ioreg'],
};

export default config;
