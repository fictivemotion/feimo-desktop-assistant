# FeimoMemory

FeimoMemory 是斐墨助手随附的独立、单次运行的 Windows x64 命令行程序。此目录含该程序的完整对应源代码、测试和构建文件。程序和源码按 [GNU GPL 第 3 版](LICENSE) 分发，不提供任何担保。你可以依据该许可证复制、修改和重新分发它。

## 上游与修改

- [Mem Reduct v.3.5.2](https://github.com/henrypp/memreduct/releases/tag/v.3.5.2)，Copyright (c) 2011–2025 Henry++。
- 本程序从上游 [src/main.c 的 _app_memoryclean](https://github.com/henrypp/memreduct/blob/v.3.5.2/src/main.c#L291-L495) 与 [清理选项定义](https://github.com/henrypp/memreduct/blob/v.3.5.2/src/main.h#L44-L70) 适配了工作集、系统文件缓存和低优先级备用页三项。原始 GPL 文本随附在 LICENSE。
- 斐墨助手于 2026-12-13 修改。这一版本独立编译、一次性运行，移除了常驻窗口、托盘、配置、自动清理和结果弹窗。新增同账户的低权限处理路径和 JSON 输出。使用 Windows SDK 的 SetSystemFileCacheSize 清理系统文件缓存。
- 斐墨助手调用独立进程，只读取标准输出。没有调用 Electron、第三方库或其他项目源代码的构建依赖。分发此工具时请同时提供本目录内的全部文件。

## 权限和影响

使用当前进程权限，不请求提权、不注册计划任务。普通权限下，只考虑本会话、本账户中已最小化的应用和同一可执行文件的直接子进程。保留前台应用和仍有可见工作窗口的进程，跳过关键进程、Windows 系统目录、调用程序和权限不足的进程。每次最多处理 12 个符合条件的工作集，限定总工作集预算，并在约 1.25 秒后停止选择新目标。

当调用者已经提升权限时，按上游策略执行三项系统操作，其中系统工作集清理也可能涉及前台应用。仅在当前临时令牌中启用已有的两项必要权限。没有全量清空备用页、刷新已修改页、清理注册表、合并内存页或刷新磁盘卷。Windows 的原生内存列表接口可能随系统版本而变化，失败的调用不计入完成次数。

清理工作集可能使恢复使用时重新载入部分页面。可用物理内存还会随其他程序活动而变化，清理后可用内存可能不变或下降。它不改变已安装内存或进程的长期内存需求。

## 接口与构建

`--status` 只测量当前物理内存。`--clean` 按当前权限尝试一次清理。两者都向标准输出写一行 JSON。字段 `mode` 为 `user` 或 `system`，`completed` 是成功的操作次数，`before` 和 `after` 是操作前后可用的物理内存字节数，`total` 是总物理内存字节数。`ok` 表示已取得有效测量值，清理时还要求至少完成一次操作。调用方应依据 `ok` 判定结果。未识别的参数返回退出码 64。

在安装了 Visual Studio 2022 C++ 工具、Windows SDK 和 CMake 3.20 或更新版本的 Windows 上，从本目录运行以下命令。生成的程序使用静态 MSVC 运行时。

```powershell
cmake -S . -B build -G "Visual Studio 17 2022" -A x64
cmake --build build --config Release --target FeimoMemory FeimoMemoryTest
.\build\Release\FeimoMemory.exe --status
.\build\Release\FeimoMemoryTest.exe
```

测试程序只检查筛选条件、测量接口和它自己创建的 64 MiB 测试子进程。它不会执行系统清理或用户会话清理。无需安装服务，将 Release 目录中的 FeimoMemory.exe 和本源码目录一起分发即可。
