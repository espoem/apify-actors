import { defineConfig } from 'vite-plus';

export default defineConfig({
	fmt: {
		useTabs: true,
		tabWidth: 2,
		singleQuote: true,
		semi: true,
		trailingComma: 'all',
		printWidth: 100,
		ignorePatterns: [
			'**/dist/**',
			'**/dist-sdk/**',
			'**/coverage/**',
			'**/node_modules/**',
			'**/storage/**',
			'.playwright-cli/**',
			'**/.actor/**',
			'**/package.json',
			'package-lock.json',
			'**/tsconfig.json',
			'metadata.json',
		],
	},
	lint: {
		plugins: ['typescript', 'unicorn', 'oxc'],
		categories: {
			correctness: 'error',
			suspicious: 'warn',
		},
		options: {
			typeAware: true,
			typeCheck: true,
		},
		rules: {
			'no-eval': 'error',
			'no-implied-eval': 'error',
			'no-new-func': 'error',
			'no-script-url': 'error',
			'no-unused-vars': 'warn',
			'typescript/no-explicit-any': 'error',
			'typescript/no-unsafe-type-assertion': 'off',
			'no-underscore-dangle': ['warn', { allow: ['_tag'] }],
		},
		ignorePatterns: [
			'**/dist/**',
			'**/dist-sdk/**',
			'**/coverage/**',
			'**/node_modules/**',
			'**/storage/**',
			'.playwright-cli/**',
		],
	},
	test: {
		include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.ts'],
		environment: 'node',
		coverage: {
			provider: 'v8',
			reporter: ['text', 'json-summary', 'html'],
			include: [
				'packages/jobs-cz-actor/src/scraper/**/*.ts',
				'apps/workbench/src/workbench/state.ts',
			],
			exclude: ['**/*.test.ts'],
		},
	},
});
