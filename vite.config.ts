import { defineConfig } from 'vite-plus';

const apiProxyTarget = `http://127.0.0.1:${process.env.PORT || 3000}`;

export default defineConfig({
	server: {
		proxy: {
			'/api': {
				target: apiProxyTarget,
				changeOrigin: true,
			},
		},
	},
	preview: {
		proxy: {
			'/api': {
				target: apiProxyTarget,
				changeOrigin: true,
			},
		},
	},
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
			'**/dist-actor/**',
			'**/fixtures/**',
			'**/coverage/**',
			'**/node_modules/**',
			'**/storage/**',
			'.playwright-cli/**',
			'.mise/**',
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
			'**/dist-actor/**',
			'**/fixtures/**',
			'**/coverage/**',
			'**/node_modules/**',
			'**/storage/**',
			'.playwright-cli/**',
			'.mise/**',
		],
	},
	test: {
		include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.ts'],
		environment: 'node',
		coverage: {
			provider: 'v8',
			reporter: ['text', 'json-summary', 'html'],
			include: [
				'packages/scraper-core/src/**/*.ts',
				'packages/jobs-cz-actor/src/scraper/**/*.ts',
				'packages/prace-za-rohem-actor/src/scraper/**/*.ts',
				'packages/nrpzs-scraper/src/**/*.ts',
				'packages/ema-epar-scraper/src/**/*.ts',
				'apps/workbench/src/workbench/{state,invariants}.ts',
			],
			exclude: ['**/*.test.ts', '**/specs/**'],
		},
	},
});
