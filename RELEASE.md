# Windows x64 构建

使用 Node.js 24、PowerShell 7、Visual Studio 2022 C++ x64 工具、CMake 和 Windows SDK。在独立工作目录运行以下命令。

```powershell
npm ci
npm test
npm run dist:win -- --publish never
```

构建任务会校验键盘组件的固定源码摘要，并从源码构建全部本机组件。可提前把官方源码 ZIP 的绝对路径赋给环境变量 KEYBOARD_SOURCE_ARCHIVE。具体版本和许可见 [第三方声明](THIRD_PARTY_NOTICES.md)。只调试时运行 `npm run build:native` 后执行 `npm start`。

安装包、便携包位于 release/community。构建会检查资源清单、凭据模式和应用身份。发布时只允许在开源工作树创建对应版本的 v 标签，由 Windows 流程重新构建并附上 SHA-256 清单。不得上传整个构建目录或用户数据。
