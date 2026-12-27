# 第三方来源与许可

[MIT 许可证](LICENSE)适用于本项目的自有软件源码。[十二岁兽建模形象](ZODIAC-ARTWORK.md)及相关美术素材未经许可不得另行使用。[伊埃斯同人素材](assets/pets/eous/LICENSE.txt)适用单独的许可。第三方组件、依赖和素材保留各自的许可。

The MIT License applies to the software source code in this repository. The twelve zodiac model artworks and rendered previews are reserved separately under ZODIAC-ARTWORK.md. It does not apply to the fan-art files in `assets/pets/eous/`. See that directory's separate LICENSE.txt. Third-party dependencies retain their own licenses.

产品名为 FeiMo助手。下表用于保留原作者信息、定位源代码、区分参考与改编范围。各项目归原作者所有，不代表其为本软件提供支持或背书。

| 组件 | 来源与许可 | 本仓库的处理 |
| --- | --- | --- |
| FeiMo 小猫键盘 | [KuroCat v1.8.0](https://github.com/chanke17/KuroCat/tree/v1.8.0) · chanke17 · [MIT](native/keyboard-cat/LICENSE) | 构建时校验固定提交及所需源文件的 SHA-256，或校验指定源码压缩包的 SHA-256，应用 [集成补丁](native/keyboard-cat/integrate.cjs)，重编 Windows 组件。增加独立档案、工作台设置桥、游戏模式和挂灯，保留原始许可。 |
| 台前调度与桌面交互 | [Atrium Desktop](https://github.com/wynter-yaxley/atrium-desktop) · [MIT](vendor/atrium-desktop/LICENSE) | 调度、滚动动效与 Dock 交互参考，适配 Windows 窗口缩略图与 FeiMo助手的原生渲染。 |
| 内存清理 | [Mem Reduct v3.5.2](https://github.com/henrypp/memreduct/tree/v.3.5.2) · Henry++ · [GPL-3.0](native/desktop/memory/LICENSE) | 单独进程，保留[完整对应源码、修改说明与构建方式](native/desktop/memory/README.md)。随包附带该目录，适用其自身许可。 |
| 顶部服务交互 | [coucou](https://github.com/Louis-CFM/coucou) · [MIT](assets/licenses/COUCOU-MIT.txt) | 服务轮询与交互参考，已整合到统一工作台。 |
| 十二岁兽鼠标系统 | [Cat Cursor 桌面项目的来源声明](https://github.com/cxyax/cat-cursor-desktop/blob/main/NOTICE.md) | 早期版本参考了该项目的造型风格与交互。当前版使用独立制作的玉羊、蹴鞠球与云纹白玉珠指针，支持文字避让与自选图片。发行包不含该项目的程序、源码、图片、声音或动画包。 |
| 材质与胶囊 | [RainGlass](https://metalforge.xyz/rainglass) 与 Fly Island | 仅参考玻璃、雨滴与顶部交互设计。 |
| 图标与语音 | [Reicon](https://github.com/dqev/reicon) · [MIT](assets/icons/reicon/LICENSE)，[CapsWriter-Offline](https://github.com/HaujetZhao/CapsWriter-Offline) · [MIT](assets/licenses/CapsWriter-Offline-LICENSE.txt) | 生成图标并适配语音协议、热词纠正。 |
| 离线识别 | [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) · [许可证](assets/licenses/sherpa-onnx-LICENSE.txt)，[pinyin-pro](https://github.com/zh-lx/pinyin-pro) · [许可证](assets/licenses/pinyin-pro-LICENSE.txt) | 使用独立依赖，识别模型由使用者自行安装。 |
| 声音与动效 | [提示音来源与修改记录](assets/vendor/mochi/UPSTREAM.md)、[音效授权](assets/vendor/uisfx/LICENSE-AUDIO)、[动效运行时](assets/vendor/rive/LICENSE)、[声景许可](assets/soundscape/MOODIST-LICENSE.txt) | 第三方声明随资产保留。 |

历史素材分别见 [流体球](assets/orb/LICENSE)、[历史角色](assets/pets/bloub/LICENSE) 与 [非商业同人素材](assets/pets/eous/LICENSE.txt)，以上历史角色不打入本版安装包。操作系统和第三方应用的名称、标识归各权利人所有。依赖版本与完整性摘要见 [package-lock.json](package-lock.json)。分发修改版本时请保留各项适用的版权和许可文本。
