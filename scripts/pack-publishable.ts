import { execFileSync } from 'node:child_process';
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

interface PackageManifest {
	name: string;
	version: string;
	exports?: Record<string, string | Record<string, string>>;
	main?: string;
	types?: string;
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
	scripts?: Record<string, string>;
	publishConfig?: {
		registry?: string;
		exports?: Record<string, string | Record<string, string>>;
	};
	[key: string]: unknown;
}

/**
 * Stages a publishable package with top-level `exports` rewritten from `publishConfig.exports`
 * (because `npm pack` / `npm publish` ignores `publishConfig.exports`), packs a `.tgz` into
 * `outDir`, and verifies the unpacked tarball's exports exist and import cleanly in Node.
 */
export function packAndVerifyTarball(pkgDirInput: string, outDirInput: string): string {
	const pkgDir = resolve(pkgDirInput);
	const outDir = resolve(outDirInput);
	const repoRoot = resolve(import.meta.dirname, '..');
	const pkgJsonPath = join(pkgDir, 'package.json');
	const distSdkDir = join(pkgDir, 'dist-sdk');

	if (!existsSync(pkgJsonPath)) {
		throw new Error(`Missing package.json at ${pkgJsonPath}`);
	}
	if (!existsSync(distSdkDir)) {
		throw new Error(`Missing dist-sdk at ${distSdkDir} — run pack:sdk first.`);
	}

	const rawPkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as PackageManifest;
	const publishExports = rawPkg.publishConfig?.exports;
	if (!publishExports) {
		throw new Error(`${rawPkg.name} is missing publishConfig.exports.`);
	}

	for (const [dep, spec] of Object.entries(rawPkg.dependencies ?? {})) {
		if (spec.startsWith('workspace:')) {
			throw new Error(
				`${rawPkg.name} has unpublishable workspace dep in dependencies: ${dep}@${spec}`,
			);
		}
	}

	const stagedPkg: PackageManifest = {
		...rawPkg,
		exports: publishExports,
	};
	const rootExport = publishExports['.'];
	if (typeof rootExport === 'object' && rootExport !== null) {
		if (rootExport['import']) stagedPkg.main = rootExport['import'];
		if (rootExport['types']) stagedPkg.types = rootExport['types'];
	}
	delete stagedPkg.devDependencies;
	delete stagedPkg.scripts;
	if (stagedPkg.publishConfig) {
		const { registry } = stagedPkg.publishConfig;
		stagedPkg.publishConfig = registry ? { registry } : undefined;
	}

	const stageRoot = mkdtempSync(join(tmpdir(), 'apify-sdk-stage-'));
	const verifyRoot = mkdtempSync(join(tmpdir(), 'apify-sdk-verify-'));

	try {
		cpSync(distSdkDir, join(stageRoot, 'dist-sdk'), { recursive: true });
		const readmePath = join(pkgDir, 'README.md');
		if (existsSync(readmePath)) {
			cpSync(readmePath, join(stageRoot, 'README.md'));
		}
		writeFileSync(join(stageRoot, 'package.json'), `${JSON.stringify(stagedPkg, null, 2)}\n`);

		mkdirSync(outDir, { recursive: true });
		const packedName = execFileSync('npm', ['pack', stageRoot, '--pack-destination', outDir], {
			encoding: 'utf8',
		})
			.trim()
			.split('\n')
			.at(-1);

		if (!packedName) {
			throw new Error(`npm pack did not report a tarball filename for ${rawPkg.name}`);
		}

		const tarballPath = join(outDir, packedName);
		execFileSync('tar', ['-xzf', tarballPath, '-C', verifyRoot]);

		const unpackedDir = join(verifyRoot, 'package');
		const unpackedPkg = JSON.parse(
			readFileSync(join(unpackedDir, 'package.json'), 'utf8'),
		) as PackageManifest;

		if (!unpackedPkg.exports) {
			throw new Error(`Unpacked tarball for ${rawPkg.name} has no top-level exports.`);
		}

		const importTargets: string[] = [];
		for (const [subpath, target] of Object.entries(unpackedPkg.exports)) {
			const entries = typeof target === 'string' ? [['default', target]] : Object.entries(target);
			for (const [cond, rel] of entries) {
				if (rel.endsWith('.ts')) {
					throw new Error(
						`Unpacked ${rawPkg.name} exports["${subpath}"].${cond} still points to .ts source: ${rel}`,
					);
				}
				const abs = resolve(unpackedDir, rel);
				if (!existsSync(abs)) {
					throw new Error(
						`Unpacked ${rawPkg.name} exports["${subpath}"].${cond} missing from tarball: ${rel}`,
					);
				}
				if (cond === 'import' || cond === 'default') {
					importTargets.push(abs);
				}
			}
		}

		// Link package's node_modules (where bun hoists cheerio/effect) and mount the unpacked tarball
		// at verifyRoot/node_modules/<pkgName> so Node resolves the real package.json `exports` map!
		const pkgNodeModules = join(pkgDir, 'node_modules');
		const rootNodeModules = join(repoRoot, 'node_modules');
		const targetNodeModules = join(unpackedDir, 'node_modules');
		if (existsSync(pkgNodeModules)) {
			symlinkSync(pkgNodeModules, targetNodeModules, 'dir');
		} else if (existsSync(rootNodeModules)) {
			symlinkSync(rootNodeModules, targetNodeModules, 'dir');
		}

		const consumerDir = join(verifyRoot, 'consumer');
		const [scope, shortName] = rawPkg.name.startsWith('@')
			? rawPkg.name.split('/')
			: [undefined, rawPkg.name];
		const mountedParent = scope
			? join(consumerDir, 'node_modules', scope)
			: join(consumerDir, 'node_modules');
		mkdirSync(mountedParent, { recursive: true });
		symlinkSync(unpackedDir, join(mountedParent, shortName!), 'dir');
		writeFileSync(
			join(consumerDir, 'package.json'),
			`${JSON.stringify({ name: 'verify-consumer', private: true, type: 'module' })}\n`,
		);

		for (const subpath of Object.keys(unpackedPkg.exports)) {
			const specifier =
				subpath === '.' ? rawPkg.name : `${rawPkg.name}/${subpath.replace(/^\.\//, '')}`;
			execFileSync(
				'node',
				[
					'--input-type=module',
					'-e',
					`const m = await import(${JSON.stringify(specifier)}); if (Object.keys(m).length === 0) { throw new Error('Empty module export for ${specifier}'); }`,
				],
				{ cwd: consumerDir, stdio: 'pipe' },
			);
		}

		// Also verify the tarball contains zero raw src/ files
		const topEntries = readdirSync(unpackedDir);
		if (topEntries.includes('src')) {
			throw new Error(`Unpacked tarball for ${rawPkg.name} unexpectedly contains src/`);
		}

		console.log(
			`Packed & verified ${rawPkg.name}@${rawPkg.version} -> ${tarballPath} (${new Set(importTargets).size} ESM entrypoints imported cleanly in Node).`,
		);
		return tarballPath;
	} finally {
		rmSync(stageRoot, { recursive: true, force: true });
		rmSync(verifyRoot, { recursive: true, force: true });
	}
}

if (import.meta.main) {
	const [pkgDirArg, outDirArg] = process.argv.slice(2);
	if (!pkgDirArg || !outDirArg) {
		console.error('Usage: bun scripts/pack-publishable.ts <pkgDir> <outDir>');
		process.exit(1);
	}
	packAndVerifyTarball(pkgDirArg, outDirArg);
}
