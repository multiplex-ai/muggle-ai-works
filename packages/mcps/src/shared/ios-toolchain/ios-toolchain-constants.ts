/** Constants for running iOS tests on this machine. */

/** The driver companion is built for macOS 15 and later. */
export const MINIMUM_MACOS_VERSION = "15.0";

/** The driver companion loads frameworks that first shipped with Xcode 26. */
export const MINIMUM_XCODE_VERSION = "26.0";

export const XCODE_BUNDLE_IDENTIFIER = "com.apple.dt.Xcode";
export const XCODE_APP_NAME_PATTERN = /^Xcode.*\.app$/i;
export const XCODE_DEVELOPER_DIRECTORY_SUFFIX = "/Contents/Developer";
export const SYSTEM_APPLICATIONS_DIRECTORY = "/Applications";
export const COMMAND_LINE_TOOLS_DIRECTORY = "/Library/Developer/CommandLineTools";
export const DEVELOPER_DIR_ENV_VAR = "DEVELOPER_DIR";

/** Absolute, because a PATH entry could shadow the system's own. */
export const SW_VERS_EXECUTABLE = "/usr/bin/sw_vers";
export const SYSCTL_EXECUTABLE = "/usr/sbin/sysctl";
export const XCODE_SELECT_EXECUTABLE = "/usr/bin/xcode-select";
export const PLUTIL_EXECUTABLE = "/usr/bin/plutil";

/** Names the simulator every run clones, so it is found again without storing its identifier. */
export const IOS_TEMPLATE_SIMULATOR_NAME = "Muggle iOS Template";
export const IPHONE_PRODUCT_FAMILY = "iPhone";
/** A numbered model without a suffix, such as "iPhone 17". */
export const PLAIN_IPHONE_NAME_PATTERN = /^iPhone (\d+)$/;

export const IOS_RUNTIME_IDENTIFIER_PREFIX = "com.apple.CoreSimulator.SimRuntime.iOS-";

export const IOS_TOOLCHAIN_COMMAND_TIMEOUT_MS = 30_000;
export const IOS_TOOLCHAIN_COMMAND_MAX_OUTPUT_BYTES = 10 * 1024 * 1024;

export const IOS_ROOT_DIRECTORY_NAME = "ios";
export const IOS_TOOLCHAINS_DIRECTORY_NAME = "toolchains";
export const IOS_SETUP_MARKER_FILE_NAME = "setup-complete.json";
/** Enough of the fingerprint to tell pin sets apart in a folder name. */
export const PINS_FINGERPRINT_DIRECTORY_LENGTH = 12;
