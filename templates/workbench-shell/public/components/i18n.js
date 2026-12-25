// Shared Chinese error codes & enum display dictionaries (§1.4 & §4)
// Copied identically to public/i18n.js (verified by unit test).
// Platform/line/domain-specific labels live in rules/labels.default.json (merged via registerDynamicLabels).

export const ERROR_CODES_ZH = {
  SYNC_LOGIN_LOST: { text: 'ego-lite 里的平台登录态失效了', action: '在 ego-lite 中续签登录' },
  EGO_BROWSER_NOT_INSTALLED: {
    text: '未检测到 ego-lite，已自动切换备用登录通道；优先使用 ego-lite 复用登录态更方便',
    action: '下载 ego-lite',
  },
  EGO_BROWSER_NOT_REACHABLE: {
    text: '检测到 ego-lite 已安装，但当前工作台进程看不到它',
    action: '在运维页点击「重新探测依赖」',
  },
  EGO_BROWSER_NOT_RUNNING: {
    text: '检测到已安装 ego-lite 但当前未启动，请先打开 ego-lite 后重试',
    action: '打开 ego-lite 或临时切备用通道',
  },
  EGO_BROWSER_TIMEOUT: {
    text: '连接 ego-lite 超时，已自动断开当前会话防止串包',
    action: '确认 ego-lite 正常后重试',
  },
  EGO_BROWSER_DESYNC: {
    text: 'ego-lite 会话响应错位，已自动断开保护',
    action: '重新点击操作即可',
  },
  SYNC_CAPTCHA: { text: '平台弹了安全验证，已自动暂停 24 小时', action: '等恢复，不要反复登录或试跑' },
  SYNC_RISK_CODE: { text: '平台返回了风控提示，已自动暂停 24 小时', action: '等恢复，不要反复登录或试跑' },
  SYNC_PARSE_ERROR: { text: '平台页面结构变了，读不出数据', action: '通知研发更新解析规则；可解除暂停后试跑确认' },
  SYNC_NETWORK: { text: '网络不通或平台超时', action: '检查网络后解除暂停并试跑' },
  SYNC_PROFILE_BUSY: { text: '该平台的 ego-lite 采集会话正被占用（可能正在同步或续签）', action: '稍等几分钟再试' },
  SYNC_GRAY_GATE_BLOCKED: { text: '灰度保护：前一个平台还没稳定满 24 小时', action: '等待' },
  SYNC_BREAKER_OPEN: { text: '同步处于暂停中', action: '看暂停原因' },
  SYNC_DAILY_CAP: { text: '今天的采集条数到上限了', action: '明天自动继续' },
  SYNC_CONFIG_MISSING: { text: '采集配置不完整（如主号 ID 没填）', action: '通知研发补配置' },
  SYNC_NOT_ENABLED: { text: '该平台尚未在知识库配置中启用', action: '灰度观察中' },
  SYNC_DRY_RUN_COOLDOWN: { text: '30 分钟内已经试跑过', action: '稍后再试' },
  LOGIN_SESSION_ACTIVE: { text: '已经有一个 ego-lite 登录会话开着', action: '先完成或取消那个会话' },
  LOGIN_SESSION_EXPIRED: { text: 'ego-lite 登录标签页已超过 5 分钟自动关闭', action: '重新点「复用 ego-lite / 扫码登录」' },
  LOGIN_NOT_DETECTED: { text: '还没检测到登录', action: '确认已在 ego-lite 标签页完成扫码确认，再点「我已扫码，验证登录」' },
  BREAKER_RESET_FORBIDDEN: { text: '这类暂停需要等满 24 小时', action: '等待' },
  FRONTMATTER_INVALID: { text: '有一篇笔记的属性格式不对', action: '在本地笔记里修正，或交给研发' },
  DEAD_LETTER: { text: '一条内容入库失败', action: '重试' },
  KB_OFFLINE: { text: '知识库连不上', action: '查看知识库引擎卡片' },
  KB_NOT_CONFIGURED: { text: '尚未配置知识库路径或服务地址', action: '在配置中绑定笔记库或服务' },
  KB_TOKEN_MISSING: { text: '工作台缺少知识库通行证文件', action: '检查本机通行证路径' },
  KB_TOKEN_PERMS_INVALID: { text: '知识库通行证文件权限不是仅本人可读', action: '修正文件权限为 0600' },
  ACTION_RUNNING: { text: '同样的操作正在进行', action: '等它完成' },
  READONLY: { text: '当前为只读模式，无法执行写操作', action: '切换管理员登录' },
  INVALID_PLATFORM: { text: '不支持的平台参数', action: '检查所选平台' },
  INVALID_REQUEST: { text: '请求参数不合法', action: '检查填写内容后重试' },
  CONFLICT: { text: '状态冲突或已被修改，请刷新后重试', action: '刷新页面' },
  WORK_NOT_IN_IDEA: { text: '作品已进入制作或后续阶段，不能按新选题派单', action: '刷新队列确认当前状态' },
  DEEP_QUOTA_EXHAUSTED: { text: '今日深查配额已用完或已为末班自动检测保留', action: '等待 22:00 后或明日恢复' },
  UNDO_NOT_AVAILABLE: { text: '该作品没有可撤销的自动确认记录', action: '如需调整请手动修改作品状态' },
  FORBIDDEN_SCOPE: { text: '该条目涉及本机受限内容，工作台无权处理', action: '请在终端处理' },
  NOT_FOUND: { text: '找不到对应记录', action: '刷新页面' },
  PROXY_CONFIRM_REQUIRED: { text: '该视觉模型需要境外代理网络，请确认后再切换', action: '确认或换国内模型' },
  VIDEO_AI_UNAVAILABLE: { text: '当前未启用视频理解引擎', action: '在配置中开启视频理解适配器' },
  VIDEO_MODE_DEPS_NOT_READY: { text: '依赖体检未通过，已保持原来的模式不变', action: '按提示修复后重试' },
  VIDEO_MODE_NOT_HYBRID: { text: '当前不是「日常离线 + 重点深看」模式，关键词不会生效', action: '先切换到「日常离线 + 重点深看」模式' },
  REPAIR_RUNNING: { text: '已有修复任务正在进行中，请稍候', action: '等待完成' },
  OLLAMA_NOT_INSTALLED: { text: '本机还没有安装 Ollama', action: '查看安装方法' },
  FRAMES_UNAVAILABLE: { text: '这条视频没有可用画面（可能来自手动导入），暂时无法深看', action: '查看原视频' },
  NOT_VIDEO: { text: '该条素材不是视频，不需要深度看片', action: '直接转选题' },
  PRIVATE_EGRESS_FORBIDDEN: { text: '私密内容仅允许本机处理，禁止发往云端模型', action: '保持本机处理' },
  PRIVATE_CLOUD_CONFIRM_REQUIRED: { text: '开启私密库云端深看需要你的二次确认', action: '确认后保存' },
  VIDEO_BACKEND_BREAKER_OPEN: { text: '深度看片模型连续出错，已暂停 1 小时', action: '切回免梯子方案' },
  KEYFRAMES_FAILED: { text: '视频关键画面提取出错，已保留语音文字', action: '检查基础组件' },
  FRAME_PACK_WRITE_FAILED: { text: '视频关键帧归档写入失败，文档本身已正常入库', action: '检查网盘连接' },
  DEEP_WATCH_EVIDENCE_FAILED: { text: '深度看片有部分时间戳未对上，已自动过滤', action: '按需复核' },
  DEEP_WATCH_FAILED: { text: '深度看片未完成，已保留视听时间轴底稿', action: '稍后重试' },
  CONFIG_DEPRECATED_KEY: { text: '配置里含旧版收藏夹名称字段，已自动忽略', action: '标记已处理' },
  CLI_NOT_INSTALLED: { text: '本机未安装该命令行工具', action: '改用其他模型或查看说明' },
  CLI_AUTH_REQUIRED: { text: '本机命令行工具登录已过期', action: '在终端重新登录后重试' },
  CLI_TIMEOUT: { text: '本机命令行工具识图超时', action: '检查代理后重试' },
  CLI_SANDBOX_UNAVAILABLE: { text: '当前系统不支持隔离沙箱，已阻止命令行模型运行', action: '改用其他模型或模式 A' },
  COMPILER_BAD_JSON: { text: '内容整理输出格式异常，系统将自动延迟重试', action: '等待自动重试或点重试' },
  COMPILER_TIMEOUT: { text: '内容编译耗时超时，系统将自动延迟重试', action: '等待自动重试或点重试' },
  COMPILER_AUTH_MISSING: { text: '模型网关鉴权未就绪', action: '检查本机密钥配置' },
  COMPILER_BUDGET_WARN: { text: '本月模型编译预估费用达到提醒线', action: '了解即可' },
  COMPILER_NO_KEY: { text: '未配置模型编译密钥', action: '检查本机网关配置' },
  COMPILER_PROVENANCE_FAILED: { text: '部分摘要的原文出处核对未完全对齐，已保留草稿待审', action: '了解即可或标为已处理' },
  PREFLIGHT_MISSING: { text: '缺少启动自检状态文件', action: '运行自检修复' },
  PREFLIGHT_STALE: { text: '本机推理环境版本有变化，建议重跑自检', action: '运行自检修复' },
  DB_SIZE_MAINTENANCE: { text: '知识库数据库体积达到维护提醒阈值', action: '按需清理维护' },
  SPOOL_REJECTED: { text: '离线缓存空间达到上限，已保护本机磁盘', action: '检查网盘连接后清理' },
  ASSETS_QUOTA: { text: '本机图片热缓存达到配额上限', action: '系统将自动清理旧缓存' },
  ONNX_BUDGET_EXCEEDED: { text: '向量推理内存达到保护阈值', action: '系统将自动释放内存' },
  DICT_REBUILD: { text: '分词词典已更新并触发索引重建', action: '了解即可' },
  DROPZONE_QUARANTINED: { text: '有一份待导入文件未通过格式校验，已隔离保护', action: '检查待导入文件' },
  NAS_OFFLINE: { text: '网盘挂载暂时不可达，写入已转入本机缓冲', action: '检查网盘挂载' },
  WX_BREAKER_OPEN: { text: '文章抓取触发防风控保护，已暂停', action: '稍后自动恢复' },
  LEASE_EXPIRED: { text: '后台处理超时已被系统回收并重新排队', action: '稍候查看' },
  INTERNAL: { text: '处理时遇到临时异常', action: '点击重试或查看技术详情' },
  VIDEO_NOT_IN_KB: { text: '这条视频尚未进入收藏夹，请先收藏或使用一键入库', action: '去一键入库' },
  INVALID_URL: { text: '没识别到有效的 http/https 链接，请检查后重试', action: '检查链接后重试' },
  MEDIA_URL_INVALID: { text: '没识别到有效的音视频链接，请确认链接完整', action: '检查链接后重试' },
  URL_SSRF_BLOCKED: { text: '该链接指向本机或内网地址，已安全拦截', action: '请粘贴公开网页链接' },
  YTDLP_NOT_INSTALLED: { text: '本机还没安装免费开源的 yt-dlp 工具，装好后即可提取该站点', action: '查看安装命令' },
  YTDLP_VERSION_TOO_OLD: { text: '本机 yt-dlp 版本偏旧，建议更新以兼容更多站点', action: '升级 yt-dlp' },
  YTDLP_UNSUPPORTED: { text: '该网站暂不支持自动提取音视频', action: '换其他平台链接' },
  YTDLP_TIMEOUT: { text: '音视频提取超时，系统会自动重试', action: '稍后刷新查看' },
  YTDLP_EXTRACT_FAILED: { text: '音视频提取暂时失败，可稍后重试', action: '重试' },
  MEDIA_TOO_LARGE: { text: '该音视频文件超过单条大小上限，已跳过保护磁盘', action: '换较短视频' },
  MEDIA_PROXY_REQUIRED: { text: '该境外站点需要本机开启代理网络后才能提取', action: '检查代理后重试' },
  MEDIA_EGO_REQUIRED: { text: '该平台链接需要先打开 ego-lite 浏览器复用登录态', action: '打开 ego-lite' },
  MEDIA_LOGIN_REQUIRED: { text: '该内容需要登录原平台才能访问，请在 ego-lite 登录后重试', action: '去 ego-lite 登录' },
  MEDIA_URL_DAILY_CAP: { text: '今日音视频一键入库已达每日安全上限，明天自动恢复', action: '明天继续' },
  COMPILER_DEGRADED: { text: '超长内容已按兜底模式保留正文，AI 会在后续补全提炼', action: '了解即可' },
  KB_ERROR: { text: '知识库返回临时异常', action: '稍后重试' },
  KEYFRAMES_DEFERRED_MEMORY: { text: '关键画面提取排队中（内存紧张），稍后自动补上，语音文字不受影响', action: '无需操作，自动重试' },
  KEYFRAMES_DEFERRED_PRESSURE: { text: '关键画面提取排队中（系统繁忙），稍后自动补上，语音文字不受影响', action: '无需操作，自动重试' },
  KEYFRAMES_DEFERRED_RENDER_ACTIVE: { text: '关键画面提取排队中（正在出片），稍后自动补上，语音文字不受影响', action: '无需操作，自动重试' },
  KEYFRAMES_DEFERRED_HEAVY_BUSY: { text: '关键画面提取排队中（重型任务排队），稍后自动补上，语音文字不受影响', action: '无需操作，自动重试' },
  OCR_DEFERRED_MEMORY: { text: '画面文字提取排队中（内存紧张），稍后自动补上，语音文字不受影响', action: '无需操作，自动重试' },
  OCR_DEFERRED_PRESSURE: { text: '画面文字提取排队中（系统繁忙），稍后自动补上，语音文字不受影响', action: '无需操作，自动重试' },
  OCR_DEFERRED_RENDER_ACTIVE: { text: '画面文字提取排队中（正在出片），稍后自动补上，语音文字不受影响', action: '无需操作，自动重试' },
  OCR_DEFERRED_HEAVY_BUSY: { text: '画面文字提取排队中（重型任务排队），稍后自动补上，语音文字不受影响', action: '无需操作，自动重试' },
  DETECT_BREAKER_OPEN: { text: '该平台检测触发掉登或风控，已静默暂停 24 小时', action: '等恢复或在 ego-lite 重新登录' },
  DETECT_SELECTOR_STALE: { text: '平台创作者后台结构可能已改版，暂未能读取列表', action: '不影响其他平台，可通知研发更新解析' },
  HTTP_FALLBACK_EGO: { text: '官方接口不可用，已自动降级改用 ego-lite 后台查询', action: '保持 ego-lite 登录或配置白名单' },
  HEARTBEAT_STALE: { text: '定时任务心跳已超过约定周期未更新', action: '检查对应定时任务是否停跑或执行卡住' },
  HEARTBEAT_NEVER_REPORTED: { text: '已登记的定时任务尚未收到首次成功心跳', action: '确认定时任务已启用并完成首次上报' },
  HEARTBEAT_ERROR: { text: '定时任务最近一次运行上报了异常状态', action: '查看任务执行记录并排查失败原因' },
  SOURCE_ONLY_PLATFORM: { text: '该平台仅作选题来源，不支持自动建题、状态推进或草稿预填', action: '请转入分发平台或由本人独立手写' },
};

export function describeCodeZh(code) {
  if (!code) return '未知问题';
  const hit = ERROR_CODES_ZH[code];
  if (hit) return hit.text;
  return `出现了未登记的问题（代码 ${code}）`;
}

export function suggestActionZh(code) {
  if (!code) return '请刷新重试';
  const hit = ERROR_CODES_ZH[code];
  return hit ? hit.action : '截图发群里';
}

// 通用平台字典；各业务平台名由 rules/labels.default.json + user/labels.json 动态注入
export const PLATFORM_LABELS = {
  youtube: 'YouTube',
  podcast: '播客',
  web_media: '全网音视频',
};

export const MEDIA_TIER_LABELS = {
  0: '仅元数据',
  1: '原生字幕',
  2: '纯音频转写',
  3: '视频深看',
};

export const INGEST_JOB_STATE_LABELS = {
  QUEUED: '排队中',
  FETCHING: '拉取中',
  FETCHED: '已拉取',
  MEDIA_PROCESSED: '处理中',
  COMPILED: '提炼完成',
  INDEXED: '已入库',
  DEAD_LETTER: '失败待重试',
};

export const WORK_STATUS_LABELS = {
  idea: '选题中',
  planned: '选题中',
  draft: '草稿中',
  drafting: '生产中',
  draft_ready: '草稿就绪',
  ready: '草稿就绪',
  awaiting_publish: '待人工发布',
  scheduled: '定时待发',
  published: '已上线',
  restricted: '限流异常',
  archived: '已归档',
};

export const COMPLIANCE_LEVEL_LABELS = {
  green: '绿灯通过',
  yellow: '黄灯提醒',
  red: '红灯拦截',
  pass: '通过',
  warn: '黄灯提醒',
  fail: '红灯拦截',
  unchecked: '待检测',
  pending: '待检测',
};

export const QUESTION_STATUS_LABELS = {
  todo: '待撰写',
  drafting: '撰写中',
  draft_ready: '草稿就绪',
  answered: '已回答',
  skip: '已跳过',
  skipped: '已跳过',
  paused: '已暂停',
};

export const LEAD_STATUS_LABELS = {
  new: '待跟进',
  open: '待跟进',
  copied: '已复制待回',
  replied: '已回复',
  converted: '已转化',
  ignored: '已忽略',
  escalated: '待人工升级',
};

export const LEAD_INTENT_LABELS = {
  traffic_cost: '问流量成本',
  anti_piracy: '问防盗交付',
  ai_reading: '问AI资料整理',
  keyword: '扣关键词',
  other: '其他意向',
};

export const LEAD_KIND_LABELS = {
  comment: '评论',
  dm: '私信',
  mention: '提及',
};

export const LOGIN_SESSION_STATE_LABELS = {
  starting: '正在打开窗口',
  open: '等待扫码',
  verifying: '正在验证',
  verified: '登录成功',
  failed: '打开失败',
  closed: '已取消',
  expired: '已超时',
  none: '无',
};

export const BREAKER_STATE_LABELS = {
  closed: '正常',
  open: '已暂停',
  half_open: '试探恢复中',
};

export const SYNC_RUN_STATUS_LABELS = {
  ok: '成功',
  partial: '部分完成',
  failed: '失败',
  breaker_open: '暂停中跳过',
  gray_blocked: '灰度保护跳过',
  cap_reached: '已达上限',
  not_ready: '未就绪跳过',
  running: '进行中',
};

export const ALERT_VISIBILITY_LABELS = {
  public: '公开可见',
  private_or_unknown: '仅终端可查',
};

export const ALERT_SEVERITY_LABELS = {
  info: '提示',
  warn: '警告',
  error: '严重',
};

export const KB_STATE_LABELS = {
  ok: '正常',
  degraded: '降级',
  offline: '离线',
  unconfigured: '未配置',
  done: '已同步',
  synced: '已同步',
  pending: '待补发',
  failed: '失败',
  none: '未回流',
  closed: '正常',
  open: '已暂停',
};

export const SOURCE_LABELS = {
  web: '网页剪藏',
  wechat: '微信文章',
  manual_note: '手动沉淀',
  youtube: 'YouTube',
  podcast: '播客',
  web_media: '全网音视频',
  obsidian: '本地笔记',
  kb: '知识库',
  wiki: '知识卡片',
};

export const LINE_LABELS = {
  default: '常规内容',
  unknown: '未分类',
};

export const ACTION_LABELS = {
  faults_read: '巡检全局状态',
  sync_status_read: '查看采集通道',
  login_start: '打开扫码窗口',
  login_status: '查看扫码状态',
  login_verify: '验证扫码登录',
  login_cancel: '取消扫码窗口',
  open_url: '在 ego-lite 打开链接',
  breaker_reset: '解除同步暂停',
  sync_dry_run: '试跑一次同步',
  alerts_read: '读取提醒列表',
  alert_ack: '标记提醒已处理',
  alert_ack_all: '批量标记提醒已处理',
  jobs_read: '查看入库失败任务',
  job_replay: '重试入库任务',
  jobs_replay_all: '批量重试入库任务',
  import: '刷新台账与题池',
  outbox_retry_all: '重试离线补发队列',
  work_record_live: '回填上线信息',
  work_check: '检测单条作品合规',
  check_all: '全部重新检测',
  work_reschedule: '调整排期日期',
  qa_status: '更新问答状态',
  lead_add: '手动新增线索',
  lead_status: '更新线索状态',
  inspiration_ignore: '标记灵感暂不采纳',
  video_mode_switch: '切换视频理解模式',
  video_keywords_switch: '更新重点深看关键词',
  video_repair: '视频依赖修复',
  deep_watch_request: '深度看片拆解',
  deep_watch_url: '按链接点名深度看片',
  media_ingest_url: '全网音视频一键入库',
  attention_read: '刷新提醒中心',
  red_check_schedule_update: '修改合规自动巡检时间',
  red_check_auto: '定时合规自动复检',
  work_review_archive: '更新复盘留档状态',
  auto_sync: '后台自动增量同步',
  metrics_followers: '更新平台粉丝统计',
  inspiration_auto_pick: 'AI 自动精选转选题',
  title_truncated: '转选题标题按规范截断',
  title_too_short: '转选题标题短于平台下限',
  inspiration_gap_fill: '每日缺口自动补位',
  inspiration_gap_unfillable: '每日缺口无可补选题',
  gap_fill_schedule_update: '修改每日缺口补位时间',
  publish_detect: '定时检测已发布作品',
  publish_detect_manual: '手动确认今日已发',
  daily_publish_settlement: '午夜未发布结算',
  work_auto_published: '自动确认作品上线',
  undo_by_user: '撤销自动确认上线',
  work_edit_window_open: '进入二次编辑窗口',
  edit_window_remote_missing: '编辑窗口期内远端列表未见作品',
  publish_detect_breaker: '发布检测风控熔断',
  publish_detect_unmatched: '未匹配作品静默记录',
  publish_detect_http_fallback: '官方接口降级浏览器检测',
  publish_detect_selector_stale: '平台后台页面结构变化',
  work_dispatched: '派单给内容 Bot',
  heartbeat_mark: '上报定时任务心跳',
  heartbeat_remove: '移除定时任务心跳',
  auto_reconcile_works: '台账自动对账',
  ledger_merge_canonical_work: '台账合并关联已有作品',
  merge_duplicate_work: '合并重复待发作品',
};

export const RULE_LABELS = {
  ASSET_RESOLVED: '素材路径解析',
  COVER_PRESENT: '封面图完备性',
  COVER_RATIO: '封面尺寸与比例',
  COVER_SAFE_AREA: '封面安全区',
  TITLE_LEN: '标题字数规范',
  PLATFORM_FORBIDDEN: '平台专属禁词',
  REDIRECT_REDLINE: '站外跳转指引',
  WEALTH_REDLINE: '涉传及夸大收益',
  AD_REDLINE: '高危宣传用语',
  PRIVACY_REDLINE: '隐私与凭据泄露',
  AD_WARNING: '宣传用语复核',
  BRAND_WARNING: '品牌口径复核',
  IMAGE_OCR_REDLINE: '封面与配图文字',
  PRICE_REDLINE: '己方报价红线检查',
  CONTACT_REDLINE: '联系方式与外链红线',
  INDUCE_REDLINE: '诱导互动词检查',
  VIDEO_FASTSTART: '视频快速起播校验',
  VIDEO_SPEC: '视频分辨率与编码规格',
  CHAPTERS: '视频章节（时间戳）',
  WECHAT_DE_ZHIHU: '公众号去知乎化检查',
  WECHAT_COVER_SPEC: '公众号封面比例与尺寸检查',
  WECHAT_TITLE_DIGEST: '公众号标题与摘要长度检查',
  WECHAT_HTML_UNSAFE: '公众号 HTML 安全标签检查',
  WECHAT_HTML_INLINE_STYLE: '公众号全行内样式检查',
  WECHAT_DOUBLE_H1: '公众号禁正文双标题检查',
  WECHAT_MD_RESIDUAL: '公众号 Markdown 语法残留检查',
  WECHAT_MOBILE_SHORT_PARA: '公众号手机端短段体验检查',
  WECHAT_PARA_PUNCTUATION: '公众号段末语气标点保真检查',
  WECHAT_IMAGE_INTEGRITY: '公众号配图与占位符完整性检查',
  WECHAT_NO_EXT_LINK: '公众号禁外部超链接检查',
  WECHAT_INDUCE_AND_LIMITS: '公众号禁利诱极限词检查',
  SRC_SCHEMA_INVALID: '来源登记格式校验',
  SRC_HASH_MISMATCH: '来源登记与正文哈希核对',
  SRC_MOTHER_DEPLATFORM_REQUIRED: '内部母稿去平台化确认',
  SRC_SENSITIVITY_BLOCKED: '来源敏感级别授权拦截',
  SRC_FACT_OR_PRIVACY_VIOLATION: '事实核查与待核标记校验',
  SRC_PRIVACY_LEAK: '来源登记隐私与密钥泄露拦截',
};

export const SOURCE_REGISTRY_STATE_LABELS = {
  registered: '已登记来源',
  pending: '来源待核验',
  source_only: '仅作选题来源',
  headline: '首条头条',
  sub: '次条图文',
};

export const PUBLISH_DETECT_STATUS_LABELS = {
  ok: '正常',
  ok_no_items: '正常（暂无新稿）',
  degraded: '降级',
  no_mid: '未填写账号 ID，暂未启用',
  no_credentials: '未配置凭证，暂未启用',
  publish_flow_unsupported: '群发方式不覆盖自动检测',
  ego_not_installed: '未安装 ego-lite',
  ego_not_reachable: '已安装但工作台进程看不到，请重新探测依赖',
  ego_not_running: 'ego-lite 未启动',
  deep_quota_exhausted: '深查配额已用完或已为末班保留',
  breaker_open: '触发风控或掉登，已暂停 24 小时',
  login_lost: '平台掉登，请在 ego-lite 重新登录',
  risk_blocked: '触发平台风控，已暂停 24 小时',
  selector_stale: '平台后台结构变化，待更新规则',
  slot_missed: '通道未检出（机器休眠或服务未运行）',
  unmatched_remote: '远端有稿但没匹配上',
  overdue: '确认未发（逾期）',
  disabled: '未启用',
  unsupported_os: '当前系统暂不支持自动检测',
};

export function labelPublishDetectStatus(code) {
  if (!code) return '未知状态';
  return PUBLISH_DETECT_STATUS_LABELS[code] || '未知状态';
}

export const VIDEO_MODE_LABELS = {
  offline_ocr: '免费离线',
  hybrid_watch: '日常离线 + 重点深看',
  full_video_ai: '全部深看',
};

export const VIDEO_EGRESS_LABELS = {
  local: '本机免费',
  cloud_cn: '免梯子直连',
  cloud_overseas: '需境外网络',
};

export const VIDEO_INPUT_LABELS = {
  frames: '关键帧',
  video: '整段视频',
};

export const VIDEO_BACKEND_KIND_LABELS = {
  local_cli: '本机 CLI 订阅',
  openai_compat: '兼容接口',
  ollama: '本机免费离线',
  gemini: '原生视频',
};

export const VIDEO_CHECK_LABELS = {
  ffmpeg_fps_mode: '视频抽帧工具',
  ffprobe: '视频时长检测',
  ocr_engine: '画面文字识别',
  whisper_model: '语音转写模型',
  backend_reachable: '模型网关连通',
  backend_key: '服务访问密钥',
  backend_vision_handshake: '识图能力握手',
  ollama_memory: '本机可用内存',
  ollama_model: '本机视觉模型',
  cli_installed: '本机命令行工具',
  cli_auth: '工具登录状态',
};

export const VIDEO_REPAIR_ACTION_LABELS = {
  recheck: '重新检测',
  clean_temp: '清理临时文件',
  fetch_models: '下载缺失组件',
  ollama_pull: '下载本机视觉模型',
  install_hint: '查看安装方法',
};

export const DEEP_WATCH_STATE_LABELS = {
  none: '未深看',
  queued: '排队中',
  done: '已拆解',
  failed: '失败',
  queued_refetch: '等今晚补抓视频',
};

export const DEEP_WATCH_RESULT_MESSAGES = {
  queued: '已加入深看队列，几分钟后可在知识库里看到分镜和步骤',
  queued_tomorrow: '今天的深看次数用完了，明天 0 点后自动处理',
  queued_refetch: '这条视频的画面已过期，今晚 2 点采集时会补抓后自动拆解',
  already_queued: '这条视频已经在深看队列中，请稍候',
  frames_unavailable: '这条视频没有可用画面（可能来自手动导入），暂时无法深看',
  not_video: '该条素材不是视频，暂时不支持深度看片',
};

export const VIDEO_STATUS_LABELS = {
  green: '就绪',
  orange: '需注意',
  red: '不可用',
  uninstalled: '未安装',
};

export const VIDEO_EFFORT_LABELS = {
  low: '低（省时）',
  medium: '中（推荐）',
  high: '高（精细）',
};

export const VIDEO_PRIVATE_POLICY_LABELS = {
  local_offline: '仅本机离线（默认）',
  local_ollama: '本机 Ollama 离线深看',
  allow_cloud_opt_in: '允许云端深看（需确认）',
};

export const EDIT_WINDOW_STATE_LABELS = {
  '': '复盘留档',
  editable: '可二次编辑',
  draft_prepared: '已改稿存草稿待发',
  published_locked: '已过审锁窗',
  expired: '已超编辑时限',
  unsupported: '平台不支持重编',
};

/**
 * 动态注入 rules/labels.default.json + user/labels.json 里的业务平台/业务线/规则标签。
 */
export function registerDynamicLabels(bundle) {
  if (!bundle || typeof bundle !== 'object') return;
  if (bundle.platforms && typeof bundle.platforms === 'object') {
    Object.assign(PLATFORM_LABELS, bundle.platforms);
  }
  if (bundle.sources && typeof bundle.sources === 'object') {
    Object.assign(SOURCE_LABELS, bundle.sources);
  }
  if (bundle.lines && typeof bundle.lines === 'object') {
    Object.assign(LINE_LABELS, bundle.lines);
  }
  if (bundle.actions && typeof bundle.actions === 'object') {
    Object.assign(ACTION_LABELS, bundle.actions);
  }
  if (bundle.rules && typeof bundle.rules === 'object') {
    Object.assign(RULE_LABELS, bundle.rules);
  }
  if (bundle.publishDetectStatus && typeof bundle.publishDetectStatus === 'object') {
    Object.assign(PUBLISH_DETECT_STATUS_LABELS, bundle.publishDetectStatus);
  }
}
