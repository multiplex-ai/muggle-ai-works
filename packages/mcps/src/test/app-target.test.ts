/** Tests for deciding whether a change is to a web app, an iOS app or both. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  AppTargetEnum,
  AppTargetEvidenceKindEnum,
  AppTargetOutcomeEnum,
  detectAppTarget,
} from "../shared/app-target/index.js";
import { encodeBinaryPlist } from "./helpers/binary-plist.js";

const { Ios, Web } = AppTargetEnum;

const IOS_PBXPROJ = "buildSettings = { SDKROOT = iphoneos; IPHONEOS_DEPLOYMENT_TARGET = 17.0; };";
const MAC_PBXPROJ = "buildSettings = { SDKROOT = macosx; MACOSX_DEPLOYMENT_TARGET = 14.0; };";
const IOS_PLIST = "<plist><dict><key>LSRequiresIPhoneOS</key>\n\t<true/></dict></plist>";
const MAC_PLIST = "<plist><dict><key>LSMinimumSystemVersion</key><string>14.0</string></dict></plist>";
const FLUTTER_PUBSPEC = "name: shop\ndependencies:\n  flutter:\n    sdk: flutter\n";

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "app-target-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function write(files: Record<string, string | Buffer | object>): void {
  for (const [path, content] of Object.entries(files)) {
    const absolutePath = join(root, path);
    mkdirSync(dirname(absolutePath), { recursive: true });
    writeFileSync(absolutePath, typeof content === "string" || Buffer.isBuffer(content) ? content : JSON.stringify(content));
  }
}

async function detect(changedFiles: string[] = [], namedTarget?: string) {
  return await detectAppTarget({ repositoryRoot: root, changedFiles: changedFiles, namedTarget: namedTarget });
}

/** Targets in a fixed order, or "ask". */
async function targetsOf(changedFiles: string[] = [], namedTarget?: string): Promise<AppTargetEnum[] | "ask"> {
  const detection = await detect(changedFiles, namedTarget);
  return detection.outcome === AppTargetOutcomeEnum.Ask ? "ask" : detection.targets;
}

describe("a target the user named", () => {
  it.each([
    ["ios", [Ios]],
    ["Web", [Web]],
    ["both", [Ios, Web]],
    ["http://localhost:3000/cart", [Web]],
    ["localhost:3000", [Web]],
    ["https://shop.app", [Web]],
    ["/builds/Shop.app", [Ios]],
    ["C:\\builds\\Shop.app\\", [Ios]],
    ["Shop.ipa", [Ios]],
    ["Shop.app.zip", [Ios]],
  ])("%s wins over the repository", async (namedTarget, expected) => {
    write({ "package.json": { dependencies: { next: "15" } }, "App.xcodeproj/project.pbxproj": IOS_PBXPROJ });

    expect(await targetsOf(["package.json"], namedTarget)).toEqual(expected);
  });

  it("asks when the name means nothing, instead of guessing", async () => {
    write({ "package.json": { dependencies: { next: "15" } } });

    const detection = await detect([], "toaster");

    expect(detection.outcome).toBe(AppTargetOutcomeEnum.Ask);
    expect(detection.reason).toContain("toaster");
  });

  it("treats a blank name as no name", async () => {
    write({ "package.json": { dependencies: { next: "15" } } });

    expect(await targetsOf([], "  ")).toEqual([Web]);
  });
});

describe("Xcode projects and workspaces", () => {
  it("reads an iOS project, with evidence and a one-line reason", async () => {
    write({ "ios/Shop.xcodeproj/project.pbxproj": IOS_PBXPROJ, "ios/Shop/Cart.swift": "" });

    const detection = await detect(["ios/Shop/Cart.swift"]);

    expect(detection).toEqual({
      outcome: AppTargetOutcomeEnum.Detected,
      targets: [Ios],
      evidence: [{ kind: AppTargetEvidenceKindEnum.XcodeProject, path: "ios/Shop.xcodeproj", targets: [Ios] }],
      reason: "iOS app: the change touches ios/Shop.xcodeproj (Xcode project for iOS).",
    });
  });

  it.each([
    ["multi-platform", 'SDKROOT = auto; SUPPORTED_PLATFORMS = "iphoneos iphonesimulator macosx";', [Ios]],
    ["no SDK, iOS deployment target", "IPHONEOS_DEPLOYMENT_TARGET = 16.0;", [Ios]],
    ["Mac project with an iOS target", "SDKROOT = macosx; SDKROOT = iphoneos;", [Ios]],
    ["macOS only", MAC_PBXPROJ, "ask"],
    ["macOS only, stray iOS deployment target", "SDKROOT = macosx; IPHONEOS_DEPLOYMENT_TARGET = 16.0;", "ask"],
    ["macOS only through supported platforms", "SDKROOT = auto; SUPPORTED_PLATFORMS = macosx; IPHONEOS_DEPLOYMENT_TARGET = 16.0;", "ask"],
    ["tvOS only", "SDKROOT = appletvos;", "ask"],
  ])("%s", async (_name, pbxproj, expected) => {
    write({ "Shop.xcodeproj/project.pbxproj": pbxproj, "Shop/Cart.swift": "" });

    expect(await targetsOf(["Shop/Cart.swift"])).toEqual(expected);
    expect(await targetsOf()).toEqual(expected);
  });

  it.each([
    ["iphoneos", [Ios]],
    ["macosx // not iphoneos", "ask"],
  ])("reads the platform from an xcconfig file: %s", async (sdk, expected) => {
    write({
      "Shop.xcodeproj/project.pbxproj": "path = Config/Base.xcconfig;",
      "Config/Base.xcconfig": `SDKROOT = ${sdk}\n`,
    });

    expect(await targetsOf(["Shop/Cart.swift"])).toEqual(expected);
  });

  it.each([
    [IOS_PBXPROJ, [Ios]],
    [MAC_PBXPROJ, "ask"],
  ])("follows a workspace to its projects", async (pbxproj, expected) => {
    write({
      "Shop.xcworkspace/contents.xcworkspacedata": '<Workspace><FileRef location = "group:App/Shop.xcodeproj"></FileRef></Workspace>',
      "App/Shop.xcodeproj/project.pbxproj": pbxproj,
      "Shared/Cart.swift": "",
    });

    expect(await targetsOf(["Shared/Cart.swift"])).toEqual(expected);
  });

  it("asks about a macOS app instead of testing the web app beside it", async () => {
    write({
      "mac/Shop.xcodeproj/project.pbxproj": MAC_PBXPROJ,
      "web/package.json": { dependencies: { next: "15" } },
    });

    const detection = await detect(["mac/Shop/Main.swift"]);

    expect(detection.outcome).toBe(AppTargetOutcomeEnum.Ask);
    expect(detection.reason).toContain("mac/Shop.xcodeproj");
  });
});

describe("an app folder with no Xcode project", () => {
  const SCRIPT = "#!/bin/sh\nxcrun -sdk iphonesimulator swiftc app/Sources/*.swift\n";

  it.each([
    ["XML", IOS_PLIST],
    ["binary", encodeBinaryPlist({ CFBundleName: "A shop with a long name", LSRequiresIPhoneOS: true })],
    ["binary, by supported platform", encodeBinaryPlist({ CFBundleSupportedPlatforms: ["iPhoneSimulator"] })],
    ["XML, by supported platform", "<dict><key>CFBundleSupportedPlatforms</key><array><string>iPhoneOS</string></array></dict>"],
  ])("reads a %s Info.plist, for the sources and the build script", async (_name, plist) => {
    write({
      "package.json": { dependencies: { "react-dom": "19" } },
      "samples/shop/app/Info.plist": plist,
      "samples/shop/app/Sources/Cart.swift": "",
      "samples/shop/build.sh": SCRIPT,
    });

    expect(await targetsOf(["samples/shop/app/Sources/Cart.swift"])).toEqual([Ios]);
    expect(await targetsOf(["samples/shop/build.sh"])).toEqual([Ios]);
  });

  it.each([
    ["macOS XML", MAC_PLIST],
    ["iOS key set to false", "<dict><key>LSRequiresIPhoneOS</key><false/></dict>"],
    ["commented-out key", `<dict><!-- ${IOS_PLIST} --></dict>`],
    ["macOS binary", encodeBinaryPlist({ LSMinimumSystemVersion: "14.0" })],
    ["binary key set to false", encodeBinaryPlist({ LSRequiresIPhoneOS: false })],
    ["damaged binary", Buffer.from("bplist00 damaged")],
    ["tvOS", "<dict><key>LSRequiresIPhoneOS</key><true/><key>CFBundleSupportedPlatforms</key><array><string>AppleTVOS</string></array></dict>"],
  ])("does not take a %s plist for iOS", async (_name, plist) => {
    write({ "app/Info.plist": plist, "build.sh": SCRIPT });

    expect(await targetsOf(["app/Cart.swift"])).toBe("ask");
  });
});

describe("Swift packages and project generators", () => {
  it.each([
    ["Package.swift", "let package = Package(name: \"Shop\", platforms: [.iOS(.v17), .macOS(.v14)])", [Ios]],
    ["Package.swift", "let package = Package(name: \"Shop\", platforms: [.macOS(.v14)]) // .iOS(.v17)", "ask"],
    ["project.yml", "targets:\n  Shop:\n    platform: iOS\n", [Ios]],
    ["project.yml", "targets:\n  Shop:\n    platform: [macOS, iOS]\n", [Ios]],
    ["project.yml", "targets:\n  Shop:\n    platform:\n      - macOS\n      - iOS\n", [Ios]],
    ["project.yml", "targets:\n  Shop:\n    platform: macOS\n    sources: [iOS]\n", "ask"],
    ["project.yml", "service: iOS-gateway\nplatform: iOS\n", "ask"],
    ["Project.swift", "let project = Project(name: \"Shop\", targets: [.target(destinations: [.iPhone], product: .app)])", [Ios]],
    ["Project.swift", "let project = Project(name: \"Shop\", targets: [.target(destinations: .macOS, product: .app)])", "ask"],
  ])("%s: %s", async (file, content, expected) => {
    write({ [file]: content });

    expect(await targetsOf(["Sources/Cart.swift"])).toEqual(expected);
  });

  it("lets the enclosing macOS app decide for a package that also supports iOS", async () => {
    write({
      "Shop.xcodeproj/project.pbxproj": MAC_PBXPROJ,
      "Packages/Core/Package.swift": "Package(platforms: [.iOS(.v17), .macOS(.v14)])",
    });

    expect(await targetsOf(["Packages/Core/Sources/Cart.swift"])).toBe("ask");
    expect(await targetsOf()).toBe("ask");
  });
});

describe("cross-platform projects", () => {
  it("React Native without a web target is iOS", async () => {
    write({
      "package.json": { dependencies: { react: "19", "react-native": "0.80" } },
      "ios/Shop.xcodeproj/project.pbxproj": IOS_PBXPROJ,
    });

    expect(await targetsOf(["src/Cart.tsx"])).toEqual([Ios]);
  });

  it("React Native with a web target is both, unless the change is to one platform", async () => {
    write({
      "package.json": { dependencies: { "react-native": "0.80", "react-native-web": "0.20", "react-dom": "19" } },
      "ios/Shop.xcodeproj/project.pbxproj": IOS_PBXPROJ,
    });

    expect(await targetsOf(["src/Cart.tsx"])).toEqual([Ios, Web]);
    expect(await targetsOf(["ios/Shop/AppDelegate.swift"])).toEqual([Ios]);
    expect(await targetsOf(["src/Cart.ios.tsx"])).toEqual([Ios]);
    expect(await targetsOf(["src/Cart.web.tsx"])).toEqual([Web]);
    expect(await targetsOf(["android/app/build.gradle"])).toBe("ask");
  });

  it("does not take a React Native library or an Android-only app for iOS", async () => {
    write({
      "library/package.json": { peerDependencies: { "react-native": "*" }, devDependencies: { "react-native": "0.80" } },
      "library/ios/Podfile": "",
      "android-only/package.json": { dependencies: { "react-native": "0.80" } },
    });

    expect(await targetsOf(["library/src/index.ts"])).toBe("ask");
    expect(await targetsOf(["android-only/src/index.ts"])).toBe("ask");
  });

  it.each([
    ["no platforms listed", {}, {}, [Ios]],
    ["web support installed", { "react-native-web": "0.20" }, {}, [Ios, Web]],
    ["web listed", {}, { platforms: ["ios", "android", "web"] }, [Ios, Web]],
    ["web installed but not listed", { "react-native-web": "0.20" }, { platforms: ["ios"] }, [Ios]],
    ["web only", {}, { platforms: ["web"] }, [Web]],
  ])("Expo, %s", async (_name, dependencies, expo, expected) => {
    write({
      "package.json": { dependencies: { expo: "54", "react-native": "0.80", ...dependencies } },
      "app.json": { expo: expo },
    });

    expect(await targetsOf(["app/index.tsx"])).toEqual(expected);
  });

  it("reads Expo platforms from a script config", async () => {
    write({
      "package.json": { dependencies: { expo: "54", "react-native": "0.80" } },
      "app.config.ts": "export default { platforms: ['ios', 'web'] };",
    });

    expect(await targetsOf(["app/index.tsx"])).toEqual([Ios, Web]);
  });

  it("Flutter is iOS, and web when it has a web folder", async () => {
    write({
      "pubspec.yaml": FLUTTER_PUBSPEC,
      "ios/Runner.xcodeproj/project.pbxproj": IOS_PBXPROJ,
      "macos/Runner.xcodeproj/project.pbxproj": MAC_PBXPROJ,
    });
    expect(await targetsOf(["lib/main.dart"])).toEqual([Ios]);
    expect(await targetsOf(["macos/Runner/Main.swift"])).toBe("ask");

    write({ "web/index.html": "<html></html>" });
    expect(await targetsOf(["lib/main.dart"])).toEqual([Ios, Web]);
    expect(await targetsOf(["web/index.html"])).toEqual([Web]);
  });
});

describe("web front ends", () => {
  it.each([
    ["package.json", { devDependencies: { "react-dom": "19" } }],
    ["package.json", { dependencies: { "@angular/core": "20" } }],
    ["vite.config.ts", ""],
    ["angular.json", {}],
    ["index.html", "<html></html>"],
    ["manage.py", ""],
  ])("%s %j", async (file, content) => {
    write({ [`site/${file}`]: content });

    expect(await targetsOf(["site/src/cart.ts"])).toEqual([Web]);
    expect(await targetsOf()).toEqual([Web]);
  });

  it("does not take a package that only builds on a framework for an app", async () => {
    write({ "package.json": { peerDependencies: { "react-dom": "*" }, devDependencies: { "react-dom": "19", express: "5" } } });

    expect(await targetsOf(["src/index.ts"])).toBe("ask");
  });
});

describe("a repository with both a web app and an iOS app", () => {
  beforeEach(() => {
    write({
      "package.json": { workspaces: ["packages/*"], devDependencies: { "react-dom": "19" } },
      "packages/site/package.json": { dependencies: { next: "15" } },
      "packages/phone/Shop.xcodeproj/project.pbxproj": IOS_PBXPROJ,
      "packages/phone/Shop/Resources/help/index.html": "<html></html>",
      "packages/api/package.json": { dependencies: { express: "5" } },
      "packages/api/manage.py": "",
    });
  });

  it.each([
    ["web change", ["packages/site/pages/cart.tsx"], [Web]],
    ["iOS change", ["packages/phone/Shop/Cart.swift"], [Ios]],
    ["page bundled in the iOS app", ["packages/phone/Shop/Resources/help/index.html"], [Ios]],
    ["both", ["packages/site/pages/cart.tsx", "packages/phone/Shop/Cart.swift"], [Ios, Web]],
    ["iOS change with a shared file", ["README.md", "package-lock.json", "packages/phone/Shop/Cart.swift"], [Ios]],
    ["Windows separators", ["packages\\phone\\Shop\\Cart.swift"], [Ios]],
    ["deleted folder", ["packages/phone/Shop/Old/Gone.swift"], [Ios]],
    ["shared backend", ["packages/api/src/prices.ts"], [Ios, Web]],
    ["no changed files", [], [Ios, Web]],
  ])("%s", async (_name, changedFiles, expected) => {
    expect(await targetsOf(changedFiles)).toEqual(expected);
  });

  it("accepts absolute changed files and ignores files outside the repository", async () => {
    expect(await targetsOf([join(root, "packages/phone/Shop/Cart.swift"), "../elsewhere/package.json"])).toEqual([Ios]);
  });
});

describe("what is not evidence", () => {
  it("ignores dependency, build and hidden folders", async () => {
    write({
      "node_modules/site/package.json": { dependencies: { "react-dom": "19" } },
      "Pods/Pods.xcodeproj/project.pbxproj": IOS_PBXPROJ,
      "build/Shop.app/Info.plist": IOS_PLIST,
      "DerivedData/Shop/Info.plist": IOS_PLIST,
      ".cache/site/package.json": { dependencies: { next: "15" } },
      "Shop.framework/Info.plist": IOS_PLIST,
    });

    expect(await targetsOf()).toBe("ask");
    expect(await targetsOf(["node_modules/site/index.js", "Pods/Pods.xcodeproj/project.pbxproj"])).toBe("ask");
  });

  it("does not ignore a repository that itself sits in a hidden or build folder", async () => {
    write({ ".worktrees/build/shop/package.json": { dependencies: { next: "15" } } });

    const detection = await detectAppTarget({
      repositoryRoot: join(root, ".worktrees/build/shop"),
      changedFiles: ["pages/cart.tsx"],
    });

    expect(detection).toMatchObject({ targets: [Web] });
  });

  it("lets a real app win over a documentation page in the repository", async () => {
    write({ "docs/index.html": "<html></html>", "ios/Shop.xcodeproj/project.pbxproj": IOS_PBXPROJ });

    expect(await targetsOf()).toEqual([Ios]);
  });

  it("asks, with a reason, when there is nothing to go on", async () => {
    write({ "main.go": "package main", "package.json": "{ broken" });

    const detection = await detect(["main.go"]);

    expect(detection.outcome).toBe(AppTargetOutcomeEnum.Ask);
    expect(detection.evidence).toEqual([]);
    expect(detection.reason).toBe("No web or iOS app was found near the change or in the repository. Say which one to test.");
  });

  it("asks when the repository root does not exist", async () => {
    const detection = await detectAppTarget({ repositoryRoot: join(root, "missing"), changedFiles: [] });

    expect(detection.outcome).toBe(AppTargetOutcomeEnum.Ask);
  });
});
