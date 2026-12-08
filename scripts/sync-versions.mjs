#!/usr/bin/env node

import { readFileSync, writeFileSync, existsSync } from "fs";
import { dirname, join, relative } from "path";
import { fileURLToPath } from "url";

const currentFilePath = fileURLToPath(import.meta.url);
const scriptsDirectoryPath = dirname(currentFilePath);
const repositoryRootPath = join(scriptsDirectoryPath, "..");

const MANIFEST_PATHS = [
    {
        path: join(repositoryRootPath, ".claude-plugin", "marketplace.json"),
        update: (manifest, version) => { manifest.plugins[0].version = version; },
    },
    {
        path: join(repositoryRootPath, ".cursor-plugin", "marketplace.json"),
        update: (manifest, version) => { manifest.plugins[0].version = version; },
    },
    {
        path: join(repositoryRootPath, ".agents", "plugins", "marketplace.json"),
        update: (manifest, version) => { manifest.plugins[0].version = version; },
    },
    {
        path: join(repositoryRootPath, "plugin", ".claude-plugin", "plugin.json"),
        update: (manifest, version) => { manifest.version = version; },
    },
    {
        path: join(repositoryRootPath, "plugin", ".cursor-plugin", "plugin.json"),
        update: (manifest, version) => { manifest.version = version; },
    },
    {
        path: join(repositoryRootPath, "plugin", ".codex-plugin", "plugin.json"),
        update: (manifest, version) => { manifest.version = version; },
    },
    {
        path: join(repositoryRootPath, "gemini-extension.json"),
        update: (manifest, version) => { manifest.version = version; },
    },
    {
        path: join(repositoryRootPath, "server.json"),
        update: (manifest, version) => {
            manifest.version = version;
            manifest.packages[0].version = version;
        },
    },
];

const isCheckOnly = process.argv.includes("--check");

if (isCheckOnly) {
    checkVersions();
} else {
    syncVersions();
}

/**
 * Read the version every manifest must carry.
 * @returns {string} The `version` field of package.json.
 */
function readPackageVersion() {
    const packageJsonPath = join(repositoryRootPath, "package.json");
    return JSON.parse(readFileSync(packageJsonPath, "utf-8")).version;
}

/**
 * Sync version from package.json into all manifest files.
 * @returns {void}
 */
function syncVersions() {
    const version = readPackageVersion();
    let updatedCount = 0;

    for (const { path, update } of MANIFEST_PATHS) {
        if (!existsSync(path)) {
            console.warn(`Skipping missing manifest: ${path}`);
            continue;
        }

        const manifest = JSON.parse(readFileSync(path, "utf-8"));
        update(manifest, version);
        writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`, "utf-8");
        updatedCount++;
    }

    console.log(`Synced version ${version} across ${updatedCount} manifest(s).`);
}

/**
 * Fail when a committed manifest's version differs from package.json, without writing anything.
 * Run it before `build`, which syncs the manifests and would hide the drift from later checks.
 * @returns {void}
 */
function checkVersions() {
    const version = readPackageVersion();
    const driftedManifestPaths = MANIFEST_PATHS
        .filter(({ path }) => existsSync(path))
        .filter(({ path, update }) => {
            const committedManifestText = readFileSync(path, "utf-8");
            const committedManifest = JSON.parse(committedManifestText);
            const syncedManifest = JSON.parse(committedManifestText);
            update(syncedManifest, version);
            return JSON.stringify(committedManifest) !== JSON.stringify(syncedManifest);
        })
        .map(({ path }) => relative(repositoryRootPath, path));

    if (driftedManifestPaths.length > 0) {
        console.error(`Manifests out of sync with package.json version ${version} (run pnpm run sync:versions and commit them):`);
        for (const driftedManifestPath of driftedManifestPaths) {
            console.error(`  ${driftedManifestPath}`);
        }
        process.exit(1);
    }

    console.log(`Every manifest carries version ${version}.`);
}
