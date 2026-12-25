export declare const PLATFORM_KEY_BY_ASSET_FILE_NAME: Readonly<Record<string, string>>;

export declare function assertPinnedChecksumsMatchPublished(params: {
    pinnedChecksums: Record<string, string>;
    checksumsContent: string;
    releaseStream: string;
    releaseTag: string;
}): void;

export declare function findPublishedChecksum(params: {
    checksumsContent: string;
    assetFileName: string;
}): string | null;

export declare function hasValidChecksumEntry(params: {
    checksumsContent: string;
    assetFileName: string;
}): boolean;
