export declare function buildWindowsPowerShellEnv(parentEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv;

export declare function buildZipExtractCommand(params: {
    zipPath: string;
    destDir: string;
    platformName: NodeJS.Platform;
}): { program: string; args: string[] };

export declare function extractZipArchive(zipPath: string, destDir: string): Promise<void>;
