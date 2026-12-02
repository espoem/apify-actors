import fs from 'node:fs';
import path from 'node:path';
import solid from '@solidjs/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import { type PluginOption, defineConfig } from 'vite-plus';

export default defineConfig({
	plugins: [
		solid() as unknown as PluginOption,
		tailwindcss() as unknown as PluginOption,
		{
			name: 'copy-unbundled-src-assets',
			apply: 'build',
			closeBundle(error?: Error): void {
				if (error) {
					return;
				}
				const distDir = path.resolve(__dirname, 'dist');
				const srcAssets = path.resolve(__dirname, 'src/assets');
				const distAssets = path.resolve(distDir, 'src/assets');
				if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
					fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
				}
			},
		},
	],
	resolve: {
		alias: {
			'@': path.resolve(__dirname, '.'),
		},
	},
	server: {
		hmr: process.env.DISABLE_HMR !== 'true',
		watch: process.env.DISABLE_HMR === 'true' ? null : {},
		proxy: {
			'/api': {
				target: `http://127.0.0.1:${process.env.PORT || 3000}`,
				changeOrigin: true,
			},
		},
	},
	preview: {
		proxy: {
			'/api': {
				target: `http://127.0.0.1:${process.env.PORT || 3000}`,
				changeOrigin: true,
			},
		},
	},
});
