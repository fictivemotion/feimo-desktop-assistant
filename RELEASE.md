# Windows x64 构建与检查

需要直接使用时，在 [Releases](https://github.com/fictivemotion/feimo-desktop-assistant/releases/latest) 下载 **Setup** 安装版或 **Portable** 便携版。两者都已包含原生组件，无需安装开发工具。用 PowerShell 的 `Get-FileHash -Algorithm SHA256 -LiteralPath <文件路径>` 与同一版本的 `SHA256SUMS.txt` 比对。v2.2.17 的附件名经 GitHub 处理，按版本号和 Setup、Portable 类型对应摘要即可。

## 下载校验

本次只更新影片和安装包签名，应用仍为 2.2.23，已安装的用户无需重装。Setup 和 Portable 的 EXE 外层使用「斐墨助手」自签名证书和时间戳。Windows 可能仍显示未知发布者或 SmartScreen 提示。请核对文件摘要，保留系统信任设置。

签名证书 SHA-256 为 `9B60DAF3020CD348763E83350AD0AC53ECEC355EBA3DB518A4C19D611F2DADF2`。

在 Windows PowerShell 7 中打开下载文件所在目录，检查与本次发行对应的文件和证书。便携版请换成对应的文件名。

```powershell
$file = './FeiMo-2.2.23-Setup-x64.exe'
Get-FileHash -LiteralPath $file -Algorithm SHA256
$sig = Get-AuthenticodeSignature -LiteralPath $file
$sig | Select-Object Status,StatusMessage,TimeStamperCertificate
if ($null -eq $sig.SignerCertificate) { throw '未找到签名证书' }
$sig.SignerCertificate.GetCertHashString([Security.Cryptography.HashAlgorithmName]::SHA256)
```

将第一个摘要与 [SHA256SUMS.txt](https://github.com/fictivemotion/feimo-desktop-assistant/releases/download/v2.2.23/SHA256SUMS.txt) 的同名条目比对，将第二个摘要与上面的证书指纹比对。自签名证书不具备公共信任链。若摘要不符，请停止运行并检查下载来源。自行构建时使用自己的签名身份。

## 十二岁兽素材与服务

常规编译不需要授权私钥、激活码、数据库或完整模型。仓库仅包含受单独许可约束的预览图和资源校验清单。官方客户端在用户选择后下载加密资源。第三方自行分发时请替换受限素材，使用独立的资源和授权配置。详见[素材说明](ZODIAC-ARTWORK.md)和[服务端部署与测试](services/zodiac-access/README.md)。

## 从干净源码开始

需要最新检查命令时，下载 [main 分支源码](https://github.com/fictivemotion/feimo-desktop-assistant/archive/refs/heads/main.zip) 或克隆仓库。历史发行页的 Source code 固定在当时的标签。

在 Windows x64 安装 Node.js 24、PowerShell 7、Visual Studio 2022 或 Build Tools 2022 的「使用 C++ 的桌面开发」工作负载，包含 MSVC x64、CMake 和 Windows SDK。推荐安装新版 Git for Windows，缩短首次构建的下载时间。在解压后的项目根目录打开 PowerShell 7，保留 npm 的开发依赖和可选依赖。

```powershell
npm ci
npm run check:source
npm test
npm run dist:win -- --publish never
```

成功后到 `release/community/` 查看安装版、便携版和 `win-unpacked/`。只想调试时，安装依赖后运行 `npm start`，也可以双击 `启动桌面宠物助手.bat`。启动前检测到原生组件缺失或格式异常时会自动编译。修改了 C++ 源码，请先运行 `npm run build:native` 重编。

## 选择检查命令

| 现在要做什么 | 命令 | 检查范围 |
| --- | --- | --- |
| 检查刚下载的源码 | `npm run check:source` | 公开版身份、敏感内容、原生构建入口、许可与 14 条资源映射。无需 EXE 或 DLL |
| 编译并验证组件 | `npm run check:package` | 先检查源码，编译全部 11 个组件，再执行严格检查 |
| 复核已编译的组件 | `npm run check:public` | 等同于 `node scripts/check-public.cjs`，还会检查 10 个 EXE 和 1 个 DLL 的文件头、类型及 x64 架构 |
| 构建可交付程序 | `npm run dist:win -- --publish never` | 包含上述编译检查。在生成安装版和便携版前，再核对主程序、应用归档、11 个组件、6 个原生依赖及许可文件 |

## 常见问题

**下载源码后提示 Missing or invalid Windows x64 components**

仓库只保存源码，`.native-build/` 与 `native/keyboard-cat/out/` 由编译生成。第一次运行严格检查时若列出缺件，执行 `npm run check:package`。若编译中断，从日志中第一条构建错误开始排查。不要复制其他版本的二进制文件填补缺项。

**键盘组件源码获取失败**

默认通过 Git 获取 v1.8.0 的 Windows 与共享源码，核对固定提交和文件摘要。未安装 Git 时自动下载源码 ZIP。网络受限时，可从[上游固定版本](https://codeload.github.com/chanke17/KuroCat/zip/refs/tags/v1.8.0)取得原始 ZIP，设置绝对路径后重新运行构建。脚本会先校验 ZIP 的 SHA-256。版本与许可见[第三方声明](THIRD_PARTY_NOTICES.md)。

```powershell
$env:KEYBOARD_SOURCE_ARCHIVE = (Resolve-Path -LiteralPath 'D:\Downloads\KuroCat-1.8.0.zip').Path
npm run check:package
```

**Electron 下载停滞**

若已有与锁文件一致的 Windows x64 官方 ZIP，以下命令会先核对本地依赖自带的 SHA-256，再把该 ZIP 交给打包工具。按实际路径修改下载目录。其他依赖和打包工具仍可能需要联网。

```powershell
$version = (Get-Content -Raw node_modules/electron/package.json | ConvertFrom-Json).version
$name = "electron-v$version-win32-x64.zip"
$zip = (Resolve-Path -LiteralPath "D:\Downloads\$name" -ErrorAction Stop).Path
$expected = (Get-Content -Raw node_modules/electron/checksums.json | ConvertFrom-Json -AsHashtable)[$name]
if (!$expected -or (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $expected) {
  throw 'Electron ZIP 与项目校验值不符'
}
npm run dist:win -- --publish never "--config.electronDist=$zip"
```

**打包目录缺少 Koffi 或离线识别依赖**

确认使用 Windows x64 版 Node.js，在独立工作目录执行 `npm ci --include=dev --include=optional` 恢复锁文件中的平台依赖，再重新打包。

## 维护者发布

仅在开源工作树创建匹配版本的 v 标签。Windows 工作流会重新编译，核实两种安装文件均存在，统一附件名后生成 SHA-256 清单。只发布这两个程序和清单，保留历史发行包。不要上传整个构建目录或用户数据。
