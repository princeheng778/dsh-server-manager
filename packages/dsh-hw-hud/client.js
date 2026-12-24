/**
 * Browser half of the hardware HUD bundle.
 *
 * One entry in the frame-wide shell.overlay slot renders a title-bar chip and
 * an expanded monitoring panel. The visual language follows the host: DSH
 * design tokens, flat layer-2 surfaces, hairline borders, host font sizes and
 * the host chart palette: flat layer-2 surfaces, hairline borders and DSH
 * chart colours instead of decorative gauges or glass effects.
 *
 * The authenticated Host SSE stream is open only while the page is visible;
 * hiding the page closes it and the Host sampler is released.
 */
window.__ModuleLoader__.load({
  id: 'dsh-hw-hud',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'dsh-hw-hud'
    const API_BASE = 'api/dsh-hw-hud'
    const PANEL_ID = 'dsh-hw-panel'
    const HISTORY_LIMIT = 60

    const DICTIONARY = {
      zh: {
        'hud.title': '硬件监控',
        'hud.open': '展开硬件监控详情',
        'hud.close': '收起硬件监控详情',
        'hud.aria': '硬件监控：CPU {cpu}，内存 {memory}，CPU 温度 {temp}',
        'panel.title': '硬件监控',
        'status.live': '实时',
        'status.connecting': '连接中',
        'status.stale': '正在重连',
        'status.paused': '已暂停',
        'sampling': '正在采样…',
        'footer.local': '仅本机数据',
        'footer.interval': '每 {seconds} 秒刷新 · 页面不可见时暂停',
        'duration.days': '{days} 天 {hours} 小时',
        'duration.hours': '{hours} 小时 {minutes} 分钟',
        'duration.minutes': '{minutes} 分钟',
        'duration.seconds': '不到 1 分钟',
        'device.threads': '{count} 线程',
        'device.memory': '{size} 内存',
        'tile.cpu': 'CPU 使用率',
        'tile.memory': '内存',
        'tile.gpuLoad': 'GPU 负载',
        'tile.vram': '显存占用',
        'tile.gpuLoad.sub': '最高引擎',
        'tile.gpuLoad.hint': 'Windows GPU Engine 计数器：把各进程合并后，取最忙的一个 GPU 引擎（核显）。',
        'tile.vram.hint': '核显专用显存使用量；副值是共享系统内存的用量。',
        'tile.vram.shared': '共享 {size}',
        'unit.usedOf': '已用 {used} / {total}',
        'unit.mhzLive': '实时 {clock} MHz',
        'unit.rated': '标称 {speed} MT/s',
        'fact.memFreq.hint': 'AMD PMLog CLK_MEMCLK：实时内存控制器时钟（MHz）。核显共享系统内存，因此它与显存频率来自同一时钟；副值的区间是最近 60 次采样（约 2 分钟）的最小–最大值；标称 5600 MT/s 来自 SMBIOS。',
        'fact.vramFreq.hint': 'AMD PMLog CLK_MEMCLK：实时内存控制器时钟（MHz）。',
        'fact.cpuTemp': 'CPU 温度',
        'fact.memFreq': '内存频率',
        'fact.vramFreq': '显存频率',
        'fact.gpuClock': 'GPU 频率',
        'fact.gpuTemp': 'GPU 温度',
        'fact.cpuPower': 'CPU 功耗',
        'fact.gpuPower': 'GPU 功耗',
        'fact.systemPower': '系统总功耗',
        'fact.fan': '风扇转速',
        'fact.disk': '磁盘 {mount}',
        'fact.uptime': '运行时间',
        'fact.cpuPower.hint': 'Windows Energy Meter 的 RAPL CPU 封装功耗。',
        'fact.systemPower.sub': 'APU 口径',
        'fact.systemPower.hint': 'AMD PMLog 的 ASIC Power：CPU、核显与 SoC 合计；不含内存、硬盘、风扇等整机其余部件，不是墙上输入功率。峰值取最近 60 次采样（约 2 分钟）的观测最大值，纵轴上限按峰值向上取整到 10 W。',
        'fact.fan.sub': '未找到可用的免驱传感器',
        'fact.fan.hint': 'Windows 用户态、ACPI 与 AMD 驱动均没有暴露此机型的风扇转速；需要内核驱动或厂商工具。',
        'cores.title': '每核心负载',
        'cores.summary': '平均 {avg}% · 最高 {max}% · {count} 个逻辑处理器',
        'cores.aria': '每核心负载：{count} 个逻辑处理器，平均 {avg}%，最高 {max}%',
        'core.title': 'CPU {index} · {percent}',
        'cat.cpu': 'CPU',
        'cat.memory': '内存',
        'cat.gpu': 'GPU',
        'cat.power': '功耗',
        'cat.system': '系统',
        'action.open': '查看详情',
        'action.close': '收起详情',
        'cat.cpu.aria': 'CPU 使用率 {value}，{action}',
        'cat.memory.aria': '内存使用率 {value}，{action}',
        'cat.gpu.aria': 'GPU 负载 {value}，{action}',
        'cat.power.aria': '系统总功耗 {value}，{action}',
        'cat.system.aria': '系统，运行时间 {value}，{action}',
        'fact.cpuClock': 'CPU 频率',
        'unit.realtime': '实时',
        'fact.memRated': '标称频率',
        'fact.memType': '内存类型',
        'unit.modules': '{count} 条',
        'fact.memoryTotal': '内存总量',
        'fact.vramTotal': '显存容量',
        'unit.peak': '峰值 {value}',
        'unit.range': '区间 {range}',
      },
      en: {
        'hud.title': 'Hardware monitor',
        'hud.open': 'Open hardware monitor details',
        'hud.close': 'Close hardware monitor details',
        'hud.aria': 'Hardware monitor: CPU {cpu}, memory {memory}, CPU temperature {temp}',
        'panel.title': 'Hardware monitor',
        'status.live': 'Live',
        'status.connecting': 'Connecting',
        'status.stale': 'Reconnecting',
        'status.paused': 'Paused',
        'sampling': 'Sampling…',
        'footer.local': 'Local data only',
        'footer.interval': 'Updates every {seconds}s · pauses while hidden',
        'duration.days': '{days}d {hours}h',
        'duration.hours': '{hours}h {minutes}m',
        'duration.minutes': '{minutes}m',
        'duration.seconds': '<1 min',
        'device.threads': '{count} threads',
        'device.memory': '{size} memory',
        'tile.cpu': 'CPU load',
        'tile.memory': 'Memory',
        'tile.gpuLoad': 'GPU load',
        'tile.vram': 'VRAM usage',
        'tile.gpuLoad.sub': 'Busiest engine',
        'tile.gpuLoad.hint': 'Windows GPU Engine counter: the busiest GPU engine after summing processes (integrated GPU).',
        'tile.vram.hint': 'Dedicated memory used by the integrated GPU; the subvalue is shared system memory usage.',
        'tile.vram.shared': 'Shared {size}',
        'unit.usedOf': '{used} of {total} used',
        'unit.mhzLive': 'Live {clock} MHz',
        'unit.rated': 'rated {speed} MT/s',
        'fact.memFreq.hint': 'AMD PMLog CLK_MEMCLK: live memory-controller clock in MHz. The integrated GPU shares system memory, so it is the same clock as the VRAM clock; the range is the min–max of the last 60 samples (about 2 minutes); the rated 5600 MT/s comes from SMBIOS.',
        'fact.vramFreq.hint': 'AMD PMLog CLK_MEMCLK: live memory-controller clock in MHz.',
        'fact.cpuTemp': 'CPU temperature',
        'fact.memFreq': 'Memory frequency',
        'fact.vramFreq': 'VRAM clock',
        'fact.gpuClock': 'GPU clock',
        'fact.gpuTemp': 'GPU temperature',
        'fact.cpuPower': 'CPU power',
        'fact.gpuPower': 'GPU power',
        'fact.systemPower': 'System power',
        'fact.fan': 'Fan speed',
        'fact.disk': 'Disk {mount}',
        'fact.uptime': 'Uptime',
        'fact.cpuPower.hint': 'RAPL CPU package power from the Windows Energy Meter.',
        'fact.systemPower.sub': 'APU package',
        'fact.systemPower.hint': 'AMD PMLog ASIC Power: CPU, integrated GPU and SoC together. It excludes RAM, drives, fans and the rest of the machine, and is not wall power. The peak is the observed maximum over the last 60 samples (about 2 minutes); the axis top is the peak rounded up to 10 W.',
        'fact.fan.sub': 'No driverless sensor found',
        'fact.fan.hint': 'Windows user mode, ACPI and the AMD driver expose no fan-speed sensor on this machine; a kernel driver or vendor tool is required.',
        'cores.title': 'Load per core',
        'cores.summary': '{avg}% avg · {max}% max · {count} logical processors',
        'cores.aria': 'Load per core: {count} logical processors, {avg}% average, {max}% maximum',
        'core.title': 'CPU {index} · {percent}',
        'cat.cpu': 'CPU',
        'cat.memory': 'Memory',
        'cat.gpu': 'GPU',
        'cat.power': 'Power',
        'cat.system': 'System',
        'action.open': 'Show details',
        'action.close': 'Hide details',
        'cat.cpu.aria': 'CPU load {value}, {action}',
        'cat.memory.aria': 'Memory usage {value}, {action}',
        'cat.gpu.aria': 'GPU load {value}, {action}',
        'cat.power.aria': 'System power {value}, {action}',
        'cat.system.aria': 'System, uptime {value}, {action}',
        'fact.cpuClock': 'CPU clock',
        'unit.realtime': 'Live',
        'fact.memRated': 'Rated speed',
        'fact.memType': 'Memory type',
        'unit.modules': '{count} modules',
        'fact.memoryTotal': 'Memory total',
        'fact.vramTotal': 'VRAM capacity',
        'unit.peak': 'peak {value}',
        'unit.range': 'range {range}',
      },
    }

    const CSS = [
      '.dsh-hw-root {',
      '  position: fixed;',
      '  top: 10px;',
      '  left: 50%;',
      '  z-index: 30;',
      '  display: flex;',
      '  flex-direction: column;',
      '  align-items: center;',
      '  width: max-content;',
      '  max-width: calc(100vw - 24px);',
      '  transform: translateX(-50%);',
      '  pointer-events: none;',
      '  -webkit-app-region: no-drag;',
      '  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif);',
      '  font-size: 12px;',
      '  line-height: 1.35;',
      '  color: var(--dsw-alias-label-primary);',
      '  text-align: start;',
      '}',
      'html[data-windows-titlebar] .dsh-hw-root { top: calc((var(--dsh-windows-titlebar-height, 40px) - 28px) / 2); }',
      'html[data-platform="darwin"] .dsh-hw-root { top: 10px; }',
      '@media (max-width: 900px) { .dsh-hw-root { display: none; } }',
      '.dsh-hw-root *, .dsh-hw-root *::before, .dsh-hw-root *::after { box-sizing: border-box; }',
      '.dsh-hw-chip {',
      '  pointer-events: auto;',
      '  -webkit-app-region: no-drag;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 1px;',
      '  height: 28px;',
      '  margin: 0;',
      '  padding: 0 5px;',
      '  border: 0.5px solid var(--dsw-alias-border-l3);',
      '  border-radius: var(--dsw-radius-md, 8px);',
      '  background: var(--dsw-alias-bg-layer-2);',
      '  color: var(--dsw-alias-label-primary);',
      '  font: inherit;',
      '  line-height: 1;',
      '  white-space: nowrap;',
      '  -webkit-user-select: none;',
      '  user-select: none;',
      '  font-variant-numeric: tabular-nums;',
      '}',
      '.dsh-hw-dot { display: block; width: 6px; height: 6px; margin: 0 4px 0 5px; border-radius: 50%; flex: none; background: var(--dsw-alias-state-success-primary); }',
      '.dsh-hw-chip[data-state="connecting"] .dsh-hw-dot, .dsh-hw-chip[data-state="stale"] .dsh-hw-dot { background: var(--dsw-alias-state-warn-primary); }',
      '.dsh-hw-chip[data-state="paused"] .dsh-hw-dot { background: var(--dsw-alias-label-tertiary); }',
      '.dsh-hw-chipTitle { font-size: 11.5px; font-weight: 500; color: var(--dsw-alias-label-secondary); padding: 0 3px; }',
      '.dsh-hw-chipSep { width: 1px; height: 13px; margin: 0 4px 0 1px; background: var(--dsw-alias-border-l3); flex: none; }',
      '.dsh-hw-cat {',
      '  -webkit-app-region: no-drag;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  justify-content: center;',
      '  gap: 5px;',
      '  height: 22px;',
      '  margin: 0;',
      '  padding: 0 6px;',
      '  border: none;',
      '  border-radius: 5px;',
      '  background: transparent;',
      '  color: var(--dsw-alias-label-tertiary);',
      '  font: inherit;',
      '  font-size: 11px;',
      '  line-height: 1;',
      '  cursor: pointer;',
      '  white-space: nowrap;',
      '  -webkit-user-select: none;',
      '  user-select: none;',
      '  transition: background-color 140ms ease, color 140ms ease;',
      '}',
      '.dsh-hw-cat:hover { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-3)); color: var(--dsw-alias-label-secondary); }',
      '.dsh-hw-cat[aria-expanded="true"] { background: var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-3)); box-shadow: inset 0 0 0 0.5px var(--dsw-alias-border-l3); color: var(--dsw-alias-label-primary); }',
      '.dsh-hw-cat:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, var(--dsw-alias-chart-messages)); outline-offset: 1px; }',
      '.dsh-hw-catLabel { font-weight: 500; }',
      '.dsh-hw-catText { display: inline-flex; align-items: baseline; gap: 4px; line-height: 1; }',
      '.dsh-hw-catValue { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }',
      '.dsh-hw-miniHist { display: inline-flex; align-items: flex-end; gap: 1px; width: 26px; height: 12px; flex: none; }',
      '.dsh-hw-miniBar { flex: 1 1 0; min-width: 0; min-height: 1px; border-radius: 1px 1px 0 0; background: var(--dsw-alias-chart-messages); opacity: 0.85; }',
      '.dsh-hw-miniBar[data-empty="true"] { opacity: 0; }',
      '.dsh-hw-cat[data-cat="memory"] .dsh-hw-miniBar { background: var(--dsw-alias-chart-tools); }',
      '.dsh-hw-cat[data-cat="gpu"] .dsh-hw-miniBar { background: var(--dsw-alias-state-success-primary); }',
      '.dsh-hw-cat[data-cat="power"] .dsh-hw-miniBar { background: var(--dsw-alias-state-warn-primary); }',
      '.dsh-hw-panel {',
      '  pointer-events: auto;',
      '  -webkit-app-region: no-drag;',
      '  position: absolute;',
      '  top: calc(100% + 6px);',
      '  left: 50%;',
      '  width: min(644px, calc(100vw - 32px));',
      '  padding: 14px 14px 12px;',
      '  border: 0.5px solid var(--dsw-alias-border-l3);',
      '  border-radius: var(--dsw-radius-lg, 16px);',
      '  background: var(--dsw-alias-bg-layer-2);',
      '  box-shadow: 0 12px 32px -12px var(--dsw-alias-bg-mask-1);',
      '  color: var(--dsw-alias-label-primary);',
      '  transform: translateX(-50%);',
      '  transform-origin: 50% 0;',
      '  animation: dsh-hw-in 140ms cubic-bezier(0.2, 0.8, 0.2, 1) both;',
      '  text-align: start;',
      '}',
      '@keyframes dsh-hw-in {',
      '  from { opacity: 0; transform: translateX(-50%) translateY(-4px); }',
      '  to { opacity: 1; transform: translateX(-50%) translateY(0); }',
      '}',
      '.dsh-hw-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0 2px; }',
      '.dsh-hw-title { font-size: 13px; font-weight: 600; letter-spacing: 0.01em; color: var(--dsw-alias-label-primary); }',
      '.dsh-hw-state { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 500; letter-spacing: 0.02em; color: var(--dsw-alias-label-tertiary); white-space: nowrap; flex: none; }',
      '.dsh-hw-stateDot { display: block; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-success-primary); }',
      '.dsh-hw-state[data-state="connecting"] .dsh-hw-stateDot, .dsh-hw-state[data-state="stale"] .dsh-hw-stateDot { background: var(--dsw-alias-state-warn-primary); }',
      '.dsh-hw-state[data-state="paused"] .dsh-hw-stateDot { background: var(--dsw-alias-label-tertiary); }',
      '.dsh-hw-device { margin: 3px 2px 0; font-size: 11px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.dsh-hw-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-top: 10px; }',
      '.dsh-hw-tiles-single { grid-template-columns: minmax(0, 1fr); }',
      '.dsh-hw-tiles-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }',
      '.dsh-hw-tile {',
      '  --dsh-hw-tone: var(--dsw-alias-chart-messages);',
      '  position: relative;',
      '  min-width: 0;',
      '  min-height: 108px;',
      '  overflow: hidden;',
      '  padding: 10px 11px 8px;',
      '  border: 0.5px solid var(--dsw-alias-border-l1);',
      '  border-radius: var(--dsw-radius-md, 12px);',
      '  background: color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent);',
      '}',
      '.dsh-hw-tone-memory { --dsh-hw-tone: var(--dsw-alias-chart-tools); }',
      '.dsh-hw-tone-gpu { --dsh-hw-tone: var(--dsw-alias-state-success-primary); }',
      '.dsh-hw-tone-vram { --dsh-hw-tone: var(--dsw-alias-chart-system); }',
      '.dsh-hw-tone-power { --dsh-hw-tone: var(--dsw-alias-state-warn-primary); }',
      '.dsh-hw-tileContent { position: relative; z-index: 1; }',
      '.dsh-hw-tileHead { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }',
      '.dsh-hw-tileLabel { min-width: 0; font-size: 11px; font-weight: 500; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.dsh-hw-chartTop { flex: none; font-size: 9.5px; line-height: 1; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }',
      '.dsh-hw-tileValue { margin-top: 3px; font-size: 22px; font-weight: 600; letter-spacing: -0.02em; line-height: 1.15; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }',
      '.dsh-hw-tileDetail { font-size: 10.5px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.dsh-hw-chartZero { position: absolute; right: 8px; bottom: 6px; z-index: 1; font-size: 9.5px; line-height: 1; color: var(--dsw-alias-label-tertiary); pointer-events: none; }',
      '.dsh-hw-hist { display: flex; align-items: flex-end; gap: 1px; height: 24px; }',
      '.dsh-hw-histBg { position: absolute; inset: 0; z-index: 0; height: auto; gap: 2px; pointer-events: none; }',
      '.dsh-hw-histBar { flex: 1 1 0; min-width: 0; min-height: 1px; border-radius: 1.5px 1.5px 0 0; background: var(--dsh-hw-tone); opacity: 0.22; }',
      '.dsh-hw-histBg .dsh-hw-histBar { border-radius: 0; opacity: 0.18; }',
      '.dsh-hw-histBar[data-empty="true"] { opacity: 0; }',
      '.dsh-hw-facts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px 14px; margin-top: 12px; padding: 12px 2px 0; border-top: 0.5px solid var(--dsw-alias-border-l3); }',
      '.dsh-hw-facts-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }',
      '.dsh-hw-facts-3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }',
      '.dsh-hw-fact { min-width: 0; display: flex; flex-direction: column; gap: 2px; }',
      '.dsh-hw-factLabel { font-size: 10.5px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.dsh-hw-factValue { font-size: 13px; font-weight: 500; color: var(--dsw-alias-label-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }',
      '.dsh-hw-factSub { font-size: 10.5px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '.dsh-hw-coresHead { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-top: 12px; padding: 0 2px 6px; }',
      '.dsh-hw-coresTitle { font-size: 11px; font-weight: 500; color: var(--dsw-alias-label-secondary); white-space: nowrap; }',
      '.dsh-hw-coresSummary { font-size: 10.5px; color: var(--dsw-alias-label-tertiary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }',
      '.dsh-hw-cores { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 4px; }',
      '.dsh-hw-core { position: relative; height: 28px; border-radius: 4px; overflow: hidden; background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); }',
      '.dsh-hw-coreFill { position: absolute; left: 0; right: 0; bottom: 0; height: var(--dsh-hw-load, 0%); background: var(--dsw-alias-chart-messages); transition: height 240ms var(--ds-ease-in-out, ease); }',
      '.dsh-hw-coreFill[data-empty="true"] { background: var(--dsw-alias-border-l3); }',
      '.dsh-hw-coresEmpty { padding: 8px 2px 2px; font-size: 11px; color: var(--dsw-alias-label-tertiary); }',
      '.dsh-hw-foot { display: flex; justify-content: space-between; gap: 12px; margin-top: 10px; padding: 9px 2px 0; border-top: 0.5px solid var(--dsw-alias-border-l2); font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }',
      '.dsh-hw-footItem { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '@media (prefers-reduced-motion: reduce) {',
      '  .dsh-hw-panel { animation: none; }',
      '  .dsh-hw-coreFill, .dsh-hw-cat { transition: none; }',
      '}',
    ].join('\n')

    function clampPercent(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return null
      return Math.min(100, Math.max(0, value))
    }

    function numberOrNull(value) {
      return typeof value === 'number' && Number.isFinite(value) ? value : null
    }

    function percentText(value) {
      const pct = clampPercent(value)
      return pct === null ? '—' : Math.round(pct) + '%'
    }

    function temperatureText(value) {
      const n = numberOrNull(value)
      return n === null ? '—' : Math.round(n) + '°C'
    }

    function powerText(value) {
      const n = numberOrNull(value)
      if (n === null) return '—'
      const rounded = Math.round(n * 10) / 10
      return (Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)) + ' W'
    }

    function formatBytes(bytes) {
      if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—'
      const units = ['B', 'KB', 'MB', 'GB', 'TB']
      let value = bytes
      let unit = 0
      while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1 }
      const digits = unit === 0 ? 0 : value >= 100 ? 0 : 1
      return value.toFixed(digits) + ' ' + units[unit]
    }

    function formatUptime(seconds, t) {
      const total = typeof seconds === 'number' && Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
      const days = Math.floor(total / 86400)
      const hours = Math.floor((total % 86400) / 3600)
      const minutes = Math.floor((total % 3600) / 60)
      if (days > 0) return t('duration.days', { days: String(days), hours: String(hours) })
      if (hours > 0) return t('duration.hours', { hours: String(hours), minutes: String(minutes) })
      if (minutes > 0) return t('duration.minutes', { minutes: String(minutes) })
      return t('duration.seconds')
    }

    function formatUptimeShort(seconds) {
      const total = typeof seconds === 'number' && Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
      const days = Math.floor(total / 86400)
      const hours = Math.floor((total % 86400) / 3600)
      const minutes = Math.floor((total % 3600) / 60)
      if (days > 0) return days + 'd ' + hours + 'h'
      if (hours > 0) return hours + 'h ' + minutes + 'm'
      return minutes + 'm'
    }

    function histogramFractions(values, cells, ceiling) {
      const result = new Array(cells).fill(null)
      const source = Array.isArray(values) ? values.slice(-cells) : []
      const top = typeof ceiling === 'number' && Number.isFinite(ceiling) && ceiling > 0 ? ceiling : 100
      const start = cells - source.length
      for (let index = 0; index < source.length; index += 1) {
        const value = source[index]
        if (typeof value === 'number' && Number.isFinite(value)) {
          result[start + index] = Math.min(100, Math.max(0, (value / top) * 100))
        }
      }
      return result
    }

    function seriesMax(values) {
      let max = 0
      for (const value of values) {
        if (typeof value === 'number' && Number.isFinite(value) && value > max) max = value
      }
      return max > 0 ? max : null
    }

    function nicePowerCeiling(values) {
      const max = seriesMax(values)
      if (max === null) return 50
      return Math.max(10, Math.ceil(max / 10) * 10)
    }

    function niceVramCeiling(values) {
      const GiB = 1024 * 1024 * 1024
      let max = 0
      for (const value of values) {
        if (typeof value === 'number' && Number.isFinite(value) && value > max) max = value
      }
      return Math.max(GiB, Math.ceil(max / GiB) * GiB)
    }

    async function readMetricStream(signal, onSnapshot) {
      const response = await fetch(API_BASE + '/stream', {
        method: 'GET',
        headers: { accept: 'text/event-stream' },
        cache: 'no-store',
        signal,
      })
      if (!response.ok) throw new Error('hardware-hud: HTTP ' + response.status)
      const contentType = response.headers.get('content-type') || ''
      if (contentType.indexOf('text/event-stream') !== 0) throw new Error('hardware-hud: unexpected response')
      if (response.body === null) throw new Error('hardware-hud: empty response')
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      const dispatch = function (frame) {
        const lines = frame.split('\n')
        for (let index = 0; index < lines.length; index += 1) {
          const line = lines[index]
          if (line.indexOf('data:') !== 0) continue
          const raw = line.slice(5).trim()
          if (raw.length === 0) continue
          let snapshot
          try { snapshot = JSON.parse(raw) } catch { continue }
          if (snapshot !== null && typeof snapshot === 'object') onSnapshot(snapshot)
        }
      }
      try {
        for (;;) {
          const chunk = await reader.read()
          if (chunk.done) break
          buffer += decoder.decode(chunk.value, { stream: true })
          let boundary = buffer.indexOf('\n\n')
          while (boundary !== -1) {
            const frame = buffer.slice(0, boundary)
            buffer = buffer.slice(boundary + 2)
            dispatch(frame)
            boundary = buffer.indexOf('\n\n')
          }
        }
        buffer += decoder.decode()
        if (buffer.trim().length > 0) dispatch(buffer)
      } finally {
        try { await reader.cancel() } catch { /* the stream may already be closed */ }
      }
      throw new Error('hardware-hud: stream ended')
    }

    function useDocumentVisible() {
      const [visible, setVisible] = React.useState(function () {
        return typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'
      })
      React.useEffect(function () {
        function update() { setVisible(document.visibilityState !== 'hidden') }
        document.addEventListener('visibilitychange', update)
        update()
        return function () { document.removeEventListener('visibilitychange', update) }
      }, [])
      return visible
    }

    function Histogram(props) {
      const cells = typeof props.cells === 'number' && props.cells > 0 ? props.cells : 60
      const amounts = histogramFractions(props.values, cells, props.ceiling)
      return h('div', {
        className: 'dsh-hw-hist' + (props.className ? ' ' + props.className : ''),
        'aria-hidden': true,
      },
        amounts.map(function (value, index) {
          return h('span', {
            key: index,
            className: 'dsh-hw-histBar',
            'data-empty': value === null ? 'true' : undefined,
            style: { height: (value === null ? 0 : value) + '%' },
          })
        })
      )
    }

    function MiniHistogram(props) {
      const cells = 18
      const amounts = histogramFractions(props.values, cells, props.ceiling)
      return h('span', { className: 'dsh-hw-miniHist', 'aria-hidden': true },
        amounts.map(function (value, index) {
          return h('span', {
            key: index,
            className: 'dsh-hw-miniBar',
            'data-empty': value === null ? 'true' : undefined,
            style: { height: (value === null ? 0 : value) + '%' },
          })
        })
      )
    }

    function StatTile(props) {
      return h('div', { className: 'dsh-hw-tile dsh-hw-tone-' + props.tone, title: props.hint || undefined },
        h(Histogram, { className: 'dsh-hw-histBg', values: props.values, ceiling: props.ceiling, cells: 60 }),
        h('div', { className: 'dsh-hw-tileContent' },
          h('div', { className: 'dsh-hw-tileHead' },
            h('div', { className: 'dsh-hw-tileLabel' }, props.label),
            h('span', { className: 'dsh-hw-chartTop' }, props.scaleLabel)
          ),
          h('div', { className: 'dsh-hw-tileValue' }, props.value),
          h('div', { className: 'dsh-hw-tileDetail' }, props.detail || ' ')
        ),
        h('span', { className: 'dsh-hw-chartZero', 'aria-hidden': true }, '0')
      )
    }

    function Fact(props) {
      return h('div', { className: 'dsh-hw-fact', title: props.hint || undefined },
        h('span', { className: 'dsh-hw-factLabel' }, props.label),
        h('span', { className: 'dsh-hw-factValue' }, props.value),
        props.sub ? h('span', { className: 'dsh-hw-factSub' }, props.sub) : null
      )
    }

    function CoreBars(props) {
      const t = props.t
      const values = props.values
      if (!Array.isArray(values) || values.length === 0) {
        return h('div', { className: 'dsh-hw-coresEmpty' }, t('sampling'))
      }
      const nums = []
      for (const value of values) {
        const pct = clampPercent(value)
        if (pct !== null) nums.push(pct)
      }
      if (nums.length === 0) return h('div', { className: 'dsh-hw-coresEmpty' }, t('sampling'))
      let sum = 0
      let max = 0
      for (const n of nums) { sum += n; if (n > max) max = n }
      const avg = Math.round(sum / nums.length)
      const maxText = String(Math.round(max))
      return h(React.Fragment, null,
        h('div', { className: 'dsh-hw-coresHead' },
          h('span', { className: 'dsh-hw-coresTitle' }, t('cores.title')),
          h('span', { className: 'dsh-hw-coresSummary' }, t('cores.summary', {
            avg: String(avg), max: maxText, count: String(values.length),
          }))
        ),
        h('div', {
          className: 'dsh-hw-cores',
          role: 'img',
          'aria-label': t('cores.aria', { count: String(values.length), avg: String(avg), max: maxText }),
        }, values.map(function (value, index) {
          const pct = clampPercent(value)
          const style = { '--dsh-hw-load': (pct === null ? 0 : pct) + '%' }
          return h('span', {
            key: index,
            className: 'dsh-hw-core',
            title: t('core.title', { index: String(index + 1), percent: percentText(pct) }),
          }, h('span', { className: 'dsh-hw-coreFill', 'data-empty': pct === null ? 'true' : undefined, style: style }))
        }))
      )
    }

    function createHud(ctx, t) {
      return function HardwareHud() {
        const [snapshot, setSnapshot] = React.useState(null)
        const [online, setOnline] = React.useState(false)
        const [openCategory, setOpenCategory] = React.useState(null)
        const [, setLocaleRevision] = React.useState(0)
        const visible = useDocumentVisible()
        const historyRef = React.useRef({ cpu: [], memory: [], gpu: [], vram: [], power: [], memClock: [] })
        const rootRef = React.useRef(null)
        const categoryRefs = React.useRef({})

        React.useEffect(function () {
          if (typeof ctx.locale?.subscribe !== 'function') return undefined
          return ctx.locale.subscribe(function () {
            setLocaleRevision(function (value) { return value + 1 })
          })
        }, [])

        const acceptSnapshot = React.useCallback(function (incoming) {
          if (incoming === null || typeof incoming !== 'object') return
          const history = historyRef.current
          const push = function (target, value) {
            if (value === null) return
            target.push(value)
            if (target.length > HISTORY_LIMIT) target.shift()
          }
          push(history.cpu, clampPercent(incoming.cpu?.percent))
          push(history.memory, clampPercent(incoming.memory?.percent))
          push(history.gpu, clampPercent(incoming.gpu?.engineLoadPercent))
          if (typeof incoming.gpu?.memoryUsedBytes === 'number' && Number.isFinite(incoming.gpu.memoryUsedBytes)) push(history.vram, incoming.gpu.memoryUsedBytes)
          const watts = numberOrNull(incoming.systemPowerW)
          if (watts !== null) push(history.power, watts)
          const memClock = numberOrNull(incoming.gpu?.memoryClockMHz)
          if (memClock !== null) push(history.memClock, memClock)
          setSnapshot(incoming)
          setOnline(true)
        }, [])

        React.useEffect(function () {
          if (!visible) return undefined
          let cancelled = false
          let active = null
          let retryTimer = null
          setOnline(false)
          async function connect() {
            let wait = 1000
            while (!cancelled) {
              active = new AbortController()
              try {
                await readMetricStream(active.signal, function (incoming) {
                  if (cancelled) return
                  wait = 1000
                  acceptSnapshot(incoming)
                })
              } catch {
                if (cancelled) break
              }
              if (cancelled) break
              setOnline(false)
              const pause = wait
              wait = Math.min(wait * 2, 15000)
              await new Promise(function (resolve) {
                retryTimer = setTimeout(function () { retryTimer = null; resolve() }, pause)
              })
            }
          }
          connect()
          return function () {
            cancelled = true
            if (active !== null) active.abort()
            if (retryTimer !== null) { clearTimeout(retryTimer); retryTimer = null }
          }
        }, [visible, acceptSnapshot])

        React.useEffect(function () {
          if (openCategory === null) return undefined
          function onPointerDown(event) {
            const root = rootRef.current
            if (root !== null && !root.contains(event.target)) setOpenCategory(null)
          }
          function onKeyDown(event) {
            if (event.key !== 'Escape') return
            const active = openCategory
            setOpenCategory(null)
            const button = categoryRefs.current[active]
            if (button) button.focus()
          }
          document.addEventListener('pointerdown', onPointerDown, true)
          document.addEventListener('keydown', onKeyDown)
          return function () {
            document.removeEventListener('pointerdown', onPointerDown, true)
            document.removeEventListener('keydown', onKeyDown)
          }
        }, [openCategory])

        const history = historyRef.current
        const cpu = clampPercent(snapshot?.cpu?.percent)
        const memory = clampPercent(snapshot?.memory?.percent)
        const gpuLoad = clampPercent(snapshot?.gpu?.engineLoadPercent)
        const cpuText = percentText(cpu)
        const memoryText = percentText(memory)
        const gpuText = percentText(gpuLoad)
        const cpuTempText = temperatureText(snapshot?.cpu?.temperatureC)
        const threads = typeof snapshot?.cpu?.cores === 'number' ? snapshot.cpu.cores : null
        const model = typeof snapshot?.cpu?.model === 'string' && snapshot.cpu.model.length > 0 ? snapshot.cpu.model : null
        const cpuClock = numberOrNull(snapshot?.cpu?.clockMHz)
        const gpuClock = numberOrNull(snapshot?.gpu?.clockMHz)
        const cpuClockText = cpuClock !== null ? (cpuClock / 1000).toFixed(1) + ' GHz' : '—'
        const gpuClockText = gpuClock !== null ? (gpuClock / 1000).toFixed(1) + ' GHz' : '—'
        const memoryBytes = numberOrNull(snapshot?.memory?.totalBytes)
        const memoryUsed = numberOrNull(snapshot?.memory?.usedBytes)
        const memoryDetail = snapshot?.memory
          ? t('unit.usedOf', { used: formatBytes(memoryUsed), total: formatBytes(memoryBytes) })
          : t('sampling')
        const cpuDetail = threads !== null ? t('device.threads', { count: String(threads) }) : t('sampling')
        const gpuDetail = t('tile.gpuLoad.sub')
        const vramUsed = numberOrNull(snapshot?.gpu?.memoryUsedBytes)
        const vramShared = numberOrNull(snapshot?.gpu?.memorySharedBytes)
        const vramText = vramUsed !== null ? formatBytes(vramUsed) : '—'
        const vramDetail = vramShared !== null
          ? t('tile.vram.shared', { size: formatBytes(vramShared) })
          : (snapshot === null ? t('sampling') : '')

        const deviceParts = []
        if (model !== null) deviceParts.push(model)
        if (threads !== null) deviceParts.push(t('device.threads', { count: String(threads) }))
        if (memoryBytes !== null) deviceParts.push(t('device.memory', { size: formatBytes(memoryBytes) }))
        const deviceLine = deviceParts.length > 0 ? deviceParts.join(' · ') : t('sampling')

        const memoryRated = numberOrNull(snapshot?.memory?.ratedMTs)
        const memoryType = typeof snapshot?.memory?.type === 'string' ? snapshot.memory.type : null
        const memoryModules = numberOrNull(snapshot?.memory?.modules)
        const memoryBusClock = numberOrNull(snapshot?.gpu?.memoryClockMHz)
        const vramTotalBytes = numberOrNull(snapshot?.gpu?.memoryTotalBytes)
        const memoryClockRange = history.memClock.length > 0
          ? String(Math.round(Math.min(...history.memClock))) + '–' + String(Math.round(Math.max(...history.memClock))) + ' MHz'
          : null
        const memoryFrequencyText = memoryBusClock !== null ? String(Math.round(memoryBusClock)) + ' MHz' : '—'
        const memoryRatedText = memoryRated !== null ? String(Math.round(memoryRated)) + ' MT/s' : '—'
        const memoryTypeSub = memoryModules !== null ? t('unit.modules', { count: String(memoryModules) }) : ''
        const vramClockText = memoryBusClock !== null ? String(Math.round(memoryBusClock)) + ' MHz' : '—'

        const cpuPowerText = powerText(snapshot?.cpu?.powerW)
        const gpuPowerText = powerText(snapshot?.gpu?.powerW)
        const systemPowerText = powerText(snapshot?.systemPowerW)
        const gpuTempText = temperatureText(snapshot?.gpu?.temperatureC)
        const fanRpm = numberOrNull(snapshot?.fanRpm)
        const fanText = fanRpm !== null ? Math.round(fanRpm) + ' RPM' : '—'
        const fanSub = snapshot === null ? t('sampling') : (fanRpm === null ? t('fact.fan.sub') : '')
        const disk = snapshot?.disk ?? null
        const diskLabel = t('fact.disk', { mount: disk?.mount ?? '—' })
        const diskText = disk !== null ? Math.round(disk.percent) + '%' : '—'
        const diskSub = disk !== null
          ? t('unit.usedOf', { used: formatBytes(disk.usedBytes), total: formatBytes(disk.totalBytes) })
          : t('sampling')
        const uptimeText = snapshot !== null && typeof snapshot.uptimeSeconds === 'number'
          ? formatUptime(snapshot.uptimeSeconds, t)
          : '—'
        const uptimeShort = snapshot !== null && typeof snapshot.uptimeSeconds === 'number' ? formatUptimeShort(snapshot.uptimeSeconds) : '—'
        const intervalMs = typeof snapshot?.intervalMs === 'number' ? snapshot.intervalMs : 2000
        const intervalSeconds = String(Number((intervalMs / 1000).toFixed(1)))
        const status = !visible ? 'paused' : online ? 'live' : snapshot === null ? 'connecting' : 'stale'
        const perCore = snapshot?.cpu?.perCore ?? null

        const powerPeak = seriesMax(history.power)
        const powerCeiling = nicePowerCeiling(history.power)
        const vramCeiling = vramTotalBytes !== null && vramTotalBytes > 0 ? vramTotalBytes : niceVramCeiling(history.vram)
        const percentScale = '100%'
        const powerScale = String(Math.round(powerCeiling)) + ' W'
        const vramScale = String(Math.round(vramCeiling / (1024 * 1024 * 1024))) + ' GB'
        const powerDetail = snapshot === null
          ? t('sampling')
          : t('fact.systemPower.sub') + (powerPeak === null ? '' : ' · ' + t('unit.peak', { value: powerText(powerPeak) }))

        const categories = [
          { id: 'cpu', label: t('cat.cpu'), value: cpuText, ariaKey: 'cat.cpu.aria', values: history.cpu, ceiling: 100 },
          { id: 'memory', label: t('cat.memory'), value: memoryText, ariaKey: 'cat.memory.aria', values: history.memory, ceiling: 100 },
          { id: 'gpu', label: t('cat.gpu'), value: gpuText, ariaKey: 'cat.gpu.aria', values: history.gpu, ceiling: 100 },
          { id: 'power', label: t('cat.power'), value: systemPowerText, ariaKey: 'cat.power.aria', values: history.power, ceiling: powerCeiling },
          { id: 'system', label: t('cat.system'), value: uptimeShort, ariaKey: 'cat.system.aria' },
        ]
        const activeCategory = categories.find(function (item) { return item.id === openCategory }) ?? null
        const panelTitle = activeCategory === null ? t('hud.title') : t('hud.title') + ' · ' + activeCategory.label

        let panelBody = null
        if (openCategory === 'cpu') {
          panelBody = h(React.Fragment, null,
            h('div', { className: 'dsh-hw-tiles dsh-hw-tiles-single' },
              h(StatTile, {
                tone: 'cpu', label: t('tile.cpu'), value: cpuText, detail: cpuDetail,
                values: history.cpu, ceiling: 100, scaleLabel: percentScale,
              })
            ),
            h('div', { className: 'dsh-hw-facts dsh-hw-facts-2' },
              h(Fact, { label: t('fact.cpuTemp'), value: cpuTempText }),
              h(Fact, { label: t('fact.cpuClock'), value: cpuClockText })
            ),
            h(CoreBars, { values: perCore, t })
          )
        } else if (openCategory === 'memory') {
          panelBody = h(React.Fragment, null,
            h('div', { className: 'dsh-hw-tiles dsh-hw-tiles-single' },
              h(StatTile, {
                tone: 'memory', label: t('tile.memory'), value: memoryText, detail: memoryDetail,
                values: history.memory, ceiling: 100, scaleLabel: percentScale,
              })
            ),
            h('div', { className: 'dsh-hw-facts dsh-hw-facts-3' },
              h(Fact, { label: t('fact.memFreq'), value: memoryFrequencyText, sub: t('unit.realtime') + (memoryClockRange === null ? '' : ' · ' + t('unit.range', { range: memoryClockRange })), hint: t('fact.memFreq.hint') }),
              h(Fact, { label: t('fact.memRated'), value: memoryRatedText }),
              h(Fact, { label: t('fact.memType'), value: memoryType ?? '—', sub: memoryTypeSub })
            )
          )
        } else if (openCategory === 'gpu') {
          panelBody = h(React.Fragment, null,
            h('div', { className: 'dsh-hw-tiles dsh-hw-tiles-2' },
              h(StatTile, {
                tone: 'gpu', label: t('tile.gpuLoad'), value: gpuText, detail: gpuDetail,
                values: history.gpu, ceiling: 100, scaleLabel: percentScale, hint: t('tile.gpuLoad.hint'),
              }),
              h(StatTile, {
                tone: 'vram', label: t('tile.vram'), value: vramText, detail: vramDetail || ' ',
                values: history.vram, ceiling: vramCeiling, scaleLabel: vramScale, hint: t('tile.vram.hint'),
              })
            ),
            h('div', { className: 'dsh-hw-facts' },
              h(Fact, { label: t('fact.gpuTemp'), value: gpuTempText }),
              h(Fact, { label: t('fact.gpuClock'), value: gpuClockText }),
              h(Fact, { label: t('fact.vramFreq'), value: vramClockText, hint: t('fact.vramFreq.hint') }),
              h(Fact, { label: t('fact.vramTotal'), value: vramTotalBytes !== null ? formatBytes(vramTotalBytes) : '—' })
            )
          )
        } else if (openCategory === 'power') {
          panelBody = h(React.Fragment, null,
            h('div', { className: 'dsh-hw-tiles dsh-hw-tiles-single' },
              h(StatTile, {
                tone: 'power', label: t('fact.systemPower'), value: systemPowerText,
                detail: powerDetail,
                values: history.power, ceiling: powerCeiling, scaleLabel: powerScale, hint: t('fact.systemPower.hint'),
              })
            ),
            h('div', { className: 'dsh-hw-facts dsh-hw-facts-3' },
              h(Fact, { label: t('fact.cpuPower'), value: cpuPowerText, hint: t('fact.cpuPower.hint') }),
              h(Fact, { label: t('fact.gpuPower'), value: gpuPowerText }),
              h(Fact, { label: t('fact.fan'), value: fanText, sub: fanSub, hint: t('fact.fan.hint') })
            )
          )
        } else if (openCategory === 'system') {
          panelBody = h('div', { className: 'dsh-hw-facts dsh-hw-facts-3' },
            h(Fact, { label: t('fact.memoryTotal'), value: memoryBytes !== null ? formatBytes(memoryBytes) : '—' }),
            h(Fact, { label: diskLabel, value: diskText, sub: diskSub }),
            h(Fact, { label: t('fact.uptime'), value: uptimeText })
          )
        }

        const panel = openCategory === null ? null : h('div', {
          id: PANEL_ID, className: 'dsh-hw-panel', role: 'region', 'aria-label': panelTitle,
        },
          h('div', { className: 'dsh-hw-head' },
            h('span', { className: 'dsh-hw-title' }, panelTitle),
            h('span', { className: 'dsh-hw-state', 'data-state': status },
              h('span', { className: 'dsh-hw-stateDot', 'aria-hidden': true }),
              t('status.' + status)
            )
          ),
          h('div', { className: 'dsh-hw-device', title: deviceLine }, deviceLine),
          panelBody,
          h('div', { className: 'dsh-hw-foot' },
            h('span', { className: 'dsh-hw-footItem' }, t('footer.local')),
            h('span', { className: 'dsh-hw-footItem' }, t('footer.interval', { seconds: intervalSeconds }))
          )
        )

        return h(React.Fragment, null,
          h('style', null, CSS),
          h('div', { ref: rootRef, className: 'dsh-hw-root' },
            h('div', {
              className: 'dsh-hw-chip',
              'data-state': status,
              role: 'group',
              'aria-label': t('hud.title'),
            },
              h('span', { className: 'dsh-hw-dot', 'aria-hidden': true }),
              h('span', { className: 'dsh-hw-chipTitle' }, t('hud.title')),
              h('span', { className: 'dsh-hw-chipSep', 'aria-hidden': true }),
              categories.map(function (item) {
                const active = openCategory === item.id
                const action = t(active ? 'action.close' : 'action.open')
                return h('button', {
                  key: item.id,
                  ref: function (node) { categoryRefs.current[item.id] = node },
                  type: 'button',
                  className: 'dsh-hw-cat',
                  'aria-expanded': active ? 'true' : 'false',
                  'aria-controls': PANEL_ID,
                  'data-cat': item.id,
                  'aria-label': t(item.ariaKey, { value: item.value, action: action }),
                  title: action,
                  onClick: function () {
                    setOpenCategory(function (current) { return current === item.id ? null : item.id })
                  },
                },
                  h('span', { className: 'dsh-hw-catText' },
                    h('span', { className: 'dsh-hw-catLabel' }, item.label),
                    h('span', { className: 'dsh-hw-catValue' }, item.value)
                  ),
                  Array.isArray(item.values) ? h(MiniHistogram, { values: item.values, ceiling: item.ceiling }) : null
                )
              })
            ),
            panel
          )
        )
      }
    }

    return {
      name: 'dsh-hw-hud',
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, DICTIONARY), 'dsh-hw-hud: dictionary')
        const t = ctx.locale.bind(NS)
        const Hud = createHud(ctx, t)
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'hardware-hud',
          order: 40,
          label: () => t('hud.title'),
        }, Hud))
      },
    }
  },
})
