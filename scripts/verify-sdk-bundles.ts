import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { packAndVerifyTarball } from './pack-publishable.ts';

const FORBIDDEN_APIFY = [
	/from\s+['"]apify['"]/,
	/import\s*\(\s*['"]apify['"]\s*\)/,
	/require\s*\(\s*['"]apify['"]\s*\)/,
];

const FORBIDDEN_CRAWLEE = [
	/from\s+['"](?:crawlee|@crawlee\/[^'"]+)['"]/,
	/import\s*\(\s*['"](?:crawlee|@crawlee\/[^'"]+)['"]\s*\)/,
	/require\s*\(\s*['"](?:crawlee|@crawlee\/[^'"]+)['"]\s*\)/,
];

function collectFiles(dir: string): string[] {
	const results: string[] = [];
	if (!existsSync(dir)) return results;
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) {
			results.push(...collectFiles(full));
		} else if (entry.name.endsWith('.mjs') || entry.name.endsWith('.d.mts')) {
			results.push(full);
		}
	}
	return results;
}

const packagesDir = resolve(process.cwd(), 'packages');
const errors: string[] = [];
let checkedFiles = 0;

for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
	if (!entry.isDirectory()) continue;
	const pkgDir = join(packagesDir, entry.name);
	const pkgJsonPath = join(pkgDir, 'package.json');
	if (!existsSync(pkgJsonPath)) continue;

	const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as {
		name?: string;
		private?: boolean;
		publishConfig?: {
			exports?: Record<string, string | Record<string, string>>;
		};
	};

	const distSdkDir = join(pkgDir, 'dist-sdk');
	const publishExports = pkg.publishConfig?.exports;
	if (publishExports) {
		for (const [subpath, target] of Object.entries(publishExports)) {
			const paths = typeof target === 'string' ? [target] : Object.values(target);
			for (const rel of paths) {
				if (rel.endsWith('.ts')) {
					errors.push(
						`${pkg.name ?? entry.name} publishConfig.exports["${subpath}"] points to raw TS source: ${rel}`,
					);
				}
				const abs = resolve(pkgDir, rel);
				if (!existsSync(abs)) {
					errors.push(
						`${pkg.name ?? entry.name} publishConfig.exports["${subpath}"] missing built artifact: ${rel}`,
					);
				}
			}
		}
	}

	const isPureScraperLib = entry.name.endsWith('-scraper');
	for (const file of collectFiles(distSdkDir)) {
		checkedFiles += 1;
		const content = readFileSync(file, 'utf8');
		for (const pattern of FORBIDDEN_APIFY) {
			if (pattern.test(content)) {
				errors.push(`Forbidden 'apify' import found in SDK bundle: ${file}`);
			}
		}
		if (isPureScraperLib) {
			for (const pattern of FORBIDDEN_CRAWLEE) {
				if (pattern.test(content)) {
					errors.push(`Forbidden 'crawlee' import found in pure scraper library bundle: ${file}`);
				}
			}
		}
	}
	if (isPureScraperLib && publishExports) {
		const tmpOut = mkdtempSync(join(tmpdir(), 'verify-sdk-tarball-'));
		try {
			packAndVerifyTarball(pkgDir, tmpOut);
		} catch (error) {
			errors.push(
				`Tarball verification failed for ${pkg.name ?? entry.name}: ${error instanceof Error ? error.message : String(error)}`,
			);
		} finally {
			rmSync(tmpOut, { recursive: true, force: true });
		}
	}
}

if (checkedFiles === 0) {
	errors.push('No dist-sdk/*.{mjs,d.mts} files found — run `bun run pack:sdk` first.');
}

if (errors.length > 0) {
	console.error('SDK bundle hygiene check FAILED:\n' + errors.map((e) => `  - ${e}`).join('\n'));
	process.exit(1);
}

console.log(
	`SDK bundle hygiene check PASSED (${checkedFiles} dist-sdk artifacts verified, 0 Apify/Crawlee imports).`,
);
