# Hardware HUD · 硬件监控

在 DeepSeek Harness 窗口的顶端显示这台机器的硬件状态。外观跟随 DSH 自己的界面语言：宿主字体、设计令牌、平坦的 layer-2 面板、发丝边框与蓝色图表；不使用独立的玻璃/渐变/圆环风格。浅色与深色主题共用同一套令牌。

![Hardware HUD overview](docs/assets/hud-overview-dark.webp)

*A dark-theme overview of all five category panels. [Light-theme CPU panel](docs/assets/hud-cpu-light.webp).*

**English** — A low-overhead hardware monitor for the DeepSeek Harness Windows title bar: category tabs with mini bar trends for CPU, memory, GPU and power, per-category detail panels, CPU/GPU temperatures, per-core load, VRAM usage and clock, memory clock, and power. It follows DSH's own typography, tokens, and light/dark themes.

## 它显示什么

- 标题栏顶端的胶囊按分类展示摘要：CPU 使用率、内存使用率、GPU 负载、系统总功耗、系统运行时间；左侧是实时状态点和“硬件监控”标题。
- CPU、内存、GPU、功耗四个分类的数值后面各带 18 根迷你柱状趋势，每 2 秒更新一次；系统分类是运行时间，不画无意义的直方图。
- 点击任意分类（或 Tab 聚焦后按 Enter / 空格）会在下方展开该分类的细项面板。面板打开时点击另一个分类会直接切换；再次点击当前分类、按 Esc 或点击外部会收起，Esc 后焦点回到刚才的分类。
- **CPU**：CPU 使用率柱状趋势、CPU 温度、CPU 频率、每核心负载（24 个逻辑处理器各一根柱条，悬停可看单个处理器的百分比）。
- **内存**：内存使用率柱状趋势与已用 / 总量、实时内存频率（MHz，副值为最近约 2 分钟的区间）、标称频率、内存类型与条数。
- **GPU**：GPU 负载柱状趋势、显存占用柱状趋势与共享显存、GPU 温度、GPU 频率、显存频率、显存容量。
- **功耗**：系统总功耗柱状趋势（APU 口径）、CPU 功耗、GPU 功耗、风扇转速。
- **系统**：内存总量、系统盘占用、运行时间。
- 细项里的趋势图使用从 0 起算的 60 根柱状直方图，半透明地铺满每张指标卡片的整张背景，文字浮在直方图上；轴顶刻度在标题右侧，0 在右下角。CPU / 内存 / GPU 轴顶为 100%；系统总功耗的轴顶刻度按最近 2 分钟观测峰值向上取整到 10 W（刻度上限不是功耗上限），标题下同时显示实际观测峰值；显存轴顶使用注册表报告的专用显存容量（测试机 8 GB），不再拿已用峰值当上限。
- 处理器型号、线程数与内存总量显示在每个面板的标题下方。
- 文案跟随 DSH 的中文 / English 语言设置。尊重 prefers-reduced-motion。

## 数据来源

| 项目 | 来源 | 说明 |
| --- | --- | --- |
| CPU 使用率、每核心负载 | os.cpus() 的累计 tick | 与相邻样本做差；每核心按逻辑处理器计算 |
| 内存已用 / 总量 | os.totalmem()、os.freemem() | 已用 = 总量 − 可用；可能有缓存口径差异 |
| CPU 温度 | AMD PMLog TEMP_CPU；缺失时回退到 ACPI Thermal Zone | ACPI 值以 0.1 K 为单位，换算为 °C |
| GPU 温度 | AMD PMLog TEMP_GFX | 测试机的 GPU 是 Radeon 890M 核显 |
| GPU 负载 | Windows PDH GPU Engine(*)\Utilization Percentage | 各进程按引擎合并后，取最忙的一项；通过 GPU Adapter Memory 的 Dedicated Usage 确认核显 LUID |
| 显存占用 | Windows PDH GPU Adapter Memory(*) 的 Dedicated Usage / Shared Usage | 主值为核显专用显存已用量，副值为共享系统内存用量；核显没有独立 VRAM |
| 显存频率 | AMD PMLog CLK_MEMCLK | 实时内存控制器时钟（MHz），核显与系统内存共享 |
| 内存频率 | AMD PMLog CLK_MEMCLK | 实时内存控制器时钟（MHz）；核显共享系统内存，因此它与显存频率同源。副值区间取最近 60 个样本的最小–最大值；标称频率 5600 MT/s、内存类型与条数来自 SMBIOS |
| 显存容量 | Windows 显示适配器类的注册表值 HardwareInformation.qwMemorySize | 一次性读取（测试机 8 GB）；不轮询，不把当前已用显存当成容量 |
| 系统总功耗 | AMD PMLog ASIC_POWER | **APU 口径**：CPU、核显与 SoC 合计；不含内存、硬盘、风扇，也不是墙上输入功率 |
| CPU 功耗 | Windows Energy Meter(rapl_package0_pkg)\Power | RAPL 的 CPU 封装功耗，毫瓦换算为瓦 |
| GPU 功耗 | AMD PMLog GFX_POWER | 核显功耗 |
| 风扇转速 | 暂无可用的用户态来源 | Windows ACPI、ADL/PMLog、Win32_Fan 都没有暴露此机型的转速；界面显示 “—”，并说明需要内核驱动或厂商工具 |
| 磁盘 | statfsSync(系统盘) | 默认是 C:；容量最多缓存 30 秒 |
| 运行时间 | os.uptime() | 系统启动至今 |

当前机器只检测到一块 GPU：AMD Radeon(TM) 890M Graphics（核显），没有独立 GPU。界面只保留 **GPU 负载**（Windows GPU Engine 的最高引擎利用率）；原来的核显负载条目已移除。显存占用是核显从系统内存划出的专用显存和共享内存两部分；显存总量取 Windows 报告的专用显存容量（测试机 8 GB），共享内存另算。内存频率与显存频率都来自 AMD PMLog 的同一个内存控制器时钟 CLK_MEMCLK，均以 MHz 显示，所以两者会同步变化；页面里的“标称频率 5600 MT/s”来自 SMBIOS，是不变的规格值。测试机的内存控制器在日常负载下基本停在最高档 2800 MHz（1 秒采样的实测范围是 2781–2800 MHz），所以实时值多数时候看起来不变；这是硬件实际的调频行为，不是读取 SMBIOS 的固定标称值。

不同工具的功耗口径可能相差几瓦：例如 CPU 的 RAPL 封装功耗与 AMD PMLog 的 ASIC Power 来源不同，界面上分别标注。系统和功耗读数请以各自的副标题为准。

## 低开销设计

- 采样只在至少一个 DSH 页面**可见**并订阅流时运行。页面隐藏、最小化或关闭后浏览器断开流，Host 释放定时器、CPU 基线和 ADL/PDH 上下文。没有后台轮询。
- 只有一个共享采样器和一条共享定时器；多个标签页共用同一份样本。
- 每隔 2 秒读一次：os.cpus() 的 tick 差值、内存、运行时间、AMD PMLog 的 16 个传感器值，以及 PDH 的几项计数器。不常驻子进程，不轮询 WMI，不写磁盘，不引入新的 npm 包；只在首次创建读取器时用一次 reg.exe 读取专用显存容量（约 40 ms）。
- FFI 使用 DSH 自身随 profile 提供的 koffi，调用系统现有的 atiadlxx.dll（AMD 显卡驱动的 ADL 接口）与 pdh.dll（Windows 性能计数器）。SMBIOS 静态信息使用 GetSystemFirmwareTable 读取。
- 实测每次采样约 4–5 ms（测试机平均 4.65 ms），每 2 秒一次，平均不到一个 CPU 线程的 0.3%；第一次创建采样器约 44 ms，其中一次性 reg.exe 显存容量查询约 40 ms。浏览器端没有 setInterval 轮询，只有一条 SSE 流和一次轻量渲染。
- ADL/PDH 任一不可用时对应字段为 null、界面显示 “—”，基础 CPU/内存/磁盘/运行时间仍来自 Node 内置计数器。
- 浏览器缓冲区有界；读取端堵住时丢弃一帧，不会无界堆积。

## 安装

要求 DeepSeek Harness 0.3.0-rc.5 或更高的 0.3.x。完整的温度、功耗与显存传感器依赖 Windows 上的 AMD ADL 与 PDH；其他平台仍显示 CPU、内存、磁盘与运行时间。

- npm：`dsh plugin --profile <profile> add dsh-hw-hud`，或在 **插件 → 添加插件** 中填入 `dsh-hw-hud`。
- 源码：本包位于 `princeheng778/dsh-server-manager` 仓库的 `packages/dsh-hw-hud` 子目录；在 **插件 → 添加插件** 中选择这个目录，或按该子目录的 Git 地址安装。
- 在 **插件 → 发现** 中搜索 **Hardware HUD** 也可以找到它（插件索引收录后）。

## 调整采样间隔

在 profile 的 cordis.patch.yml 里覆盖这一行（intervalMs 会被限制在 500–10000 毫秒之间）：

    - id: hardware-hud
      name: dsh-hw-hud
      config:
        intervalMs: 3000

保存后 DSH 的 HMR 会重载这一行；新间隔会出现在面板底部。

## 隐私与权限

- 数据只在本机通过 DSH 已有的、仅 owner 可访问的精确路由 /api/dsh-hw-hud/stream 传给当前页面，走 DSH 自带的认证，不创建新端口，不发送到外部地址，也不写磁盘。
- 不需要管理员权限：ADL 的 PMLog 查询、PDH 性能计数器和 SMBIOS 读取都在普通用户下完成了验证。
- 卸载：在 插件 页面关闭或移除 Hardware monitor（硬件监控）即可。移除后浏览器端面板和 Host 路由一并消失。

## 文件

- index.js：Host 半部。注册 GET /api/dsh-hw-hud/stream 的 SSE 路由。
- lib/hub.js：共享采样器、单一定时器、订阅者计数、无人订阅即释放。
- lib/sampler.js：CPU（整体与每逻辑处理器）、内存、磁盘、运行时间，并合并可选 Windows 遥测。
- lib/win-sensors.js：AMD ADL PMLog、Windows PDH、SMBIOS 内存信息与风扇占位；koffi 从 DSH profile 的共享 node_modules 解析。
- client.js：浏览器半部。DSH 原生样式的分类胶囊与分类细项面板，注册在 shell.overlay。
- locale/zh.json、locale/en.json：插件管理页的标题与说明。
- icon.svg：环形仪表 + 脉搏线图标。
- docs/assets/、screenshots.json：README 截图、市场详情截图与插件索引卡片签名图标。
- LICENSE：MIT。
- test/sampler.test.mjs、test/hub.test.mjs：6 项单元测试。

## 许可证

MIT © 2026 princeheng778。见 [LICENSE](LICENSE)。

## 已知边界

- 胶囊相对视口居中；窗口 CSS 宽度小于 900px 时隐藏，避免与标题栏菜单和窗口按钮重叠。
- 只显示系统盘容量；其他磁盘不在当前范围内。
- 测试机没有独立 GPU；GPU、显存和显存频率读数都对应 Radeon 890M 核显。
- 测试机没有可用的免驱风扇转速传感器；该行显示 “—” 与说明文字。
- 系统总功耗为 APU 口径（AMD PMLog ASIC Power），不是整机墙插功率。
- 温度、功耗读数依赖 AMD 驱动的 ADL/PMLog 与 Windows Energy Meter；在其他硬件上缺失时显示 “—”。
