/** The exact files iOS setup downloads. Changing any of them makes a finished setup stale. */

import type { IIosToolchainPins } from "./ios-toolchain-types.js";

export const IOS_TOOLCHAIN_PINS: IIosToolchainPins = {
  companion: {
    name: "idb-companion",
    version: "1.8.0",
    sourceUrl: "https://github.com/meta/idb/releases/download/v1.8.0/idb-companion.macos-arm64.tar.gz",
    sha256: "0c6712efea15926e163160bce2295c02a01dd26b2e488089536e2f18028c4c3a",
    sizeBytes: 31_593_607,
  },
  python: {
    name: "cpython",
    version: "3.14.11",
    sourceUrl:
      "https://github.com/astral-sh/python-build-standalone/releases/download/20261215/cpython-3.14.11+20261215-aarch64-apple-darwin-install_only_stripped.tar.gz",
    sha256: "31560ea435133f1f81691492e56a84471e618ce242a835eb87e24c79c57c993c",
    sizeBytes: 24_151_264,
  },
  client: {
    name: "fb-idb",
    version: "1.8.0",
    sourceUrl: "https://github.com/meta/idb/releases/download/v1.8.0/fb_idb-1.8.0-py3-none-any.whl",
    sha256: "fed69e59527b6ad3e860363bf28d93b93dc67db1f98b35415899118bc3299afe",
    sizeBytes: 585_437,
  },
  // The client's upstream release pins these same versions; all are pure Python, so nothing is compiled.
  clientDependencies: [
    {
      name: "aiofiles",
      version: "25.1.0",
      sourceUrl:
        "https://files.pythonhosted.org/packages/bc/8a/340a1555ae33d7354dbca4faa54948d76d89a27ceef032c8c3bc661d003e/aiofiles-25.1.0-py3-none-any.whl",
      sha256: "abe311e527c862958650f9438e859c1fa7568a141b22abcd015e120e86a85695",
      sizeBytes: 14_668,
    },
    {
      name: "grpclib",
      version: "0.4.9",
      sourceUrl:
        "https://files.pythonhosted.org/packages/5c/90/b0cbbd9efcc82816c58f31a34963071aa19fb792a212a5d9caf8e0fc3097/grpclib-0.4.9-py3-none-any.whl",
      sha256: "7762ec1c8ed94dfad597475152dd35cbd11aecaaca2f243e29702435ca24cf0e",
      sizeBytes: 77_063,
    },
    {
      name: "h2",
      version: "4.4.1",
      sourceUrl:
        "https://files.pythonhosted.org/packages/7e/22/e85faf23bd72a92d1921e37d674ca56eb298a3c8be31fdecef0ff2b3aaac/h2-4.4.1-py3-none-any.whl",
      sha256: "0e25f1462b23c9cb82d9eb02e28bc706dac2a68cb457c6a0d74d63c8a2a5d0e6",
      sizeBytes: 62_636,
    },
    {
      name: "hpack",
      version: "4.2.0",
      sourceUrl:
        "https://files.pythonhosted.org/packages/71/b4/4a9fcfb2aef6ba44d9073ecd301443aa00b3dac95de5619f2a7de7ec8a91/hpack-4.2.0-py3-none-any.whl",
      sha256: "858ac0b02280fa582b5080d68db0899c62a80375e0e5413a74970c5e518b6986",
      sizeBytes: 34_246,
    },
    {
      name: "hyperframe",
      version: "6.1.0",
      sourceUrl:
        "https://files.pythonhosted.org/packages/48/30/47d0bf6072f7252e6521f3447ccfa40b421b6824517f82854703d0f5a98b/hyperframe-6.1.0-py3-none-any.whl",
      sha256: "b03380493a519fce58ea5af42e4a42317bf9bd425596f7a0835ffce80f1a42e5",
      sizeBytes: 13_007,
    },
    {
      name: "multidict",
      version: "6.7.1",
      sourceUrl:
        "https://files.pythonhosted.org/packages/81/08/7036c080d7117f28a4af526d794aab6a84463126db031b007717c1a6676e/multidict-6.7.1-py3-none-any.whl",
      sha256: "55d97cc6dae627efa6a6e548885712d4864b81110ac76fa4e534c03819fa4a56",
      sizeBytes: 12_319,
    },
    {
      name: "protobuf",
      version: "7.35.1",
      sourceUrl:
        "https://files.pythonhosted.org/packages/19/c7/5f7c636ec43e0c545e28d1f1db71990108306f7bdcb89f069ba97e428e7f/protobuf-7.35.1-py3-none-any.whl",
      sha256: "4bc97768d8fe4ad6743c8a19403e314511ed9f6d13205b687e52421c023ac1b9",
      sizeBytes: 171_659,
    },
  ],
};
