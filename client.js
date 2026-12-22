/**
 * Browser half of the server manager bundle.
 *
 * It registers the sidebar entry and the main-column page, then talks to the
 * Host half through the exact `/api/dsh-server-manager/*` Fetch routes. Every
 * value that crosses that boundary is plain JSON; SSH itself never touches the
 * page.
 */
window.__ModuleLoader__.load({
  id: 'dsh-server-manager',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Panel key shared by the sidebar entry and the main-column seat. */
    const PANEL_ID = 'server-manager'
    /** Client locale namespace. */
    const NS = 'dsh-server-manager'
    /** Host route base; relative so an application mount keeps working. */
    const API_BASE = 'api/dsh-server-manager'
    /** An inspection older than this makes entering a server start a new one. */
    const AUTO_INSPECT_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000
    /** Reports from older classification rules are refreshed on entry. */
    const CLASSIFICATION_VERSION = 3

    const DICTIONARY = {
      en: {
        'panel.title': 'Server manager',
        'panel.subtitle': 'Connect to remote servers over SSH, read their health, and run management commands.',
        'action.reload': 'Reload',
        'action.add': 'Add server',
        'action.open': 'Open',
        'action.terminal': 'Terminal',
        'action.edit': 'Edit',
        'action.remove': 'Remove',
        'action.confirmRemove': 'Confirm removal',
        'action.cancel': 'Cancel',
        'action.save': 'Save',
        'action.back': 'Back to list',
        'action.probe': 'Check status',
        'action.probing': 'Checking…',
        'action.saving': 'Saving…',
        'state.unknown': 'Not checked',
        'state.online': 'Online',
        'state.offline': 'Unreachable',
        'state.checking': 'Checking',
        'label.name': 'Name',
        'label.host': 'Host',
        'label.port': 'Port',
        'label.user': 'User',
        'label.auth': 'Authentication',
        'label.keyPath': 'Private key path',
        'label.password': 'Password',
        'label.sudoPassword': 'Sudo password',
        'label.note': 'Note (optional)',
        'auth.key': 'Private key',
        'auth.agent': 'SSH agent',
        'auth.password': 'Password',
        'auth.keyShort': 'key',
        'auth.agentShort': 'agent',
        'auth.passwordShort': 'password',
        'placeholder.name': 'Web server 1',
        'placeholder.host': '192.168.1.10 or example.com',
        'placeholder.user': 'root',
        'placeholder.keyPath': 'C:\\Users\\you\\.ssh\\id_ed25519',
        'placeholder.password': 'Enter the password',
        'placeholder.sudoPassword': 'Enter the sudo password if the server needs one; leave blank for passwordless sudo',
        'password.keep': 'Leave blank to keep the stored password',
        'password.keepSudo': 'Leave blank to keep the stored sudo password',
        'placeholder.note': 'Optional',
        'metric.uptime': 'Uptime',
        'metric.startedAt': 'Started {time}',
        'uptime.days': '{days}d {hours}h',
        'uptime.hours': '{hours}h {minutes}m',
        'uptime.minutes': '{minutes}m',
        'metric.load': 'Load average',
        'load.1m': '1 min',
        'load.5m': '5 min',
        'load.15m': '15 min',
        'metric.cpu': 'CPU',
        'metric.memory': 'Memory',
        'metric.disk': 'Disk',
        'metric.diskSummary': '{mount} · {count} mounts',
        'metric.diskMore': 'Details',
        'metric.diskLess': 'Collapse',
        'metric.diskDetails': 'Mounted filesystems',
        'inspect.title': 'Inspection dashboard',
        'inspect.run': 'Inspect',
        'inspect.running': 'Inspecting…',
        'inspect.rerun': 'Inspect again',
        'inspect.done': 'Finished {time} · took {duration}',
        'inspect.durationMs': '{ms} ms',
        'inspect.durationSeconds': '{seconds} s',
        'inspect.status.ok': 'All checks passed',
        'inspect.status.warn': 'Needs attention',
        'inspect.status.critical': 'Problems found',
        'inspect.counts': '{ok} passed · {info} info · {warn} warnings · {critical} problems',
        'inspect.category.system': 'System',
        'inspect.category.resource': 'Resources',
        'inspect.category.storage': 'Storage',
        'inspect.category.network': 'Network',
        'inspect.category.service': 'Services',
        'inspect.category.security': 'Security',
        'inspect.category.time': 'Time',
        'inspect.categoryOk': '{count} checked',
        'inspect.categoryProblems': '{count} to review',
        'inspect.allClear': 'Nothing needs attention.',
        'inspect.severity.ok': 'Pass',
        'inspect.severity.info': 'Info',
        'inspect.severity.warn': 'Warning',
        'inspect.severity.critical': 'Problem',
        'inspect.showAll': 'Show all {count} checks',
        'inspect.showProblems': 'Problems only',
        'inspect.check.system.facts': '{os} · kernel {kernel}',
        'inspect.check.system.systemd': 'systemd: {state}',
        'inspect.check.system.reboot': 'A reboot is required to finish updates',
        'inspect.check.resource.load': '1-minute load {load} across {cores} cores ({perCore} per core)',
        'inspect.check.resource.cpu': 'CPU usage {percent}%',
        'inspect.check.resource.memory': 'Memory usage {percent}% ({used} / {total})',
        'inspect.check.resource.swap': 'Swap usage {percent}% ({used} / {total})',
        'inspect.check.resource.swap-none': 'No swap configured',
        'inspect.check.storage.usage': '{mount} is {percent}% full ({used} / {total})',
        'inspect.check.storage.inode': '{mount} inode usage {percent}%',
        'inspect.check.storage.readonly': '{mount} is mounted read-only',
        'inspect.check.storage.healthy': '{count} mounts have healthy usage',
        'inspect.check.network.listen': '{count} listening ports',
        'inspect.check.network.estab': '{count} established connections',
        'inspect.check.service.failed': '{count} failed systemd units ({units})',
        'inspect.check.service.failed-ok': 'No failed systemd units',
        'inspect.check.service.zombie': '{count} zombie processes',
        'inspect.check.security.ssh-root': 'SSH allows direct root login (PermitRootLogin {value})',
        'inspect.check.security.ssh-root-ok': 'SSH restricts direct root login',
        'inspect.check.security.ssh-password': 'SSH allows password login',
        'inspect.check.security.firewall': 'No firewall is active',
        'inspect.check.security.firewall-ok': 'A firewall is active',
        'inspect.check.security.firewall-unknown': 'Firewall state could not be determined',
        'inspect.check.security.sessions': '{count} login sessions',
        'inspect.check.time.ntp': 'Time synchronization is off',
        'inspect.check.time.ntp-ok': 'Time synchronization is on',
        'inspect.check.time.ntp-unknown': 'Time synchronization could not be determined',
        'error.inspect.title': 'The inspection failed',
        'inspect.category.application': 'Apps',
        'inspect.check.app.memory-high': '{name} holds {percent}% of memory ({used})',
        'inspect.check.app.cpu-high': '{name} uses {percent}% CPU',
        'inspect.check.port.exposed': '{count} ports listen on every interface while the firewall is inactive ({ports})',
        'inspect.aiTitle': 'AI analysis',
        'inspect.aiRunning': 'Analyzing…',
        'inspect.aiRerun': 'Analyze again',
        'inspect.aiIdle': 'Start an analysis to have the model review this inspection.',
        'inspect.aiStart': 'Start analysis',
        'inspect.opsTitle': 'AI operations chat',
        'inspect.appOpsTitle': 'AI application chat',
        'inspect.appOpsHint': 'Scoped to {app}: chat, read its configuration (including stored values such as passwords), and confirm its start, stop, restart, reload, or upgrade; shell commands and other applications are not available here.',
        'inspect.appOpsEmpty': 'Try: "why is {app} slow?", "restart {app}", "what is the {app} password?".',
        'inspect.appOpsRetention': 'Scoped to {app}; the last 40 entries stay in memory and a plugin reload clears this chat.',
        'inspect.auditTitle': 'Operation audit trail',
        'inspect.auditHint': 'Server-level changes (firewall and system commands) from the panel, either chat, or the subagent; application operations are recorded in each application panel.',
        'inspect.auditEmptyServer': 'No server-level changes recorded yet; application operations are in each application panel.',
        'inspect.auditFilterAll': 'All',
        'inspect.auditCategoryApplication': 'Application',
        'inspect.auditCategoryFirewall': 'Firewall',
        'inspect.auditCategorySystem': 'System',
        'inspect.appAuditHint': 'Changes the AI or the panel made to this application are recorded here.',
        'inspect.appAuditEmpty': 'No changes made to this application yet.',
        'inspect.auditEmpty': 'No changes recorded yet.',
        'inspect.auditLoading': 'Loading…',
        'inspect.auditRefresh': 'Refresh',
        'inspect.auditRefreshing': 'Refreshing…',
        'inspect.auditSourcePanel': 'Panel',
        'inspect.auditSourceServerChat': 'Ops chat',
        'inspect.auditSourceAppChat': 'App chat',
        'inspect.auditSourceSubagent': 'Subagent',
        'inspect.auditSourceOther': 'Other',
        'inspect.auditOutcomeRan': 'ran',
        'inspect.auditOutcomeRejected': 'rejected',
        'inspect.auditOutcomeError': 'failed',
        'inspect.auditCommand': 'Shell command',
        'inspect.auditLookup': 'Config lookup',
        'inspect.auditUpload': 'File upload',
        'inspect.opsHint': 'Ask about this server and confirm operations before they run.',
        'inspect.opsEmpty': 'Try: "any problems?", "restart nginx", "check disk usage".',
        'inspect.opsPlaceholder': 'Ask or instruct… (Enter sends, Shift+Enter adds a line)',
        'inspect.opsSend': 'Send',
        'inspect.opsThinking': 'Thinking…',
        'inspect.opsClear': 'Clear',
        'inspect.opsYou': 'You',
        'inspect.opsModel': 'AI',
        'inspect.opsRetention': 'The last 40 turns stay in memory; reloading the plugin clears this chat.',
        'inspect.opsConfirmTitle': 'Confirm before running',
        'inspect.opsAllow': 'Allow and run',
        'inspect.opsReject': 'Reject',
        'inspect.opsConfirmNote': 'Nothing runs on the server until you allow it.',
        'inspect.opsProposalApp': 'Run {action} on {app}',
        'inspect.opsProposalExec': 'Run a shell command',
        'inspect.opsProposalLookup': 'Read {app} configuration',
        'inspect.opsProposalInspect': 'Refresh the inspection',
        'inspect.opsRejected': 'Rejected; nothing ran.',
        'inspect.opsResultTitle': 'Operation result',
        'inspect.opsExit': 'exit {code}',
        'inspect.opsNoOutput': '(no output)',
        'inspect.opsTruncated': 'Output truncated',
        'inspect.opsBadAction': 'The model produced an unusable action block; nothing was proposed.',
        'inspect.opsInspectionRefreshed': 'Inspection refreshed: {apps} applications listed.',
        'inspect.powerOn': 'Start service',
        'list.connect': 'Connect',
        'list.disconnect': 'Disconnect',
        'list.connectHint': 'Connect to this server now',
        'list.disconnectHint': 'Close the live connection to this server',
        'list.connect': 'Connect',
        'list.disconnect': 'Disconnect',
        'list.connectHint': 'Connect to this server now',
        'list.disconnectHint': 'Close the live connection to this server',
        'inspect.powerOff': 'Stop service',
        'inspect.appsTitle': 'Applications',
        'inspect.appsCount': '{count} detected',
        'inspect.appKind.system': 'system',
        'inspect.appKind.user': 'user',
        'inspect.appKind.component': 'component',
        'inspect.appKindReason.core-unit': 'Recognised OS system service.',
        'inspect.appKindReason.package-priority': 'Shipped by a base-OS package.',
        'inspect.appKindReason.admin-unit': 'Unit file written by an administrator.',
        'inspect.appKindReason.installed-package': 'Installed from an ordinary package.',
        'inspect.appKindReason.custom': 'Custom service without a package.',
        'inspect.appKindReason.container': 'Deployed container.',
        'inspect.appGroup.user': 'User applications',
        'inspect.appGroup.system': 'System services',
        'inspect.appGroup.component': 'System components',
        'inspect.appsSummary': '{user} user · {component} component · {system} system',
        'inspect.appSource.systemd': 'service',
        'inspect.appSource.docker': 'container',
        'inspect.appCpu': 'CPU {percent}%',
        'inspect.appMemory': 'Memory {percent}% · {used}',
        'inspect.appMaintenance': 'Maintenance',
        'inspect.appUnitPath': 'Unit file',
        'inspect.appExec': 'Start',
        'inspect.appReload': 'Reload',
        'inspect.appStop': 'Stop',
        'inspect.appCompose': 'Compose file',
        'inspect.appCommand': 'Command',
        'inspect.appCron': 'Scheduled',
        'inspect.appNoMaintenance': 'No maintenance command was found for this application.',
        'inspect.appIntro': 'About',
        'inspect.appNoDescription': 'No description was reported for this application.',
        'inspect.appSince': 'since {since}',
        'inspect.action.start': 'Start',
        'inspect.action.stop': 'Stop',
        'inspect.action.restart': 'Restart',
        'inspect.action.reload': 'Reload',
        'inspect.action.upgrade': 'Upgrade',
        'inspect.actionConfirm.stop': 'Confirm stop',
        'inspect.actionConfirm.upgrade': 'Confirm upgrade',
        'inspect.actionRunning': 'Working…',
        'inspect.actionResult': 'Result',
        'inspect.actionExit': 'Exit code {code}',
        'inspect.actionSudoHint': 'This action needs passwordless sudo on the server (you can also run it in the terminal tab).',
        'inspect.actionRefreshHint': 'Inspect again to refresh the dashboard.',
        'error.appAction.title': 'The application action failed',
        'error.code.unknown-app': 'That application is not in the last inspection.',
        'error.code.unsupported-action': 'This application does not support that action.',
        'inspect.chatTitle': 'AI chat',
        'inspect.chatIsolated': 'isolated to {name}',
        'inspect.chatEmpty': 'Ask about this application: how to upgrade it, change its configuration, or plan a migration.',
        'inspect.chatPlaceholder': 'Ask about this application…',
        'inspect.chatSend': 'Send',
        'inspect.chatClear': 'Clear',
        'inspect.chatLoading': 'Loading the conversation…',
        'inspect.chatThinking': 'Thinking…',
        'inspect.chatRetention': 'Only the last {count} turns are kept.',
        'inspect.chatYou': 'You',
        'inspect.chatModel': 'AI',
        'error.chat.title': 'The chat request failed',
        'inspect.appKindReason.base-image': 'Installed with the base image.',
        'inspect.appKindReason.system-package': 'Shipped by an operating-system package.',
        'inspect.appKindReason.installed-component': 'Infrastructure or agent installed outside the base image.',
        'inspect.appKindReason.manual': 'Set manually in the panel.',
        'inspect.appPackage': 'package {name}',
        'inspect.classifyAsSystem': 'Mark as system',
        'inspect.classifyAsUser': 'Mark as user',
        'error.classify.title': 'Changing the classification failed',
        'inspect.appShowAll': 'Show all {count}',
        'inspect.appShowLess': 'Show less',
        'inspect.groupExpand': 'Expand all {count}',
        'inspect.groupCollapse': 'Collapse',
        'inspect.firewallTitle': 'Firewall and ports',
        'inspect.firewallActive': 'Active',
        'inspect.firewallInactive': 'Not active',
        'inspect.firewallUnknown': 'Unknown',
        'inspect.firewallEngines': 'Engines: {list}',
        'inspect.firewallNoEngines': 'No firewall tool detected',
        'inspect.firewallNeedRoot': 'Reading the rules needs root; allow passwordless sudo (sudo -n true) on the server or add a sudo password in the server configuration and inspect again.',
        'inspect.firewallSudoFailed': 'The sudo password was rejected ({detail}); rules stay hidden.',
        'inspect.firewallRules': 'Rules',
        'inspect.firewallShowRules': 'Show {count} rules',
        'inspect.firewallHideRules': 'Hide rules',
        'inspect.portsExposed': 'Public ports',
        'inspect.portsLocal': 'Local only',
        'inspect.portsNone': 'No listening ports were detected',
        'error.ai.title': 'The AI analysis failed',
        'error.code.ai-unavailable': 'No language model is mounted in this profile.',
        'error.code.ai-model-missing': 'Choose a default model in Settings before asking for an AI analysis.',
        'error.code.ai-failed': 'The model call failed.',
        'error.code.ai-empty': 'The model returned no analysis.',
        'error.code.inspection-missing': 'Run the inspection again before asking for an analysis.',
        'metric.users': 'Logged-in users',
        'metric.system': 'Operating system',
        'metric.kernel': 'Kernel',
        'metric.cpuCount': '{count} cores',
        'metric.ofTotal': '{used} of {total}',
        'terminal.tab': 'Terminal',
        'terminal.tabHint': 'A live shell on the server: keys and IME text go to the remote terminal, and the wheel scrolls back through history.',
        'terminal.intro': 'Open an interactive shell on this server. Keystrokes go straight to the remote pseudo-terminal and its output streams back as it arrives.',
        'terminal.open': 'Open terminal',
        'terminal.opening': 'Opening…',
        'terminal.close': 'Close terminal',
        'terminal.reopen': 'Reopen',
        'terminal.exited': 'The shell exited with code {code}.',
        'terminal.status.idle': 'Not connected',
        'terminal.status.connecting': 'Connecting',
        'terminal.status.live': 'Live',
        'terminal.status.exited': 'Shell exited',
        'terminal.status.closed': 'Disconnected',
        'terminal.status.error': 'Error',
        'terminal.inputLabel': 'Terminal input',
        'terminal.clickToType': 'Click the terminal to type',
        'terminal.focused': 'Ready for input',
        'error.input.title': 'Typing could not be delivered to the terminal',
        'terminal.hint': 'The remote shell is sized once when it opens; reopen the terminal to change the size.',
        'error.terminal.title': 'The terminal could not be opened',
        'error.code.terminal-limit': 'Too many terminals are open. Close one first.',
        'error.code.terminal-unknown': 'That terminal is no longer open.',
        'error.code.terminal-input': 'That input was too large for one write.',
        'error.code.terminal-exited': 'That shell has exited.',
        'error.code.terminal-closed': 'The terminal service is shutting down.',
        'list.empty': 'No server is saved yet.',
        'list.emptyHint': 'Add one with a host, a login user, and either a private key or a password.',
        'detail.noMetrics': 'No health report yet. Choose “Check status” to connect once.',
        'form.addTitle': 'Add a server',
        'form.editTitle': 'Edit server',
        'form.hint': 'Passwords are stored in the Harness credential store, never in configuration. Key and agent logins need no password.',
        'form.sudoHint': 'Optional. Leave blank when the server allows passwordless sudo (sudo -n). Used only for root-only inspection data (firewall rules, port state); stored in the credential store, never in configuration.',
        'form.test': 'Test',
        'form.testing': 'Testing…',
        'form.testOk': 'Connection works.',
        'form.testSudoOk': 'sudo password works.',
        'form.testSudoPasswordless': 'Connection works; passwordless sudo is available.',
        'form.testSshOkSudoOptional': 'Connection works; sudo needs a password (optional: fill in the sudo password for firewall and port data).',
        'form.testFailed': 'Test failed.',
        'form.testPasswordMissing': 'Enter the SSH password first.',
        'form.testSudoMissing': 'Enter the sudo password first.',
        'form.testSudoAuth': 'The sudo password was rejected.',
        'form.testSudoNotAllowed': 'This account is not allowed to use sudo.',
        'form.testSudoFailed': 'The sudo test failed.',
        'form.testSshFailed': 'Could not connect with these settings.',
        'form.testAllOk': 'Connection works; sudo password works.',
        'form.testSshOkSudoFail': 'Connection works, but the sudo test failed:',
        'form.required': 'Name, host, and login user are required (the note is optional).',
        'form.invalidPort': 'Use a port between 1 and 65535.',
        'form.invalidKey': 'Key authentication needs the path of a private key file.',
        'password.stored': 'Password stored',
        'sudoPassword.stored': 'Sudo password stored',
        'password.missing': 'Password not stored',
        'transport.passwords': 'Password logins work on this machine.',
        'transport.noPasswords': 'This machine has no sshpass or plink, so password logins need a private key instead.',
        'transport.noSsh': 'No ssh client was found on this machine.',
        'error.load.title': 'The server list could not be read',
        'error.probe.title': 'Connection failed',
        'error.save.title': 'The server could not be saved',
        'error.remove.title': 'The server could not be removed',
        'error.passwordRequired': 'Enter a password for a new password-login server.',
        'error.code.password-missing': 'No password is stored for this server. Edit it and enter one.',
        'error.code.ssh-auth': 'Authentication failed. Check the user, the private key, or the password.',
        'error.code.ssh-refused': 'The server refused the connection. Check the address and port.',
        'error.code.ssh-dns': 'The host name could not be resolved.',
        'error.code.ssh-timeout': 'The connection timed out.',
        'error.code.ssh-host-key': 'The host key does not match the key trusted in known_hosts.',
        'error.code.ssh-missing': 'No ssh client was found on this machine.',
        'error.code.ssh-failed': 'The remote command failed.',
        'error.code.unknown-server': 'That server is no longer in the list.',
        'error.code.config-unavailable': 'This profile cannot save plugin configuration.',
        'error.code.config-save-failed': 'The server list could not be saved to the profile.',
        'error.code.limit': 'At most 50 servers can be saved.',
        'error.code.bad-server': 'Some fields are missing or unusable.',
        'error.code.bad-request': 'The request was incomplete.',
        'error.code.route': 'The DSH Host is temporarily unavailable. Try again.',
        'error.code.internal': 'The DSH Host hit an internal error. Try again.',
        'error.code.client': 'The panel hit an internal error. Try again.',
      },
      zh: {
        'panel.title': '服务器管理',
        'panel.subtitle': '通过 SSH 连接远程服务器，查看运行状态并执行管理命令。',
        'action.reload': '重新加载',
        'action.add': '添加服务器',
        'action.open': '打开',
        'action.terminal': '终端',
        'action.edit': '编辑',
        'action.remove': '删除',
        'action.confirmRemove': '确认删除',
        'action.cancel': '取消',
        'action.save': '保存',
        'action.back': '返回列表',
        'action.probe': '刷新状态',
        'action.probing': '检测中…',
        'action.saving': '保存中…',
        'state.unknown': '未检测',
        'state.online': '在线',
        'state.offline': '连接失败',
        'state.checking': '检测中',
        'label.name': '名称',
        'label.host': '主机',
        'label.port': '端口',
        'label.user': '用户名',
        'label.auth': '认证方式',
        'label.keyPath': '私钥路径',
        'label.password': '密码',
        'label.sudoPassword': 'sudo 密码',
        'label.note': '备注（选填）',
        'auth.key': '私钥',
        'auth.agent': 'SSH Agent',
        'auth.password': '密码',
        'auth.keyShort': '密钥',
        'auth.agentShort': 'Agent',
        'auth.passwordShort': '密码',
        'placeholder.name': 'Web 服务器 1',
        'placeholder.host': '192.168.1.10 或 example.com',
        'placeholder.user': 'root',
        'placeholder.keyPath': 'C:\\Users\\you\\.ssh\\id_ed25519',
        'placeholder.password': '输入密码',
        'placeholder.sudoPassword': '需要 sudo 密码时填写；免密 sudo 可留空',
        'password.keep': '留空则保留已保存的密码',
        'password.keepSudo': '留空则保留已保存的 sudo 密码',
        'placeholder.note': '可选',
        'metric.uptime': '运行时长',
        'metric.startedAt': '启动于 {time}',
        'uptime.days': '{days} 天 {hours} 小时',
        'uptime.hours': '{hours} 小时 {minutes} 分',
        'uptime.minutes': '{minutes} 分钟',
        'metric.load': '平均负载',
        'load.1m': '1 分钟',
        'load.5m': '5 分钟',
        'load.15m': '15 分钟',
        'metric.cpu': 'CPU',
        'metric.memory': '内存',
        'metric.disk': '磁盘',
        'metric.diskSummary': '{mount} · {count} 个挂载点',
        'metric.diskMore': '详情',
        'metric.diskLess': '收起',
        'metric.diskDetails': '挂载点',
        'inspect.title': '巡检看板',
        'inspect.run': '巡检',
        'inspect.running': '巡检中…',
        'inspect.rerun': '再次巡检',
        'inspect.done': '完成于 {time} · 用时 {duration}',
        'inspect.durationMs': '{ms} 毫秒',
        'inspect.durationSeconds': '{seconds} 秒',
        'inspect.status.ok': '全部通过',
        'inspect.status.warn': '需要关注',
        'inspect.status.critical': '存在异常',
        'inspect.counts': '通过 {ok} · 提示 {info} · 警告 {warn} · 异常 {critical}',
        'inspect.category.system': '系统',
        'inspect.category.resource': '资源',
        'inspect.category.storage': '存储',
        'inspect.category.network': '网络',
        'inspect.category.service': '服务',
        'inspect.category.security': '安全',
        'inspect.category.time': '时间',
        'inspect.categoryOk': '{count} 项正常',
        'inspect.categoryProblems': '{count} 项待处理',
        'inspect.allClear': '没有需要处理的项目。',
        'inspect.severity.ok': '通过',
        'inspect.severity.info': '提示',
        'inspect.severity.warn': '警告',
        'inspect.severity.critical': '异常',
        'inspect.showAll': '显示全部 {count} 项检查',
        'inspect.showProblems': '只看问题',
        'inspect.check.system.facts': '{os} · 内核 {kernel}',
        'inspect.check.system.systemd': 'systemd 状态：{state}',
        'inspect.check.system.reboot': '需要重启以完成更新',
        'inspect.check.resource.load': '1 分钟负载 {load}（{cores} 核，每核 {perCore}）',
        'inspect.check.resource.cpu': 'CPU 使用率 {percent}%',
        'inspect.check.resource.memory': '内存使用率 {percent}%（{used} / {total}）',
        'inspect.check.resource.swap': 'Swap 使用率 {percent}%（{used} / {total}）',
        'inspect.check.resource.swap-none': '未配置 Swap',
        'inspect.check.storage.usage': '{mount} 使用率 {percent}%（{used} / {total}）',
        'inspect.check.storage.inode': '{mount} inode 使用率 {percent}%',
        'inspect.check.storage.readonly': '{mount} 为只读挂载',
        'inspect.check.storage.healthy': '{count} 个挂载点使用率正常',
        'inspect.check.network.listen': '监听端口 {count} 个',
        'inspect.check.network.estab': '已建立连接 {count} 个',
        'inspect.check.service.failed': '{count} 个 systemd 单元失败（{units}）',
        'inspect.check.service.failed-ok': '没有失败的 systemd 单元',
        'inspect.check.service.zombie': '僵尸进程 {count} 个',
        'inspect.check.security.ssh-root': 'SSH 允许 root 直接登录（PermitRootLogin {value}）',
        'inspect.check.security.ssh-root-ok': 'SSH 已限制 root 直接登录',
        'inspect.check.security.ssh-password': 'SSH 允许密码登录',
        'inspect.check.security.firewall': '未检测到启用的防火墙',
        'inspect.check.security.firewall-ok': '防火墙已启用',
        'inspect.check.security.firewall-unknown': '未能判断防火墙状态',
        'inspect.check.security.sessions': '当前 {count} 个登录会话',
        'inspect.check.time.ntp': '时间同步未启用',
        'inspect.check.time.ntp-ok': '时间同步已启用',
        'inspect.check.time.ntp-unknown': '未能判断时间同步状态',
        'error.inspect.title': '巡检失败',
        'inspect.category.application': '应用',
        'inspect.check.app.memory-high': '{name} 占用内存 {percent}%（{used}）',
        'inspect.check.app.cpu-high': '{name} 占用 CPU {percent}%',
        'inspect.check.port.exposed': '防火墙未启用，{count} 个端口在所有网卡监听（{ports}）',
        'inspect.aiTitle': 'AI 智能分析',
        'inspect.aiRunning': '分析中…',
        'inspect.aiRerun': '重新分析',
        'inspect.aiIdle': '点击「开始分析」，让模型基于本次巡检给出判断与建议。',
        'inspect.aiStart': '开始分析',
        'inspect.opsTitle': 'AI 运维对话',
        'inspect.appOpsTitle': 'AI 应用对话',
        'inspect.appOpsHint': '仅限 {app}：可问答、查看该应用配置（含密码等配置值），并在确认后执行它的启动/停止/重启/重载/升级；这里不能执行 shell 命令或操作其他应用。',
        'inspect.appOpsEmpty': '例如：「{app} 为什么慢？」「重启 {app}」「{app} 的密码是多少？」',
        'inspect.appOpsRetention': '仅限 {app}；最近 40 条记录保存在内存中，重载插件会清空。',
        'inspect.auditTitle': '操作留痕',
        'inspect.auditHint': '记录面板、对话与子代理对服务器所做的修改（防火墙与系统级命令）；应用操作记录在各应用面板的「操作留痕」中。',
        'inspect.auditEmptyServer': '暂无服务器级操作记录；应用操作请到各应用面板中查看。',
        'inspect.auditFilterAll': '全部',
        'inspect.auditCategoryApplication': '应用',
        'inspect.auditCategoryFirewall': '防火墙',
        'inspect.auditCategorySystem': '系统',
        'inspect.appAuditHint': 'AI 与面板对此应用所做的修改都会记录在这里。',
        'inspect.appAuditEmpty': '暂无此应用的修改记录。',
        'inspect.auditEmpty': '暂无操作记录。',
        'inspect.auditLoading': '加载中…',
        'inspect.auditRefresh': '刷新',
        'inspect.auditRefreshing': '刷新中…',
        'inspect.auditSourcePanel': '面板',
        'inspect.auditSourceServerChat': '运维对话',
        'inspect.auditSourceAppChat': '应用对话',
        'inspect.auditSourceSubagent': '子代理',
        'inspect.auditSourceOther': '其他',
        'inspect.auditOutcomeRan': '已执行',
        'inspect.auditOutcomeRejected': '已拒绝',
        'inspect.auditOutcomeError': '失败',
        'inspect.auditCommand': 'Shell 命令',
        'inspect.auditLookup': '配置查询',
        'inspect.auditUpload': '文件上传',
        'inspect.opsHint': '就这台服务器提问或下达指令；执行前会在下方弹出确认。',
        'inspect.opsEmpty': '例如：「有没有问题？」「重启 nginx」「看看磁盘占用」。',
        'inspect.opsPlaceholder': '输入问题或指令…（Enter 发送，Shift+Enter 换行）',
        'inspect.opsSend': '发送',
        'inspect.opsThinking': '思考中…',
        'inspect.opsClear': '清空',
        'inspect.opsYou': '你',
        'inspect.opsModel': 'AI',
        'inspect.opsRetention': '最近 40 条对话保存在内存中；重载插件会清空。',
        'inspect.opsConfirmTitle': '执行前确认',
        'inspect.opsAllow': '允许执行',
        'inspect.opsReject': '拒绝',
        'inspect.opsConfirmNote': '点击「允许执行」后才会在服务器上运行。',
        'inspect.opsProposalApp': '{action} {app}',
        'inspect.opsProposalExec': '执行 shell 命令',
        'inspect.opsProposalLookup': '查看 {app} 的配置',
        'inspect.opsProposalInspect': '重新巡检',
        'inspect.opsRejected': '已拒绝，未执行。',
        'inspect.opsResultTitle': '执行结果',
        'inspect.opsExit': '退出码 {code}',
        'inspect.opsNoOutput': '（无输出）',
        'inspect.opsTruncated': '输出已截断',
        'inspect.opsBadAction': '模型输出了无法执行的动作块，未生成待确认操作。',
        'inspect.opsInspectionRefreshed': '已刷新巡检：共 {apps} 个应用。',
        'inspect.powerOn': '启动服务',
        'list.connect': '连接',
        'list.disconnect': '断开',
        'list.connectHint': '立即连接这台服务器',
        'list.disconnectHint': '断开与这台服务器的连接',
        'list.connect': '连接',
        'list.disconnect': '断开',
        'list.connectHint': '立即连接这台服务器',
        'list.disconnectHint': '断开与这台服务器的连接',
        'inspect.powerOff': '停止服务',
        'inspect.appsTitle': '应用',
        'inspect.appsCount': '共 {count} 个',
        'inspect.appKind.system': '系统',
        'inspect.appKind.user': '用户',
        'inspect.appKind.component': '组件',
        'inspect.appKindReason.core-unit': '操作系统自带服务。',
        'inspect.appKindReason.package-priority': '来自基础系统包。',
        'inspect.appKindReason.admin-unit': '管理员自行编写的单元文件。',
        'inspect.appKindReason.installed-package': '由普通软件包安装。',
        'inspect.appKindReason.custom': '没有软件包的自建服务。',
        'inspect.appKindReason.container': '部署的容器。',
        'inspect.appGroup.user': '用户应用',
        'inspect.appGroup.system': '系统自带',
        'inspect.appGroup.component': '系统组件（后装）',
        'inspect.appsSummary': '用户 {user} · 组件 {component} · 系统 {system}',
        'inspect.appSource.systemd': '服务',
        'inspect.appSource.docker': '容器',
        'inspect.appCpu': 'CPU {percent}%',
        'inspect.appMemory': '内存 {percent}% · {used}',
        'inspect.appMaintenance': '维护',
        'inspect.appUnitPath': '单元文件',
        'inspect.appExec': '启动命令',
        'inspect.appReload': '重载命令',
        'inspect.appStop': '停止命令',
        'inspect.appCompose': 'Compose 文件',
        'inspect.appCommand': '启动命令',
        'inspect.appCron': '定时任务',
        'inspect.appNoMaintenance': '没有找到这个应用的维护命令。',
        'inspect.appIntro': '简介',
        'inspect.appNoDescription': '这条巡检没有采集到该应用的描述。',
        'inspect.appSince': '自 {since}',
        'inspect.action.start': '启动',
        'inspect.action.stop': '停止',
        'inspect.action.restart': '重启',
        'inspect.action.reload': '重载',
        'inspect.action.upgrade': '升级',
        'inspect.actionConfirm.stop': '确认停止',
        'inspect.actionConfirm.upgrade': '确认升级',
        'inspect.actionRunning': '执行中…',
        'inspect.actionResult': '执行结果',
        'inspect.actionExit': '退出码 {code}',
        'inspect.actionSudoHint': '该操作需要服务器上的免密 sudo（也可以在「终端」里手动执行）。',
        'inspect.actionRefreshHint': '需要更新看板请再次巡检。',
        'error.appAction.title': '应用操作失败',
        'error.code.unknown-app': '该应用不在最近一次巡检结果中。',
        'error.code.unsupported-action': '该应用不支持这个操作。',
        'inspect.chatTitle': 'AI 对话',
        'inspect.chatIsolated': '仅 {name} 的上下文',
        'inspect.chatEmpty': '就这个应用提问：如何升级、改配置或迁移。',
        'inspect.chatPlaceholder': '就这个应用提问…',
        'inspect.chatSend': '发送',
        'inspect.chatClear': '清空',
        'inspect.chatLoading': '正在读取对话…',
        'inspect.chatThinking': '正在思考…',
        'inspect.chatRetention': '最多保留最近 {count} 轮对话。',
        'inspect.chatYou': '你',
        'inspect.chatModel': 'AI',
        'error.chat.title': '对话请求失败',
        'inspect.appKindReason.base-image': '随系统镜像预装。',
        'inspect.appKindReason.system-package': '由操作系统/预装组件包提供。',
        'inspect.appKindReason.installed-component': '后装的基础设施组件/代理（云、监控、安全等）。',
        'inspect.appKindReason.manual': '在面板中手动指定。',
        'inspect.appPackage': '包 {name}',
        'inspect.classifyAsSystem': '归类为系统',
        'inspect.classifyAsUser': '归类为用户',
        'error.classify.title': '修改分类失败',
        'inspect.appShowAll': '显示全部 {count} 个',
        'inspect.appShowLess': '收起',
        'inspect.groupExpand': '展开全部 {count} 个',
        'inspect.groupCollapse': '收起',
        'inspect.firewallTitle': '防火墙与端口',
        'inspect.firewallActive': '已启用',
        'inspect.firewallInactive': '未启用',
        'inspect.firewallUnknown': '未知',
        'inspect.firewallEngines': '防火墙：{list}',
        'inspect.firewallNoEngines': '未检测到防火墙工具',
        'inspect.firewallNeedRoot': '读取规则需要 root 权限；请确认服务器允许免密 sudo（sudo -n true），或在服务器配置里填写 sudo 密码后重新巡检。',
        'inspect.firewallSudoFailed': 'sudo 密码校验失败（{detail}）；规则仍未读取。',
        'inspect.firewallRules': '规则',
        'inspect.firewallShowRules': '查看 {count} 条规则',
        'inspect.firewallHideRules': '收起规则',
        'inspect.portsExposed': '对外端口',
        'inspect.portsLocal': '仅本机',
        'inspect.portsNone': '没有检测到监听端口',
        'error.ai.title': 'AI 分析失败',
        'error.code.ai-unavailable': '当前配置没有挂载语言模型。',
        'error.code.ai-model-missing': '请先在设置中选择默认模型，再让 AI 分析。',
        'error.code.ai-failed': '模型调用失败。',
        'error.code.ai-empty': '模型没有返回内容。',
        'error.code.inspection-missing': '请先重新巡检，再让 AI 分析。',
        'metric.users': '登录用户',
        'metric.system': '操作系统',
        'metric.kernel': '内核',
        'metric.cpuCount': '{count} 核',
        'metric.ofTotal': '{used} / {total}',
        'terminal.tab': '终端',
        'terminal.tabHint': '服务器上的实时 shell：按键与输入法文本会送到远端终端，滚轮可回看历史输出。',
        'terminal.intro': '在该服务器上打开交互式 shell：按键直接进入远端伪终端，输出实时回传。',
        'terminal.open': '打开终端',
        'terminal.opening': '正在打开…',
        'terminal.close': '关闭终端',
        'terminal.reopen': '重新打开',
        'terminal.exited': 'Shell 已退出（退出码 {code}）。',
        'terminal.status.idle': '未连接',
        'terminal.status.connecting': '连接中',
        'terminal.status.live': '已连接',
        'terminal.status.exited': 'Shell 已退出',
        'terminal.status.closed': '已断开',
        'terminal.status.error': '出错',
        'terminal.inputLabel': '终端输入',
        'terminal.clickToType': '点击终端后即可输入',
        'terminal.focused': '可以输入',
        'error.input.title': '按键无法送达终端',
        'terminal.hint': '远端 shell 的尺寸在打开时确定；需要改尺寸请重新打开终端。',
        'error.terminal.title': '无法打开终端',
        'error.code.terminal-limit': '打开的终端太多了，请先关闭一个。',
        'error.code.terminal-unknown': '该终端已关闭。',
        'error.code.terminal-input': '单次写入的内容过大。',
        'error.code.terminal-exited': '该 shell 已退出。',
        'error.code.terminal-closed': '终端服务正在关闭。',
        'list.empty': '还没有添加服务器。',
        'list.emptyHint': '点击右上角「添加服务器」，填写主机、登录用户，以及私钥或密码。',
        'detail.noMetrics': '还没有状态数据，点击「刷新状态」连接一次。',
        'form.addTitle': '添加服务器',
        'form.editTitle': '编辑服务器',
        'form.hint': '密码保存在 DSH 凭证库中，不会写入配置文件。私钥或 Agent 认证不需要密码。',
        'form.required': '名称、主机和登录用户为必填（备注选填）。',
        'form.invalidPort': '端口需要是 1 到 65535 之间的整数。',
        'form.invalidKey': '私钥认证需要填写私钥文件路径。',
        'password.stored': '已保存密码',
        'sudoPassword.stored': '已保存 sudo 密码',
        'form.sudoHint': '可选。服务器允许免密 sudo（sudo -n）时留空即可。仅用于需要 root 权限的巡检数据（防火墙规则、端口状态）；保存在凭据库中，不写入配置。',
        'form.test': '测试',
        'form.testing': '测试中…',
        'form.testOk': '连接成功。',
        'form.testSudoOk': 'sudo 密码有效。',
        'form.testSudoPasswordless': '连接成功，sudo 免密可用。',
        'form.testSshOkSudoOptional': '连接成功；sudo 需要密码（可选：填写 sudo 密码后可获得防火墙/端口数据）。',
        'form.testFailed': '测试失败。',
        'form.testPasswordMissing': '请先填写 SSH 密码。',
        'form.testSudoMissing': '请先填写 sudo 密码。',
        'form.testSudoAuth': 'sudo 密码校验失败。',
        'form.testSudoNotAllowed': '该账号没有 sudo 权限。',
        'form.testSudoFailed': 'sudo 测试失败。',
        'form.testSshFailed': '使用这些配置无法连接。',
        'form.testAllOk': '连接成功，sudo 密码有效。',
        'form.testSshOkSudoFail': '连接成功，但 sudo 校验失败：',
        'password.missing': '未保存密码',
        'transport.passwords': '本机支持密码登录。',
        'transport.noPasswords': '本机没有 sshpass 或 plink，密码登录不可用，请改用私钥登录。',
        'transport.noSsh': '本机没有找到 ssh 客户端。',
        'error.load.title': '读取服务器列表失败',
        'error.probe.title': '连接失败',
        'error.save.title': '保存服务器失败',
        'error.remove.title': '删除服务器失败',
        'error.passwordRequired': '新的密码登录服务器需要先填写密码。',
        'error.code.password-missing': '没有为该服务器保存密码，请编辑并填写密码。',
        'error.code.ssh-auth': '认证失败，请检查用户名、私钥或密码。',
        'error.code.ssh-refused': '服务器拒绝连接，请检查地址和端口。',
        'error.code.ssh-dns': '无法解析主机名。',
        'error.code.ssh-timeout': '连接超时。',
        'error.code.ssh-host-key': '主机密钥与 known_hosts 中已信任的密钥不一致。',
        'error.code.ssh-missing': '本机没有找到 ssh 客户端。',
        'error.code.ssh-failed': '远程命令执行失败。',
        'error.code.unknown-server': '该服务器已不在列表中。',
        'error.code.config-unavailable': '当前配置无法保存插件配置。',
        'error.code.config-save-failed': '服务器列表无法写入配置文件。',
        'error.code.limit': '最多只能保存 50 个服务器。',
        'error.code.bad-server': '部分字段缺失或不可用。',
        'error.code.bad-request': '请求内容不完整。',
        'error.code.route': 'DSH 宿主暂时不可用，请稍后重试。',
        'error.code.internal': 'DSH 宿主内部错误，请稍后重试。',
        'error.code.client': '面板内部错误，请再试一次。',
      },
    }
    DICTIONARY['zh-CN'] = DICTIONARY.zh
    DICTIONARY['zh-TW'] = DICTIONARY.zh

    // ---------------------------------------------------------------- helpers

    /** One failure raised by a Host route. */
    class ApiError extends Error {
      constructor(message, code, detail) {
        super(message)
        this.name = 'ApiError'
        this.code = code
        this.detail = detail
      }
    }

    const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))

    /** POST one operation to the Host half and unwrap its envelope. */
    async function requestOnce(operation, body) {
      const response = await fetch(`${API_BASE}/${operation}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      })
      if (!response.ok) throw new ApiError(`HTTP ${response.status}`, 'route')
      let data
      try {
        data = await response.json()
      } catch {
        throw new ApiError('The Host returned an unreadable answer', 'route')
      }
      if (data === null || typeof data !== 'object' || data.ok !== true) {
        const failure = data !== null && typeof data === 'object' ? data.error : undefined
        throw new ApiError(
          typeof failure?.message === 'string' ? failure.message : 'The operation failed',
          typeof failure?.code === 'string' ? failure.code : 'unknown',
          typeof failure?.detail === 'string' ? failure.detail : undefined,
        )
      }
      return data.value
    }

    /** Retry a little, because saving a server reloads the Host plugin row. */
    async function request(operation, body, options) {
      const attempts = options?.attempts ?? 1
      let lastError
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        try {
          return await requestOnce(operation, body)
        } catch (error) {
          lastError = error
          if (attempt + 1 < attempts) await delay(320)
        }
      }
      throw lastError
    }

    /** A fresh server id generated before the first save, so a retry is idempotent. */
    function newServerId() {
      return `srv-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
    }

    /**
     * Turn a rejected operation into localized copy: a known Host failure code
     * becomes a sentence in the active locale, and the Host's own English
     * message is kept as expandable detail instead of the user-facing line.
     */
    function describeFailure(t, error) {
      // A thrown value without a Host code is a panel bug, not a Host failure:
      // blaming the Host for it sends the reader looking in the wrong place.
      const code = typeof error?.code === 'string' && error.code.length > 0 ? error.code : 'client'
      const key = `error.code.${code}`
      const localized = t(key)
      const known = localized !== key
      const message = known ? localized : error instanceof Error ? error.message : String(error)
      const details = []
      if (known && error instanceof Error && error.message.length > 0) details.push(error.message)
      if (typeof error?.detail === 'string' && error.detail.trim().length > 0) details.push(error.detail.trim())
      return { code, message, detail: details.length > 0 ? details.join('\n') : undefined }
    }

    /** Whether a Host failure says something about the remote server itself. */
    function isRemoteFailure(code) {
      return typeof code === 'string' && (code.startsWith('ssh-') || code === 'password-missing')
    }

    /** Build one failure banner from a rejected operation. */
    function bannerError(t, titleKey, error) {
      const failure = describeFailure(t, error)
      return { code: failure.code, title: t(titleKey), message: failure.message, detail: failure.detail }
    }

    /** Open one Host `text/event-stream` operation and require an SSE answer. */
    async function openEventStream(operation, body, signal) {
      const response = await fetch(`${API_BASE}/${operation}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body ?? {}),
        signal,
      })
      if (!response.ok) throw new ApiError(`HTTP ${response.status}`, 'route')
      const contentType = response.headers.get('content-type') ?? ''
      if (!contentType.startsWith('text/event-stream')) {
        // The Host refused before streaming, so the body is the JSON envelope.
        let data
        try {
          data = await response.json()
        } catch {
          throw new ApiError('The Host returned an unreadable answer', 'route')
        }
        const failure = data !== null && typeof data === 'object' ? data.error : undefined
        throw new ApiError(
          typeof failure?.message === 'string' ? failure.message : 'The operation failed',
          typeof failure?.code === 'string' ? failure.code : 'unknown',
          typeof failure?.detail === 'string' ? failure.detail : undefined,
        )
      }
      if (response.body === null) throw new ApiError('The Host returned no stream', 'route')
      return response
    }

    /** Dispatch each SSE frame's JSON event; an `error` event rejects the read. */
    async function readEventStream(response, onEvent) {
      const dispatch = (frame) => {
        for (const line of frame.split('\n')) {
          if (!line.startsWith('data:')) continue
          const raw = line.slice(5).trim()
          if (raw.length === 0) continue
          let event
          try {
            event = JSON.parse(raw)
          } catch {
            continue
          }
          if (event !== null && typeof event === 'object' && event.type === 'error') {
            const failure = event.error
            throw new ApiError(
              typeof failure?.message === 'string' ? failure.message : 'The operation failed',
              typeof failure?.code === 'string' ? failure.code : 'unknown',
              typeof failure?.detail === 'string' ? failure.detail : undefined,
            )
          }
          onEvent(event)
        }
      }

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          let boundary = buffer.indexOf('\n\n')
          while (boundary >= 0) {
            const frame = buffer.slice(0, boundary)
            buffer = buffer.slice(boundary + 2)
            dispatch(frame)
            boundary = buffer.indexOf('\n\n')
          }
        }
        buffer += decoder.decode()
        if (buffer.trim().length > 0) dispatch(buffer)
      } finally {
        reader.cancel().catch(() => {})
      }
    }

    /** Attach to one terminal session's output, replaying after `cursor`. */
    async function streamTerminal(sessionId, cursor, options) {
      const response = await openEventStream('terminal/output', { sessionId, cursor }, options?.signal)
      await readEventStream(response, options?.onEvent ?? (() => {}))
    }

    function formatBytes(bytes) {
      if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—'
      const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
      let value = bytes
      let unit = 0
      while (value >= 1024 && unit < units.length - 1) {
        value /= 1024
        unit += 1
      }
      return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
    }

    /** Uptime in the active locale; English keeps the compact `281d 1h` form. */
    function formatUptime(t, seconds) {
      if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return '—'
      const days = Math.floor(seconds / 86400)
      const hours = Math.floor((seconds % 86400) / 3600)
      const minutes = Math.floor((seconds % 3600) / 60)
      if (days > 0) return t('uptime.days', { days, hours })
      if (hours > 0) return t('uptime.hours', { hours, minutes })
      return t('uptime.minutes', { minutes })
    }

    /** The instant the server booted, from the probe's clock plus its uptime. */
    function formatStartedAt(remoteTime, uptimeSeconds) {
      if (typeof uptimeSeconds !== 'number' || !Number.isFinite(uptimeSeconds) || uptimeSeconds <= 0) return null
      const probedAt = typeof remoteTime === 'string' ? Date.parse(remoteTime) : NaN
      if (!Number.isFinite(probedAt)) return null
      const date = new Date(probedAt - uptimeSeconds * 1000)
      const pad = (value) => String(value).padStart(2, '0')
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    function formatClock(timestamp) {
      if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return ''
      const date = new Date(timestamp)
      const pad = (value) => String(value).padStart(2, '0')
      return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    }

    function toggleClass(fill) {
      if (typeof fill !== 'number' || !Number.isFinite(fill)) return 'dsm-bar-fill'
      if (fill >= 90) return 'dsm-bar-fill dsm-bar-error'
      if (fill >= 75) return 'dsm-bar-fill dsm-bar-warn'
      return 'dsm-bar-fill'
    }

    // #region vt-core
    /*
     * A compact VT100/xterm screen for the remote shell. The browser half is a
     * single file, so this sits beside the components rather than in its own
     * module; it touches no DOM, which lets the smoke harness extract this
     * region and drive it directly.
     */

    const ATTR_BOLD = 1
    const ATTR_DIM = 2
    const ATTR_ITALIC = 4
    const ATTR_UNDERLINE = 8
    const ATTR_INVERSE = 16
    const ATTR_STRIKE = 32
    const ANSI_PALETTE_DARK = [
      '#0d1117', '#ff7b72', '#3fb950', '#d29922', '#79c0ff', '#d2a8ff', '#56d4dd', '#b1bac4',
      '#6e7681', '#ffa198', '#56d364', '#e3b341', '#a5d6ff', '#e2c5ff', '#76e3ea', '#f0f6fc',
    ]
    const ANSI_PALETTE_LIGHT = [
      '#24292f', '#cf222e', '#1a7f37', '#9a6700', '#0969da', '#8250df', '#1b7c83', '#6e7781',
      '#57606a', '#a40e26', '#2da44e', '#bf8700', '#218bff', '#a475f9', '#3192aa', '#8c959f',
    ]

    /** One terminal cell. Colors are `null` (default), an index, or a CSS color. */
    function blankCell() {
      return { ch: ' ', fg: null, bg: null, fl: 0 }
    }

    /** The 256-color xterm palette, built once. */
    function buildPalette(base) {
      const palette = base.slice()
      const levels = [0, 95, 135, 175, 215, 255]
      for (let r = 0; r < 6; r += 1) {
        for (let g = 0; g < 6; g += 1) {
          for (let b = 0; b < 6; b += 1) palette.push(`rgb(${levels[r]},${levels[g]},${levels[b]})`)
        }
      }
      for (let i = 0; i < 24; i += 1) {
        const value = 8 + i * 10
        palette.push(`rgb(${value},${value},${value})`)
      }
      return palette
    }

    class VtScreen {
      constructor(cols, rows) {
        this.cols = Math.max(2, Math.min(500, Math.floor(cols) || 80))
        this.rows = Math.max(2, Math.min(200, Math.floor(rows) || 24))
        this.maxScrollback = 1200
        this.revision = 0
        this.reset()
      }

      reset() {
        this.grid = []
        for (let row = 0; row < this.rows; row += 1) this.grid.push(this.newLine())
        this.scrollback = []
        this.col = 0
        this.row = 0
        this.savedCursor = { col: 0, row: 0 }
        this.top = 0
        this.bottom = this.rows - 1
        this.attr = { fg: null, bg: null, fl: 0 }
        this.wrapPending = false
        this.cursorVisible = true
        this.applicationCursor = false
        this.bracketedPaste = false
        this.alt = null
        this.state = 'ground'
        this.params = []
        this.paramText = ''
        this.privatePrefix = ''
        this.title = ''
        this.oscBuffer = ''
        this.revision += 1
      }

      newLine() {
        const line = new Array(this.cols)
        for (let col = 0; col < this.cols; col += 1) line[col] = blankCell()
        return line
      }

      /** Keep the payload of a title-setting OSC; ignore every other OSC. */
      commitOsc() {
        const payload = this.oscBuffer
        this.oscBuffer = ''
        const separator = payload.indexOf(';')
        const code = separator < 0 ? payload : payload.slice(0, separator)
        if (code !== '0' && code !== '2') return
        this.title = (separator < 0 ? '' : payload.slice(separator + 1)).slice(-120)
      }

      write(text) {
        for (const char of String(text ?? '')) this.consume(char)
        this.revision += 1
      }

      consume(char) {
        switch (this.state) {
          case 'ground': this.ground(char); return
          case 'esc': this.escape(char); return
          case 'csi': this.csi(char); return
          case 'charset': this.state = 'ground'; return
          case 'osc': {
            if (char === '\x07') {
              this.commitOsc()
              this.state = 'ground'
            } else if (char === '\x1b') {
              this.state = 'oscEsc'
            } else if (this.oscBuffer.length < 512) {
              this.oscBuffer += char
            }
            return
          }
          case 'oscEsc': {
            if (char === '\\') {
              this.commitOsc()
              this.state = 'ground'
            } else {
              this.state = 'osc'
            }
            return
          }
          case 'string': {
            if (char === '\x1b') this.state = 'stringEsc'
            return
          }
          case 'stringEsc': {
            this.state = char === '\\' ? 'ground' : 'string'
            return
          }
          default: this.state = 'ground'
        }
      }

      ground(char) {
        const code = char.charCodeAt(0)
        if (code === 0x1b) {
          this.state = 'esc'
          return
        }
        if (code === 0x0a || code === 0x0b || code === 0x0c) {
          this.lineFeed()
          this.wrapPending = false
          return
        }
        if (code === 0x0d) {
          this.col = 0
          this.wrapPending = false
          return
        }
        if (code === 0x08) {
          if (this.col > 0) this.col -= 1
          this.wrapPending = false
          return
        }
        if (code === 0x09) {
          this.advanceTab()
          return
        }
        if (code < 0x20 || code === 0x7f) return
        this.putChar(char)
      }

      putChar(char) {
        const code = char.charCodeAt(0)
        // Combining marks extend the previous cell instead of taking one.
        if (code >= 0x0300 && code <= 0x036f && this.col > 0) {
          this.grid[this.row][this.col - 1].ch += char
          return
        }
        if (this.wrapPending) {
          this.wrapPending = false
          this.col = 0
          this.lineFeed()
        }
        const cell = this.grid[this.row][this.col]
        cell.ch = char
        cell.fg = this.attr.fg
        cell.bg = this.attr.bg
        cell.fl = this.attr.fl
        if (this.col >= this.cols - 1) this.wrapPending = true
        else this.col += 1
      }

      lineFeed() {
        if (this.row === this.bottom) this.scrollUp(1)
        else if (this.row < this.rows - 1) this.row += 1
      }

      scrollUp(count) {
        for (let i = 0; i < count; i += 1) {
          const [removed] = this.grid.splice(this.top, 1)
          if (this.top === 0 && this.alt === null) {
            this.scrollback.push(removed)
            if (this.scrollback.length > this.maxScrollback) this.scrollback.shift()
          }
          this.grid.splice(this.bottom, 0, this.newLine())
        }
      }

      scrollDown(count) {
        for (let i = 0; i < count; i += 1) {
          this.grid.splice(this.bottom, 1)
          this.grid.splice(this.top, 0, this.newLine())
        }
      }

      advanceTab() {
        const next = Math.min(this.cols - 1, (Math.floor(this.col / 8) + 1) * 8)
        this.col = next
        this.wrapPending = false
      }

      moveRow(delta) {
        const row = Math.min(this.bottom, Math.max(this.top, this.row + delta))
        this.row = row
        this.wrapPending = false
      }

      moveCol(delta) {
        this.col = Math.min(this.cols - 1, Math.max(0, this.col + delta))
        this.wrapPending = false
      }

      setCursor(row, col) {
        this.row = Math.min(this.bottom, Math.max(this.top, row))
        this.col = Math.min(this.cols - 1, Math.max(0, col))
        this.wrapPending = false
      }

      eraseLine(mode) {
        const line = this.grid[this.row]
        const from = mode === 1 ? 0 : mode === 2 ? 0 : this.col
        const to = mode === 1 ? this.col : this.cols - 1
        for (let col = from; col <= to; col += 1) line[col] = blankCell()
      }

      eraseDisplay(mode) {
        if (mode === 2 || mode === 3) {
          for (let row = 0; row < this.rows; row += 1) this.grid[row] = this.newLine()
          if (mode === 3) this.scrollback = []
          return
        }
        if (mode === 1) {
          this.eraseLine(1)
          for (let row = 0; row < this.row; row += 1) this.grid[row] = this.newLine()
          return
        }
        this.eraseLine(0)
        for (let row = this.row + 1; row < this.rows; row += 1) this.grid[row] = this.newLine()
      }

      insertLines(count) {
        if (this.row < this.top || this.row > this.bottom) return
        for (let i = 0; i < count; i += 1) {
          this.grid.splice(this.bottom, 1)
          this.grid.splice(this.row, 0, this.newLine())
        }
      }

      deleteLines(count) {
        if (this.row < this.top || this.row > this.bottom) return
        for (let i = 0; i < count; i += 1) {
          this.grid.splice(this.row, 1)
          this.grid.splice(this.bottom, 0, this.newLine())
        }
      }

      deleteChars(count) {
        const line = this.grid[this.row]
        for (let i = 0; i < count; i += 1) {
          line.splice(this.col, 1)
          line.push(blankCell())
        }
      }

      insertChars(count) {
        const line = this.grid[this.row]
        for (let i = 0; i < count; i += 1) {
          line.splice(this.col, 0, blankCell())
          line.pop()
        }
      }

      eraseChars(count) {
        const line = this.grid[this.row]
        for (let i = 0; i < count && this.col + i < this.cols; i += 1) line[this.col + i] = blankCell()
      }

      escape(char) {
        this.state = 'ground'
        if (char === '[') {
          this.params = []
          this.paramText = ''
          this.privatePrefix = ''
          this.state = 'csi'
          return
        }
        if (char === ']') {
          this.oscBuffer = ''
          this.state = 'osc'
          return
        }
        if (char === 'P' || char === '^' || char === '_') {
          this.state = 'string'
          return
        }
        if (char === '(' || char === ')' || char === '*' || char === '+') {
          this.state = 'charset'
          return
        }
        if (char === '7') {
          this.savedCursor = { col: this.col, row: this.row }
          return
        }
        if (char === '8') {
          this.setCursor(this.savedCursor.row, this.savedCursor.col)
          return
        }
        if (char === 'D') {
          this.lineFeed()
          return
        }
        if (char === 'E') {
          this.col = 0
          this.lineFeed()
          return
        }
        if (char === 'M') {
          if (this.row === this.top) this.scrollDown(1)
          else if (this.row > 0) this.row -= 1
          return
        }
        if (char === 'c') this.reset()
      }

      csi(char) {
        const code = char.charCodeAt(0)
        if (code === 0x1b) {
          this.state = 'esc'
          return
        }
        if (code === 0x08) {
          this.paramText = this.paramText.slice(0, -1)
          return
        }
        if (code >= 0x30 && code <= 0x3f) {
          if (char === ';') {
            this.params.push(this.paramText === '' ? null : Number(this.paramText))
            this.paramText = ''
            return
          }
          if (char === '?' || char === '>' || char === '=') {
            this.privatePrefix += char
            return
          }
          this.paramText += char
          return
        }
        if (code >= 0x40 && code <= 0x7e) {
          if (this.paramText !== '') this.params.push(Number(this.paramText))
          this.paramText = ''
          this.state = 'ground'
          this.dispatch(char)
        }
      }

      dispatch(char) {
        const param = (index, fallback = 1) => {
          const value = this.params[index]
          return value === undefined || value === null || Number.isNaN(value) ? fallback : value
        }
        switch (char) {
          case 'A': this.moveRow(-param(0)); break
          case 'B': this.moveRow(param(0)); break
          case 'C': this.moveCol(param(0)); break
          case 'D': this.moveCol(-param(0)); break
          case 'E': this.col = 0; this.moveRow(param(0)); break
          case 'F': this.col = 0; this.moveRow(-param(0)); break
          case 'G': this.moveCol(param(0) - 1 - this.col); break
          case 'H':
          case 'f': this.setCursor(param(0) - 1, param(1) - 1); break
          case 'd': this.setCursor(param(0) - 1, this.col); break
          case 'J': this.eraseDisplay(param(0, 0)); break
          case 'K': this.eraseLine(param(0, 0)); break
          case 'L': this.insertLines(param(0)); break
          case 'M': this.deleteLines(param(0)); break
          case 'P': this.deleteChars(param(0)); break
          case '@': this.insertChars(param(0)); break
          case 'X': this.eraseChars(param(0)); break
          case 'S': this.scrollUp(param(0)); break
          case 'T': this.scrollDown(param(0)); break
          case 'r': {
            const top = param(0) - 1
            const bottom = Math.min(this.rows, param(1, this.rows)) - 1
            if (top >= 0 && top < bottom) {
              this.top = top
              this.bottom = bottom
              this.setCursor(0, 0)
            }
            break
          }
          case 'm': this.sgr(); break
          case 'h': this.setModes(true); break
          case 'l': this.setModes(false); break
          case 's': this.savedCursor = { col: this.col, row: this.row }; break
          case 'u': this.setCursor(this.savedCursor.row, this.savedCursor.col); break
          default: break
        }
      }

      setModes(enabled) {
        if (this.privatePrefix !== '?') return
        for (const value of this.params) {
          const mode = value ?? 0
          if (mode === 25) this.cursorVisible = enabled
          else if (mode === 1) this.applicationCursor = enabled
          else if (mode === 2004) this.bracketedPaste = enabled
          else if (mode === 47 || mode === 1047 || mode === 1049) this.altScreen(enabled, mode === 1049)
        }
      }

      altScreen(enabled, saveCursor) {
        if (enabled && this.alt === null) {
          this.alt = { grid: this.grid, scrollback: this.scrollback, saved: { ...this.savedCursor } }
          this.grid = []
          for (let row = 0; row < this.rows; row += 1) this.grid.push(this.newLine())
          this.scrollback = []
          if (saveCursor) this.savedCursor = { col: this.col, row: this.row }
          this.col = 0
          this.row = 0
          return
        }
        if (!enabled && this.alt !== null) {
          this.grid = this.alt.grid
          this.scrollback = this.alt.scrollback
          const saved = this.alt.saved
          this.alt = null
          this.col = saveCursor ? saved.col : 0
          this.row = saveCursor ? saved.row : 0
        }
      }

      sgr() {
        const params = this.params.length === 0 ? [0] : this.params
        for (let i = 0; i < params.length; i += 1) {
          const value = params[i] ?? 0
          if (value === 0) this.attr = { fg: null, bg: null, fl: 0 }
          else if (value === 1) this.attr.fl |= ATTR_BOLD
          else if (value === 2) this.attr.fl |= ATTR_DIM
          else if (value === 3) this.attr.fl |= ATTR_ITALIC
          else if (value === 4) this.attr.fl |= ATTR_UNDERLINE
          else if (value === 7) this.attr.fl |= ATTR_INVERSE
          else if (value === 9) this.attr.fl |= ATTR_STRIKE
          else if (value === 22) this.attr.fl &= ~(ATTR_BOLD | ATTR_DIM)
          else if (value === 23) this.attr.fl &= ~ATTR_ITALIC
          else if (value === 24) this.attr.fl &= ~ATTR_UNDERLINE
          else if (value === 27) this.attr.fl &= ~ATTR_INVERSE
          else if (value === 29) this.attr.fl &= ~ATTR_STRIKE
          else if (value >= 30 && value <= 37) this.attr.fg = value - 30
          else if (value === 39) this.attr.fg = null
          else if (value >= 40 && value <= 47) this.attr.bg = value - 40
          else if (value === 49) this.attr.bg = null
          else if (value >= 90 && value <= 97) this.attr.fg = value - 90 + 8
          else if (value >= 100 && value <= 107) this.attr.bg = value - 100 + 8
          else if (value === 38 || value === 48) {
            const target = value === 38 ? 'fg' : 'bg'
            const kind = params[i + 1]
            if (kind === 5) {
              this.attr[target] = typeof params[i + 2] === 'number' ? params[i + 2] : null
              i += 2
            } else if (kind === 2) {
              const r = params[i + 2] ?? 0
              const g = params[i + 3] ?? 0
              const b = params[i + 4] ?? 0
              this.attr[target] = `rgb(${r},${g},${b})`
              i += 4
            } else {
              i += 1
            }
          }
        }
      }

      /** Rows for the current viewport, scrollback first. */
      viewport(scrollOffset) {
        const offset = Math.max(0, Math.min(scrollOffset, this.scrollback.length))
        const rows = []
        for (let i = this.scrollback.length - offset; i < this.scrollback.length && rows.length < this.rows; i += 1) {
          rows.push(this.scrollback[i])
        }
        for (let row = 0; rows.length < this.rows && row < this.rows; row += 1) rows.push(this.grid[row])
        return rows
      }
    }

    /**
     * Encode one browser key event into the bytes a shell expects.
     * @returns {string|null} null for keys the terminal should ignore
     */
    function encodeKey(input, modes) {
      const key = input?.key
      if (typeof key !== 'string' || key.length === 0) return null
      if (key === 'Dead' || key === 'Unidentified' || key === 'Process') return null
      const application = modes?.applicationCursor === true
      const alt = input.altKey === true
      const esc = (sequence) => (alt ? `\x1b${sequence}` : sequence)
      const named = {
        Enter: '\r',
        Backspace: '\x7f',
        Tab: input.shiftKey === true ? '\x1b[Z' : '\t',
        Escape: '\x1b',
        ArrowUp: application ? '\x1bOA' : '\x1b[A',
        ArrowDown: application ? '\x1bOB' : '\x1b[B',
        ArrowRight: application ? '\x1bOC' : '\x1b[C',
        ArrowLeft: application ? '\x1bOD' : '\x1b[D',
        Home: application ? '\x1bOH' : '\x1b[H',
        End: application ? '\x1bOF' : '\x1b[F',
        Insert: '\x1b[2~',
        Delete: '\x1b[3~',
        PageUp: '\x1b[5~',
        PageDown: '\x1b[6~',
        F1: '\x1bOP',
        F2: '\x1bOQ',
        F3: '\x1bOR',
        F4: '\x1bOS',
        F5: '\x1b[15~',
        F6: '\x1b[17~',
        F7: '\x1b[18~',
        F8: '\x1b[19~',
        F9: '\x1b[20~',
        F10: '\x1b[21~',
        F11: '\x1b[23~',
        F12: '\x1b[24~',
      }
      if (Object.hasOwn(named, key)) return esc(named[key])
      if (input.ctrlKey === true && key.length === 1) {
        const upper = key.toUpperCase().charCodeAt(0)
        if (upper >= 0x40 && upper <= 0x5f) return esc(String.fromCharCode(upper - 0x40))
        if (key === ' ') return esc('\x00')
        return null
      }
      if (input.ctrlKey === true || input.metaKey === true) return null
      if (key.length === 1) return esc(key)
      return null
    }
    // #endregion vt-core

    // ------------------------------------------------------------- primitives

    function StatusDot({ status, busy }) {
      const state = busy === true ? 'checking' : status === 'online' ? 'online' : status === 'offline' ? 'offline' : 'unknown'
      return h('span', { className: `dsm-dot dsm-dot-${state}`, 'aria-hidden': true })
    }

    function Button({ variant, onClick, disabled, children, title, type }) {
      return h('button', {
        type: type ?? 'button',
        className: variant === undefined ? 'dsm-button' : `dsm-button dsm-button-${variant}`,
        onClick,
        disabled: disabled === true,
        title,
      }, children)
    }

    function Field({ label, hint, children, wide }) {
      return h('label', { className: wide === true ? 'dsm-field dsm-field-wide' : 'dsm-field' },
        h('span', { className: 'dsm-label' }, label),
        children,
        hint === undefined ? null : h('span', { className: 'dsm-hint' }, hint),
      )
    }

    function Bar({ percent }) {
      const fill = typeof percent === 'number' && Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0
      return h('div', { className: 'dsm-bar' }, h('div', { className: toggleClass(fill), style: { width: `${fill}%` } }))
    }

    function Metric({ label, value, sub, percent }) {
      return h('div', { className: 'dsm-metric' },
        h('div', { className: 'dsm-metric-label' }, label),
        h('div', { className: 'dsm-metric-value' }, value),
        sub === undefined || sub === null ? null : h('div', { className: 'dsm-metric-sub' }, sub),
        percent === undefined ? null : h(Bar, { percent }),
      )
    }

    /**
     * The three load-average windows are separate facts, so each one gets its
     * own label instead of a bare "0.40 0.32 0.21" line the reader must decode.
     */
    function LoadMetric({ t, load, cpuCount }) {
      const windows = ['load.1m', 'load.5m', 'load.15m']
      const values = Array.isArray(load) ? load.slice(0, 3) : []
      return h('div', { className: 'dsm-metric' },
        h('div', { className: 'dsm-metric-label' }, t('metric.load')),
        values.length === 0
          ? h('div', { className: 'dsm-metric-value' }, '—')
          : h('div', { className: 'dsm-load-row' }, values.map((value, index) => h('span', { key: windows[index] ?? index, className: 'dsm-load-item' },
            h('span', { className: 'dsm-load-value' }, typeof value === 'number' && Number.isFinite(value) ? value.toFixed(2) : '—'),
            h('span', { className: 'dsm-load-label' }, t(windows[index] ?? 'load.1m')),
          ))),
        typeof cpuCount === 'number' && cpuCount > 0
          ? h('div', { className: 'dsm-metric-sub' }, t('metric.cpuCount', { count: cpuCount }))
          : null,
      )
    }

    function Alert({ tone, title, message, detail }) {
      const warn = tone === 'warn'
      return h('div', { className: warn ? 'dsm-alert dsm-alert-warn' : 'dsm-alert', role: warn ? 'status' : 'alert' },
        title === undefined || title === null ? null : h('div', { className: 'dsm-alert-title' }, title),
        message === undefined || message === null ? null : h('div', null, message),
        detail === undefined || detail === null ? null : h('pre', { className: 'dsm-alert-detail' }, detail),
      )
    }

    // ------------------------------------------------------------------- icon

    function PanelIcon(props) {
      const size = typeof props?.size === 'number' && props.size > 0 ? props.size : 20
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        xmlns: 'http://www.w3.org/2000/svg',
        'aria-hidden': true,
        style: { display: 'block' },
      },
      h('rect', { x: 3.1, y: 3.6, width: 17.8, height: 6.9, rx: 1.9, stroke: 'currentColor', strokeWidth: 1.55 }),
      h('rect', { x: 3.1, y: 13.5, width: 17.8, height: 6.9, rx: 1.9, stroke: 'currentColor', strokeWidth: 1.55 }),
      h('circle', { cx: 6.8, cy: 7.05, r: 1.05, fill: 'currentColor' }),
      h('circle', { cx: 6.8, cy: 16.95, r: 1.05, fill: 'currentColor' }),
      h('path', { d: 'M11 7.05h6.4M11 16.95h6.4', stroke: 'currentColor', strokeWidth: 1.55, strokeLinecap: 'round' }))
    }

    // -------------------------------------------------------------------- page

    /** The active UI locale, so the Host can answer in the user's language. */
    function readActiveLocale(ctx) {
      try {
        return String(ctx.locale?.getLocale?.()?.active ?? 'en')
      } catch {
        return 'en'
      }
    }
    /** Build the page component around the live Client Context. */
    function createPage(ctx) {
      const t = ctx.locale.bind(NS)
      // Panel navigation unmounts the page; this remembers which server was open
      // so coming back lands on it (the Host restores the inspection itself).
      const viewMemory = { selectedId: null }

      return function ServerManagerPage() {
        const [tick, setTick] = React.useState(0)
        const [servers, setServers] = React.useState([])
        const [transport, setTransport] = React.useState(null)
        const [loaded, setLoaded] = React.useState(false)
        const [listError, setListError] = React.useState(null)
        const [actionError, setActionError] = React.useState(null)
        const [busyId, setBusyId] = React.useState(null)
        const [saving, setSaving] = React.useState(false)
        const [selectedId, setSelectedId] = React.useState(viewMemory.selectedId)
        const [editor, setEditor] = React.useState(null)
        const [confirmId, setConfirmId] = React.useState(null)
        const [terminal, setTerminal] = React.useState(null)
        const [openingTerminal, setOpeningTerminal] = React.useState(false)
        const [terminalError, setTerminalError] = React.useState(null)
        const [reports, setReports] = React.useState({})
        const [inspectingId, setInspectingId] = React.useState(null)
        const [analyses, setAnalyses] = React.useState({})
        const [analyzingId, setAnalyzingId] = React.useState(null)
        const [appAction, setAppAction] = React.useState(null)
        const [selectedAppId, setSelectedAppId] = React.useState(null)
        const [terminalPane, setTerminalPane] = React.useState(false)
        const alive = React.useRef(true)
        const bodyRef = React.useRef(null)

        React.useEffect(() => {
          alive.current = true
          return () => {
            alive.current = false
            // Leaving the page stops anything still streaming for it.
            analysisControllerRef.current?.abort()
          }
        }, [])

        // Re-render on a locale switch; `t` itself reads the active locale.
        React.useEffect(() => {
          if (typeof ctx.locale?.subscribe !== 'function') return undefined
          return ctx.locale.subscribe(() => setTick((value) => value + 1))
        }, [])

        // A view change starts at the top; the list, detail, and editor share
        // one scroll container.
        React.useEffect(() => {
          const node = bodyRef.current
          if (node !== null) node.scrollTop = 0
        }, [selectedId, editor])

        const refresh = React.useCallback(async () => {
          try {
            const value = await request('state', {}, { attempts: 2 })
            if (!alive.current) return
            setServers(Array.isArray(value?.servers) ? value.servers : [])
            setTransport(value?.transport ?? null)
            setListError(null)
          } catch (error) {
            if (alive.current) setListError(describeFailure(t, error))
          } finally {
            if (alive.current) setLoaded(true)
          }
        }, [t])

        React.useEffect(() => { void refresh() }, [refresh])

        // Remember the open server across panel unmounts, and let the Host
        // restore the inspection and its analysis for it.
        React.useEffect(() => {
          viewMemory.selectedId = selectedId
        }, [selectedId])

        const reportsRef = React.useRef(reports)
        reportsRef.current = reports
        const serversRef = React.useRef(servers)
        serversRef.current = servers
        // A server only auto-inspects once per page visit, even after a failure.
        const autoInspectedRef = React.useRef(new Set())
        React.useEffect(() => {
          if (selectedId === null) return undefined
          let cancelled = false
          const decide = async () => {
            let report = reportsRef.current[selectedId] ?? null
            if (report === null) {
              try {
                const value = await request('inspect/last', { serverId: selectedId })
                if (cancelled || !alive.current) return
                if (value?.report !== null && typeof value?.report === 'object') {
                  report = value.report
                  setReports((current) => (current[selectedId] === undefined ? { ...current, [selectedId]: report } : current))
                }
                const analysis = value?.analysis
                if (analysis !== null && typeof analysis === 'object' && typeof analysis.text === 'string' && analysis.text.length > 0) {
                  setAnalyses((current) => (current[selectedId] === undefined
                    ? {
                      ...current,
                      [selectedId]: {
                        status: 'done',
                        text: analysis.text,
                        model: typeof analysis.model === 'string' ? analysis.model : null,
                      },
                    }
                    : current))
                }
              } catch {
                /* no cached inspection is a normal state, not an error */
              }
            }
            if (cancelled || !alive.current) return
            // Entering a server with no recent inspection starts one by itself.
            const fresh = report !== null && report !== undefined
              && typeof report.finishedAt === 'number'
              && report.classificationVersion === CLASSIFICATION_VERSION
              && Date.now() - report.finishedAt <= AUTO_INSPECT_MAX_AGE_MS
            if (fresh) return
            if (autoInspectedRef.current.has(selectedId)) return
            const server = serversRef.current.find((entry) => entry.id === selectedId)
            if (server !== undefined && server.status?.status === 'offline') return
            autoInspectedRef.current.add(selectedId)
            void runInspection(selectedId)
          }
          void decide()
          return () => {
            cancelled = true
          }
        }, [selectedId])

        const selected = selectedId === null ? null : servers.find((entry) => entry.id === selectedId) ?? null

        const probe = React.useCallback(async (serverId) => {
          setBusyId(serverId)
          setActionError(null)
          try {
            const value = await request('probe', { serverId })
            if (!alive.current) return
            setServers((current) => current.map((entry) => entry.id === serverId ? { ...entry, status: value.status } : entry))
          } catch (error) {
            if (!alive.current) return
            const failure = bannerError(t, 'error.probe.title', error)
            setActionError({ tone: 'error', title: failure.title, message: failure.message, detail: failure.detail })
            // Only a real SSH outcome speaks about the server; a Host-side problem
            // must not claim the remote machine is unreachable.
            if (isRemoteFailure(failure.code)) {
              setServers((current) => current.map((entry) => entry.id === serverId
                ? { ...entry, status: { status: 'offline', checkedAt: Date.now(), error: { message: failure.message } } }
                : entry))
            }
          } finally {
            if (alive.current) setBusyId(null)
          }
        }, [t])

        const openServer = React.useCallback((server) => {
          setSelectedId(server.id)
          setSelectedAppId(null)
          setTerminalPane(false)
          setEditor(null)
          setConfirmId(null)
          setActionError(null)
          if (server.status?.status !== 'online') void probe(server.id)
        }, [probe])

        // One streamed AI analysis at a time; a new request supersedes the old.
        const analysisControllerRef = React.useRef(null)
        const runAnalysis = React.useCallback(async (serverId) => {
          analysisControllerRef.current?.abort()
          const controller = new AbortController()
          analysisControllerRef.current = controller
          setAnalyzingId(serverId)
          setAnalyses((current) => ({ ...current, [serverId]: { status: 'streaming', text: '', model: null } }))
          let text = ''
          // Coalesce deltas: a model may emit many small chunks, and one render
          // per chunk makes the dashboard stutter while it grows.
          let flushTimer = null
          const flush = () => {
            flushTimer = null
            if (!alive.current) return
            const snapshot = text
            setAnalyses((current) => ({ ...current, [serverId]: { status: 'streaming', text: snapshot, model: null } }))
          }
          const schedule = () => {
            if (flushTimer !== null) return
            flushTimer = setTimeout(flush, 100)
          }
          const stopFlush = () => {
            if (flushTimer !== null) clearTimeout(flushTimer)
            flushTimer = null
          }
          try {
            const locale = readActiveLocale(ctx)
            const response = await openEventStream('inspect/analyze', { serverId, locale }, controller.signal)
            await readEventStream(response, (event) => {
              if (event.type === 'delta') {
                text += String(event.text ?? '')
                schedule()
                return
              }
              if (event.type === 'done') {
                stopFlush()
                const model = typeof event.model === 'string' ? event.model : null
                if (alive.current) setAnalyses((current) => ({ ...current, [serverId]: { status: 'done', text, model } }))
              }
            })
            stopFlush()
            if (alive.current) {
              setAnalyses((current) => {
                const entry = current[serverId]
                if (entry === undefined || entry.status !== 'streaming') return current
                return { ...current, [serverId]: { status: 'done', text: entry.text, model: entry.model } }
              })
            }
          } catch (error) {
            stopFlush()
            if (!alive.current || controller.signal.aborted) return
            const failure = bannerError(t, 'error.ai.title', error)
            setAnalyses((current) => ({
              ...current,
              [serverId]: { status: 'error', text, model: null, message: failure.message, detail: failure.detail },
            }))
          } finally {
            stopFlush()
            if (alive.current) setAnalyzingId(null)
            if (analysisControllerRef.current === controller) analysisControllerRef.current = null
          }
        }, [t])

        const runInspection = React.useCallback(async (serverId) => {
          setInspectingId(serverId)
          setActionError(null)
          setAnalyses((current) => {
            if (current[serverId] === undefined) return current
            const next = { ...current }
            delete next[serverId]
            return next
          })
          try {
            const value = await request('inspect', { serverId })
            if (!alive.current) return
            if (value?.report !== null && typeof value?.report === 'object') {
              setReports((current) => ({ ...current, [serverId]: value.report }))
            }
            if (value?.status !== undefined && value?.status !== null) {
              setServers((current) => current.map((entry) => entry.id === serverId ? { ...entry, status: value.status } : entry))
            }
          } catch (error) {
            if (!alive.current) return
            const failure = bannerError(t, 'error.inspect.title', error)
            setActionError({ tone: 'error', title: failure.title, message: failure.message, detail: failure.detail })
            if (isRemoteFailure(failure.code)) {
              setServers((current) => current.map((entry) => entry.id === serverId
                ? { ...entry, status: { status: 'offline', checkedAt: Date.now(), error: { message: failure.message } } }
                : entry))
            }
          } finally {
            if (alive.current) setInspectingId(null)
          }
        }, [runAnalysis, t])

        const classifyApp = React.useCallback(async (appId, kind) => {
          if (selected === null) return
          const serverId = selected.id
          try {
            const value = await request('app/classify', { serverId, appId, kind })
            if (!alive.current) return
            if (value?.report !== null && typeof value?.report === 'object') {
              setReports((current) => ({ ...current, [serverId]: value.report }))
            }
          } catch (error) {
            if (!alive.current) return
            const failure = bannerError(t, 'error.classify.title', error)
            setActionError({ tone: 'error', title: failure.title, message: failure.message, detail: failure.detail })
          }
        }, [selected, t])
        const runAppAction = React.useCallback(async (appId, action) => {
          if (selected === null) return
          const serverId = selected.id
          setAppAction({ serverId, appId, action, phase: 'running' })
          setActionError(null)
          try {
            const value = await request('app/action', { serverId, appId, action })
            if (!alive.current) return
            setAppAction({ serverId, appId, action, phase: 'done', result: value })
          } catch (error) {
            if (!alive.current) return
            setAppAction({ serverId, appId, action, phase: 'error' })
            const failure = bannerError(t, 'error.appAction.title', error)
            setActionError({ tone: 'error', title: failure.title, message: failure.message, detail: failure.detail })
          }
        }, [selected, t])
        // A terminal belongs to one server and one page visit; leaving either
        // closes the shell instead of leaving an orphaned remote process.
        const terminalRef = React.useRef(null)
        // One banner per session is enough; a burst of keystrokes must not spam.
        const inputErrorRef = React.useRef(null)
        const closeTerminal = React.useCallback(() => {
          const current = terminalRef.current
          terminalRef.current = null
          inputErrorRef.current = null
          setTerminal(null)
          setTerminalError(null)
          setTerminalPane(false)
          if (current !== null && typeof current.sessionId === 'string') {
            void request('terminal/close', { sessionId: current.sessionId }).catch(() => {})
          }
        }, [])

        React.useEffect(() => () => {
          const current = terminalRef.current
          terminalRef.current = null
          if (current !== null && typeof current.sessionId === 'string') {
            void request('terminal/close', { sessionId: current.sessionId }).catch(() => {})
          }
        }, [])

        // Switching to another server (or back to the list) ends its shell.
        const terminalServer = terminal === null ? null : terminal.serverId
        React.useEffect(() => {
          const current = terminalRef.current
          if (current !== null && current.serverId !== selectedId) closeTerminal()
        }, [closeTerminal, selectedId, terminalServer])

        const openTerminal = React.useCallback(async (cols, rows) => {
          if (selected === null) return
          setOpeningTerminal(true)
          setTerminalError(null)
          try {
            const value = await request('terminal/open', { serverId: selected.id, cols, rows })
            if (!alive.current) return
            const session = {
              sessionId: typeof value?.id === 'string' ? value.id : '',
              cols: typeof value?.cols === 'number' ? value.cols : cols,
              rows: typeof value?.rows === 'number' ? value.rows : rows,
              serverId: selected.id,
            }
            terminalRef.current = session
            inputErrorRef.current = null
            setTerminal(session)
          } catch (error) {
            if (!alive.current) return
            const failure = bannerError(t, 'error.terminal.title', error)
            setTerminalError({ message: failure.message, detail: failure.detail })
          } finally {
            if (alive.current) setOpeningTerminal(false)
          }
        }, [selected, t])

        const sendTerminalInput = React.useCallback((data) => {
          const current = terminalRef.current
          if (current === null || current.sessionId === '') return
          // Keystrokes are latency-sensitive, so they are not retried — but a
          // refusal is reported once, inside the terminal card where the typist
          // is looking, instead of only in the page banner above.
          request('terminal/input', { sessionId: current.sessionId, data }).then(
            () => {
              if (alive.current) setTerminalError(null)
            },
            (error) => {
              if (!alive.current || inputErrorRef.current === current.sessionId) return
              inputErrorRef.current = current.sessionId
              const failure = bannerError(t, 'error.input.title', error)
              setTerminalError({ message: failure.message, detail: failure.detail })
            },
          )
        }, [t])

        const saveDraft = React.useCallback(async (draft) => {
          setSaving(true)
          setActionError(null)
          try {
            const value = await request('save', {
              server: draft.server,
              password: draft.password,
              ...(typeof draft.sudoPassword === 'string' && draft.sudoPassword.length > 0 ? { sudoPassword: draft.sudoPassword } : {}),
            }, { attempts: 3 })
            if (!alive.current) return
            setServers(Array.isArray(value?.servers) ? value.servers : [])
            setEditor(null)
            if (typeof value?.serverId === 'string') setSelectedId(value.serverId)
            void refresh()
          } catch (error) {
            if (!alive.current) return
            const failure = bannerError(t, 'error.save.title', error)
            setActionError({ tone: 'error', title: failure.title, message: failure.message, detail: failure.detail })
          } finally {
            if (alive.current) setSaving(false)
          }
        }, [refresh, t])

        const disconnectServer = React.useCallback(async (serverId) => {
          setBusyId(serverId)
          setActionError(null)
          try {
            await request('disconnect', { serverId })
            if (!alive.current) return
            if (terminalRef.current !== null && terminalRef.current.serverId === serverId) closeTerminal()
            setServers((current) => current.map((entry) => (entry.id === serverId
              ? { ...entry, status: { status: 'unknown', checkedAt: Date.now() } }
              : entry)))
          } catch (error) {
            if (!alive.current) return
            const failure = bannerError(t, 'error.probe.title', error)
            setActionError({ tone: 'error', title: failure.title, message: failure.message, detail: failure.detail })
          } finally {
            if (alive.current) setBusyId(null)
          }
        }, [t])
        const removeServer = React.useCallback(async (serverId) => {
          setActionError(null)
          try {
            const value = await request('remove', { serverId }, { attempts: 3 })
            if (!alive.current) return
            setServers(Array.isArray(value?.servers) ? value.servers : [])
            setConfirmId(null)
            if (selectedId === serverId) setSelectedId(null)
            void refresh()
          } catch (error) {
            if (!alive.current) return
            // A retry can lose the first response after the removal already
            // committed; that answer means the goal is reached.
            if (error?.code === 'unknown-server') {
              setConfirmId(null)
              if (selectedId === serverId) setSelectedId(null)
              void refresh()
              return
            }
            const failure = bannerError(t, 'error.remove.title', error)
            setActionError({ tone: 'error', title: failure.title, message: failure.message, detail: failure.detail })
          }
        }, [refresh, selectedId, t])

        const openEditor = React.useCallback((server) => {
          setConfirmId(null)
          setActionError(null)
          setEditor({
            // A new entry gets its id here, so retrying a save after a lost
            // response updates the same row instead of adding a second one.
            id: server?.id ?? newServerId(),
            isNew: server?.id === undefined,
            name: server?.name ?? '',
            host: server?.host ?? '',
            port: String(server?.port ?? 22),
            user: server?.user ?? '',
            auth: server?.auth ?? 'key',
            keyPath: server?.keyPath ?? '',
            note: server?.note ?? '',
            password: '',
            hasPassword: server?.hasPassword === true,
            sudoPassword: '',
            hasSudoPassword: server?.hasSudoPassword === true,
          })
        }, [])

        const header = h('div', { className: 'dsm-header' },
          h('div', { className: 'dsm-header-text' },
            h('h1', { className: 'dsm-title' }, t('panel.title')),
            h('p', { className: 'dsm-subtitle' }, t('panel.subtitle')),
          ),
          h('div', { className: 'dsm-header-actions' },
            h(Button, { onClick: () => { void refresh() }, disabled: !loaded }, t('action.reload')),
            h(Button, { variant: 'primary', onClick: () => openEditor(null), disabled: saving || editor !== null }, t('action.add')),
          ),
        )

        return h('div', { className: 'dsm-shell', 'data-tick': tick },
          h('style', null, CSS),
          header,
          h('div', { className: 'dsm-body', ref: bodyRef },
            listError === null ? null : h(Alert, { title: t('error.load.title'), message: listError.message, detail: listError.detail }),
            actionError === null ? null : h(Alert, { tone: actionError.tone, title: actionError.title, message: actionError.message, detail: actionError.detail }),
            editor === null ? null : h(ServerForm, {
              t,
              transport,
              draft: editor,
              saving,
              onCancel: () => setEditor(null),
              onSubmit: saveDraft,
            }),
            editor !== null ? null : selected === null
              ? h(ServerList, {
                onConnect: (server) => { void probe(server.id) },
                onDisconnect: (server) => { void disconnectServer(server.id) }, t, servers, loaded, loadFailed: listError !== null, busyId, transport, onOpen: openServer, onEdit: openEditor, onAdd: () => openEditor(null) })
              : h(ServerDetail, {
                t,
                server: selected,
                busy: busyId === selected.id,
                confirmId,
                report: reports[selected.id] ?? null,
                inspecting: inspectingId === selected.id,
                onInspect: () => { void runInspection(selected.id) },
                analysis: analyses[selected.id] ?? null,
                analyzing: analyzingId === selected.id,
                onAnalyze: () => { void runAnalysis(selected.id) },
                onReportUpdated: (report) => { setReports((current) => ({ ...current, [report.serverId]: report })) },
                locale: readActiveLocale(ctx),
                appAction: appAction !== null && appAction.serverId === selected.id ? appAction : null,
                onRunAction: (appId, action) => { void runAppAction(appId, action) },
                onClassify: (appId, kind) => { void classifyApp(appId, kind) },
                selectedAppId,
                onSelectApp: (appId) => setSelectedAppId(appId),
                terminalPane,
                onToggleTerminal: () => setTerminalPane((value) => !value),
                terminal: {
                  session: terminal,
                  opening: openingTerminal,
                  error: terminalError,
                  onOpen: (cols, rows) => { void openTerminal(cols, rows) },
                  onClose: closeTerminal,
                  onInput: sendTerminalInput,
                },
                onProbe: () => { void probe(selected.id) },
                onBack: () => { setSelectedId(null); setSelectedAppId(null); setTerminalPane(false); setActionError(null) },
                onEdit: () => openEditor(selected),
                onAskRemove: () => setConfirmId(selected.id),
                onCancelRemove: () => setConfirmId(null),
                onRemove: () => { void removeServer(selected.id) },
              }),
          ),
        )
      }
    }

    // ---------------------------------------------------------------- terminal

    /** Parse a CSS color into rough luminance, for light/dark palette choice. */
    function colorLuminance(value) {
      const text = String(value ?? '').trim()
      const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text)
      if (hex !== null) {
        const raw = hex[1].length === 3 ? hex[1].split('').map((char) => char + char).join('') : hex[1]
        const r = parseInt(raw.slice(0, 2), 16)
        const g = parseInt(raw.slice(2, 4), 16)
        const b = parseInt(raw.slice(4, 6), 16)
        return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
      }
      const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(text)
      if (rgb !== null) {
        return (0.2126 * Number(rgb[1]) + 0.7152 * Number(rgb[2]) + 0.0722 * Number(rgb[3])) / 255
      }
      return 0
    }

    /**
     * One interactive remote shell.
     *
     * The terminal keeps its own screen model and paints it onto a canvas, so a
     * full-screen program's cursor moves and colors render without thousands of
     * DOM nodes. Keys and IME text arrive through a hidden textarea and are
     * encoded into the bytes the shell expects.
     */
    function TerminalView({ t, session, opening, error, onOpen, onClose, onInput }) {
      const hostRef = React.useRef(null)
      const canvasRef = React.useRef(null)
      const inputRef = React.useRef(null)
      const screenRef = React.useRef(null)
      const cursorRef = React.useRef(0)
      const scrollRef = React.useRef(0)
      const metricsRef = React.useRef(null)
      const colorsRef = React.useRef(null)
      const composingRef = React.useRef(false)
      const [status, setStatus] = React.useState('idle')
      const [notice, setNotice] = React.useState(null)
      const [repaint, setRepaint] = React.useState(0)
      const [focused, setFocused] = React.useState(false)

      // Keys only reach the shell while the capture element has focus, so a new
      // session takes the caret as soon as it is usable instead of waiting for
      // a click somewhere on the canvas.
      React.useEffect(() => {
        if (session === null) return undefined
        const focus = () => inputRef.current?.focus()
        const timer = setTimeout(focus, 0)
        return () => clearTimeout(timer)
      }, [session, status])

      // Attach to the session's output; a remount replays what it missed.
      React.useEffect(() => {
        if (session === null) {
          screenRef.current = null
          cursorRef.current = 0
          scrollRef.current = 0
          metricsRef.current = null
          setStatus('idle')
          setNotice(null)
          return undefined
        }
        const screen = new VtScreen(session.cols, session.rows)
        screenRef.current = screen
        cursorRef.current = 0
        scrollRef.current = 0
        metricsRef.current = null
        setStatus('connecting')
        setNotice(null)
        let alive = true
        let frame = 0
        const controller = new AbortController()
        const paint = () => {
          if (!alive || frame !== 0) return
          const schedule = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (callback) => setTimeout(callback, 16)
          frame = schedule(() => {
            frame = 0
            if (alive) setRepaint((value) => value + 1)
          })
        }
        const read = streamTerminal(session.sessionId, 0, {
          signal: controller.signal,
          onEvent: (event) => {
            if (event.type === 'data') {
              const text = String(event.text ?? '')
              screen.write(text)
              cursorRef.current += text.length
              setStatus((current) => (current === 'connecting' ? 'live' : current))
              paint()
              return
            }
            if (event.type === 'reset') {
              screen.reset()
              cursorRef.current = 0
              paint()
              return
            }
            if (event.type === 'exit') {
              setStatus('exited')
              setNotice(t('terminal.exited', { code: event.code }))
              paint()
            }
          },
        })
        read.then(() => {
          if (!alive) return
          setStatus((current) => (current === 'exited' ? current : 'closed'))
        }).catch((failure) => {
          if (!alive || controller.signal.aborted) return
          setStatus('error')
          setNotice(failure instanceof Error ? failure.message : String(failure))
        })
        return () => {
          alive = false
          controller.abort()
        }
      }, [session, t])

      // Paint the screen model on demand.
      React.useEffect(() => {
        const canvas = canvasRef.current
        const screen = screenRef.current
        const host = hostRef.current
        if (canvas === null || screen === null || host === null) return
        const metrics = metricsRef.current ?? (() => {
          const style = window.getComputedStyle(host)
          const family = style.getPropertyValue('--ds-font-family-code').trim() || 'ui-monospace, monospace'
          const fontSize = 13
          const font = `${fontSize}px ${family}`
          const scratch = document.createElement('canvas').getContext('2d')
          scratch.font = font
          const cellW = Math.max(5, scratch.measureText('MMMMMMMMMM').width / 10)
          return { font, cellW, cellH: Math.round(fontSize * 1.45) }
        })()
        metricsRef.current = metrics
        const colors = colorsRef.current ?? (() => {
          const style = window.getComputedStyle(host)
          const background = style.getPropertyValue('--dsw-alias-bg-layer-2').trim()
            || style.getPropertyValue('--dsw-alias-bg-base').trim()
            || '#0d1117'
          const foreground = style.getPropertyValue('--dsw-alias-label-primary').trim() || '#e6edf3'
          const dark = colorLuminance(background) < 0.5
          return {
            background,
            foreground,
            cursor: foreground,
            palette: buildPalette(dark ? ANSI_PALETTE_DARK : ANSI_PALETTE_LIGHT),
          }
        })()
        colorsRef.current = colors

        const dpr = window.devicePixelRatio || 1
        const width = Math.ceil(screen.cols * metrics.cellW)
        const height = Math.ceil(screen.rows * metrics.cellH)
        canvas.width = Math.ceil(width * dpr)
        canvas.height = Math.ceil(height * dpr)
        canvas.style.width = `${width}px`
        canvas.style.height = `${height}px`
        const ctx = canvas.getContext('2d')
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.textBaseline = 'middle'
        ctx.font = metrics.font
        ctx.fillStyle = colors.background
        ctx.fillRect(0, 0, width, height)

        const palette = colors.palette
        const colorOf = (value) => {
          if (value === null || value === undefined) return null
          return typeof value === 'number' ? (palette[value] ?? null) : value
        }
        const rows = screen.viewport(scrollRef.current)
        for (let row = 0; row < screen.rows; row += 1) {
          const line = rows[row] ?? []
          const y = row * metrics.cellH + metrics.cellH / 2
          for (let col = 0; col < screen.cols; col += 1) {
            const cell = line[col] ?? blankCell()
            const inverse = (cell.fl & ATTR_INVERSE) !== 0
            const x = col * metrics.cellW
            const rawBackground = inverse
              ? (cell.fg === null ? colors.foreground : colorOf(cell.fg))
              : colorOf(cell.bg)
            if (rawBackground !== null) {
              ctx.fillStyle = rawBackground
              ctx.fillRect(x, row * metrics.cellH, metrics.cellW + 0.5, metrics.cellH)
            }
            if (cell.ch !== ' ' && cell.ch !== '') {
              const rawForeground = inverse
                ? (cell.bg === null ? colors.background : colorOf(cell.bg))
                : (cell.fg === null ? null : colorOf(cell.fg))
              const bold = (cell.fl & ATTR_BOLD) !== 0
              const brightened = bold && typeof cell.fg === 'number' && cell.fg < 8 && !inverse ? colorOf(cell.fg + 8) : null
              ctx.fillStyle = brightened ?? rawForeground ?? colors.foreground
              ctx.globalAlpha = (cell.fl & ATTR_DIM) !== 0 ? 0.62 : 1
              ctx.fillText(cell.ch, x, y)
              ctx.globalAlpha = 1
              if ((cell.fl & ATTR_UNDERLINE) !== 0) {
                ctx.fillRect(x, row * metrics.cellH + metrics.cellH - 2, metrics.cellW, 1)
              }
              if ((cell.fl & ATTR_STRIKE) !== 0) {
                ctx.fillRect(x, row * metrics.cellH + metrics.cellH / 2, metrics.cellW, 1)
              }
            }
          }
        }

        if (scrollRef.current === 0 && screen.cursorVisible && screen.row < screen.rows) {
          const x = screen.col * metrics.cellW
          const y = screen.row * metrics.cellH
          ctx.fillStyle = colors.cursor
          if (focused) {
            ctx.globalAlpha = 0.7
            ctx.fillRect(x, y, metrics.cellW, metrics.cellH)
            ctx.globalAlpha = 1
            const under = (screen.grid[screen.row] ?? [])[screen.col]
            if (under !== undefined && under.ch !== ' ' && under.ch !== '') {
              ctx.fillStyle = colors.background
              ctx.fillText(under.ch, x, y + metrics.cellH / 2)
            }
          } else {
            // An unfocused terminal draws a hollow caret, so "not receiving
            // keys" is visible instead of silent.
            ctx.globalAlpha = 0.5
            ctx.strokeStyle = colors.cursor
            ctx.lineWidth = 1
            ctx.strokeRect(x + 0.5, y + 0.5, metrics.cellW - 1, metrics.cellH - 1)
            ctx.globalAlpha = 1
          }
        }
      }, [session, repaint, status, focused])

      // Wheel scrolls the replay history without scrolling the page.
      React.useEffect(() => {
        const host = hostRef.current
        if (host === null) return undefined
        const onWheel = (event) => {
          const screen = screenRef.current
          if (screen === null) return
          event.preventDefault()
          const step = event.deltaY > 0 ? -3 : 3
          scrollRef.current = Math.max(0, Math.min(screen.scrollback.length, scrollRef.current + step))
          setRepaint((value) => value + 1)
        }
        host.addEventListener('wheel', onWheel, { passive: false })
        return () => host.removeEventListener('wheel', onWheel)
      }, [])

      const send = (data) => {
        if (typeof data !== 'string' || data.length === 0) return
        // Typing always means "I am looking at the bottom".
        scrollRef.current = 0
        onInput(data)
      }

      const open = () => {
        const host = hostRef.current
        let cols = 100
        let rows = 28
        if (host !== null) {
          const style = window.getComputedStyle(host)
          const family = style.getPropertyValue('--ds-font-family-code').trim() || 'ui-monospace, monospace'
          const fontSize = 13
          const probe = document.createElement('canvas').getContext('2d')
          probe.font = `${fontSize}px ${family}`
          const cellW = Math.max(5, probe.measureText('MMMMMMMMMM').width / 10)
          const cellH = Math.max(10, Math.round(fontSize * 1.45))
          cols = Math.max(40, Math.min(300, Math.floor((host.clientWidth - 24) / cellW)))
          rows = Math.max(8, Math.min(80, Math.floor((host.clientHeight - 24) / cellH)))
        }
        onOpen(cols, rows)
      }

      // The keystroke that OPENS a composition reports `isComposing === false`
      // and keyCode 229 (Chrome also uses `key === 'Process'`). Sending it would
      // leak the first pinyin letter into the shell before the composition ends.
      const isImeKey = (event) => event.isComposing === true || event.keyCode === 229 || event.key === 'Process'

      const onKeyDown = (event) => {
        // A composition can be cancelled without `compositionend` (Escape, or the
        // IME window losing the composition); recover so capture keeps working.
        if (composingRef.current && !isImeKey(event)) composingRef.current = false
        if (isImeKey(event)) {
          composingRef.current = true
          return
        }
        const sequence = encodeKey(event, { applicationCursor: screenRef.current?.applicationCursor === true })
        if (sequence === null) return
        event.preventDefault()
        send(sequence)
      }

      const onTextInput = (event) => {
        // Clearing the capture element while the IME is composing destroys the
        // composition buffer, so the composed text never reaches
        // `compositionend` and Chinese input silently produces nothing.
        if (event.isComposing === true || composingRef.current) return
        const value = event.target.value
        event.target.value = ''
        if (value.length === 0) return
        send(value)
      }

      const onPaste = (event) => {
        const text = event.clipboardData?.getData('text/plain') ?? ''
        if (text.length === 0) return
        event.preventDefault()
        if (screenRef.current?.bracketedPaste === true) send(`\x1b[200~${text}\x1b[201~`)
        else send(text)
      }

      const statusKey = `terminal.status.${status}`
      return h('div', { className: 'dsm-terminal', ref: hostRef },
        session === null
          ? h('div', { className: 'dsm-terminal-empty' },
            h('div', { className: 'dsm-empty-hint' }, t('terminal.intro')),
            h('div', { className: 'dsm-terminal-open' },
              h(Button, { variant: 'primary', onClick: open, disabled: opening === true }, opening === true ? t('terminal.opening') : t('terminal.open')),
            ),
            error === null ? null : h(Alert, { message: error.message, detail: error.detail }),
          )
          : h(React.Fragment, null,
            h('div', { className: 'dsm-terminal-bar' },
              h('span', { className: `dsm-dot dsm-dot-${status === 'live' ? 'online' : status === 'connecting' ? 'checking' : status === 'exited' || status === 'closed' ? 'unknown' : 'offline'}` }),
              h('span', { className: 'dsm-terminal-status' }, t(statusKey)),
              notice === null ? null : h('span', { className: 'dsm-terminal-notice' }, notice),
              status !== 'live' ? null : h('button', {
                type: 'button',
                className: focused ? 'dsm-terminal-focus dsm-terminal-focus-on' : 'dsm-terminal-focus',
                onClick: () => inputRef.current?.focus(),
              }, focused ? t('terminal.focused') : t('terminal.clickToType')),
              h('div', { className: 'dsm-terminal-actions' },
                status === 'exited' || status === 'closed' || status === 'error'
                  ? h(Button, { onClick: () => onOpen(session.cols, session.rows) }, t('terminal.reopen'))
                  : null,
                h(Button, { onClick: onClose }, t('terminal.close')),
              ),
            ),
            error === null ? null : h('div', { className: 'dsm-terminal-error' }, h(Alert, { message: error.message, detail: error.detail })),
            h('div', {
              className: 'dsm-terminal-screen',
              onMouseDown: (event) => {
                // A drag inside the terminal must not select page text; the
                // capture element takes the caret instead.
                event.preventDefault()
                inputRef.current?.focus()
              },
            },
              h('canvas', {
                className: 'dsm-terminal-canvas',
                ref: canvasRef,
              }),
              h('textarea', {
                className: 'dsm-terminal-input',
                ref: inputRef,
                autoFocus: true,
                spellCheck: false,
                autoComplete: 'off',
                autoCapitalize: 'off',
                autoCorrect: 'off',
                'aria-label': t('terminal.inputLabel'),
                onKeyDown,
                onInput: onTextInput,
                onPaste,
                onFocus: () => {
                  composingRef.current = false
                  setFocused(true)
                },
                onBlur: () => {
                  composingRef.current = false
                  setFocused(false)
                },
                onCompositionStart: () => {
                  composingRef.current = true
                },
                onCompositionEnd: (event) => {
                  composingRef.current = false
                  const value = event.target.value
                  event.target.value = ''
                  if (value.length > 0) send(value)
                  else if (typeof event.data === 'string' && event.data.length > 0) send(event.data)
                },
              }),
            ),
            h('div', { className: 'dsm-terminal-hint' }, t('terminal.hint')),
          ),
      )
    }

    // -------------------------------------------------------------------- list

    function TransportHint({ t, transport }) {
      // A missing ssh client blocks every server, so it belongs on the list.
      // Missing password support only matters once a password server is edited,
      // so that hint lives in the form instead of greeting every visit.
      if (transport === null || transport === undefined) return null
      if (transport.ssh !== true) return h(Alert, { tone: 'warn', message: t('transport.noSsh') })
      return null
    }

    function ServerList({ t, servers, loaded, loadFailed, busyId, transport, onOpen, onEdit, onAdd, onConnect, onDisconnect }) {
      return h(React.Fragment, null,
        h(TransportHint, { t, transport }),
        servers.length === 0
          ? loadFailed
            // The load failure banner already explains the empty list; do not
            // also claim that no server was ever saved.
            ? null
            : h('div', { className: 'dsm-card' },
              h('div', { className: 'dsm-empty' },
                h('div', { className: 'dsm-empty-title' }, loaded ? t('list.empty') : ' '),
                h('div', { className: 'dsm-empty-hint' }, t('list.emptyHint')),
                h('div', { className: 'dsm-empty-action' },
                  h(Button, { variant: 'primary', onClick: onAdd }, t('action.add')),
                ),
              ),
            )
          : h('div', { className: 'dsm-card' },
            servers.map((server) => h(ServerRow, {
              key: server.id,
              t,
              server,
              busy: busyId === server.id,
              onOpen: () => onOpen(server),
              onEdit: () => onEdit(server),
              onConnect: () => onConnect(server),
              onDisconnect: () => onDisconnect(server),
            })),
          ),
      )
    }

    function ServerRow({ t, server, busy, onOpen, onEdit, onConnect, onDisconnect }) {
      const status = busy ? 'checking' : server.status?.status ?? 'unknown'
      const label = status === 'checking' ? t('state.checking') : status === 'online' ? t('state.online') : status === 'offline' ? t('state.offline') : t('state.unknown')
      const checked = typeof server.status?.checkedAt === 'number' ? formatClock(server.status.checkedAt) : ''
      return h('div', {
        className: 'dsm-row dsm-row-open',
        role: 'button',
        tabIndex: 0,
        onClick: () => onOpen(server),
        onKeyDown: (event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          onOpen(server)
        },
      },
        h(StatusDot, { status, busy }),
        h('div', { className: 'dsm-row-main' },
          h('div', { className: 'dsm-row-title' },
            h('span', { className: 'dsm-name' }, server.name),
            h('span', { className: 'dsm-chip' }, authLabel(t, server.auth)),
            server.auth === 'password'
              ? h('span', { className: 'dsm-chip' }, server.hasPassword ? t('password.stored') : t('password.missing'))
              : null,
            server.hasSudoPassword === true
              ? h('span', { className: 'dsm-chip' }, t('sudoPassword.stored'))
              : null,
          ),
          h('div', { className: 'dsm-meta' },
            `${server.user}@${server.host}:${server.port} · ${label}${checked === '' ? '' : ` ${checked}`}`,
          ),
        ),
        h('div', { className: 'dsm-actions' },
          h(Button, {
            variant: status === 'online' ? undefined : 'primary',
            onClick: (event) => {
              // The row itself opens the server; disconnecting must not do that too.
              event.stopPropagation()
              if (status === 'online') onDisconnect()
              else onOpen(server)
            },
            disabled: busy === true,
            title: status === 'online' ? t('list.disconnectHint') : t('list.connectHint'),
          }, busy === true
            ? t('state.checking')
            : status === 'online' ? t('list.disconnect') : t('action.open')),
          h(Button, { onClick: (event) => { event.stopPropagation(); onEdit() } }, t('action.edit')),
        ),
      )
    }

    function authLabel(t, auth) {
      if (auth === 'password') return t('auth.passwordShort')
      if (auth === 'agent') return t('auth.agentShort')
      return t('auth.keyShort')
    }

    // ---------------------------------------------------------------- markdown
    // The model answers in Markdown, so the panel reads it into React elements.
    // Nothing is parsed as HTML: raw tags stay text, and only http(s)/mailto
    // links become anchors, so model output cannot inject markup.

    const SAFE_URL = /^(https?:|mailto:)/i

    /** Inline Markdown: bold, italic, inline code, and safe links. */
    function inlineNodes(text, prefix) {
      const nodes = []
      const pattern = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\n]+\*|`[^`]+`|\[[^\]]+\]\(([^)\s]+)\))/g
      let last = 0
      let index = 0
      let match
      while ((match = pattern.exec(text)) !== null) {
        if (match.index > last) nodes.push(text.slice(last, match.index))
        const token = match[0]
        const key = `${prefix}-i${index++}`
        if (token.startsWith('**') || token.startsWith('__')) {
          nodes.push(h('strong', { key }, token.slice(2, -2)))
        } else if (token.startsWith('`')) {
          nodes.push(h('code', { key, className: 'dsm-md-code' }, token.slice(1, -1)))
        } else if (token.startsWith('[')) {
          const label = token.slice(1, token.indexOf(']'))
          const url = typeof match[2] === 'string' ? match[2] : ''
          nodes.push(SAFE_URL.test(url)
            ? h('a', { key, href: url, target: '_blank', rel: 'noreferrer noopener', className: 'dsm-md-link' }, label)
            : label)
        } else {
          nodes.push(h('em', { key }, token.slice(1, -1)))
        }
        last = pattern.lastIndex
      }
      if (last < text.length) nodes.push(text.slice(last))
      return nodes
    }

    /** Split one table row into trimmed cells. */
    function tableCells(line) {
      let text = line.trim()
      if (text.startsWith('|')) text = text.slice(1)
      if (text.endsWith('|')) text = text.slice(0, -1)
      return text.split('|').map((cell) => cell.trim())
    }

    /** A row of dashes, optionally with alignment colons, marks a table header. */
    function isTableSeparator(line) {
      if (line.indexOf('-') < 0) return false
      const cells = tableCells(line)
      return cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell))
    }

    /** One list line, with its indentation and ordered/unordered kind. */
    function listItemOf(line) {
      const unordered = /^(\s*)[-*+]\s+(.*)$/.exec(line)
      if (unordered !== null) return { type: 'ul', indent: unordered[1].length, number: 0, text: unordered[2] }
      const ordered = /^(\s*)(\d+)[.)]\s+(.*)$/.exec(line)
      if (ordered !== null) {
        return { type: 'ol', indent: ordered[1].length, number: Number(ordered[2]), text: ordered[3] }
      }
      return null
    }

    /** Render one list, honouring a single level of nested indentation. */
    function buildList(items, next) {
      const roots = []
      let current = null
      for (const item of items) {
        if (current !== null && item.indent >= current.indent + 2) {
          current.children.push(item)
        } else {
          current = { ...item, children: [] }
          roots.push(current)
        }
      }
      const renderItem = (item) => h('li', { key: next() },
        inlineNodes(item.text, next()),
        item.children.length === 0
          ? null
          : h('ul', { className: 'dsm-md-list' }, item.children.map((child) => renderItem(child))))
      const first = items[0]
      return h(first.type === 'ol' ? 'ol' : 'ul', {
        key: next(),
        className: 'dsm-md-list',
        start: first.type === 'ol' && first.number > 1 ? first.number : undefined,
      }, roots.map((item) => renderItem(item)))
    }

    /** Parse a Markdown document into React elements. */
    function parseMarkdown(source) {
      const lines = String(source ?? '').replace(/\r\n?/g, '\n').split('\n')
      const out = []
      let counter = 0
      const next = () => `md${counter++}`
      let i = 0
      while (i < lines.length) {
        const line = lines[i]
        if (line.trim() === '') { i += 1; continue }
        const fence = /^\s*```/.exec(line)
        if (fence !== null) {
          const body = []
          i += 1
          while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) { body.push(lines[i]); i += 1 }
          i += 1
          out.push(h('pre', { key: next(), className: 'dsm-md-pre' }, h('code', null, body.join('\n'))))
          continue
        }
        const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
        if (heading !== null) {
          out.push(h(`h${heading[1].length}`, { key: next(), className: 'dsm-md-heading' }, inlineNodes(heading[2], next())))
          i += 1
          continue
        }
        if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
          out.push(h('hr', { key: next(), className: 'dsm-md-hr' }))
          i += 1
          continue
        }
        if (/^\s*>/.test(line)) {
          const body = []
          while (i < lines.length && /^\s*>/.test(lines[i])) {
            body.push(lines[i].replace(/^\s*>\s?/, ''))
            i += 1
          }
          out.push(h('blockquote', { key: next(), className: 'dsm-md-quote' }, parseMarkdown(body.join('\n'))))
          continue
        }
        if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
          const header = tableCells(line)
          i += 2
          const rows = []
          while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
            rows.push(tableCells(lines[i]))
            i += 1
          }
          out.push(h('table', { key: next(), className: 'dsm-md-table' },
            h('thead', null, h('tr', null, header.map((cell, index) => h('th', { key: `th${index}` }, inlineNodes(cell, next()))))),
            h('tbody', null, rows.map((cells, rowIndex) => h('tr', { key: `tr${rowIndex}` },
              cells.map((cell, cellIndex) => h('td', { key: `td${cellIndex}` }, inlineNodes(cell, next()))))))))
          continue
        }
        const firstItem = listItemOf(line)
        if (firstItem !== null) {
          const items = []
          while (i < lines.length) {
            const item = listItemOf(lines[i])
            if (item === null) break
            items.push(item)
            i += 1
          }
          out.push(buildList(items, next))
          continue
        }
        const paragraph = []
        while (i < lines.length) {
          const current = lines[i]
          if (current.trim() === '') break
          if (/^\s*```/.test(current) || /^(#{1,6})\s+/.test(current) || /^\s*>/.test(current)) break
          if (listItemOf(current) !== null) break
          if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(current)) break
          if (current.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) break
          paragraph.push(current)
          i += 1
        }
        if (paragraph.length === 0) continue
        const nodes = []
        paragraph.forEach((row, index) => {
          if (index > 0) nodes.push(h('br', { key: `${next()}-br` }))
          for (const piece of inlineNodes(row, next())) nodes.push(piece)
        })
        out.push(h('p', { key: next(), className: 'dsm-md-p' }, nodes))
      }
      return out
    }

    /** Render one Markdown answer; a live answer keeps the cursor visible. */
    function Markdown({ text }) {
      return h('div', { className: 'dsm-md' }, parseMarkdown(text))
    }

    // -------------------------------------------------------------- inspection

    function statusChipClass(status) {
      if (status === 'critical') return 'dsm-chip-offline'
      if (status === 'warn') return 'dsm-chip-checking'
      return 'dsm-chip-online'
    }

    function severityChipClass(severity) {
      if (severity === 'critical') return 'dsm-chip-offline'
      if (severity === 'warn') return 'dsm-chip-checking'
      if (severity === 'info') return 'dsm-chip'
      return 'dsm-chip-online'
    }

    function formatDuration(t, milliseconds) {
      if (typeof milliseconds !== 'number' || !Number.isFinite(milliseconds) || milliseconds < 0) return '—'
      if (milliseconds < 1000) return t('inspect.durationMs', { ms: Math.round(milliseconds) })
      return t('inspect.durationSeconds', { seconds: (milliseconds / 1000).toFixed(1) })
    }

    /**
     * The application inspection dashboard: the AI assessment, the applications
     * the run discovered with their resources and maintenance commands, the
     * firewall and port surface, then the rule-based findings.
     *
     * Every expandable area keeps its state in one object, so the whole
     * dashboard owns exactly one hook and stays cheap to re-render.
     */
    function InspectionDashboard({ t, report, inspecting, onInspect, analysis, analyzing, onAnalyze, appAction, onRunAction, locale, onClassify, selectedAppId, onSelectApp, onReportUpdated, terminalPane }) {
      const [view, setView] = React.useState({ showAll: false, showRules: false, showApps: false, confirmAction: null })
      const patch = (next) => setView((current) => ({ ...current, ...next }))
      // Stop and upgrade are confirmed on a second click; everything else runs.
      const requestAction = (app, action) => {
        const key = `${app.id}:${action}`
        if (action === 'stop' || action === 'upgrade') {
          if (view.confirmAction !== key) {
            patch({ confirmAction: key })
            return
          }
          patch({ confirmAction: null })
        }
        onRunAction(app.id, action)
      }
      // ------------------------------------------------------------- app chat
      // One conversation per application, keyed by the application id. The Host
      // stores each history under its own key, so contexts never mix.
      const [chat, setChat] = React.useState({})
      const chatAbortRef = React.useRef(null)
      React.useEffect(() => () => {
        chatAbortRef.current?.abort()
      }, [])
      const patchChat = (appId, next) => {
        setChat((current) => ({ ...current, [appId]: { ...(current[appId] ?? {}), ...next } }))
      }
      const loadChat = React.useCallback(async (app) => {
        const existing = chat[app.id]
        if (existing !== undefined && existing.loaded === true) return
        patchChat(app.id, { status: 'loading', error: null })
        try {
          const value = await request('app/chat/history', { serverId: report.serverId, appId: app.id })
          const messages = Array.isArray(value?.messages)
            ? value.messages
              .filter((message) => message !== null && typeof message === 'object' && typeof message.text === 'string')
              .map((message) => ({ role: message.role === 'user' ? 'user' : 'assistant', text: message.text }))
            : []
          patchChat(app.id, { messages, loaded: true, status: 'idle', error: null })
        } catch (error) {
          const failure = bannerError(t, 'error.chat.title', error)
          patchChat(app.id, { loaded: true, status: 'idle', error: failure })
        }
      }, [chat, report.serverId, t])
      const sendChat = React.useCallback((app) => {
        const entry = chat[app.id] ?? {}
        const text = String(entry.draft ?? '').trim()
        if (text.length === 0) return
        if (entry.status === 'streaming' || entry.status === 'loading') return
        const controller = new AbortController()
        chatAbortRef.current?.abort()
        chatAbortRef.current = controller
        const previous = Array.isArray(entry.messages) ? entry.messages : []
        patchChat(app.id, {
          messages: [...previous, { role: 'user', text }],
          draft: '',
          status: 'streaming',
          streamText: '',
          error: null,
          loaded: true,
        })
        let answer = ''
        let flushTimer = null
        const flush = () => {
          flushTimer = null
          const snapshot = answer
          patchChat(app.id, { streamText: snapshot })
        }
        void (async () => {
          try {
            const response = await openEventStream('app/chat', {
              serverId: report.serverId,
              appId: app.id,
              message: text,
              locale: String(locale ?? 'en'),
            }, controller.signal)
            await readEventStream(response, (event) => {
              if (event.type !== 'delta') return
              answer += String(event.text ?? '')
              if (flushTimer === null) flushTimer = setTimeout(flush, 100)
            })
            patchChat(app.id, {
              messages: [...previous, { role: 'user', text }, { role: 'assistant', text: answer }],
              draft: '',
              status: 'idle',
              streamText: '',
              error: null,
            })
          } catch (error) {
            if (controller.signal.aborted) return
            // The Host stored nothing when a turn fails, so hand the text back
            // to the composer and keep the previous history intact.
            const failure = bannerError(t, 'error.chat.title', error)
            patchChat(app.id, {
              messages: previous,
              draft: text,
              status: 'idle',
              streamText: '',
              error: failure,
            })
          } finally {
            if (flushTimer !== null) clearTimeout(flushTimer)
            if (chatAbortRef.current === controller) chatAbortRef.current = null
          }
        })()
      }, [chat, locale, report.serverId, t])
      const clearChat = React.useCallback(async (app) => {
        chatAbortRef.current?.abort()
        try {
          await request('app/chat/clear', { serverId: report.serverId, appId: app.id })
        } catch {
          /* forgetting an already-empty conversation is not an error */
        }
        patchChat(app.id, { messages: [], draft: '', status: 'idle', streamText: '', error: null, loaded: true })
      }, [report.serverId])
      const problems = report.checks.filter((check) => check.severity === 'warn' || check.severity === 'critical')
      const shown = view.showAll === true ? report.checks : problems
      const apps = Array.isArray(report.apps) ? report.apps : []
      const summary = report.appsSummary ?? {
        total: apps.length,
        user: apps.filter((app) => app.kind !== 'system').length,
        system: apps.filter((app) => app.kind === 'system').length,
      }
      const userApps = apps.filter((app) => app.kind !== 'system' && app.kind !== 'component')
      const componentApps = apps.filter((app) => app.kind === 'component')
      const systemApps = apps.filter((app) => app.kind === 'system')
      const selectedApp = selectedAppId === null || selectedAppId === undefined
        ? null
        : apps.find((entry) => entry.id === selectedAppId) ?? null
      const groups = [
        { kind: 'user', apps: view.showUser === true ? userApps : userApps.slice(0, 6), total: userApps.length, expanded: view.showUser === true },
        { kind: 'component', apps: view.showComponent === true ? componentApps : componentApps.slice(0, 6), total: componentApps.length, expanded: view.showComponent === true },
        { kind: 'system', apps: view.showSystem === true ? systemApps : systemApps.slice(0, 6), total: systemApps.length, expanded: view.showSystem === true },
      ]
      const workbenchClass = terminalPane === null || terminalPane === undefined
        ? selectedApp === null ? 'dsm-workbench dsm-workbench-list-only' : 'dsm-workbench'
        : selectedApp === null ? 'dsm-workbench dsm-workbench-terminal-only' : 'dsm-workbench dsm-workbench-with-terminal'
      return h('div', { className: workbenchClass },
        h('div', { className: 'dsm-workbench-list' },
          h('div', { className: 'dsm-card dsm-inspection' },
            h('div', { className: 'dsm-inspection-head' },
          h('div', { className: 'dsm-card-title' }, t('inspect.title')),
          h('div', { className: 'dsm-card-hint' }, t('inspect.done', {
            time: formatClock(report.finishedAt),
            duration: formatDuration(t, report.durationMs),
          })),
          h('div', { className: 'dsm-actions' },
            h(Button, { onClick: onInspect, disabled: inspecting === true }, inspecting === true ? t('inspect.running') : t('inspect.rerun')),
          ),
        ),
        h('div', { className: 'dsm-inspection-body' },
          h('div', { className: 'dsm-inspection-summary' },
            h('span', { className: `dsm-chip ${statusChipClass(report.status)}` }, t(`inspect.status.${report.status}`)),
            h('span', { className: 'dsm-meta' }, t('inspect.counts', report.counts)),
          ),

          h(OpsChat, { t, serverId: report.serverId, app: null, locale, onReportUpdated }),
          h(ServerAuditLog, { t, serverId: report.serverId, finishedAt: report.finishedAt }),

          apps.length === 0 ? null : h(AppInventory, {
            t,
            groups,
            summary,
            selectedAppId,
            onSelect: (app) => {
              // Clicking the open application again closes the middle column.
              if (app.id === selectedAppId) {
                onSelectApp(null)
                return
              }
              onSelectApp(app.id)
            },
            onToggleGroup: (kind) => patch(kind === 'user'
              ? { showUser: view.showUser !== true }
              : kind === 'component'
                ? { showComponent: view.showComponent !== true }
                : { showSystem: view.showSystem !== true }),
          }),


          h(FirewallPanel, {
            t,
            firewall: report.firewall ?? {},
            ports: Array.isArray(report.ports) ? report.ports : [],
            showRules: view.showRules,
            onToggleRules: () => patch({ showRules: view.showRules !== true }),
          }),

          h('div', { className: 'dsm-inspection-categories' },
            report.categories.map((category) => h('div', { key: category.id, className: 'dsm-inspection-category' },
              h(StatusDot, { status: category.status === 'critical' ? 'offline' : category.status === 'warn' ? 'checking' : 'online' }),
              h('span', { className: 'dsm-inspection-category-name' }, t(`inspect.category.${category.id}`)),
              h('span', { className: 'dsm-inspection-category-meta' }, category.problems > 0
                ? t('inspect.categoryProblems', { count: category.problems })
                : t('inspect.categoryOk', { count: category.passed })),
            )),
          ),
          problems.length === 0 ? h('div', { className: 'dsm-inspection-clear' }, t('inspect.allClear')) : null,
          shown.length === 0
            ? null
            : h('div', { className: 'dsm-inspection-findings' },
              shown.map((check, index) => h('div', { key: `${check.code}-${index}`, className: 'dsm-inspection-finding' },
                h('span', { className: `dsm-chip ${severityChipClass(check.severity)}` }, t(`inspect.severity.${check.severity}`)),
                h('div', { className: 'dsm-inspection-finding-main' },
                  h('div', { className: 'dsm-inspection-finding-title' }, t(`inspect.check.${check.code}`, check.params)),
                  check.detail === undefined ? null : h('pre', { className: 'dsm-inspection-finding-detail' }, check.detail),
                ),
              )),
            ),
          h('div', { className: 'dsm-inspection-footer' },
            h(Button, { onClick: () => patch({ showAll: view.showAll !== true }) },
              view.showAll === true
                ? t('inspect.showProblems', { count: problems.length })
                : t('inspect.showAll', { count: report.checks.length })),
          ),
        ),
        ),
      ),
      selectedApp === null ? null : h('div', { className: 'dsm-workbench-app' },
        h('div', { className: 'dsm-card dsm-app-panel' },
          h(AppPanel, {
            t,
            app: selectedApp,
            serverId: report.serverId,
            finishedAt: report.finishedAt,
            locale,
            onReportUpdated,
            confirmAction: view.confirmAction,
            appAction,
            onClassify,
            onAction: requestAction,
          }),
        ),
      ),
      terminalPane === null || terminalPane === undefined ? null : h('div', { className: 'dsm-workbench-side' }, terminalPane),
      )
    }

    /** The streamed model assessment: text, model id, and a re-run control. */
    function AiAnalysis({ t, analysis, analyzing, onAnalyze }) {
      const status = analysis === null || analysis === undefined ? 'idle' : analysis.status
      const streaming = status === 'streaming'
      return h('div', { className: 'dsm-inspection-ai' },
        h('div', { className: 'dsm-inspection-ai-head' },
          h('span', { className: 'dsm-inspection-ai-title' }, t('inspect.aiTitle')),
          analysis?.model ? h('span', { className: 'dsm-chip' }, analysis.model) : null,
          streaming === true ? h('span', { className: 'dsm-chip dsm-chip-checking' }, t('inspect.aiRunning')) : null,
          h('div', { className: 'dsm-actions' },
            h(Button, { onClick: onAnalyze, disabled: analyzing === true }, analyzing === true
              ? t('inspect.aiRunning')
              : analysis === null || analysis === undefined ? t('inspect.aiStart') : t('inspect.aiRerun')),
          ),
        ),
        status === 'idle'
          ? h('div', { className: 'dsm-meta' }, t('inspect.aiIdle'))
          : status === 'error'
            ? h(Alert, { message: analysis.message, detail: analysis.detail })
            : h('div', { className: 'dsm-inspection-ai-body' },
              h(Markdown, { text: analysis.text }),
              streaming === true ? h('span', { key: 'cursor', className: 'dsm-md-cursor' }, '▌') : null,
            ),
      )
    }

    /**
     * Application inventory. A row opens into its about block, its action
     * buttons, the last action result, and the maintenance surface.
     */
    /**
     * Application inventory split into user applications and the operating
     * system's own services. A row opens into its about block, its action
     * buttons, the last action result, its maintenance surface, and its chat.
     */
    /** The application list: one row per application, a click selects it. */
    function AppInventory({ t, groups, summary, selectedAppId, onSelect, onToggleGroup }) {
      return h('div', { className: 'dsm-inspection-apps' },
        h('div', { className: 'dsm-inspection-subhead' },
          h('span', { className: 'dsm-inspection-subtitle' }, t('inspect.appsTitle')),
          h('span', { className: 'dsm-meta' }, t('inspect.appsSummary', { user: summary.user ?? 0, component: summary.component ?? 0, system: summary.system ?? 0 })),
        ),
        groups.map((group) => group.apps.length === 0 ? null : h('div', { key: group.kind, className: 'dsm-app-group' },
          h('div', { className: 'dsm-app-group-head' },
            h('span', { className: 'dsm-app-group-title' }, t(`inspect.appGroup.${group.kind}`)),
            h('span', { className: 'dsm-meta' }, t('inspect.appsCount', { count: group.total })),
          ),
          group.apps.map((app) => h('div', {
            key: app.id,
            className: selectedAppId === app.id ? 'dsm-app-row dsm-app-row-active' : 'dsm-app-row',
            role: 'button',
            tabIndex: 0,
            'aria-pressed': selectedAppId === app.id,
            onClick: () => onSelect(app),
            onKeyDown: (event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              onSelect(app)
            },
          },
          h('span', { className: `dsm-dot dsm-dot-${app.state === 'running' ? 'online' : app.state === 'failed' ? 'offline' : 'unknown'}`, 'aria-hidden': true }),
          h('span', { className: 'dsm-app-name' }, app.name),
          h('span', { className: 'dsm-chip' }, t(`inspect.appSource.${app.source}`)),
          typeof app.memoryPercent === 'number'
            ? h('span', { className: 'dsm-app-metric' }, t('inspect.appMemory', { percent: app.memoryPercent, used: formatBytes(app.memoryBytes ?? 0) }))
            : null,
          typeof app.cpuPercent === 'number'
            ? h('span', { className: 'dsm-app-metric' }, t('inspect.appCpu', { percent: app.cpuPercent }))
            : null,
          h('span', { className: 'dsm-app-status' }, app.status),
          )),
          group.total > 6
            ? h('div', { className: 'dsm-app-group-foot' },
              h('button', {
                type: 'button',
                className: 'dsm-app-group-toggle',
                'aria-expanded': group.expanded === true,
                'aria-label': group.expanded === true ? t('inspect.groupCollapse') : t('inspect.groupExpand', { count: group.total }),
                title: group.expanded === true ? t('inspect.groupCollapse') : t('inspect.groupExpand', { count: group.total }),
                onClick: () => onToggleGroup(group.kind),
              }, h('span', { className: group.expanded === true ? 'dsm-chevron dsm-chevron-up' : 'dsm-chevron', 'aria-hidden': true })),
            )
            : null,
        )),
      )
    }
    /** One selected application, exclusive to the right half of the pane. */
    function AppPanel({ t, app, serverId, finishedAt, locale, onReportUpdated, confirmAction, appAction, onClassify, onAction }) {
      const maintenance = app.maintenance ?? {}
      const rows = []
      if (maintenance.unitPath) rows.push([t('inspect.appUnitPath'), maintenance.unitPath])
      if (maintenance.exec) rows.push([t('inspect.appExec'), maintenance.exec])
      if (maintenance.reload) rows.push([t('inspect.appReload'), maintenance.reload])
      if (maintenance.stop) rows.push([t('inspect.appStop'), maintenance.stop])
      if (maintenance.composeFile) rows.push([t('inspect.appCompose'), maintenance.composeFile])
      if (maintenance.command) rows.push([t('inspect.appCommand'), maintenance.command])
      for (const line of maintenance.cron ?? []) rows.push([t('inspect.appCron'), line])
      const actions = Array.isArray(app.availableActions) ? app.availableActions : []
      const busy = appAction !== null && appAction !== undefined && appAction.appId === app.id && appAction.phase === 'running'
      const result = appAction !== null && appAction !== undefined && appAction.appId === app.id && appAction.phase === 'done' ? appAction.result : null
      const sudoBlocked = result !== null && typeof result.stderr === 'string'
        && /password is required|no tty present|a terminal is required|is not in the sudoers|must have a tty/i.test(result.stderr)
      return h('div', { className: 'dsm-app-panel-body' },
        h('div', { className: 'dsm-app-panel-head' },
          h('span', { className: 'dsm-app-panel-title' }, app.name),
          h('span', { className: 'dsm-chip' }, t(`inspect.appSource.${app.source}`)),
          h('span', { className: 'dsm-app-panel-status' }, app.status),
        ),
        h('div', { className: 'dsm-app-intro' },
          h('span', { className: 'dsm-app-detail-label' }, t('inspect.appIntro')),
          h('div', { className: 'dsm-app-intro-main' },
            h('span', { className: 'dsm-app-intro-text' }, app.description || t('inspect.appNoDescription')),
            app.version === null || app.version === undefined ? null : h('span', { className: 'dsm-chip' }, `v${app.version}`),
            app.kind === 'system' || app.kind === 'user'
              ? h('span', { className: 'dsm-chip', title: t(`inspect.appKindReason.${app.kindReason}`) }, t(`inspect.appKind.${app.kind}`))
              : null,
            app.kind === 'system' || app.kind === 'user' || app.kind === 'component'
              ? h('button', {
                type: 'button',
                className: 'dsm-app-classify',
                onClick: () => onClassify(app.id, app.kind === 'system' ? 'user' : 'system'),
              }, app.kind === 'system' ? t('inspect.classifyAsUser') : t('inspect.classifyAsSystem'))
              : null,
            app.packageName ? h('span', { className: 'dsm-meta' }, t('inspect.appPackage', { name: app.packageName })) : null,
            maintenance.since ? h('span', { className: 'dsm-meta' }, t('inspect.appSince', { since: maintenance.since })) : null,
            maintenance.status ? h('span', { className: 'dsm-meta' }, maintenance.status) : null,
            Array.isArray(app.ports) && app.ports.length > 0 ? h('span', { className: 'dsm-meta' }, app.ports.join(' · ')) : null,
          ),
        ),
        actions.length === 0
          ? null
          : h('div', { className: 'dsm-app-actions' },
            actions.map((action) => h(Button, {
              key: action,
              variant: action === 'stop' || action === 'upgrade' ? 'danger' : 'primary',
              disabled: busy === true,
              onClick: () => onAction(app, action),
            }, confirmAction === `${app.id}:${action}`
              ? t(`inspect.actionConfirm.${action}`)
              : t(`inspect.action.${action}`)))),
        busy === true ? h('div', { className: 'dsm-meta' }, t('inspect.actionRunning')) : null,
        result === null
          ? null
          : h('div', { className: 'dsm-app-result' },
            h('div', { className: 'dsm-app-result-head' },
              h('span', { className: 'dsm-app-detail-label' }, t('inspect.actionResult')),
              h('span', { className: `dsm-chip ${result.exitCode === 0 ? 'dsm-chip-online' : 'dsm-chip-offline'}` }, t('inspect.actionExit', { code: result.exitCode })),
              h('span', { className: 'dsm-meta' }, formatDuration(t, result.durationMs)),
            ),
            h('code', { className: 'dsm-app-detail-value' }, `$ ${result.command}`),
            result.stdout ? h('pre', { className: 'dsm-app-result-text' }, result.stdout) : null,
            result.stderr ? h('pre', { className: 'dsm-app-result-text dsm-app-result-error' }, result.stderr) : null,
            sudoBlocked ? h('div', { className: 'dsm-meta' }, t('inspect.actionSudoHint')) : null,
            h('div', { className: 'dsm-meta' }, t('inspect.actionRefreshHint')),
          ),
        rows.length === 0
          ? h('div', { className: 'dsm-meta' }, t('inspect.appNoMaintenance'))
          : rows.map(([label, value], index) => h('div', { key: `${label}-${index}`, className: 'dsm-app-detail-row' },
            h('span', { className: 'dsm-app-detail-label' }, label),
            h('code', { className: 'dsm-app-detail-value' }, value),
          )),
        h(OpsChat, { t, serverId, app, locale, onReportUpdated }),
        h(ServerAuditLog, { t, serverId, finishedAt, appId: app.id }),
      )
    }

    function FirewallPanel({ t, firewall, ports, showRules, onToggleRules }) {
      const state = firewall.state === 'active' ? 'active' : firewall.state === 'inactive' ? 'inactive' : 'unknown'
      const exposed = ports.filter((entry) => entry.exposed)
      const local = ports.filter((entry) => !entry.exposed)
      const rules = Array.isArray(firewall.rules) ? firewall.rules : []
      const engines = Array.isArray(firewall.engines) ? firewall.engines : []
      return h('div', { className: 'dsm-inspection-firewall' },
        h('div', { className: 'dsm-inspection-subhead' },
          h('span', { className: 'dsm-inspection-subtitle' }, t('inspect.firewallTitle')),
          h('span', { className: `dsm-chip ${state === 'active' ? 'dsm-chip-online' : state === 'inactive' ? 'dsm-chip-offline' : 'dsm-chip-checking'}` }, t(`inspect.firewall${state.charAt(0).toUpperCase()}${state.slice(1)}`)),
          engines.length > 0
            ? h('span', { className: 'dsm-meta' }, t('inspect.firewallEngines', { list: engines.join(', ') }))
            : h('span', { className: 'dsm-meta' }, t('inspect.firewallNoEngines')),
        ),
        ports.length === 0
          ? h('div', { className: 'dsm-meta' }, t('inspect.portsNone'))
          : h('div', { className: 'dsm-inspection-ports' },
            exposed.length === 0 ? null : h('div', { className: 'dsm-ports-group' },
              h('span', { className: 'dsm-app-detail-label' }, t('inspect.portsExposed')),
              exposed.slice(0, 12).map((entry) => h('span', { key: entry.port, className: 'dsm-chip dsm-chip-checking' }, String(entry.port))),
            ),
            local.length === 0 ? null : h('div', { className: 'dsm-ports-group' },
              h('span', { className: 'dsm-app-detail-label' }, t('inspect.portsLocal')),
              local.slice(0, 12).map((entry) => h('span', { key: entry.port, className: 'dsm-chip' }, String(entry.port))),
            ),
          ),
        firewall.privileged === false
          ? h('div', { className: 'dsm-meta' }, firewall.sudo !== null && typeof firewall.sudo === 'object' && firewall.sudo.configured === true
            ? t('inspect.firewallSudoFailed', { detail: typeof firewall.sudo.error === 'string' && firewall.sudo.error.length > 0 ? firewall.sudo.error : 'sudo' })
            : t('inspect.firewallNeedRoot'))
          : null,
        rules.length === 0
          ? null
          : showRules === true
            ? h('pre', { className: 'dsm-inspection-finding-detail' }, rules.join('\n'))
            : h('div', { className: 'dsm-inspection-footer' },
              h(Button, { onClick: onToggleRules }, t('inspect.firewallShowRules', { count: rules.length }))),
        showRules === true && rules.length > 0
          ? h('div', { className: 'dsm-inspection-footer' },
            h(Button, { onClick: onToggleRules }, t('inspect.firewallHideRules')))
          : null,
      )
    }

    /**
     * One application's isolated conversation with the model.
     *
     * The composer, the streamed answer, and the stored history all belong to
     * this application only; switching to another application shows its own
     * conversation and nothing from this one.
     */
    function AppChat({ t, app, state, onDraft, onSend, onClear }) {
      const entry = state ?? {}
      const messages = Array.isArray(entry.messages) ? entry.messages : []
      const status = typeof entry.status === 'string' ? entry.status : 'idle'
      const streaming = status === 'streaming'
      const loading = status === 'loading'
      const logRef = React.useRef(null)
      React.useEffect(() => {
        const node = logRef.current
        if (node === null || typeof node.scrollTop !== 'number') return
        node.scrollTop = node.scrollHeight
      }, [messages.length, entry.streamText, status])
      return h('div', { className: 'dsm-app-chat' },
        h('div', { className: 'dsm-app-chat-head' },
          h('span', { className: 'dsm-app-detail-label' }, t('inspect.chatTitle')),
          h('span', { className: 'dsm-meta' }, t('inspect.chatIsolated', { name: app.name })),
          messages.length === 0 && streaming === false
            ? null
            : h('button', { type: 'button', className: 'dsm-app-chat-clear', onClick: () => onClear(app) }, t('inspect.chatClear')),
        ),
        loading === true
          ? h('div', { className: 'dsm-meta' }, t('inspect.chatLoading'))
          : messages.length === 0 && streaming === false
            ? h('div', { className: 'dsm-meta' }, t('inspect.chatEmpty'))
            : h('div', { className: 'dsm-app-chat-log', ref: logRef },
              messages.map((message, index) => h('div', {
                key: index,
                className: `dsm-app-chat-message dsm-app-chat-${message.role === 'user' ? 'user' : 'model'}`,
              },
              h('span', { className: 'dsm-app-chat-role' }, message.role === 'user' ? t('inspect.chatYou') : t('inspect.chatModel')),
              h('div', { className: 'dsm-app-chat-text' }, h(Markdown, { text: message.text })),
              )),
              streaming === true
                ? h('div', { className: 'dsm-app-chat-message dsm-app-chat-model' },
                  h('span', { className: 'dsm-app-chat-role' }, t('inspect.chatModel')),
                  h('div', { className: 'dsm-app-chat-text' },
                    entry.streamText === undefined || entry.streamText === ''
                      ? t('inspect.chatThinking')
                      : h(Markdown, { text: entry.streamText }),
                    entry.streamText === undefined || entry.streamText === ''
                      ? null
                      : h('span', { key: 'cursor', className: 'dsm-md-cursor' }, '▌'),
                  ),
                )
                : null,
            ),
        entry.error === undefined || entry.error === null
          ? null
          : h('div', { className: 'dsm-app-chat-error' },
            h('div', { className: 'dsm-meta' }, entry.error.message),
            entry.error.detail === undefined || entry.error.detail === null
              ? null
              : h('pre', { className: 'dsm-app-result-text dsm-app-result-error' }, entry.error.detail),
          ),
        h('div', { className: 'dsm-app-chat-compose' },
          h('textarea', {
            className: 'dsm-input dsm-app-chat-input',
            rows: 2,
            value: typeof entry.draft === 'string' ? entry.draft : '',
            placeholder: t('inspect.chatPlaceholder'),
            disabled: streaming === true || loading === true,
            onChange: (event) => onDraft(app.id, event.target.value),
            onKeyDown: (event) => {
              if (event.key !== 'Enter' || event.shiftKey) return
              event.preventDefault()
              onSend(app)
            },
          }),
          h(Button, { onClick: () => onSend(app), disabled: streaming === true || loading === true }, streaming === true ? t('inspect.chatThinking') : t('inspect.chatSend')),
        ),
        h('div', { className: 'dsm-meta' }, t('inspect.chatRetention', { count: 20 })),
      )
    }
    // ------------------------------------------------------------------ detail
    /** Initial state of one server's audit-trail card. */
    const AUDIT_INITIAL = { loaded: false, entries: [], refreshing: false, error: null, category: 'all' }

    /**
     * The server's audit trail: every app action and shell command — from the
     * panel buttons, the server chat, the app chat, or the server-ops subagent —
     * with its source, authorization, outcome, and exit code. Refused decisions
     * are listed too. Reloads when the inspection report is refreshed and on
     * demand with its own refresh button.
     */
    function ServerAuditLog({ t, serverId, finishedAt, appId }) {
      const [stored, setStored] = React.useState(AUDIT_INITIAL)
      const state = stored !== null && typeof stored === 'object' ? { ...AUDIT_INITIAL, ...stored } : AUDIT_INITIAL
      const scopedAppId = typeof appId === 'string' && appId.length > 0 ? appId : null
      const scopeBody = scopedAppId === null ? { serverId, limit: 20 } : { serverId, appId: scopedAppId, limit: 20 }
      const hint = scopedAppId === null ? t('inspect.auditHint') : t('inspect.appAuditHint')
      const emptyText = scopedAppId === null ? t('inspect.auditEmptyServer') : t('inspect.appAuditEmpty')
      // Records are grouped as application, firewall, or system; older records
      // without a category fall back to the same rules the Host applies.
      const categoryOf = (entry) => {
        if (entry.category === 'application' || entry.category === 'firewall' || entry.category === 'system') return entry.category
        if ((typeof entry.appId === 'string' && entry.appId.length > 0)
          || (typeof entry.appName === 'string' && entry.appName.length > 0)
          || entry.kind === 'app_action' || entry.kind === 'app_lookup') return 'application'
        const command = typeof entry.command === 'string' ? entry.command : ''
        return /\b(ufw|firewall-cmd|firewall-offline-cmd|nft|iptables|ip6tables)\b|\/etc\/(ufw|firewalld|nftables|iptables)/.test(command) ? 'firewall' : 'system'
      }
      const categoryKey = (category) => {
        if (category === 'application') return 'inspect.auditCategoryApplication'
        if (category === 'firewall') return 'inspect.auditCategoryFirewall'
        return 'inspect.auditCategorySystem'
      }
      const appLabelOf = (entry) => (typeof entry.appName === 'string' && entry.appName.length > 0
        ? entry.appName
        : (typeof entry.appId === 'string' && entry.appId.length > 0 ? entry.appId : ''))
      const appKeyOf = (entry) => (typeof entry.appId === 'string' && entry.appId.length > 0
        ? entry.appId
        : (typeof entry.appName === 'string' && entry.appName.length > 0 ? entry.appName : ''))
      // Application records live in their application panel; the dashboard card
      // only lists server-level changes (firewall and system commands).
      const serverEntries = scopedAppId === null
        ? state.entries.filter((entry) => appKeyOf(entry).length === 0 && entry.kind !== 'app_action' && entry.kind !== 'app_lookup')
        : state.entries
      const filters = [
        { value: 'all', label: t('inspect.auditFilterAll') },
        { value: 'firewall', label: t('inspect.auditCategoryFirewall') },
        { value: 'system', label: t('inspect.auditCategorySystem') },
      ]
      const activeFilter = filters.some((filter) => filter.value === state.category) ? state.category : 'all'
      const visibleEntries = activeFilter === 'all'
        ? serverEntries
        : serverEntries.filter((entry) => categoryOf(entry) === activeFilter)
      const load = () => {
        setStored((current) => ({
          ...AUDIT_INITIAL,
          ...(current !== null && typeof current === 'object' ? current : {}),
          refreshing: true,
          error: null,
        }))
        void (async () => {
          try {
            const value = await request('audit/list', scopeBody)
            setStored({ loaded: true, refreshing: false, error: null, entries: Array.isArray(value?.entries) ? value.entries : [] })
          } catch (error) {
            setStored((current) => ({
              ...AUDIT_INITIAL,
              ...(current !== null && typeof current === 'object' ? current : {}),
              loaded: true,
              refreshing: false,
              error: bannerError(t, 'inspect.auditTitle', error),
            }))
          }
        })()
      }
      React.useEffect(() => {
        let cancelled = false
        setStored({ loaded: false, entries: [], refreshing: false, error: null })
        void (async () => {
          try {
            const value = await request('audit/list', scopeBody)
            if (cancelled) return
            setStored({ loaded: true, refreshing: false, error: null, entries: Array.isArray(value?.entries) ? value.entries : [] })
          } catch (error) {
            if (cancelled) return
            setStored({ loaded: true, refreshing: false, error: bannerError(t, 'inspect.auditTitle', error), entries: [] })
          }
        })()
        return () => { cancelled = true }
      }, [serverId, scopedAppId, finishedAt, t])

      const sourceKey = (source) => {
        if (source === 'panel-action') return 'inspect.auditSourcePanel'
        if (source === 'server-chat') return 'inspect.auditSourceServerChat'
        if (source === 'app-chat') return 'inspect.auditSourceAppChat'
        if (source === 'subagent') return 'inspect.auditSourceSubagent'
        return 'inspect.auditSourceOther'
      }
      const outcomeKey = (outcome) => {
        if (outcome === 'rejected') return 'inspect.auditOutcomeRejected'
        if (outcome === 'error') return 'inspect.auditOutcomeError'
        return 'inspect.auditOutcomeRan'
      }
      const stamp = (time) => {
        const parsed = typeof time === 'string' ? new Date(time) : new Date(NaN)
        return Number.isNaN(parsed.getTime()) ? '' : parsed.toLocaleString()
      }
      return h('div', { className: 'dsm-ops-chat dsm-audit' },
        h('div', { className: 'dsm-ops-chat-head' },
          h('span', { className: 'dsm-inspection-ai-title' }, t('inspect.auditTitle')),
          h('span', { className: 'dsm-meta' }, hint),
          h('button', { type: 'button', className: 'dsm-app-chat-clear', onClick: load, disabled: state.refreshing === true }, state.refreshing === true ? t('inspect.auditRefreshing') : t('inspect.auditRefresh')),
        ),
        state.error === null ? null : h(Alert, { message: state.error.message, detail: state.error.detail, title: state.error.title }),
        scopedAppId === null && state.loaded === true
          ? h('div', { className: 'dsm-audit-filters' },
            filters.map((filter) =>
              h('button', {
                key: filter.value,
                type: 'button',
                className: `dsm-chip dsm-audit-filter${activeFilter === filter.value ? ' dsm-audit-filter-active' : ''}`,
                onClick: () => setStored((current) => ({
                  ...AUDIT_INITIAL,
                  ...(current !== null && typeof current === 'object' ? current : {}),
                  category: filter.value,
                })),
              }, filter.label)))
          : null,
        state.loaded === false
          ? h('div', { className: 'dsm-meta' }, t('inspect.auditLoading'))
          : visibleEntries.length === 0
            ? h('div', { className: 'dsm-meta' }, emptyText)
            : h('div', { className: 'dsm-audit-list' }, visibleEntries.map((entry, index) => {
              const isApp = entry.kind === 'app_action'
              const isUpload = entry.kind === 'upload'
              const appLabel = appLabelOf(entry)
              const isLookup = entry.kind === 'app_lookup' || (entry.kind === 'exec' && appLabel.length > 0)
              const category = categoryOf(entry)
              const categoryText = appLabel.length > 0 ? `${t(categoryKey(category))} · ${appLabel}` : t(categoryKey(category))
              const target = isApp
                ? `${appLabel} · ${t(`inspect.action.${entry.action ?? ''}`)}`
                : isUpload
                  ? `${t('inspect.auditUpload')}${appLabel.length > 0 ? ` · ${appLabel}` : ''}`
                  : isLookup ? `${appLabel} · ${t('inspect.auditLookup')}` : t('inspect.auditCommand')
              const exitCode = typeof entry.exitCode === 'number' ? entry.exitCode : null
              const purpose = entry.authorization !== null && typeof entry.authorization === 'object' && typeof entry.authorization.purpose === 'string' ? entry.authorization.purpose : ''
              return h('div', { key: typeof entry.id === 'string' ? entry.id : `audit-${index}`, className: 'dsm-audit-entry' },
                h('div', { className: 'dsm-audit-head' },
                  h('span', { className: 'dsm-meta' }, stamp(entry.time)),
                  h('span', { className: 'dsm-chip' }, t(sourceKey(entry.source))),
                  h('span', { className: 'dsm-chip dsm-audit-category' }, categoryText),
                  h('span', { className: 'dsm-chip' }, t(outcomeKey(entry.outcome))),
                  exitCode === null ? null : h('span', { className: `dsm-chip ${exitCode === 0 ? 'dsm-chip-online' : 'dsm-chip-offline'}` }, t('inspect.opsExit', { code: exitCode })),
                ),
                h('div', { className: 'dsm-audit-target' }, target),
                typeof entry.command === 'string' && entry.command.length > 0 ? h('code', { className: 'dsm-ops-proposal-cmd' }, `$ ${entry.command}`) : null,
                typeof entry.reason === 'string' && entry.reason.length > 0 ? h('div', { className: 'dsm-meta' }, entry.reason) : null,
                purpose.length > 0 ? h('div', { className: 'dsm-meta' }, purpose) : null,
                entry.error !== null && typeof entry.error === 'object' && typeof entry.error.message === 'string'
                  ? h('div', { className: 'dsm-meta' }, `${entry.error.code ?? ''}: ${entry.error.message}`)
                  : null,
              )
            })),
      )
    }


    /** Initial state of one server's operations chat. */
    const OPS_CHAT_INITIAL = {
      loaded: false,
      status: 'idle',
      messages: [],
      draft: '',
      streamText: '',
      pending: null,
      error: null,
      notice: null,
    }

    /** One rendered bubble of the operations chat; tool entries become result cards. */
    function renderOpsMessage(t, message, index) {
      if (message === null || typeof message !== 'object') return null
      if (message.role === 'tool') {
        const result = message.result !== null && typeof message.result === 'object' ? message.result : null
        const stdout = result !== null && typeof result.stdout === 'string' && result.stdout.length > 0 ? result.stdout : null
        const stderr = result !== null && typeof result.stderr === 'string' && result.stderr.length > 0 ? result.stderr : null
        const ran = result !== null && result.ok === true && (result.kind === 'app_action' || result.kind === 'exec' || result.kind === 'app_lookup')
        return h('div', { key: `ops-${index}`, className: 'dsm-ops-chat-msg dsm-ops-chat-tool' },
          h('div', { className: 'dsm-ops-chat-role' }, t('inspect.opsResultTitle')),
          result !== null && result.rejected === true ? h('div', { className: 'dsm-meta' }, t('inspect.opsRejected')) : null,
          result !== null && result.error !== undefined
            ? h('div', { className: 'dsm-meta' }, `${result.error.code}: ${result.error.message}`)
            : null,
          result !== null && result.ok === true && result.kind === 'inspect' ? h('div', { className: 'dsm-meta' }, message.text) : null,
          result !== null && typeof result.command === 'string' && result.command.length > 0
            ? h('code', { className: 'dsm-ops-proposal-cmd' }, `$ ${result.command}`)
            : null,
          result !== null && typeof result.exitCode === 'number'
            ? h('span', { className: `dsm-chip ${result.exitCode === 0 ? 'dsm-chip-online' : 'dsm-chip-offline'}` }, t('inspect.opsExit', { code: result.exitCode }))
            : null,
          ran === true && stdout === null && stderr === null ? h('pre', { className: 'dsm-ops-chat-pre' }, t('inspect.opsNoOutput')) : null,
          stdout === null ? null : h('pre', { className: 'dsm-ops-chat-pre' }, stdout),
          stderr === null ? null : h('pre', { className: 'dsm-ops-chat-pre dsm-app-result-error' }, stderr),
          result !== null && result.truncated === true ? h('span', { className: 'dsm-meta' }, t('inspect.opsTruncated')) : null,
          result !== null && result.inspection !== null && typeof result.inspection === 'object' && result.inspection.refreshed === true
            ? h('span', { className: 'dsm-meta' }, t('inspect.opsInspectionRefreshed', { apps: result.inspection.apps ?? 0 }))
            : null,
        )
      }
      const model = message.role !== 'user'
      const text = String(message.text ?? '')
      return h('div', { key: `ops-${index}`, className: `dsm-ops-chat-msg dsm-ops-chat-${model ? 'model' : 'user'}` },
        h('div', { className: 'dsm-ops-chat-role' }, model ? t('inspect.opsModel') : t('inspect.opsYou')),
        h('div', { className: 'dsm-ops-chat-body' }, model ? h(Markdown, { text }) : text),
      )
    }

    /**
     * Conversational server operations. The model reads the inspection facts and
     * may propose one operation per reply; the owner confirms it in a card below
     * the conversation before the Host runs it, then gets the result and the
     * model's follow-up in the same thread.
     */
    function OpsChat({ t, serverId, app, locale, onReportUpdated }) {
      const [stored, setStored] = React.useState(OPS_CHAT_INITIAL)
      const state = stored !== null && typeof stored === 'object' ? { ...OPS_CHAT_INITIAL, ...stored } : OPS_CHAT_INITIAL
      const abortRef = React.useRef(null)
      const logRef = React.useRef(null)
      const busy = state.status === 'streaming' || state.status === 'loading'
      const scopedApp = app !== null && typeof app === 'object' ? app : null
      const appId = scopedApp === null ? null : scopedApp.id
      const chatRoute = appId === null ? 'server/chat' : 'app/chat'
      const historyRoute = appId === null ? 'server/chat/history' : 'app/chat/history'
      const clearRoute = appId === null ? 'server/chat/clear' : 'app/chat/clear'
      const actionRoute = appId === null ? 'server/chat/action' : 'app/chat/action'
      const scopedBody = appId === null ? { serverId } : { serverId, appId }
      const title = scopedApp === null ? t('inspect.opsTitle') : t('inspect.appOpsTitle', { app: scopedApp.name })
      const hint = scopedApp === null ? t('inspect.opsHint') : t('inspect.appOpsHint', { app: scopedApp.name })
      const emptyText = scopedApp === null ? t('inspect.opsEmpty') : t('inspect.appOpsEmpty', { app: scopedApp.name })
      const retention = scopedApp === null ? t('inspect.opsRetention') : t('inspect.appOpsRetention', { app: scopedApp.name })
      const patch = (next) => setStored((current) => ({
        ...OPS_CHAT_INITIAL,
        ...(current !== null && typeof current === 'object' ? current : {}),
        ...next,
      }))

      // Load the stored conversation when the open server changes.
      React.useEffect(() => {
        let cancelled = false
        abortRef.current?.abort()
        setStored((current) => ({
          ...OPS_CHAT_INITIAL,
          draft: current !== null && typeof current === 'object' && typeof current.draft === 'string' ? current.draft : '',
        }))
        void (async () => {
          try {
            const value = await request(historyRoute, scopedBody)
            if (cancelled) return
            setStored((current) => ({
              ...OPS_CHAT_INITIAL,
              draft: current !== null && typeof current === 'object' && typeof current.draft === 'string' ? current.draft : '',
              loaded: true,
              messages: Array.isArray(value?.messages) ? value.messages : [],
              pending: value?.pending !== null && typeof value?.pending === 'object' ? value.pending : null,
            }))
          } catch (error) {
            if (cancelled) return
            setStored({
              ...OPS_CHAT_INITIAL,
              loaded: true,
              error: bannerError(t, 'error.chat.title', error),
            })
          }
        })()
        return () => { cancelled = true }
      }, [serverId, appId, t])

      // Keep the newest turn in view.
      React.useEffect(() => {
        const node = logRef.current
        if (node === null || typeof node.scrollTop !== 'number') return
        node.scrollTop = node.scrollHeight
      }, [state.messages.length, state.streamText, state.status, state.pending])

      // Abort a live stream on unmount.
      React.useEffect(() => () => { abortRef.current?.abort() }, [])

      const refreshReport = React.useCallback(async () => {
        try {
          const value = await request('inspect/last', { serverId })
          if (value?.report !== null && typeof value?.report === 'object') onReportUpdated?.(value.report)
        } catch {
          /* a failed refresh read keeps the previous report on screen */
        }
      }, [serverId, onReportUpdated])

      const send = () => {
        const text = String(state.draft ?? '').trim()
        if (text.length === 0 || busy) return
        const controller = new AbortController()
        abortRef.current?.abort()
        abortRef.current = controller
        const previous = state.messages
        patch({ messages: [...previous, { role: 'user', text }], draft: '', status: 'streaming', streamText: '', pending: null, error: null, notice: null, loaded: true })
        let action = null
        void (async () => {
          try {
            const response = await openEventStream(chatRoute, { ...scopedBody, message: text, locale: String(locale ?? 'en') }, controller.signal)
            let display = ''
            await readEventStream(response, (event) => {
              if (event.type === 'display') {
                display = String(event.text ?? '')
                patch({ streamText: display })
              } else if (event.type === 'done') {
                if (typeof event.text === 'string') display = event.text
                if (event.action !== null && typeof event.action === 'object') action = event.action
              }
            })
            patch({
              messages: [...previous, { role: 'user', text }, { role: 'assistant', text: display }],
              status: 'idle',
              streamText: '',
              pending: action,
              error: null,
              notice: action === null && display.includes('dsm-action') ? t('inspect.opsBadAction') : null,
            })
          } catch (error) {
            if (controller.signal.aborted) return
            patch({ messages: previous, draft: text, status: 'idle', streamText: '', error: bannerError(t, 'error.chat.title', error) })
          } finally {
            if (abortRef.current === controller) abortRef.current = null
          }
        })()
      }

      const decide = (decision) => {
        const proposal = state.pending
        if (proposal === null || proposal === undefined || busy) return
        const controller = new AbortController()
        abortRef.current?.abort()
        abortRef.current = controller
        const previous = state.messages
        patch({ status: 'streaming', pending: null, streamText: '', error: null, notice: null })
        void (async () => {
          let entry = null
          let action = null
          try {
            const response = await openEventStream(actionRoute, { ...scopedBody, proposalId: proposal.id, decision, locale: String(locale ?? 'en') }, controller.signal)
            let display = ''
            await readEventStream(response, (event) => {
              if (event.type === 'result' && event.entry !== null && typeof event.entry === 'object') {
                entry = event.entry
                patch({ messages: [...previous, entry] })
              } else if (event.type === 'refreshed') {
                void refreshReport()
              } else if (event.type === 'display') {
                display = String(event.text ?? '')
                patch({ streamText: display })
              } else if (event.type === 'done') {
                if (typeof event.text === 'string') display = event.text
                if (event.action !== null && typeof event.action === 'object') action = event.action
              }
            })
            const next = [...previous, ...(entry === null ? [] : [entry]), ...(display.length > 0 ? [{ role: 'assistant', text: display }] : [])]
            patch({ messages: next, status: 'idle', streamText: '', pending: action, error: null })
          } catch (error) {
            if (controller.signal.aborted) return
            patch({
              messages: entry === null ? previous : [...previous, entry],
              status: 'idle',
              streamText: '',
              pending: null,
              error: bannerError(t, 'error.chat.title', error),
            })
          } finally {
            if (abortRef.current === controller) abortRef.current = null
          }
        })()
      }

      const clear = () => {
        if (busy) return
        abortRef.current?.abort()
        patch({ messages: [], draft: '', status: 'idle', streamText: '', pending: null, error: null, notice: null, loaded: true })
        void request(clearRoute, scopedBody).catch(() => { /* forgetting an empty chat is not an error */ })
      }

      const proposal = state.pending !== null && typeof state.pending === 'object' ? state.pending : null
      const proposalLabel = proposal === null
        ? ''
        : proposal.kind === 'app_action'
          ? t('inspect.opsProposalApp', { action: t(`inspect.action.${proposal.action}`), app: proposal.app ?? '' })
          : proposal.kind === 'exec'
            ? t('inspect.opsProposalExec')
            : proposal.kind === 'app_lookup'
              ? t('inspect.opsProposalLookup', { app: proposal.app ?? '' })
              : t('inspect.opsProposalInspect')
      return h('div', { className: scopedApp === null ? 'dsm-ops-chat dsm-ops-chat-server' : 'dsm-ops-chat dsm-ops-chat-app' },
        h('div', { className: 'dsm-ops-chat-head' },
          h('span', { className: 'dsm-inspection-ai-title' }, title),
          h('span', { className: 'dsm-meta' }, hint),
          state.messages.length === 0 && busy === false
            ? null
            : h('button', { type: 'button', className: 'dsm-app-chat-clear', onClick: clear }, t('inspect.opsClear')),
        ),
        state.notice === null ? null : h('div', { className: 'dsm-meta' }, state.notice),
        state.loaded === false
          ? h('div', { className: 'dsm-meta' }, t('inspect.opsThinking'))
          : state.messages.length === 0 && busy === false
            ? h('div', { className: 'dsm-ops-chat-empty' }, h('span', { className: 'dsm-meta' }, emptyText))
            : h('div', { className: 'dsm-ops-chat-log', ref: logRef },
              state.messages.map((message, index) => renderOpsMessage(t, message, index)),
              busy === true && state.streamText.length > 0
                ? h('div', { className: 'dsm-ops-chat-msg dsm-ops-chat-model' },
                  h('div', { className: 'dsm-ops-chat-role' }, t('inspect.opsModel')),
                  h('div', { className: 'dsm-ops-chat-body' },
                    h(Markdown, { text: state.streamText }),
                    h('span', { key: 'cursor', className: 'dsm-md-cursor' }, '▌'),
                  ))
                : busy === true
                  ? h('div', { className: 'dsm-ops-chat-msg dsm-ops-chat-model' }, h('div', { className: 'dsm-meta' }, t('inspect.opsThinking')))
                  : null,
            ),
        state.error === null ? null : h(Alert, { message: state.error.message, detail: state.error.detail, title: state.error.title }),
        proposal === null ? null : h('div', { className: 'dsm-ops-proposal' },
          h('div', { className: 'dsm-ops-proposal-head' },
            h('span', { className: 'dsm-ops-proposal-title' }, t('inspect.opsConfirmTitle')),
            h('span', { className: 'dsm-chip' }, proposalLabel),
          ),
          typeof proposal.reason === 'string' && proposal.reason.length > 0 ? h('div', { className: 'dsm-meta' }, proposal.reason) : null,
          typeof proposal.command === 'string' && proposal.command.length > 0
            ? h('code', { className: 'dsm-ops-proposal-cmd' }, `$ ${proposal.command}`)
            : null,
          h('div', { className: 'dsm-meta' }, t('inspect.opsConfirmNote')),
          h('div', { className: 'dsm-actions' },
            h(Button, { variant: 'primary', disabled: busy === true, onClick: () => decide('allow') }, t('inspect.opsAllow')),
            h(Button, { disabled: busy === true, onClick: () => decide('reject') }, t('inspect.opsReject')),
          ),
        ),
        h('div', { className: 'dsm-app-chat-compose' },
          h('textarea', {
            className: 'dsm-input dsm-app-chat-input',
            rows: 2,
            value: String(state.draft ?? ''),
            placeholder: t('inspect.opsPlaceholder'),
            disabled: busy === true,
            onChange: (event) => patch({ draft: event.target.value }),
            onKeyDown: (event) => {
              if (event.key !== 'Enter' || event.shiftKey) return
              if (event.isComposing === true || event.keyCode === 229 || event.key === 'Process') return
              event.preventDefault()
              send()
            },
          }),
          h(Button, { onClick: send, disabled: busy === true || String(state.draft ?? '').trim().length === 0 }, busy === true ? t('inspect.opsThinking') : t('inspect.opsSend')),
        ),
        h('div', { className: 'dsm-meta' }, retention),
      )
    }

    function ServerDetail(props) {
      const { t, server, busy, confirmId, report, inspecting, onInspect, analysis, analyzing, onAnalyze, appAction, onRunAction, locale, onClassify, terminal, terminalPane, onToggleTerminal, selectedAppId, onSelectApp, onReportUpdated, onProbe, onBack, onEdit, onAskRemove, onCancelRemove, onRemove } = props
      const status = busy ? 'checking' : server.status?.status ?? 'unknown'
      const metrics = server.status?.metrics ?? null
      const failure = server.status?.error ?? null
      const statusLabel = status === 'checking' ? t('state.checking') : status === 'online' ? t('state.online') : status === 'offline' ? t('state.offline') : t('state.unknown')

      const terminalCard = terminalPane === true
        ? h('div', { className: 'dsm-card dsm-terminal-card' },
          h('div', { className: 'dsm-card-head' },
            h('div', { className: 'dsm-card-title' }, t('terminal.tab')),
            h('div', { className: 'dsm-card-hint' }, t('terminal.tabHint')),
          ),
          h(TerminalView, {
            t,
            session: terminal.session,
            opening: terminal.opening,
            error: terminal.error,
            onOpen: terminal.onOpen,
            onClose: terminal.onClose,
            onInput: terminal.onInput,
          }),
        )
        : null
      return h(React.Fragment, null,
        h('div', { className: 'dsm-detail-head' },
          h(Button, { onClick: onBack }, `← ${t('action.back')}`),
          h('div', { className: 'dsm-detail-title' },
            h(StatusDot, { status, busy }),
            h('span', { className: 'dsm-name' }, server.name),
            h('span', { className: `dsm-chip dsm-chip-${status}` }, statusLabel),
          ),
          h('div', { className: 'dsm-actions' },
            h(Button, { variant: 'primary', onClick: onInspect, disabled: inspecting }, inspecting ? t('inspect.running') : t('inspect.run')),
            h(Button, { onClick: onProbe, disabled: busy }, busy ? t('action.probing') : t('action.probe')),
            h(Button, { onClick: onToggleTerminal, variant: terminalPane === true ? 'primary' : undefined }, t('action.terminal')),
            confirmId === server.id
              ? h(Button, { variant: 'danger', onClick: onRemove }, t('action.confirmRemove'))
              : h(Button, { variant: 'danger', onClick: onAskRemove }, t('action.remove')),
            confirmId === server.id ? h(Button, { onClick: onCancelRemove }, t('action.cancel')) : null,
          ),
        ),
        h('div', { className: 'dsm-detail-meta' },
          h('span', null, `${server.user}@${server.host}:${server.port}`),
          h('span', { className: 'dsm-sep' }, '·'),
          h('span', null, authLabel(t, server.auth)),
          server.keyPath === undefined ? null : h('span', { className: 'dsm-meta-path' }, server.keyPath),
        ),
        failure === null || status === 'online' || status === 'checking'
          ? null
          : h(Alert, { message: failure?.message ?? null, detail: failure?.detail ?? null }),

        metrics === null
          ? h('div', { className: 'dsm-card' }, h('div', { className: 'dsm-empty' }, t('detail.noMetrics')))
          : h(MetricsPanel, { t, metrics }),

        report === null && terminalPane !== true
          ? null
          : report === null || report === undefined
            ? (terminalPane === true ? terminalCard : null)
            : h(InspectionDashboard, {
              t,
              report,
              inspecting,
              onInspect,
              analysis,
              analyzing,
              onAnalyze,
              appAction,
              onRunAction,
              locale,
              onClassify,
              selectedAppId,
              onSelectApp,
              onReportUpdated,
              terminalPane: terminalPane === true ? terminalCard : null,
            }),
      )
    }

    function MetricsPanel({ t, metrics }) {
      const [showDisks, setShowDisks] = React.useState(false)
      const memory = metrics.memory
      const load = Array.isArray(metrics.loadAverage) ? metrics.loadAverage : null
      const disks = Array.isArray(metrics.disks) ? metrics.disks : []
      // The fullest mount is the one worth the tile; the rest wait for a click.
      const fullest = disks.reduce((worst, disk) => {
        const used = typeof disk.usedPercent === 'number' ? disk.usedPercent : -1
        if (worst.disk === null || used > worst.used) return { used, disk }
        return worst
      }, { used: -1, disk: null })
      const cards = []
      const startedAt = formatStartedAt(metrics.remoteTime, metrics.uptimeSeconds)

      cards.push(h(Metric, {
        key: 'uptime',
        label: t('metric.uptime'),
        value: formatUptime(t, metrics.uptimeSeconds),
        // The raw `uptime` line repeats the load average and the wall clock;
        // the boot instant is the fact this card is missing.
        sub: startedAt === null ? null : t('metric.startedAt', { time: startedAt }),
      }))
      cards.push(h(LoadMetric, { key: 'load', t, load, cpuCount: metrics.cpuCount }))
      cards.push(h(Metric, {
        key: 'cpu',
        label: t('metric.cpu'),
        value: typeof metrics.cpuUsagePercent === 'number' ? `${metrics.cpuUsagePercent}%` : '—',
        percent: metrics.cpuUsagePercent,
      }))
      cards.push(h(Metric, {
        key: 'memory',
        label: t('metric.memory'),
        value: memory === undefined || memory === null ? '—' : `${memory.usedPercent}%`,
        sub: memory === undefined || memory === null ? null : t('metric.ofTotal', { used: formatBytes(memory.usedBytes), total: formatBytes(memory.totalBytes) }),
        percent: memory?.usedPercent,
      }))
      if (fullest.disk !== null) {
        cards.push(h(DiskMetric, {
          key: 'disk',
          t,
          count: disks.length,
          fullest: fullest.disk,
          expanded: showDisks,
          onToggle: () => setShowDisks((value) => !value),
        }))
      }
      if (typeof metrics.loggedInUsers === 'number') {
        cards.push(h(Metric, { key: 'users', label: t('metric.users'), value: String(metrics.loggedInUsers) }))
      }
      if (typeof metrics.os === 'string' && metrics.os.length > 0) {
        cards.push(h(Metric, { key: 'os', label: t('metric.system'), value: metrics.os }))
      }
      if (typeof metrics.kernel === 'string' && metrics.kernel.length > 0) {
        cards.push(h(Metric, { key: 'kernel', label: t('metric.kernel'), value: metrics.kernel }))
      }

      return h(React.Fragment, null,
        h('div', { className: 'dsm-grid' }, cards),
        fullest.disk === null || !showDisks ? null : DiskDetails({ t, disks }),
      )
    }

    /** The disk tile: one number like every other metric, details on demand. */
    function DiskMetric({ t, count, fullest, expanded, onToggle }) {
      const percent = typeof fullest.usedPercent === 'number' ? fullest.usedPercent : null
      return h('div', {
        className: 'dsm-metric dsm-metric-clickable',
        role: 'button',
        tabIndex: 0,
        'aria-expanded': expanded === true,
        title: expanded === true ? t('metric.diskLess') : t('metric.diskMore'),
        onClick: onToggle,
        onKeyDown: (event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          onToggle()
        },
      },
        h('div', { className: 'dsm-metric-label dsm-metric-label-row' },
          h('span', null, t('metric.disk')),
          h('span', { className: 'dsm-metric-more' }, expanded === true ? `⌃ ${t('metric.diskLess')}` : `⌄ ${t('metric.diskMore')}`),
        ),
        h('div', { className: 'dsm-metric-value' }, percent === null ? '—' : `${percent}%`),
        h('div', { className: 'dsm-metric-sub' }, t('metric.diskSummary', { mount: fullest.mount, count })),
        percent === null ? null : h(Bar, { percent }),
      )
    }

    /** Per-mount detail, shown only after the disk tile is opened. */
    function DiskDetails({ t, disks }) {
      return h('div', { className: 'dsm-card' },
        h('div', { className: 'dsm-card-head' },
          h('div', { className: 'dsm-card-title' }, t('metric.diskDetails')),
        ),
        h('div', { className: 'dsm-disk-list' },
          disks.map((disk) => h('div', { key: `${disk.filesystem}${disk.mount}`, className: 'dsm-disk-row' },
            h('div', { className: 'dsm-disk-main' },
              h('div', { className: 'dsm-disk-mount' }, disk.mount),
              h('div', { className: 'dsm-meta' }, `${disk.filesystem} · ${formatBytes((disk.usedKb ?? 0) * 1024)} / ${formatBytes((disk.sizeKb ?? 0) * 1024)}`),
              h(Bar, { percent: disk.usedPercent }),
            ),
            h('div', { className: 'dsm-disk-percent' }, typeof disk.usedPercent === 'number' ? `${disk.usedPercent}%` : '—'),
          )),
        ),
      )
    }

    // -------------------------------------------------------------------- form

    function ServerForm({ t, transport, draft, saving, onCancel, onSubmit }) {
      const [form, setForm] = React.useState(draft)
      const [error, setError] = React.useState(null)
      const [testing, setTesting] = React.useState(null)
      const [testResult, setTestResult] = React.useState(null)
      const [formTest, setFormTest] = React.useState(null)
      const update = (patch) => setForm((current) => ({ ...current, ...patch }))

      const testSecret = (kind) => {
        const port = Number(form.port)
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          setError(t('form.invalidPort'))
          return
        }
        if (form.name.trim().length === 0 || form.host.trim().length === 0 || form.user.trim().length === 0) {
          setError(t('form.required'))
          return
        }
        if (form.auth === 'key' && form.keyPath.trim().length === 0) {
          setError(t('form.invalidKey'))
          return
        }
        if (kind === 'ssh' && form.auth === 'password' && form.password.length === 0 && form.hasPassword !== true) {
          setTestResult({ kind, ok: false, code: 'password-missing' })
          return
        }
        setError(null)
        setTesting(kind)
        setTestResult(null)
        const body = {
          kind,
          server: {
            id: form.id,
            name: form.name.trim(),
            host: form.host.trim(),
            port,
            user: form.user.trim(),
            auth: form.auth,
            keyPath: form.keyPath.trim(),
            note: form.note.trim(),
          },
        }
        // Typed secrets win; a blank field makes the Host fall back to the stored one.
        if (form.auth === 'password' && form.password.length > 0) body.password = form.password
        if (typeof form.sudoPassword === 'string' && form.sudoPassword.length > 0) body.sudoPassword = form.sudoPassword
        void (async () => {
          try {
            const value = await request('test', body)
            setTestResult(value !== null && typeof value === 'object' ? { ...value, kind } : { kind, ok: false, code: 'test-failed' })
          } catch (failure) {
            setTestResult({ kind, ok: false, code: failure?.code ?? 'test-failed', message: failure?.message ?? '', detail: failure?.detail ?? '' })
          } finally {
            setTesting(null)
          }
        })()
      }

      const labelForTest = (result, kind) => {
        let label
        if (result.ok === true) {
          label = kind === 'ssh'
            ? t('form.testOk')
            : (result.passwordless === true ? t('form.testSudoPasswordless') : t('form.testSudoOk'))
        }
        else if (result.code === 'password-missing') label = t('form.testPasswordMissing')
        else if (result.code === 'sudo-password-missing') label = t('form.testSudoMissing')
        else if (result.code === 'sudo-auth') label = t('form.testSudoAuth')
        else if (result.code === 'sudo-not-allowed') label = t('form.testSudoNotAllowed')
        else if (result.code === 'sudo-failed' || result.code === 'ssh-timeout') label = t('form.testSudoFailed')
        else if (kind === 'ssh' && typeof result.code === 'string' && result.code.startsWith('ssh-')) label = t('form.testSshFailed')
        else label = t('form.testFailed')
        const detail = typeof result.detail === 'string' && result.detail.length > 0
          ? result.detail
          : (typeof result.message === 'string' ? result.message : '')
        return { label, detail }
      }

      const testReport = (kind) => {
        if (testResult === null || testResult === undefined || testResult.kind !== kind) return null
        const { label, detail } = labelForTest(testResult, kind)
        return h('div', { className: `dsm-meta dsm-test-result ${testResult.ok === true ? 'dsm-test-ok' : 'dsm-test-fail'}` }, detail.length > 0 ? `${label} ${detail}` : label)
      }

      // The Test button beside Save checks the whole configuration: the SSH
      // login (password, key, or agent) and, when a sudo password is typed or
      // stored, the sudo password as well. Nothing is saved.
      const testServer = () => {
        const port = Number(form.port)
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          setError(t('form.invalidPort'))
          return
        }
        if (form.name.trim().length === 0 || form.host.trim().length === 0 || form.user.trim().length === 0) {
          setError(t('form.required'))
          return
        }
        if (form.auth === 'key' && form.keyPath.trim().length === 0) {
          setError(t('form.invalidKey'))
          return
        }
        if (form.auth === 'password' && form.password.length === 0 && form.hasPassword !== true) {
          setFormTest({ ssh: { ok: false, code: 'password-missing' }, sshOk: false, ok: false })
          return
        }
        setError(null)
        setTesting('all')
        setFormTest(null)
        const server = {
          id: form.id,
          name: form.name.trim(),
          host: form.host.trim(),
          port,
          user: form.user.trim(),
          auth: form.auth,
          keyPath: form.keyPath.trim(),
          note: form.note.trim(),
        }
        const typedPassword = form.auth === 'password' && form.password.length > 0 ? form.password : null
        const typedSudo = typeof form.sudoPassword === 'string' && form.sudoPassword.length > 0 ? form.sudoPassword : null
        const wantsSudo = typedSudo !== null || form.hasSudoPassword === true
        void (async () => {
          const call = async (kind) => {
            try {
              const body = { kind, server }
              if (typedPassword !== null) body.password = typedPassword
              if (typedSudo !== null) body.sudoPassword = typedSudo
              const value = await request('test', body)
              return value !== null && typeof value === 'object' ? value : { ok: false, code: 'test-failed' }
            } catch (failure) {
              return { ok: false, code: failure?.code ?? 'test-failed', message: failure?.message ?? '', detail: failure?.detail ?? '' }
            }
          }
          try {
            const ssh = await call('ssh')
            if (ssh.ok !== true) {
              setFormTest({ ssh, sshOk: false, ok: false })
              return
            }
            const sudo = await call('sudo')
            if (sudo.ok === true) {
              setFormTest({ ssh, sshOk: true, sudo, ok: true })
            } else if (!wantsSudo && sudo.code === 'sudo-password-missing') {
              // sudo is optional: without a configured password, a host that
              // refuses passwordless sudo still has a working SSH login.
              setFormTest({ ssh, sshOk: true, sudo, ok: true, sudoOptional: true })
            } else {
              setFormTest({ ssh, sshOk: true, sudo, ok: false })
            }
          } finally {
            setTesting(null)
          }
        })()
      }

      const formTestReport = () => {
        if (formTest === null || formTest === undefined) return null
        if (formTest.sshOk !== true) {
          const { label, detail } = labelForTest(formTest.ssh ?? {}, 'ssh')
          return h('div', { className: 'dsm-meta dsm-test-result dsm-test-fail' }, detail.length > 0 ? `${label} ${detail}` : label)
        }
        if (formTest.ok === true) {
          const label = formTest.sudoOptional === true
            ? t('form.testSshOkSudoOptional')
            : (formTest.sudo?.ok === true && formTest.sudo.passwordless === true
              ? t('form.testSudoPasswordless')
              : t('form.testAllOk'))
          return h('div', { className: 'dsm-meta dsm-test-result dsm-test-ok' }, label)
        }
        const { label, detail } = labelForTest(formTest.sudo ?? {}, 'sudo')
        return h('div', { className: 'dsm-meta dsm-test-result dsm-test-fail' }, `${t('form.testSshOkSudoFail')} ${label}${detail.length > 0 ? ` ${detail}` : ''}`)
      }

      const submit = () => {
        const port = Number(form.port)
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          setError(t('form.invalidPort'))
          return
        }
        if (form.name.trim().length === 0 || form.host.trim().length === 0 || form.user.trim().length === 0) {
          setError(t('form.required'))
          return
        }
        if (form.auth === 'key' && form.keyPath.trim().length === 0) {
          setError(t('form.invalidKey'))
          return
        }
        if (form.auth === 'password' && form.password.length === 0 && (form.isNew === true || form.hasPassword !== true)) {
          setError(t('error.passwordRequired'))
          return
        }
        setError(null)
        const request = {
          server: {
            id: form.id,
            name: form.name.trim(),
            host: form.host.trim(),
            port,
            user: form.user.trim(),
            auth: form.auth,
            keyPath: form.keyPath.trim(),
            note: form.note.trim(),
          },
        }
        // An untouched password field must not clear the stored secret; only a
        // typed value is sent.
        if (form.auth === 'password' && form.password.length > 0) request.password = form.password
        // Likewise the sudo password: blank keeps whatever is stored.
        if (typeof form.sudoPassword === 'string' && form.sudoPassword.length > 0) request.sudoPassword = form.sudoPassword
        onSubmit(request)
      }

      return h('form', {
        className: 'dsm-card dsm-form-card',
        onSubmit: (event) => {
          event.preventDefault()
          submit()
        },
      },
        h('div', { className: 'dsm-card-head' },
          h('div', { className: 'dsm-card-title' }, form.isNew === true ? t('form.addTitle') : t('form.editTitle')),
          h('div', { className: 'dsm-card-hint' }, t('form.hint')),
        ),
        h('div', { className: 'dsm-form' },
          h(Field, { label: t('label.name') },
            h('input', {
              className: 'dsm-input',
              value: form.name,
              placeholder: t('placeholder.name'),
              onChange: (event) => update({ name: event.target.value }),
            })),
          h(Field, { label: t('label.host') },
            h('input', {
              className: 'dsm-input',
              value: form.host,
              placeholder: t('placeholder.host'),
              spellCheck: false,
              onChange: (event) => update({ host: event.target.value }),
            })),
          h(Field, { label: t('label.port') },
            h('input', {
              className: 'dsm-input',
              value: form.port,
              inputMode: 'numeric',
              onChange: (event) => update({ port: event.target.value }),
            })),
          h(Field, { label: t('label.user') },
            h('input', {
              className: 'dsm-input',
              value: form.user,
              placeholder: t('placeholder.user'),
              spellCheck: false,
              onChange: (event) => update({ user: event.target.value }),
            })),
          h(Field, { label: t('label.auth') },
            h('select', {
              className: 'dsm-input dsm-select',
              value: form.auth,
              onChange: (event) => update({ auth: event.target.value }),
            },
            h('option', { value: 'key' }, t('auth.key')),
            h('option', { value: 'agent' }, t('auth.agent')),
            h('option', { value: 'password' }, t('auth.password')))),
          form.auth === 'key'
            ? h(Field, { label: t('label.keyPath'), wide: true },
              h('input', {
                className: 'dsm-input',
                value: form.keyPath,
                placeholder: t('placeholder.keyPath'),
                spellCheck: false,
                onChange: (event) => update({ keyPath: event.target.value }),
              }))
            : null,
          form.auth === 'password'
            ? h(Field, {
              label: t('label.password'),
              hint: transport?.passwordSupport === true ? undefined : t('transport.noPasswords'),
              wide: true,
            },
            h('div', { className: 'dsm-secret-row' },
              h('input', {
                className: 'dsm-input',
                type: 'password',
                value: form.password,
                placeholder: form.hasPassword === true ? t('password.keep') : t('placeholder.password'),
                autoComplete: 'new-password',
                onChange: (event) => update({ password: event.target.value }),
              }),
              h(Button, { onClick: () => testSecret('ssh'), disabled: saving || testing !== null }, testing === 'ssh' ? t('form.testing') : t('form.test'))),
            testReport('ssh'))
            : null,
          h(Field, {
            label: t('label.sudoPassword'),
            hint: t('form.sudoHint'),
            wide: true,
          },
          h('div', { className: 'dsm-secret-row' },
            h('input', {
              className: 'dsm-input',
              type: 'password',
              value: typeof form.sudoPassword === 'string' ? form.sudoPassword : '',
              placeholder: form.hasSudoPassword === true ? t('password.keepSudo') : t('placeholder.sudoPassword'),
              autoComplete: 'new-password',
              onChange: (event) => update({ sudoPassword: event.target.value }),
            }),
            h(Button, { onClick: () => testSecret('sudo'), disabled: saving || testing !== null }, testing === 'sudo' ? t('form.testing') : t('form.test'))),
          testReport('sudo')),
          h(Field, { label: t('label.note'), wide: true },
            h('input', {
              className: 'dsm-input',
              value: form.note,
              placeholder: t('placeholder.note'),
              onChange: (event) => update({ note: event.target.value }),
            })),
        ),
        error === null ? null : h('div', { className: 'dsm-form-error' }, error),
        formTestReport(),
        h('div', { className: 'dsm-form-actions' },
          h(Button, { onClick: onCancel, disabled: saving }, t('action.cancel')),
          h(Button, { onClick: testServer, disabled: saving || testing !== null }, testing === 'all' ? t('form.testing') : t('form.test')),
          h(Button, { variant: 'primary', onClick: submit, disabled: saving || testing !== null }, saving ? t('action.saving') : t('action.save')),
        ),
      )
    }

    // --------------------------------------------------------------------- css

    const CSS = `
.dsm-shell { height: 100%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-size: 13px; }
.dsm-header { display: flex; align-items: flex-start; gap: 16px; padding: 16px 22px 14px; border-bottom: 1px solid var(--dsw-alias-border-l1); flex: none; }
.dsm-header-text { min-width: 0; }
.dsm-title { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.4; }
.dsm-subtitle { margin: 3px 0 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.dsm-header-actions { margin-left: auto; display: flex; gap: 8px; flex: none; }
.dsm-body { flex: 1; min-height: 0; overflow-y: auto; padding: 18px 22px 18px; display: flex; flex-direction: column; gap: 12px; }
.dsm-body > * { flex-shrink: 0; }
.dsm-body > .dsm-workbench { flex: 1 1 auto; min-height: 0; }
.dsm-body > .dsm-grid, .dsm-body > .dsm-card.dsm-metrics { flex: 0 0 auto; }
.dsm-card { background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; overflow: hidden; }
.dsm-card-head { padding: 12px 14px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dsm-card-title { font-size: 13px; font-weight: 600; }
.dsm-card-hint { margin-top: 3px; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.dsm-row { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-top: 1px solid var(--dsw-alias-border-l1); }
.dsm-row:first-child { border-top: none; }
.dsm-row-main { flex: 1; min-width: 0; }
.dsm-row-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsm-name { font-weight: 600; overflow-wrap: anywhere; }
.dsm-meta { margin-top: 3px; font-size: 12px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.dsm-meta-path { font-size: 12px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.dsm-actions { display: flex; align-items: center; gap: 6px; flex: none; flex-wrap: wrap; justify-content: flex-end; }
.dsm-button { appearance: none; height: 28px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; transition: background-color 120ms ease, border-color 120ms ease, opacity 120ms ease; }
.dsm-button:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-layer-1)); border-color: var(--dsw-alias-brand-primary); }
.dsm-button:disabled { opacity: .5; cursor: default; }
.dsm-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dsm-button-primary { background: var(--dsw-alias-brand-primary); border-color: transparent; color: var(--dsw-alias-label-primary-foreground); }
.dsm-button-primary:hover:not(:disabled) { background: var(--dsw-alias-brand-primary); border-color: transparent; opacity: .9; }
.dsm-button-danger { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 40%, transparent); }
.dsm-button-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); border-color: var(--dsw-alias-state-error-primary); }
.dsm-input { width: 100%; box-sizing: border-box; height: 32px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; }
.dsm-input:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dsm-select { cursor: pointer; }
.dsm-chip { display: inline-flex; align-items: center; height: 18px; padding: 0 7px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); font-size: 11px; white-space: nowrap; }
.dsm-chip-online { color: var(--dsw-alias-state-success-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 45%, transparent); }
.dsm-chip-offline { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, transparent); }
.dsm-chip-checking { color: var(--dsw-alias-state-warn-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, transparent); }
.dsm-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; background: var(--dsw-alias-state-idle-primary); }
.dsm-dot-online { background: var(--dsw-alias-state-success-primary); }
.dsm-dot-offline { background: var(--dsw-alias-state-error-primary); }
.dsm-dot-checking { background: var(--dsw-alias-state-warn-primary); }
.dsm-empty { padding: 30px 18px; text-align: center; }
.dsm-empty-title { font-weight: 600; }
.dsm-empty-hint { margin-top: 6px; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.dsm-empty-action { margin-top: 14px; display: flex; justify-content: center; }
.dsm-detail-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.dsm-detail-title { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dsm-detail-head .dsm-actions { margin-left: auto; }
.dsm-detail-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.dsm-sep { opacity: .5; }
.dsm-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px; }
.dsm-metric { padding: 12px 14px; border-radius: 10px; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); min-width: 0; }
.dsm-metric-label { font-size: 11px; letter-spacing: .03em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
.dsm-metric-value { margin-top: 5px; font-size: 17px; font-weight: 600; line-height: 1.3; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.dsm-inspection { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, var(--dsw-alias-border-l1)); }
.dsm-inspection-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 12px 14px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dsm-inspection-head .dsm-card-hint { margin-top: 0; }
.dsm-inspection-head .dsm-actions { margin-left: auto; }
.dsm-inspection-body { padding: 12px 14px 14px; display: flex; flex-direction: column; gap: 12px; }
.dsm-inspection-summary { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.dsm-inspection-categories { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: 8px; }
.dsm-inspection-category { display: flex; align-items: center; gap: 7px; padding: 7px 9px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base)); min-width: 0; }
.dsm-inspection-category-name { font-size: 12px; font-weight: 600; white-space: nowrap; }
.dsm-inspection-category-meta { margin-left: auto; font-size: 11px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.dsm-inspection-clear { font-size: 12px; color: var(--dsw-alias-state-success-primary); }
.dsm-inspection-findings { display: flex; flex-direction: column; gap: 8px; }
.dsm-inspection-finding { display: flex; align-items: flex-start; gap: 9px; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); min-width: 0; }
.dsm-inspection-finding .dsm-chip { flex: none; margin-top: 1px; }
.dsm-inspection-finding-main { min-width: 0; flex: 1; }
.dsm-inspection-finding-title { font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.dsm-inspection-finding-detail { margin: 5px 0 0; padding: 6px 8px; border-radius: 6px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); font-family: var(--ds-font-family-code); font-size: 11px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 110px; overflow: auto; }
.dsm-inspection-footer { display: flex; justify-content: flex-end; }
.dsm-inspection-ai { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base)); }
.dsm-inspection-ai-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 9px 11px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dsm-inspection-ai-title { font-size: 12px; font-weight: 600; }
.dsm-inspection-ai-head .dsm-actions { margin-left: auto; }
.dsm-inspection-ai-body { padding: 9px 11px; max-height: 340px; overflow: auto; }
.dsm-md { font-size: 12.5px; line-height: 1.65; overflow-wrap: anywhere; }
.dsm-md p { margin: 0 0 6px; }
.dsm-md p:last-child { margin-bottom: 0; }
.dsm-md-heading { margin: 10px 0 5px; font-size: 13px; font-weight: 600; }
.dsm-md h1.dsm-md-heading, .dsm-md h2.dsm-md-heading { font-size: 13.5px; }
.dsm-md-list { margin: 4px 0 6px; padding-left: 18px; }
.dsm-md-list li { margin: 2px 0; }
.dsm-md-code { font-family: var(--ds-font-family-code); font-size: 11px; padding: 1px 4px; border-radius: 4px; background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base)); border: 1px solid var(--dsw-alias-border-l1); }
.dsm-md-pre { margin: 6px 0; padding: 8px 10px; border-radius: 7px; background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base)); border: 1px solid var(--dsw-alias-border-l1); overflow: auto; font-family: var(--ds-font-family-code); font-size: 11px; line-height: 1.55; }
.dsm-md-quote { margin: 6px 0; padding: 2px 0 2px 9px; border-left: 3px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); }
.dsm-md-table { margin: 6px 0; border-collapse: collapse; width: 100%; font-size: 11.5px; }
.dsm-md-table th, .dsm-md-table td { border: 1px solid var(--dsw-alias-border-l1); padding: 4px 7px; text-align: left; vertical-align: top; }
.dsm-md-table th { background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base)); font-weight: 600; }
.dsm-md-link { color: var(--dsw-alias-brand-primary); text-decoration: underline; }
.dsm-md-hr { border: 0; border-top: 1px solid var(--dsw-alias-border-l1); margin: 8px 0; }
.dsm-md-cursor { display: inline-block; margin-left: 2px; animation: dsm-md-blink 1s steps(2, start) infinite; }
@keyframes dsm-md-blink { to { visibility: hidden; } }
.dsm-inspection-ai-text { margin: 0; padding: 10px 11px; font-size: 12px; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 320px; overflow: auto; }
.dsm-inspection-subhead { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsm-inspection-subtitle { font-size: 12px; font-weight: 600; }
.dsm-inspection-apps { display: flex; flex-direction: column; gap: 6px; }
.dsm-app-group { display: flex; flex-direction: column; gap: 6px; }
.dsm-app-group-head { display: flex; align-items: baseline; gap: 8px; padding: 4px 1px 2px; }
.dsm-app-classify { background: transparent; border: 0; padding: 2px 4px; font: inherit; font-size: 11px; color: var(--dsw-alias-label-secondary); cursor: pointer; border-radius: 5px; }
.dsm-app-classify:hover { color: var(--dsw-alias-label-primary); text-decoration: underline; }
.dsm-app-group-title { font-size: 11px; font-weight: 600; letter-spacing: 0.02em; color: var(--dsw-alias-label-secondary); }
.dsm-app { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; overflow: hidden; }
.dsm-app-row { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 10px; background: transparent; border: 0; font: inherit; font-size: 12px; color: inherit; cursor: pointer; text-align: left; }
.dsm-app-row:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); }
.dsm-app-row:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.dsm-app-name { font-weight: 600; overflow-wrap: anywhere; }
.dsm-app-metric { color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dsm-app-status { margin-left: auto; font-size: 11px; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 42%; }
.dsm-app-detail { padding: 8px 10px 10px; border-top: 1px solid var(--dsw-alias-border-l1); display: flex; flex-direction: column; gap: 5px; }
.dsm-app-detail-row { display: flex; align-items: baseline; gap: 8px; font-size: 11px; }
.dsm-app-detail-label { flex: none; min-width: 74px; color: var(--dsw-alias-label-secondary); }
.dsm-app-detail-value { min-width: 0; font-family: var(--ds-font-family-code); font-size: 11px; line-height: 1.5; overflow-wrap: anywhere; }
.dsm-app-intro { display: flex; align-items: baseline; gap: 8px; }
.dsm-app-intro-main { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; min-width: 0; }
.dsm-app-intro-text { font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
.dsm-app-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding-top: 2px; }
.dsm-app-result { display: flex; flex-direction: column; gap: 5px; margin-top: 2px; padding: 8px 9px; border-radius: 7px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base)); }
.dsm-app-result-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsm-app-result-text { margin: 0; padding: 6px 8px; border-radius: 6px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); font-family: var(--ds-font-family-code); font-size: 11px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 180px; overflow: auto; }
/* Workbench: three aligned columns — inspection and the application list, the
   selected application, and the terminal — each with its own scroll area. */
.dsm-workbench { display: flex; gap: 12px; align-items: stretch; flex: 1 1 auto; min-height: 0; overflow: hidden; }
.dsm-workbench-list { flex: 0 0 24%; min-width: 200px; min-height: 0; display: flex; flex-direction: column; }
.dsm-workbench-list > .dsm-card { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
.dsm-workbench-list-only .dsm-workbench-list { flex: 1 1 auto; }
.dsm-workbench-app { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.dsm-workbench-app > .dsm-card { flex: 1 1 auto; min-height: 0; overflow: hidden; }
.dsm-workbench-side { flex: 1 1 0; min-width: 280px; min-height: 0; display: flex; flex-direction: column; }
.dsm-workbench-terminal-only .dsm-workbench-side { flex: 0 0 50%; }
.dsm-workbench-side > .dsm-card { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.dsm-workbench-side .dsm-terminal-card { display: flex; flex-direction: column; }
.dsm-workbench-side .dsm-terminal { flex: 1 1 auto; min-height: 0; }
.dsm-workbench-side .dsm-terminal-screen { min-height: 0; }
.dsm-app-panel { display: flex; flex-direction: column; height: 100%; }
.dsm-app-panel-body { display: flex; flex-direction: column; gap: 8px; padding: 12px 14px 14px; flex: 1 1 auto; min-height: 0; overflow-y: auto; }
.dsm-app-panel-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding-bottom: 8px; margin-bottom: 2px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dsm-app-panel-title { font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.dsm-app-panel-status { margin-left: auto; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.dsm-app-group-foot { display: flex; justify-content: center; padding: 6px 0 2px; }
.dsm-app-group-foot::before { content: ''; position: absolute; }
.dsm-app-group-toggle { display: flex; align-items: center; justify-content: center; min-width: 84px; height: 22px; padding: 0 14px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base)); color: var(--dsw-alias-label-secondary); cursor: pointer; transition: background 120ms ease, border-color 120ms ease, color 120ms ease, box-shadow 120ms ease; }
.dsm-app-group-toggle:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, var(--dsw-alias-border-l1)); color: var(--dsw-alias-label-primary); box-shadow: 0 1px 3px color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent); }
.dsm-app-group-toggle:active { transform: translateY(0.5px); }
.dsm-app-group-toggle:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dsm-chevron { display: inline-block; width: 7px; height: 7px; border-right: 1.6px solid currentColor; border-bottom: 1.6px solid currentColor; transform: rotate(45deg) translateY(-2px); transition: transform 180ms ease; }
.dsm-chevron-up { transform: rotate(225deg) translateY(-2px); }
.dsm-app-group .dsm-app-row { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; margin-bottom: 4px; width: 100%; }
.dsm-app-row { cursor: pointer; }
.dsm-switch { position: relative; flex: none; width: 34px; height: 18px; padding: 0; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2, var(--dsw-alias-border-l1)); background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base)); cursor: pointer; transition: background 120ms ease, border-color 120ms ease; }
.dsm-switch-on { background: var(--dsw-alias-state-success-primary, #3fb950); border-color: var(--dsw-alias-state-success-primary, #3fb950); }
.dsm-switch-knob { position: absolute; top: 1px; left: 1px; width: 14px; height: 14px; border-radius: 50%; background: var(--dsw-alias-label-primary-foreground, #fff); transition: transform 120ms ease; }
.dsm-switch-on .dsm-switch-knob { transform: translateX(16px); }
.dsm-switch:disabled { opacity: 0.5; cursor: default; }
.dsm-row-open { cursor: pointer; transition: background 120ms ease; }
.dsm-row-open:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent); }
.dsm-row-open:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.dsm-app-row-active { border-color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 10%, transparent); }

.dsm-app-result-error { color: var(--dsw-alias-state-error-primary); }
.dsm-app-chat { display: flex; flex-direction: column; gap: 7px; flex: 1 1 auto; min-height: 0; margin-top: 8px; padding-top: 10px; border-top: 1px dashed var(--dsw-alias-border-l1); }
.dsm-app-chat-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsm-app-chat-clear { margin-left: auto; background: transparent; border: 0; padding: 2px 4px; font: inherit; font-size: 11px; color: var(--dsw-alias-label-secondary); cursor: pointer; border-radius: 5px; }
.dsm-app-chat-clear:hover { color: var(--dsw-alias-label-primary); text-decoration: underline; }
.dsm-app-chat-log { display: flex; flex-direction: column; gap: 6px; flex: 1 1 auto; min-height: 140px; max-height: none; overflow-y: auto; padding: 2px; }
.dsm-app-chat-message { display: flex; flex-direction: column; gap: 2px; padding: 7px 9px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); }
.dsm-app-chat-user { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent); }
.dsm-app-chat-model { background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base)); }
.dsm-app-chat-role { font-size: 10px; letter-spacing: 0.04em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
.dsm-app-chat-text { font-size: 12px; line-height: 1.6; white-space: pre-wrap; overflow-wrap: anywhere; }
.dsm-app-chat-compose { display: flex; align-items: flex-end; gap: 7px; width: 100%; box-sizing: border-box; }
.dsm-app-chat-input { flex: 1 1 0; width: auto; min-width: 0; height: auto; min-height: 40px; padding: 8px 10px; font: inherit; font-size: 12px; line-height: 1.5; resize: vertical; box-sizing: border-box; }
.dsm-app-chat-error { color: var(--dsw-alias-state-error-primary); }
.dsm-inspection-firewall { display: flex; flex-direction: column; gap: 8px; }
.dsm-inspection-ports { display: flex; flex-direction: column; gap: 6px; }
.dsm-ports-group { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dsm-metric-clickable { cursor: pointer; transition: border-color 120ms ease; }
.dsm-metric-clickable:hover { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, transparent); }
.dsm-metric-clickable:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dsm-metric-label-row { display: flex; align-items: center; gap: 8px; }
.dsm-metric-more { margin-left: auto; font-size: 11px; letter-spacing: 0; text-transform: none; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.dsm-disk-list { max-height: 260px; overflow-y: auto; }
.dsm-metric-sub { margin-top: 3px; font-size: 12px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.dsm-load-row { display: flex; align-items: flex-start; gap: 16px; margin-top: 5px; }
.dsm-load-item { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.dsm-load-value { font-size: 17px; font-weight: 600; line-height: 1.3; font-variant-numeric: tabular-nums; }
.dsm-load-label { font-size: 11px; line-height: 1.4; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.dsm-bar { height: 6px; margin-top: 9px; border-radius: 999px; overflow: hidden; background: color-mix(in srgb, var(--dsw-alias-label-secondary) 16%, transparent); }
.dsm-bar-fill { height: 100%; border-radius: inherit; background: var(--dsw-alias-brand-primary); }
.dsm-bar-warn { background: var(--dsw-alias-state-warn-primary); }
.dsm-bar-error { background: var(--dsw-alias-state-error-primary); }
.dsm-disk-row { display: flex; align-items: center; gap: 14px; padding: 11px 14px; border-top: 1px solid var(--dsw-alias-border-l1); }
.dsm-disk-main { flex: 1; min-width: 0; }
.dsm-disk-mount { font-weight: 600; font-size: 12px; overflow-wrap: anywhere; }
.dsm-disk-percent { flex: none; font-size: 13px; font-weight: 600; font-variant-numeric: tabular-nums; }
.dsm-terminal { display: flex; flex-direction: column; min-height: 380px; }
.dsm-terminal-empty { padding: 26px 18px; display: flex; flex-direction: column; align-items: center; gap: 12px; text-align: center; }
.dsm-terminal-open { display: flex; justify-content: center; }
.dsm-terminal-bar { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); flex-wrap: wrap; }
.dsm-terminal-status { font-size: 12px; font-weight: 600; }
.dsm-terminal-focus { font-size: 11px; padding: 2px 8px; border-radius: 999px; border: 1px dashed color-mix(in srgb, var(--dsw-alias-state-warn-primary) 60%, transparent); color: var(--dsw-alias-state-warn-primary); white-space: nowrap; cursor: pointer; }
.dsm-terminal-focus-on { border-style: solid; border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 50%, transparent); color: var(--dsw-alias-state-success-primary); }
.dsm-terminal-notice { font-size: 12px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.dsm-terminal-actions { margin-left: auto; display: flex; gap: 6px; }
.dsm-terminal-screen { position: relative; flex: 1; min-height: 300px; overflow: auto; padding: 10px 12px; background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base)); }
.dsm-terminal-canvas { display: block; cursor: text; }
.dsm-terminal-screen { cursor: text; }
.dsm-terminal-error { margin-top: 8px; }
.dsm-terminal-input { position: absolute; left: 8px; bottom: 8px; width: 1px; height: 1px; padding: 0; margin: 0; border: 0; opacity: 0; resize: none; overflow: hidden; }
.dsm-terminal-hint { padding: 7px 12px; font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary); border-top: 1px solid var(--dsw-alias-border-l1); }
.dsm-form-card { display: flex; flex-direction: column; }
.dsm-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; padding: 16px; }
.dsm-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.dsm-field-wide { grid-column: 1 / -1; }
.dsm-label { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.dsm-hint { font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.dsm-form-error { padding: 0 16px 4px; font-size: 12px; color: var(--dsw-alias-state-error-primary); }
.dsm-form-actions { display: flex; justify-content: flex-end; gap: 8px; padding: 0 16px 16px; }
.dsm-alert { border-radius: 8px; padding: 10px 12px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 40%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, transparent); }
.dsm-alert-warn { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent); }
.dsm-alert-title { font-weight: 600; font-size: 12px; }
.dsm-alert-detail { margin: 6px 0 0; font-family: var(--ds-font-family-code); font-size: 11px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; opacity: .85; }
/* Server operations chat: conversation, confirmation card, and result cards. */
.dsm-ops-chat { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-base); }
.dsm-ops-chat-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsm-ops-chat-head .dsm-app-chat-clear { margin-left: auto; }
.dsm-ops-chat-empty { padding: 2px 0; }
.dsm-ops-chat-log { display: flex; flex-direction: column; gap: 7px; max-height: 340px; overflow-y: auto; padding: 2px; }
.dsm-ops-chat-msg { display: flex; flex-direction: column; gap: 2px; padding: 7px 9px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); }
.dsm-ops-chat-user { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent); }
.dsm-ops-chat-model { background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base)); }
.dsm-ops-chat-tool { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 7%, transparent); }
.dsm-ops-chat-role { font-size: 10px; letter-spacing: 0.04em; text-transform: uppercase; color: var(--dsw-alias-label-secondary); }
.dsm-ops-chat-body { font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.dsm-ops-chat-pre { margin: 4px 0 0; padding: 7px 8px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base)); font-family: var(--ds-font-family-code); font-size: 11px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 180px; overflow: auto; }
.dsm-ops-proposal { display: flex; flex-direction: column; gap: 6px; padding: 9px 10px; border-radius: 8px; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 55%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, transparent); }
.dsm-ops-proposal-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsm-ops-proposal-title { font-size: 12px; font-weight: 600; }
.dsm-ops-proposal-cmd { display: block; padding: 6px 8px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base)); font-family: var(--ds-font-family-code); font-size: 11px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
/* Audit trail card: recent changes with source, outcome, and command. */
.dsm-audit-list { display: flex; flex-direction: column; gap: 6px; max-height: 280px; overflow-y: auto; padding: 2px; }
.dsm-audit-filters { display: flex; gap: 6px; flex-wrap: wrap; }
.dsm-audit-filter { cursor: pointer; background: transparent; color: inherit; border: 1px solid var(--dsw-alias-border-l1); }
.dsm-audit-filter-active { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
.dsm-audit-entry { display: flex; flex-direction: column; gap: 3px; padding: 6px 8px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); }
.dsm-audit-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.dsm-audit-target { font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; }
/* Secret test rows in the server editor: input plus a test button and verdict. */
.dsm-secret-row { display: flex; gap: 6px; align-items: center; }
.dsm-secret-row .dsm-input { flex: 1 1 auto; min-width: 0; }
.dsm-test-result { margin-top: 2px; overflow-wrap: anywhere; }
.dsm-test-ok { color: var(--dsw-alias-state-success-primary, inherit); }
.dsm-test-fail { color: var(--dsw-alias-state-danger-primary, inherit); }
@media (max-width: 620px) {
  .dsm-header { flex-direction: column; }
  .dsm-header-actions { width: 100%; margin-left: 0; }
  .dsm-form { grid-template-columns: minmax(0, 1fr); }
}
`

    return {
      name: 'dsh-server-manager',
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, DICTIONARY), 'dsh-server-manager: dictionary')
        const t = ctx.locale.bind(NS)
        const Page = createPage(ctx)
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 40,
          locale: NS,
          label: () => t('panel.title'),
        }, PanelIcon))
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, Page))
      },
    }
  }
})
