import { defineConfig } from 'vite-plus';

export default defineConfig({
	pack: {
		entry: {
			index: 'src/scraper/index.ts',
			contracts: 'src/scraper/contracts.ts',
			security: 'src/scraper/security.ts',
		},
		outDir: 'dist-sdk',
		format: ['esm'],
		dts: true,
		sourcemap: true,
		clean: true,
		deps: {
			neverBundle: ['apify', 'crawlee', 'cheerio', 'effect'],
		},
	},
});
