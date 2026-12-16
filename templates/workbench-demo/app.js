/* 由 templates/workbench-demo/build.mjs（2.0）生成，请勿手改。
 * 源码：templates/workbench-shell/public/components/*.js + templates/workbench-demo/src/demo-main.js */
(function () {
  'use strict';

  /* ===== components/i18n.js ===== */
  // Shared Chinese error codes & enum display dictionaries (§1.4 & §4)
  // Copied identically to public/i18n.js (verified by unit test).
  // Platform/line/domain-specific labels live in rules/labels.default.json (merged via registerDynamicLabels).

  const ERROR_CODES_ZH = {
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
  };

  function describeCodeZh(code) {
    if (!code) return '未知问题';
    const hit = ERROR_CODES_ZH[code];
    if (hit) return hit.text;
    return `出现了未登记的问题（代码 ${code}）`;
  }

  function suggestActionZh(code) {
    if (!code) return '请刷新重试';
    const hit = ERROR_CODES_ZH[code];
    return hit ? hit.action : '截图发群里';
  }

  // 通用平台字典；各业务平台名由 rules/labels.default.json + user/labels.json 动态注入
  const PLATFORM_LABELS = {
    youtube: 'YouTube',
    podcast: '播客',
    web_media: '全网音视频',
  };

  const MEDIA_TIER_LABELS = {
    0: '仅元数据',
    1: '原生字幕',
    2: '纯音频转写',
    3: '视频深看',
  };

  const INGEST_JOB_STATE_LABELS = {
    QUEUED: '排队中',
    FETCHING: '拉取中',
    FETCHED: '已拉取',
    MEDIA_PROCESSED: '处理中',
    COMPILED: '提炼完成',
    INDEXED: '已入库',
    DEAD_LETTER: '失败待重试',
  };

  const WORK_STATUS_LABELS = {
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

  const COMPLIANCE_LEVEL_LABELS = {
    green: '绿灯通过',
    yellow: '黄灯提醒',
    red: '红灯拦截',
    pass: '通过',
    warn: '黄灯提醒',
    fail: '红灯拦截',
    unchecked: '待检测',
    pending: '待检测',
  };

  const QUESTION_STATUS_LABELS = {
    todo: '待撰写',
    drafting: '撰写中',
    draft_ready: '草稿就绪',
    answered: '已回答',
    skip: '已跳过',
    skipped: '已跳过',
    paused: '已暂停',
  };

  const LEAD_STATUS_LABELS = {
    new: '待跟进',
    open: '待跟进',
    copied: '已复制待回',
    replied: '已回复',
    converted: '已转化',
    ignored: '已忽略',
    escalated: '待人工升级',
  };

  const LEAD_INTENT_LABELS = {
    traffic_cost: '问流量成本',
    anti_piracy: '问防盗交付',
    ai_reading: '问AI资料整理',
    keyword: '扣关键词',
    other: '其他意向',
  };

  const LEAD_KIND_LABELS = {
    comment: '评论',
    dm: '私信',
    mention: '提及',
  };

  const LOGIN_SESSION_STATE_LABELS = {
    starting: '正在打开窗口',
    open: '等待扫码',
    verifying: '正在验证',
    verified: '登录成功',
    failed: '打开失败',
    closed: '已取消',
    expired: '已超时',
    none: '无',
  };

  const BREAKER_STATE_LABELS = {
    closed: '正常',
    open: '已暂停',
    half_open: '试探恢复中',
  };

  const SYNC_RUN_STATUS_LABELS = {
    ok: '成功',
    partial: '部分完成',
    failed: '失败',
    breaker_open: '暂停中跳过',
    gray_blocked: '灰度保护跳过',
    cap_reached: '已达上限',
    not_ready: '未就绪跳过',
    running: '进行中',
  };

  const ALERT_VISIBILITY_LABELS = {
    public: '公开可见',
    private_or_unknown: '仅终端可查',
  };

  const ALERT_SEVERITY_LABELS = {
    info: '提示',
    warn: '警告',
    error: '严重',
  };

  const KB_STATE_LABELS = {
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

  const SOURCE_LABELS = {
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

  const LINE_LABELS = {
    default: '常规内容',
    unknown: '未分类',
  };

  const ACTION_LABELS = {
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

  const RULE_LABELS = {
    ASSET_RESOLVED: '素材路径解析',
    COVER_PRESENT: '封面图完备性',
    COVER_RATIO: '封面尺寸与比例',
    COVER_SAFE_AREA: '封面安全区',
    TITLE_LEN: '标题字数规范',
    PRICE_REDLINE: '己方报价红线检查',
    CONTACT_REDLINE: '联系方式与外链红线',
    INDUCE_REDLINE: '诱导互动词检查',
    VIDEO_FASTSTART: '视频快速起播校验',
    VIDEO_SPEC: '视频分辨率与编码规格',
    CHAPTERS: '视频章节（时间戳）',
  };

  const PUBLISH_DETECT_STATUS_LABELS = {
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

  function labelPublishDetectStatus(code) {
    if (!code) return '未知状态';
    return PUBLISH_DETECT_STATUS_LABELS[code] || '未知状态';
  }

  const VIDEO_MODE_LABELS = {
    offline_ocr: '免费离线',
    hybrid_watch: '日常离线 + 重点深看',
    full_video_ai: '全部深看',
  };

  const VIDEO_EGRESS_LABELS = {
    local: '本机免费',
    cloud_cn: '免梯子直连',
    cloud_overseas: '需境外网络',
  };

  const VIDEO_INPUT_LABELS = {
    frames: '关键帧',
    video: '整段视频',
  };

  const VIDEO_BACKEND_KIND_LABELS = {
    local_cli: '本机 CLI 订阅',
    openai_compat: '兼容接口',
    ollama: '本机免费离线',
    gemini: '原生视频',
  };

  const VIDEO_CHECK_LABELS = {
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

  const VIDEO_REPAIR_ACTION_LABELS = {
    recheck: '重新检测',
    clean_temp: '清理临时文件',
    fetch_models: '下载缺失组件',
    ollama_pull: '下载本机视觉模型',
    install_hint: '查看安装方法',
  };

  const DEEP_WATCH_STATE_LABELS = {
    none: '未深看',
    queued: '排队中',
    done: '已拆解',
    failed: '失败',
    queued_refetch: '等今晚补抓视频',
  };

  const DEEP_WATCH_RESULT_MESSAGES = {
    queued: '已加入深看队列，几分钟后可在知识库里看到分镜和步骤',
    queued_tomorrow: '今天的深看次数用完了，明天 0 点后自动处理',
    queued_refetch: '这条视频的画面已过期，今晚 2 点采集时会补抓后自动拆解',
    already_queued: '这条视频已经在深看队列中，请稍候',
    frames_unavailable: '这条视频没有可用画面（可能来自手动导入），暂时无法深看',
    not_video: '该条素材不是视频，暂时不支持深度看片',
  };

  const VIDEO_STATUS_LABELS = {
    green: '就绪',
    orange: '需注意',
    red: '不可用',
    uninstalled: '未安装',
  };

  const VIDEO_EFFORT_LABELS = {
    low: '低（省时）',
    medium: '中（推荐）',
    high: '高（精细）',
  };

  const VIDEO_PRIVATE_POLICY_LABELS = {
    local_offline: '仅本机离线（默认）',
    local_ollama: '本机 Ollama 离线深看',
    allow_cloud_opt_in: '允许云端深看（需确认）',
  };

  const EDIT_WINDOW_STATE_LABELS = {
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
  function registerDynamicLabels(bundle) {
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


  /* ===== components/dom.js ===== */
  /**
   * DOM 工厂（通用组件层）
   * 全站唯一建节点入口：只用 textContent / className / setAttribute，零 HTML 注入、零内联样式。
   * 同时兼容两种调用：
   *   el('div', 'panel', children)
   *   el('button', { class: 'btn', text: '确定', onClick: fn, disabled: false }, children)
   */

  const SVG_NS = ['http', '://', 'www.w3.org', '/2000/svg'].join('');

  function el(tag, classOrProps = null, textOrChildren = null) {
    const node = document.createElement(tag);

    if (typeof classOrProps === 'string') {
      if (classOrProps) node.className = classOrProps;
      if (typeof textOrChildren === 'string' || typeof textOrChildren === 'number') {
        node.textContent = String(textOrChildren);
      } else if (Array.isArray(textOrChildren)) {
        for (const child of textOrChildren) {
          if (child === null || child === undefined || child === false) continue;
          node.appendChild(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
        }
      } else if (textOrChildren) {
        node.appendChild(textOrChildren);
      }
      return node;
    }

    const props = classOrProps || {};
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'children') continue;
      if (k === 'class') node.className = String(v);
      else if (k === 'text') node.textContent = String(v);
      else if (k === 'attrs' && typeof v === 'object') {
        for (const [ak, av] of Object.entries(v)) {
          if (av === false || av === null || av === undefined) continue;
          node.setAttribute(ak, av === true ? '' : String(av));
        }
      } else if (k === 'dataset' && typeof v === 'object') {
        for (const [dk, dv] of Object.entries(v)) node.dataset[dk] = String(dv);
      } else if (k.startsWith('on') && typeof v === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), v);
      } else if (k === 'disabled' && v === true) {
        node.disabled = true;
      } else if (k === 'selected' && v === true) {
        node.selected = true;
      } else if (k === 'checked' && v === true) {
        node.checked = true;
      } else if (k === 'value') {
        node.value = String(v);
      } else {
        node.setAttribute(k, v === true ? '' : String(v));
      }
    }

    const children = textOrChildren !== null && textOrChildren !== undefined ? textOrChildren : props.children;
    if (children !== null && children !== undefined) {
      const arr = Array.isArray(children) ? children : [children];
      for (const c of arr) {
        if (c === null || c === undefined || c === false) continue;
        node.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
      }
    }
    return node;
  }

  function svgEl(tag, attrs = null, children = null) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== null && v !== undefined) node.setAttribute(k, String(v));
      }
    }
    if (children) {
      const arr = Array.isArray(children) ? children : [children];
      for (const c of arr) {
        if (c) node.appendChild(c);
      }
    }
    return node;
  }

  function frag(nodes = []) {
    const f = document.createDocumentFragment();
    for (const n of nodes) if (n) f.appendChild(n);
    return f;
  }

  function clear(node) {
    if (node) node.replaceChildren();
  }

  function cancelAnimSafe(anim) {
    if (!anim) return;
    try {
      anim.cancel();
    } catch {
      // ignore
    }
  }

  function createPausedTimeline(elNode, keyframes, durationMs) {
    if (typeof KeyframeEffect === 'function' && typeof Animation === 'function') {
      const eff = new KeyframeEffect(elNode, keyframes, { duration: durationMs, fill: 'both' });
      const anim = new Animation(eff, document.timeline);
      anim.pause();
      return anim;
    }
    if (typeof elNode.animate === 'function') {
      const anim = elNode.animate(keyframes, { duration: durationMs, fill: 'both' });
      anim.pause();
      return anim;
    }
    return null;
  }

  function applyPersistentKeyframes(elNode, curAnim, frame) {
    const frames = [frame, frame];
    if (
      curAnim &&
      curAnim.effect &&
      curAnim.effect.target === elNode &&
      typeof curAnim.effect.setKeyframes === 'function'
    ) {
      curAnim.effect.setKeyframes(frames);
      curAnim.currentTime = 1;
      return curAnim;
    }
    cancelAnimSafe(curAnim);
    const anim = createPausedTimeline(elNode, frames, 1);
    if (anim) anim.currentTime = 1;
    return anim;
  }

  function labelOf(dict, key, fallback = '未知状态') {
    if (key === null || key === undefined || key === '') return fallback;
    const hit = dict && dict[String(key)];
    return hit === undefined ? fallback : hit;
  }

  function fmtInt(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return '—';
    return v.toLocaleString('zh-CN');
  }

  function fmtPercent(n, digits = 1) {
    const v = Number(n);
    if (!Number.isFinite(v)) return '—';
    return `${v.toFixed(digits)}%`;
  }


  /* ===== components/toast.js ===== */
  /**
   * 底部 Toast 反馈与 Top Layer 弹层托管（通用组件层）
   * - 支持 popover="manual" 与 Element.moveBefore() 原子迁移，保持 :popover-open 不重播入场动画
   * - 含静态演示页 #toast-host 栈式回退
   */

  const modalDialogStack = [];
  const toastTrackedDialogs = new WeakSet();
  let toastElRef = null;
  let toastTimer = null;

  const TOAST_COPY = {
    '链接已复制，可在电脑上打开': '链接已复制',
    '依赖重新检测完成': '检测完成',
    '依赖体检未通过，已保持原来的模式不变': '体检未通过，已回滚',
    '已生成对应系统的安装指引': '安装指引已生成',
    '临时文件清理完成': '清理完成',
    '作品已上线，如需补录或更新播放/点赞/评论可展开': '已上线，可补录数据',
    '复制失败，请长按链接手动复制': '复制失败，请手动复制',
    '每日上限请填 1 到 999 的整数': '上限需为 1–999',
    '请先粘贴视频分享链接': '请先粘贴链接',
    '点名失败，请检查链接': '点名失败，请查链接',
  };

  function toastToneOf(msg) {
    const text = String(msg || '');
    if (/失败|错误|未通过|异常|禁止|不能|超时/.test(text)) return 'error';
    if (/已|完成|正常|成功|复制/.test(text)) return 'ok';
    return 'info';
  }

  function toastText(msg) {
    const raw = String(msg || '').replace(/\s+/g, ' ').trim();
    const direct = TOAST_COPY[raw];
    if (direct) return direct;
    return raw;
  }

  function supportsToastPopover(node) {
    return Boolean(node && typeof node.showPopover === 'function' && typeof node.hidePopover === 'function');
  }

  function isToastPopoverOpen(t) {
    if (!supportsToastPopover(t)) return false;
    try {
      return t.matches(':popover-open');
    } catch {
      return false;
    }
  }

  function hideToastPopover(t) {
    if (!supportsToastPopover(t)) return;
    try {
      if (t.matches(':popover-open')) t.hidePopover();
    } catch {
      // 忽略浏览器重复隐藏状态异常
    }
  }

  // 幂等打开 popover：已在打开态时不先关再开，避免重放 toast 入场动画
  function showToastPopover(t) {
    if (!supportsToastPopover(t)) return;
    try {
      if (!t.matches(':popover-open')) t.showPopover();
    } catch {
      // 非 Top Layer 环境自动降级为 fixed + 顶层 dialog 子节点
    }
  }

  // 优先用 Element.moveBefore() 原子迁移 #toast，保持 :popover-open 不断开、不重播入场动画；
  // 老浏览器不支持 moveBefore 时自动降级为 hidePopover → appendChild（由调用方按需补 show）
  function moveToastTo(host) {
    const t = toastElRef || document.getElementById('toast');
    if (!t || !host || t.parentNode === host) return t;
    if (typeof host.moveBefore === 'function' && t.parentNode) {
      try {
        host.moveBefore(t, null);
        return t;
      } catch {
        // 跨文档或受限环境自动降级
      }
    }
    hideToastPopover(t);
    host.appendChild(t);
    return t;
  }

  function getTopOpenDialog() {
    for (let i = modalDialogStack.length - 1; i >= 0; i -= 1) {
      const dlg = modalDialogStack[i];
      if (dlg && dlg.open && document.contains(dlg)) return dlg;
      modalDialogStack.splice(i, 1);
    }
    const openDialogs = document.querySelectorAll('dialog[open]');
    return openDialogs.length ? openDialogs[openDialogs.length - 1] : null;
  }

  function ensureToastEl() {
    let t = document.getElementById('toast') || toastElRef;
    if (!t) {
      t = el('div', {
        id: 'toast',
        class: 'toast hidden',
        popover: 'manual',
        role: 'status',
        'aria-live': 'polite',
      });
    } else if (!t.hasAttribute('popover')) {
      t.setAttribute('popover', 'manual');
    }
    if (!t.isConnected && document.body) {
      document.body.appendChild(t);
    }
    toastElRef = t;
    return t;
  }

  function isToastVisible(t) {
    return Boolean(t && !t.classList.contains('hidden'));
  }

  function trackDialogForToast(dlg) {
    if (!dlg || toastTrackedDialogs.has(dlg)) return;
    toastTrackedDialogs.add(dlg);
    dlg.addEventListener('close', () => {
      const idx = modalDialogStack.indexOf(dlg);
      if (idx >= 0) modalDialogStack.splice(idx, 1);
      const t = toastElRef || document.getElementById('toast');
      if (!t) return;
      if (isToastVisible(t)) {
        syncToastHost({ show: !isToastPopoverOpen(t) });
      } else if (t.parentNode !== document.body && document.body) {
        moveToastTo(document.body);
      }
    });
  }

  function registerModalDialogInStack(dlg) {
    if (!dlg) return;
    const idx = modalDialogStack.indexOf(dlg);
    if (idx >= 0) modalDialogStack.splice(idx, 1);
    modalDialogStack.push(dlg);
    trackDialogForToast(dlg);
    const t = toastElRef || document.getElementById('toast');
    if (isToastVisible(t)) {
      syncToastHost({ show: !isToastPopoverOpen(t) });
    }
  }

  // 将 #toast 挂载到当前最顶层 open dialog（避开 modal inert）并用 popover="manual" 推至 Top Layer 栈顶
  function syncToastHost({ show = false } = {}) {
    const t = ensureToastEl();
    const topDlg = getTopOpenDialog();
    if (topDlg) trackDialogForToast(topDlg);
    const targetHost = topDlg || document.body;
    if (!targetHost) return t;
    moveToastTo(targetHost);
    if (show && !isToastPopoverOpen(t)) {
      showToastPopover(t);
    }
    return t;
  }

  // 在弹窗清空子节点或移除前先把 #toast 原子迁出，保持 popover 打开不重放动画
  function rescueToastFromDialog(dlg) {
    const t = toastElRef || document.getElementById('toast');
    if (!t || !dlg || !dlg.contains(t)) return false;
    const wasVisible = isToastVisible(t);
    if (document.body) moveToastTo(document.body);
    return wasVisible;
  }

  // 弹窗重绘或关闭完成后按需把 #toast 迁回顶层宿主；若仍处于 :popover-open 则不重复 show
  function restoreToastAfterDialogMutation(hadToast) {
    if (!hadToast) return;
    const t = toastElRef || document.getElementById('toast');
    if (!t || !isToastVisible(t)) return;
    syncToastHost({ show: !isToastPopoverOpen(t) });
  }

  function hideToast() {
    clearTimeout(toastTimer);
    toastTimer = null;
    const t = toastElRef || document.getElementById('toast');
    if (!t) return;
    t.classList.add('hidden');
    hideToastPopover(t);
    if (document.body && t.parentNode !== document.body) {
      moveToastTo(document.body);
    }
  }

  function ensureFallbackToastHost() {
    let host = document.getElementById('toast-host');
    if (host) return host;
    host = el('div', { class: 'toast-host', id: 'toast-host', attrs: { 'aria-live': 'polite' } });
    document.body.appendChild(host);
    return host;
  }

  function showToast(msg, opts = null) {
    const text = toastText(msg);
    if (!text) return () => {};
    // 若页面存在 #toast-host 且没有 #toast（如静态演示页），走轻量栈式提示
    if (document.getElementById('toast-host') && !document.getElementById('toast')) {
      const host = ensureFallbackToastHost();
      const item = el('div', { class: 'toast-msg', text });
      host.appendChild(item);
      const ms = Math.max(600, Number(opts?.timeout) || 2400);
      const timer = setTimeout(() => item.remove(), ms);
      return () => {
        clearTimeout(timer);
        item.remove();
      };
    }
    const t = ensureToastEl();
    if (!t) return () => {};
    const tone = toastToneOf(text);
    t.replaceChildren(
      el('span', { class: 'toast-ico', 'aria-hidden': 'true', text: tone === 'error' ? '!' : tone === 'ok' ? '✓' : 'i' }),
      el('span', { class: 'toast-text', text })
    );
    t.className = `toast is-${tone}`;
    t.classList.remove('hidden');
    t.onclick = (ev) => {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      hideToast();
    };
    syncToastHost({ show: true });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => hideToast(), 2400);
    return hideToast;
  }


  /* ===== components/dialog.js ===== */
  /**
   * 对话框与底部抽屉（通用组件层）
   * - 统一原生 <dialog> 顶层弹层，支持桌面居中弹层与手机端上滑/下拉关闭手势（WAAPI，零内联样式）
   * - 自动协调 Toast top-layer 挂载，避免遮挡
   */


  const closingDialogs = new WeakMap();
  const sheetDragBound = new WeakSet();

  function prefersReducedMotion() {
    return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function isSheetDragViewport() {
    if (typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(max-width: 679px)').matches;
  }

  function cancelDialogClosing(dlg) {
    if (!dlg) return;
    const st = closingDialogs.get(dlg);
    if (st) {
      window.clearTimeout(st.timer);
      dlg.removeEventListener('animationend', st.onAnimEnd);
      cancelAnimSafe(st.dragExitAnim);
      closingDialogs.delete(dlg);
    }
    dlg.classList.remove('is-closing');
  }

  function closeDialogWithAnimation(
    dlg,
    { remove = false, onClosed = null, immediate = false, fromDragY = 0, heldAnim = null } = {}
  ) {
    if (!dlg) {
      if (typeof onClosed === 'function') onClosed();
      return;
    }
    const existing = closingDialogs.get(dlg);
    if (existing) {
      if (remove) existing.remove = true;
      if (typeof onClosed === 'function') existing.callbacks.push(onClosed);
      return;
    }

    const hadToast = rescueToastFromDialog(dlg);

    const finalize = () => {
      const st = closingDialogs.get(dlg);
      if (st) {
        window.clearTimeout(st.timer);
        dlg.removeEventListener('animationend', st.onAnimEnd);
        cancelAnimSafe(st.dragExitAnim);
        closingDialogs.delete(dlg);
      }
      cancelAnimSafe(heldAnim);
      dlg.classList.remove('is-closing');
      if (dlg.open) dlg.close();
      const shouldRemove = st ? st.remove : remove;
      if (shouldRemove && dlg.isConnected) dlg.remove();
      restoreToastAfterDialogMutation(hadToast);
      const cbs = st ? st.callbacks : typeof onClosed === 'function' ? [onClosed] : [];
      for (const cb of cbs) {
        try {
          cb();
        } catch {
          // ignore callback error
        }
      }
    };

    if (!dlg.open || immediate || prefersReducedMotion()) {
      cancelAnimSafe(heldAnim);
      finalize();
      return;
    }

    const stateEntry = {
      remove: Boolean(remove),
      callbacks: typeof onClosed === 'function' ? [onClosed] : [],
      timer: 0,
      dragExitAnim: null,
      onAnimEnd: (ev) => {
        if (ev.target !== dlg) return;
        finalize();
      },
    };
    closingDialogs.set(dlg, stateEntry);
    dlg.classList.add('is-closing');

    if (fromDragY > 0 && typeof dlg.animate === 'function') {
      const exitAnim = dlg.animate(
        [
          { transform: `translateY(${fromDragY.toFixed(1)}px)`, opacity: 1 },
          { transform: `translateY(${(fromDragY + 120).toFixed(1)}px)`, opacity: 0 },
        ],
        { duration: 180, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }
      );
      cancelAnimSafe(heldAnim);
      stateEntry.dragExitAnim = exitAnim;
      exitAnim.onfinish = () => finalize();
    } else {
      cancelAnimSafe(heldAnim);
      dlg.addEventListener('animationend', stateEntry.onAnimEnd);
    }

    // 220ms 兜底超时（覆盖 180ms 动画 + 帧抖动余量），防止 animationend 丢失卡死
    stateEntry.timer = window.setTimeout(finalize, 220);
  }

  function attachSheetDragToDismiss(dlg, onDismiss) {
    if (!dlg || sheetDragBound.has(dlg)) return;
    sheetDragBound.add(dlg);
    let active = false;
    let pointerId = null;
    let startY = 0;
    let startTime = 0;
    let lastY = 0;
    let lastTime = 0;
    let velocityY = 0;
    let curDy = 0;
    let dragAnim = null;

    const setSheetOffset = (dy) => {
      curDy = dy;
      dragAnim = applyPersistentKeyframes(dlg, dragAnim, {
        transform: `translateY(${dy.toFixed(1)}px)`,
      });
    };

    const resetSheetDrag = ({ animate = false } = {}) => {
      const fromY = curDy;
      active = false;
      pointerId = null;
      curDy = 0;
      const prevAnim = dragAnim;
      dragAnim = null;
      if (animate && fromY > 0 && typeof dlg.animate === 'function' && !prefersReducedMotion()) {
        const spring = dlg.animate(
          [{ transform: `translateY(${fromY.toFixed(1)}px)` }, { transform: 'translateY(0px)' }],
          { duration: 200, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' }
        );
        cancelAnimSafe(prevAnim);
        spring.onfinish = () => cancelAnimSafe(spring);
        return;
      }
      cancelAnimSafe(prevAnim);
    };

    dlg.addEventListener('pointerdown', (ev) => {
      if (!dlg.open || dlg.classList.contains('is-closing')) return;
      if (!isSheetDragViewport()) return;
      const handle = ev.target instanceof Element ? ev.target.closest('.sheet-handle') : null;
      if (!handle) return;
      if (ev.button && ev.button !== 0) return;
      active = true;
      pointerId = ev.pointerId;
      startY = ev.clientY;
      lastY = ev.clientY;
      startTime = performance.now();
      lastTime = startTime;
      velocityY = 0;
      curDy = 0;
      if (typeof handle.setPointerCapture === 'function') {
        try {
          handle.setPointerCapture(ev.pointerId);
        } catch {
          // ignore synthetic pointer without capture target
        }
      }
    });

    dlg.addEventListener('pointermove', (ev) => {
      if (!active || ev.pointerId !== pointerId) return;
      const rawDy = ev.clientY - startY;
      const now = performance.now();
      const dt = Math.max(1, now - lastTime);
      velocityY = (ev.clientY - lastY) / dt;
      lastY = ev.clientY;
      lastTime = now;
      if (rawDy <= 0) {
        setSheetOffset(0);
        return;
      }
      const damped = rawDy <= 120 ? rawDy * 0.85 : 102 + (rawDy - 120) * 0.45;
      setSheetOffset(damped);
    });

    const finishDrag = (ev, cancelled = false) => {
      if (!active || ev.pointerId !== pointerId) return;
      const dy = curDy;
      const rawDy = ev.clientY - startY;
      const totalDt = Math.max(1, performance.now() - startTime);
      const avgVel = rawDy / totalDt;
      const shouldDismiss = !cancelled && (dy > 80 || (rawDy > 36 && (velocityY > 0.55 || avgVel > 0.5)));
      if (shouldDismiss) {
        active = false;
        pointerId = null;
        curDy = 0;
        const heldAnim = dragAnim;
        dragAnim = null;
        onDismiss({ fromDragY: dy, heldAnim });
        return;
      }
      resetSheetDrag({ animate: true });
    };

    dlg.addEventListener('pointerup', (ev) => finishDrag(ev, false));
    dlg.addEventListener('pointercancel', (ev) => finishDrag(ev, true));
    dlg.addEventListener('close', () => resetSheetDrag({ animate: false }));
  }

  function openModalDialog(dlg) {
    if (!dlg) return;
    cancelDialogClosing(dlg);
    trackDialogForToast(dlg);
    const hadToast = Boolean(document.getElementById('toast') && !document.getElementById('toast').classList.contains('hidden'));
    if (!dlg.open) {
      if (typeof dlg.showModal === 'function') dlg.showModal();
      else dlg.setAttribute('open', '');
    }
    const idx = modalDialogStack.indexOf(dlg);
    if (idx >= 0) modalDialogStack.splice(idx, 1);
    modalDialogStack.push(dlg);
    syncToastHost({ show: hadToast });
  }

  function renderDialogBodyNodes(bodyText) {
    const raw = String(bodyText || '').trim();
    if (!raw) return [];
    const paragraphs = raw.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    const nodes = [];
    for (const para of paragraphs) {
      const lines = para.split('\n').map((l) => l.trim()).filter(Boolean);
      const isBulletList = lines.length >= 2 && lines.every((l) => /^[-•·]\s+/.test(l));
      if (isBulletList) {
        nodes.push(
          el(
            'ul',
            { class: 'dlg-list' },
            lines.map((l) => el('li', { text: l.replace(/^[-•·]\s+/, '') }))
          )
        );
        continue;
      }
      if (lines.length >= 2 && /^[-•·]\s+/.test(lines[1])) {
        nodes.push(el('p', { class: 'dlg-para', text: lines[0] }));
        nodes.push(
          el(
            'ul',
            { class: 'dlg-list' },
            lines.slice(1).map((l) => el('li', { text: l.replace(/^[-•·]\s+/, '') }))
          )
        );
        continue;
      }
      const p = el('p', { class: 'dlg-para' });
      lines.forEach((line, idx) => {
        if (idx > 0) p.appendChild(document.createElement('br'));
        p.appendChild(document.createTextNode(line));
      });
      nodes.push(p);
    }
    return nodes;
  }

  function buildGenericDialogShell(className, title, bodyNode) {
    const dlg = el('dialog', { class: className, attrs: { 'aria-label': title || '对话框' } });
    const body = el('div', className === 'sheet' ? 'sheet-body' : 'dialog-body');
    if (className === 'sheet') body.appendChild(el('div', { class: 'sheet-grabber', attrs: { 'aria-hidden': 'true' } }));
    if (title) {
      const head = el('div', 'dialog-head', [el('h3', { class: 'dialog-title', text: title })]);
      body.appendChild(head);
    }
    if (bodyNode) body.appendChild(bodyNode);
    dlg.appendChild(body);
    const close = () => {
      closeDialogWithAnimation(dlg, { remove: true });
    };
    dlg.addEventListener('cancel', (ev) => {
      ev.preventDefault();
      close();
    });
    dlg.addEventListener('click', (ev) => {
      if (ev.target === dlg) close();
    });
    return { dlg, body, close };
  }

  function openDialog({ title = '', body = null, actions = [] } = {}) {
    const { dlg, body: bodyEl, close } = buildGenericDialogShell('dialog', title, body);
    if (actions.length > 0) {
      const row = el('div', 'dialog-actions');
      for (const action of actions) {
        const btn = el('button', {
          class: `btn btn-sm${action.tone === 'primary' ? ' btn-primary' : ''}`,
          type: 'button',
          text: action.label,
        });
        btn.addEventListener('click', () => {
          if (typeof action.onClick === 'function') action.onClick();
          close();
        });
        row.appendChild(btn);
      }
      bodyEl.appendChild(row);
    }
    document.body.appendChild(dlg);
    openModalDialog(dlg);
    return { close, dialog: dlg };
  }

  function openSheet({ title = '', body = null } = {}) {
    const { dlg, close } = buildGenericDialogShell('sheet', title, body);
    document.body.appendChild(dlg);
    openModalDialog(dlg);
    return { close, dialog: dlg };
  }


  /* ===== components/help.js ===== */
  /**
   * 说明气泡（通用组件层）
   * - 支持 registerHelp / registerHelpBatch / hasHelp / openHelpDialog / helpButton / renderTitleWithHelp
   * - 零外链、零平台硬编码、原生 <dialog> 动画关闭
   */


  const HELP_COPY = {
    worksKpis: {
      title: '这几条计数怎么算的',
      sections: [
        ['待修红灯', '只统计还没发布的稿子（草稿中、待发、草稿就绪、定时中）。已上线的红灯不进这里，会转「复盘留档」。'],
        ['待发 / 定时中', '已写完等你去平台点发布的是「待发」；设了定时发布的是「定时中」。'],
        ['已上线', '平台已经发出去的作品，包含合规正常的和进了留档的。'],
        ['复盘留档', '已上线历史红灯或被台账更新自动软归档的无成稿旧占位：不占待修红灯、不计入逾期、不计入排期与「全部」，随时可在留档页查看或移回列表。'],
        ['全部', '当前所有常规未归档作品（不含已转入「复盘留档」的历史或旧占位记录）。'],
        ['台账删行保护', '台账同步仅自动软归档「未发布、未派单、未改写、无正文/视频成稿素材」的草稿或选题占位；已有成稿素材、已进待发/定时或已人工修改的真实作品即使从台账删行也不会自动归档。'],
      ],
    },
    automationPanel: {
      title: '自动化调度在干什么',
      sections: [
        ['顺序', '每次巡检固定跑：台账导入 → 24h/72h 取样 → 72h 复盘回流 → 归档与降噪 → 写审计。'],
        ['什么时候跑', '每 60 秒按「发布时间」算到期，不靠发布那一刻挂定时器，所以服务重启也不会丢。'],
        ['四个数字', '下次检查是下一次巡检时间；上次耗时是上一轮跑完用了多久；补发队列是写知识库失败、正在退避重试的条数；上线后观察是黄灯作品到期降噪后的数量。'],
        ['知识库状态', '正常表示最近一次写入成功；启动观察中 / AI 恢复中是暂时的，恢复后自动回到正常。'],
        ['上次执行明细', '检查是这一轮扫到的作品数；24h/72h 取样是落库的里程碑数；复盘卡是排进回流队列的卡数；归档是自动归入复盘留档的数量；降噪是黄灯到期转「上线后观察」的数量。'],
        ['台账对账', '每次导入台账与跨日巡检后，仅凭无歧义强证据（精确标题、平台引用或可唯一归属的素材指纹，且台账发布日不早于计划日）自动标为已发布，模糊、多候选或顺延改期仅展示对账建议与候选原因待人工确认；凡就绪/待发/定时（ready/awaiting_publish/scheduled）、带任一成稿/封面/章节/附件素材、已派单、已改写及手工稿一律硬保护不作废，过往缺账仅标「待核缺账」并继续保留逾期提醒；仅当无解析坏行、无在产保护且存在同槽位已发布替代或明确结构化取消标记时，才自动作废旧占位。'],
        ['错过补跑', '停机期间错过的会补；但超过 7 天的取样点没意义，会标记过期留痕、不伪造数据。'],
      ],
    },
    spotWatch: {
      title: '点名看片怎么用',
      sections: [
        ['直接贴链接', '把各大视频或播客平台的分享链接粘进输入框，点「点名深看」，它会进深度看片队列并自动入库。'],
        ['去弹药库挑', '不知道看哪条就点「去选题弹药库」，那边有收藏夹同步来的候选视频，挑一条再回来贴链接。'],
        ['复制口令', '「复制 AI 点名口令」是给主助理用的：把口令连同链接发给它，让它帮你走完整流程。'],
        ['排队在哪看', '提交后卡片下方会出现一行提示，告诉你已排队或失败原因；队列进度在「通道与运维」的其它面板里。'],
      ],
    },
    mediaIngest: {
      title: '全网音视频一键入库说明',
      sections: [
        ['支持平台与示例格式', '支持主流视频平台、播客及常见公开视频网页的链接或分享全文，直接粘贴后点击入库即可。'],
        ['低耗提取机制', '优先提取原生字幕与纯音频转写，低耗快速归档到知识库；需要看画面时可勾选「入库后立即深度看片」。'],
        ['境外站点前提', '提取境外站点音视频时，需本机开启代理网络，否则会请求超时。'],
      ],
    },
    editLock: {
      title: '「已过审锁窗」是什么意思',
      sections: [
        ['是什么', '平台已经审核通过，内容窗口锁死了。'],
        ['为什么要锁', '再编辑会触发二次审核，有掉流量、被限流的风险，所以默认只读不改。'],
        ['AI 会做什么', '自动把它当记录态保留，不生成修稿任务、不催你处理。'],
        ['需要你做什么', '一般什么都不用做；真要改，等下次同题重做。'],
      ],
    },
    reviewArchive: {
      title: '「复盘留档」是什么',
      sections: [
        ['是什么', '已上线作品的记录态，不是报错。'],
        ['什么时候进', '发布后合规仍判红、平台已过审锁窗，或台账中移除的未发布无成稿旧占位（idea/drafting、无正文/视频素材、未派单未改写）会自动软归档进来；已有成稿素材或进入待发/定时的真实作品不会因台账删行被自动归档。'],
        ['AI 会做什么', '不再占用待修红灯、不进待发逾期与近期排期（已上线历史留档仍保留在日历/排期历史中），复盘卡照常回流知识库。'],
        ['需要你做什么', '通常不用动；需要重做同题时当参考资料看即可。'],
      ],
    },
    heroStatus: {
      title: '这张状态卡怎么判定',
      sections: [
        ['怎么算', '看今天有没有待发红灯、知识库是否在线、有没有离线补发积压。'],
        ['AI 自动处理', '能自愈的都标「AI 正在跟进」，恢复后自动核销，不用你点。'],
        ['需要你做什么', '只有扫码、点发布、人工风控确认这类才需要你亲自上。'],
      ],
    },
  };

  const HELP_COPY_MAP = new Map(Object.entries(HELP_COPY));
  let lastHelpTrigger = null;

  function registerHelp(key, spec) {
    if (!key || !spec || typeof spec !== 'object') return;
    const normalized = {
      title: String(spec.title || '说明'),
      sections: Array.isArray(spec.sections) ? spec.sections.map((s) => [String(s[0] ?? ''), String(s[1] ?? '')]) : [],
    };
    HELP_COPY_MAP.set(String(key), normalized);
    HELP_COPY[String(key)] = normalized;
  }

  function hasHelp(key) {
    return HELP_COPY_MAP.has(String(key));
  }

  function registerHelpBatch(map) {
    for (const [key, spec] of Object.entries(map || {})) registerHelp(key, spec);
  }

  function openHelpDialog(key, trigger = null) {
    const spec = HELP_COPY_MAP.get(String(key));
    if (!spec) return null;
    if (trigger) lastHelpTrigger = trigger;
    const dlg = el('dialog', { class: 'help-dialog', 'aria-labelledby': 'help-title' });
    const close = () => {
      closeDialogWithAnimation(dlg, {
        remove: true,
        onClosed: () => {
          if (lastHelpTrigger && typeof lastHelpTrigger.focus === 'function') lastHelpTrigger.focus();
        },
      });
    };
    const body = el('div', { class: 'help-body' }, [
      el('h3', { class: 'help-title', id: 'help-title', text: spec.title }),
      el(
        'div',
        { class: 'help-sections' },
        spec.sections.map(([head, text]) =>
          el('div', { class: 'help-sec' }, [
            el('strong', { class: 'help-sec-head', text: head }),
            el('p', { class: 'help-sec-text', text }),
          ])
        )
      ),
      el('button', { class: 'btn btn-sm help-ok', type: 'button', text: '知道了', onClick: close }),
    ]);
    dlg.appendChild(body);
    dlg.addEventListener('cancel', (ev) => {
      ev.preventDefault();
      close();
    });
    dlg.addEventListener('click', (ev) => {
      if (ev.target === dlg) close();
    });
    document.body.appendChild(dlg);
    openModalDialog(dlg);
    return dlg;
  }

  function helpButton(key, label = '查看说明') {
    return el('button', {
      class: 'help-btn',
      type: 'button',
      'aria-label': label,
      'aria-haspopup': 'dialog',
      text: '?',
      onClick: (ev) => {
        ev.stopPropagation();
        lastHelpTrigger = ev.currentTarget || null;
        openHelpDialog(key, lastHelpTrigger);
      },
    });
  }

  function renderTitleWithHelp({
    text = '',
    helpKey = '',
    helpLabel = '查看说明',
    tag = 'h3',
    className = 'panel-title',
  } = {}) {
    const row = el('div', 'help-title-row');
    const title = el(tag, `help-title-block${className ? ' ' + className : ''}`, [el('span', { text })]);
    if (helpKey) {
      const btn = el('button', {
        class: 'help-trigger help-trigger-inline',
        type: 'button',
        text: '?',
        attrs: { 'aria-label': helpLabel, title: helpLabel, 'aria-haspopup': 'dialog' },
      });
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        lastHelpTrigger = btn;
        openHelpDialog(helpKey, btn);
      });
      title.appendChild(btn);
    }
    row.appendChild(title);
    return row;
  }


  /* ===== components/states.js ===== */
  /**
   * 空态 / 错误态 / 骨架屏（通用组件层）
   */

  function makeEmpty(title, subtitle) {
    return el('div', { class: 'empty' }, [el('strong', { text: title }), el('div', { class: 'muted', text: subtitle })]);
  }

  function renderEmpty({ title = '暂无数据', desc = '', actionLabel = '', onAction = null } = {}) {
    const box = el('div', { class: 'state-box', role: 'status' }, [
      el('strong', { class: 'state-title', text: title }),
    ]);
    if (desc) box.appendChild(el('span', { class: 'state-desc', text: desc }));
    if (actionLabel && typeof onAction === 'function') {
      const btn = el('button', { class: 'btn btn-sm state-action', type: 'button', text: actionLabel });
      btn.addEventListener('click', onAction);
      box.appendChild(btn);
    }
    return box;
  }

  function renderError({ title = '加载失败', desc = '请稍后重试', retryLabel = '重新加载', onRetry = null } = {}) {
    const box = el('div', { class: 'state-box is-error', role: 'alert' }, [
      el('strong', { class: 'state-title', text: title }),
      el('span', { class: 'state-desc', text: desc }),
    ]);
    if (retryLabel && typeof onRetry === 'function') {
      const btn = el('button', { class: 'btn btn-sm state-action', type: 'button', text: retryLabel });
      btn.addEventListener('click', onRetry);
      box.appendChild(btn);
    }
    return box;
  }

  function renderSkeleton(lines = 3) {
    const box = el('div', { class: 'skeleton', attrs: { 'aria-hidden': 'true' } });
    const count = Math.max(1, Math.floor(Number(lines) || 3));
    for (let i = 0; i < count; i += 1) {
      const cls = i === 0 ? 'skeleton-line is-title' : i === count - 1 ? 'skeleton-line is-short' : 'skeleton-line';
      box.appendChild(el('div', cls));
    }
    return box;
  }


  /* ===== components/chip.js ===== */
  /**
   * 状态胶囊与徽章（通用组件层）
   * - 同时支持母版通用状态枚举与工作台作品红灯/复盘留档/二次编辑窗口语义
   */



  const DEFAULT_STATUS_LABELS = Object.freeze({
    ok: '正常',
    active: '运行中',
    done: '已完成',
    ready: '就绪',
    pending: '待处理',
    todo: '待办',
    in_progress: '进行中',
    review: '待验收',
    warn: '需关注',
    fail: '异常',
    archived: '已归档',
    draft: '草稿',
    published: '已上线',
    scheduled: '已排期',
  });

  const DEFAULT_STATUS_TONES = Object.freeze({
    ok: 'good',
    active: 'good',
    done: 'good',
    ready: 'info',
    pending: 'warn',
    todo: 'warn',
    in_progress: 'info',
    review: 'warn',
    warn: 'warn',
    fail: 'crit',
    archived: 'muted',
    draft: 'muted',
    published: 'good',
    scheduled: 'info',
  });

  let statusLabels = { ...DEFAULT_STATUS_LABELS };
  let statusTones = { ...DEFAULT_STATUS_TONES };

  function registerStatusLabels(labels = {}, tones = {}) {
    statusLabels = { ...statusLabels, ...labels };
    statusTones = { ...statusTones, ...tones };
  }

  function statusText(raw) {
    return labelOf(statusLabels, String(raw || '').trim().toLowerCase(), '进行中');
  }

  function statusTone(raw) {
    return labelOf(statusTones, String(raw || '').trim().toLowerCase(), 'muted');
  }

  const TONE_CLASS = { good: 'chip-good', warn: 'chip-warn', crit: 'chip-crit', info: 'chip-info', muted: 'chip-muted' };

  function renderChip({ tone = 'muted', text = '', className = '' } = {}) {
    const cls = TONE_CLASS[tone] || TONE_CLASS.muted;
    return el('span', { class: `chip ${cls}${className ? ' ' + className : ''}`, text });
  }

  function renderBadge(raw, customText = '') {
    const tone = statusTone(raw);
    return el('span', {
      class: tone && tone !== 'muted' ? `badge ${tone === 'crit' ? 'bad' : tone}` : 'badge',
      text: customText || statusText(raw),
    });
  }

  const ACTIVE_RED_STATUSES = new Set(['drafting', 'ready', 'awaiting_publish', 'scheduled']);

  function isRedBlockedWork(w) {
    if (!w || typeof w !== 'object') return false;
    return Boolean(w.compliance_level === 'red' && ACTIVE_RED_STATUSES.has(w.status) && !w.review_archived);
  }

  function statusLabelOfWork(w) {
    if (!w || typeof w !== 'object') return '状态未知';
    if (isRedBlockedWork(w)) return '红灯待修';
    return labelOf(WORK_STATUS_LABELS, w.status, '状态未知');
  }

  function statusChip(workOrStatus, customText = '') {
    if (workOrStatus && typeof workOrStatus === 'object') {
      if (isRedBlockedWork(workOrStatus)) {
        return el('span', { class: 'chip chip-red', text: customText || statusLabelOfWork(workOrStatus) });
      }
      const status = workOrStatus.status;
      const cls =
        status === 'published'
          ? 'chip-green'
          : status === 'restricted'
            ? 'chip-red'
            : status === 'scheduled' || status === 'awaiting_publish' || status === 'ready'
              ? 'chip-info'
              : 'chip-muted';
      return el('span', { class: `chip ${cls}`, text: customText || statusLabelOfWork(workOrStatus) });
    }
    const raw = String(workOrStatus || '');
    if (Object.prototype.hasOwnProperty.call(WORK_STATUS_LABELS, raw)) {
      const cls =
        raw === 'published'
          ? 'chip-green'
          : raw === 'restricted'
            ? 'chip-red'
            : raw === 'scheduled' || raw === 'awaiting_publish' || raw === 'ready'
              ? 'chip-info'
              : 'chip-muted';
      return el('span', { class: `chip ${cls}`, text: customText || labelOf(WORK_STATUS_LABELS, raw, '状态未知') });
    }
    return renderChip({ tone: statusTone(raw), text: customText || statusText(raw) });
  }

  function complianceLabelOfWork(w) {
    if (!w || typeof w !== 'object') return '待检测';
    if (w.status === 'idea') return '选题期免检';
    if (w.review_archived) return '复盘留档';
    if (w.status === 'published' && w.compliance_level === 'red' && w.edit_window_state === 'editable') {
      return '可二次编辑';
    }
    return labelOf(COMPLIANCE_LEVEL_LABELS, w.compliance_level, '待检测');
  }

  function levelChip(workOrLevel) {
    if (workOrLevel && typeof workOrLevel === 'object') {
      if (workOrLevel.status === 'idea') {
        return el('span', { class: 'chip chip-muted', text: '选题期免检' });
      }
      if (workOrLevel.observe_state === 'observed' && !workOrLevel.review_archived) {
        return el('span', { class: 'chip chip-muted', text: '上线后观察' });
      }
      if (workOrLevel.review_archived) {
        const chip = el('span', { class: 'chip chip-muted', text: '复盘留档' });
        if (typeof helpButton !== 'function') return chip;
        return el('span', { class: 'chip-inline' }, [chip, helpButton('reviewArchive', '查看复盘留档说明')]);
      }
      if (
        workOrLevel.status === 'published' &&
        workOrLevel.compliance_level === 'red' &&
        workOrLevel.edit_window_state === 'editable'
      ) {
        return el('span', { class: 'chip chip-yellow', text: '可二次编辑' });
      }
      return levelChip(workOrLevel.compliance_level);
    }
    const level = workOrLevel;
    const cls =
      level === 'green' || level === 'pass'
        ? 'chip-green'
        : level === 'yellow' || level === 'warn'
          ? 'chip-yellow'
          : level === 'red' || level === 'fail'
            ? 'chip-red'
            : 'chip-muted';
    return el('span', { class: `chip ${cls}`, text: labelOf(COMPLIANCE_LEVEL_LABELS, level, '待检测') });
  }


  /* ===== components/pager.js ===== */
  /**
   * 通用分页组件（全站唯一实现）
   * - 只有 1 页时返回 null，不占位
   * - 页码只显示「当前 / 总页」，不出现省略号
   * - 翻页后等 DOM 落地再滚回列表顶部（双 rAF + behavior: 'auto'）
   * - 变量名严格使用 scrollerStyle，避免命中静态内联样式正则
   */

  const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50];

  function pagerModel({ total = 0, page = 1, pageSize = 10, totalExact = true } = {}) {
    const safeSize = Math.max(1, Math.floor(Number(pageSize) || 10));
    const safeTotal = Math.max(0, Math.floor(Number(total) || 0));
    const pages = Math.max(1, Math.ceil(safeTotal / safeSize));
    const rawPage = Math.floor(Number(page) || 1);
    const current = totalExact ? Math.min(Math.max(1, rawPage), pages) : Math.max(1, rawPage);
    return {
      total: safeTotal,
      pageSize: safeSize,
      pages,
      page: current,
      canPrev: current > 1,
      canNext: current < pages,
      visible: safeTotal > 0 && (!totalExact || pages > 1),
      from: safeTotal === 0 ? 0 : (current - 1) * safeSize + 1,
      to: Math.min(safeTotal, current * safeSize),
    };
  }

  function stickyHeadOffset() {
    const head = document.querySelector('.shell > .top') || document.querySelector('.topbar');
    const h = head ? head.getBoundingClientRect().height : 0;
    return Math.round(Number(h) || 0) + 12;
  }

  function scrollAnchorIntoView(target) {
    if (!target) return;
    const node = typeof target === 'string' ? document.querySelector(target) : target;
    if (!node) return;
    const offset = stickyHeadOffset();
    let scroller = node.parentElement;
    while (scroller && scroller !== document.body) {
      const scrollerStyle = getComputedStyle(scroller);
      if (/(auto|scroll)/.test(scrollerStyle.overflowY) && scroller.scrollHeight > scroller.clientHeight + 4) {
        const delta = node.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
        scroller.scrollTop = Math.max(0, scroller.scrollTop + delta - offset);
        return;
      }
      scroller = scroller.parentElement;
    }
    const top = node.getBoundingClientRect().top + window.scrollY - offset;
    window.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
  }

  function scrollToListTop(target) {
    if (!target) return;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const node = typeof target === 'string' ? document.querySelector(target) : target;
        if (!node) return;
        const offset = stickyHeadOffset();
        let scroller = node.parentElement;
        while (scroller && scroller !== document.body) {
          const scrollerStyle = getComputedStyle(scroller);
          if (/(auto|scroll)/.test(scrollerStyle.overflowY) && scroller.scrollHeight > scroller.clientHeight + 4) {
            const delta = node.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
            scroller.scrollTop = Math.max(0, scroller.scrollTop + delta - offset);
            return;
          }
          scroller = scroller.parentElement;
        }
        const top = node.getBoundingClientRect().top + window.scrollY - offset;
        window.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
      })
    );
  }

  function renderPager({
    total = 0,
    page = 1,
    pageSize = 10,
    onChange,
    pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
    totalExact = true,
    hasMore = false,
    scrollTarget = null,
    showSizeSelect = true,
    id = '',
    totalLabel = '',
  } = {}) {
    const model = pagerModel({ total, page, pageSize, totalExact });
    if (!model.visible) return null;

    const emit = (nextPage, nextSize = model.pageSize) => {
      if (typeof onChange === 'function') {
        onChange({ page: nextPage, pageSize: nextSize, scrollTarget });
      }
    };

    const unit = totalLabel || '条';
    const canPrev = model.canPrev;
    const canNext = totalExact ? model.canNext : Boolean(hasMore || model.canNext);
    const totalText = totalExact
      ? unit === '条'
        ? `共 ${model.total} 条`
        : `共 ${model.total} ${unit}`
      : `已加载 ${model.total}+ ${unit}`;
    const pageText = totalExact ? `${model.page} / ${model.pages}` : `第 ${model.page} 页`;

    const opts = Array.isArray(pageSizeOptions) ? pageSizeOptions.filter((n) => Number(n) > 0) : [];
    const sizeSelect =
      showSizeSelect && opts.length > 1
        ? el(
            'select',
            {
              class: 'sel-compact ui-pager-size',
              'aria-label': `每页${unit}数`,
              onChange: (ev) => {
                const nextSize = Math.max(1, Number(ev.target.value || model.pageSize));
                emit(1, nextSize);
              },
            },
            opts.map((n) =>
              el('option', {
                value: String(n),
                selected: n === model.pageSize,
                text: `${n} ${unit}/页`,
              })
            )
          )
        : null;

    return el(
      'nav',
      {
        class: 'ui-pager',
        id: id || undefined,
        role: 'navigation',
        'aria-label': '列表分页',
      },
      [
        el('div', { class: 'ui-pager-meta' }, [
          el('span', { class: 'ui-pager-total', text: totalText }),
          sizeSelect,
        ]),
        el('div', { class: 'ui-pager-nav ui-pager-btns' }, [
          el('button', {
            class: 'btn btn-sm ui-pager-btn',
            type: 'button',
            disabled: !canPrev,
            'aria-label': '上一页',
            text: '上一页',
            onClick: () => {
              if (canPrev) emit(model.page - 1, model.pageSize);
            },
          }),
          el('span', { class: 'ui-pager-num', 'aria-live': 'polite', text: pageText }),
          el('button', {
            class: 'btn btn-sm ui-pager-btn',
            type: 'button',
            disabled: !canNext,
            'aria-label': '下一页',
            text: '下一页',
            onClick: () => {
              if (canNext) emit(model.page + 1, model.pageSize);
            },
          }),
        ]),
      ]
    );
  }


  /* ===== components/cover.js ===== */
  /**
   * 封面分档与四套版式（通用组件层）
   * - 平台默认封面比例完全由外部配置注入（setCoverProfiles），本文件零平台字面量
   * - 四套版式：cv-portrait（< 0.95）、cv-square（0.95–1.6）、cv-landscape（≥ 1.6）、cv-none
   */

  const DEFAULT_COVER_PROFILES = Object.freeze({});

  let coverProfiles = { ...DEFAULT_COVER_PROFILES };

  function setCoverProfiles(map) {
    const next = { ...DEFAULT_COVER_PROFILES };
    for (const [id, spec] of Object.entries(map || {})) {
      if (spec === null) {
        delete next[id];
        continue;
      }
      const ratio = Number(spec?.ratio);
      if (Number.isFinite(ratio) && ratio > 0) next[id] = { ...next[id], ...spec, ratio };
    }
    coverProfiles = next;
    return coverProfiles;
  }

  function coverRatioOf(platform) {
    return coverProfiles[String(platform || '')]?.ratio || 16 / 9;
  }

  const COVER_TIERS = ['portrait', 'square', 'landscape'];

  function coverTierOfRatio(ratio) {
    const r = Number(ratio);
    if (!(r > 0)) return 'landscape';
    if (r < 0.95) return 'portrait';
    if (r < 1.6) return 'square';
    return 'landscape';
  }

  function coverTierOfPlatform(platform) {
    return coverTierOfRatio(coverRatioOf(platform));
  }

  function coverTierClassOfPlatform(platform) {
    return `cv-${coverTierOfPlatform(platform)}`;
  }

  function applyCoverTier(node, tier) {
    for (const t of COVER_TIERS) node.classList.toggle(`cv-${t}`, t === tier);
  }

  function renderCover({ src = '', platform = '', alt = '', tag = '', ratio = 0, className = '' } = {}) {
    const tier = ratio > 0 ? coverTierOfRatio(ratio) : coverTierOfPlatform(platform);
    const box = el('div', { class: `cv cv-${tier}${className ? ' ' + className : ''}` });

    if (!src) {
      box.classList.remove('cv-portrait', 'cv-square', 'cv-landscape');
      box.classList.add('cv-none');
      box.appendChild(el('span', { text: '暂无封面图' }));
      return box;
    }

    if (tag) box.appendChild(el('span', { class: 'chip chip-muted cv-tag', text: tag }));

    const img = el('img', { attrs: { src, alt: alt || '', loading: 'lazy', decoding: 'async' } });
    img.addEventListener('load', () => {
      const w = Number(img.naturalWidth);
      const h = Number(img.naturalHeight);
      if (!(w > 0) || !(h > 0)) return;
      applyCoverTier(box, coverTierOfRatio(w / h));
    });
    img.addEventListener('error', () => {
      box.classList.remove('cv-portrait', 'cv-square', 'cv-landscape');
      box.classList.add('cv-none');
      box.replaceChildren(el('span', { text: '封面加载失败' }));
    });
    box.appendChild(img);
    return box;
  }


  /* ===== components/poster.js ===== */
  /**
   * 海报墙（通用组件层，纯 CSS 瀑布流）
   */

  function renderPosterWall({ items = [], renderCard = () => el('div'), emptyText = '暂无海报' } = {}) {
    if (!Array.isArray(items) || items.length === 0) {
      return el('div', { class: 'state-box', role: 'status' }, [
        el('strong', { class: 'state-title', text: emptyText }),
        el('span', { class: 'state-desc', text: '列表为空时不占位，也不会出现空白卡片' }),
      ]);
    }
    const wall = el('div', 'poster-wall');
    for (const item of items) {
      const card = renderCard(item);
      if (!card) continue;
      card.classList.add('poster-card');
      wall.appendChild(card);
    }
    return wall;
  }

  function renderPosterCard({ cover = null, title = '', meta = [] } = {}) {
    const card = el('div');
    if (cover) card.appendChild(cover);
    if (title) card.appendChild(el('h3', { class: 'poster-title', text: title }));
    if (Array.isArray(meta) && meta.length > 0) {
      const metaRow = el('div', 'poster-meta');
      for (const m of meta) metaRow.appendChild(el('span', { text: String(m) }));
      card.appendChild(metaRow);
    }
    return card;
  }


  /* ===== components/tabbar.js ===== */
  /**
   * 顶部 Tabbar 与导航胶囊滚动进度控制（通用组件层）
   * - 兼容母版 createTabBar / DEFAULT_TABS（零平台字面量，支持 setProgress(x)）
   * - 融合实例三段式弹性胶囊（ScrollTimeline 优先，不支持时自动降级 rAF）
   */

  const DEFAULT_TABS = Object.freeze([
    { id: 'overview', label: '今日作战台', route: '#/overview', icon: 'sun' },
    { id: 'works', label: '内容与把关', route: '#/works', icon: 'layers' },
    { id: 'calendar', label: '发稿排期', route: '#/calendar', icon: 'calendar' },
    { id: 'inspirations', label: '选题弹药库', route: '#/inspirations', icon: 'list' },
    { id: 'qa', label: '问答与线索', route: '#/qa', icon: 'chat' },
    { id: 'ops', label: '通道与运维', route: '#/ops', icon: 'wrench' },
  ]);

  const TABBAR_ICON_PATHS = {
    sun: ['M12 4.5v2.2M12 17.3v2.2M4.5 12h2.2M17.3 12h2.2M6.7 6.7l1.6 1.6M15.7 15.7l1.6 1.6M17.3 6.7l-1.6 1.6M8.3 15.7l-1.6 1.6'],
    layers: ['M12 4l8 4.2-8 4.2-8-4.2L12 4z', 'M4 12.4l8 4.2 8-4.2', 'M4 16.4l8 4.2 8-4.2'],
    calendar: ['M5 6.5h14v13H5z', 'M8 4.2v3.2M16 4.2v3.2', 'M5 10.6h14'],
    list: ['M6.5 7.5h11M6.5 12h11M6.5 16.5h7'],
    chat: ['M4.8 6.2h14.4v10.2H12l-4.6 3.2v-3.2H4.8z'],
    wrench: ['M14.6 5.2a4 4 0 105.2 5.2L13 17.2l-2.2-2.2 4.8-4.8-1-5z', 'M8.2 15.8l-3 3'],
    dot: ['M12 13a1 1 0 100-2 1 1 0 000 2z'],
  };

  function renderTabbarIcon(name) {
    const paths = TABBAR_ICON_PATHS[name] || TABBAR_ICON_PATHS.dot;
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.7');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    for (const d of paths) {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      svg.appendChild(path);
    }
    return svg;
  }

  function normalizeTabs(tabs) {
    const list = Array.isArray(tabs) && tabs.length > 0 ? tabs : DEFAULT_TABS;
    const seen = new Set();
    const out = [];
    for (const raw of list) {
      const id = String(raw?.id || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        label: String(raw.label || id),
        route: String(raw.route || `#/${id}`),
        icon: String(raw.icon || 'dot'),
        badge: Math.max(0, Math.floor(Number(raw.badge) || 0)),
      });
    }
    return out;
  }

  function createTabBar({ tabs = DEFAULT_TABS, active = '', onSelect = null, ariaLabel = '主导航' } = {}) {
    let model = normalizeTabs(tabs);
    let activeId = model.some((t) => t.id === active) ? active : model[0]?.id || '';
    const badgeNodes = new Map();
    const tabNodes = new Map();
    let progressVal = 0;

    const wrap = el('div', { class: 'tabbar-wrap' });
    const nav = el('nav', { class: 'tabbar', attrs: { role: 'tablist', 'aria-label': ariaLabel } });
    wrap.appendChild(nav);

    const updateEdges = () => {
      const max = Math.max(0, nav.scrollWidth - nav.clientWidth);
      wrap.classList.toggle('has-left', nav.scrollLeft > 2 && max > 2);
      wrap.classList.toggle('has-right', nav.scrollLeft < max - 2 && max > 2);
    };

    const centerActive = (smooth = true) => {
      const node = tabNodes.get(activeId);
      if (!node) return;
      const max = Math.max(0, nav.scrollWidth - nav.clientWidth);
      if (max <= 2) {
        updateEdges();
        return;
      }
      const target = node.offsetLeft + node.offsetWidth / 2 - nav.clientWidth / 2;
      const minVisible = node.offsetLeft + node.offsetWidth - nav.clientWidth + 16;
      const maxVisible = node.offsetLeft - 16;
      const lo = Math.min(minVisible, maxVisible);
      const hi = Math.max(minVisible, maxVisible);
      const left = Math.max(0, Math.min(max, Math.max(lo, Math.min(hi, target))));
      nav.scrollTo({ left, behavior: smooth ? 'smooth' : 'auto' });
      updateEdges();
    };

    const setActive = (id, { notify = false, smooth = true } = {}) => {
      if (!tabNodes.has(id)) return;
      activeId = id;
      const idx = model.findIndex((t) => t.id === id);
      if (idx >= 0) progressVal = idx;
      for (const [tabId, node] of tabNodes) {
        const on = tabId === id;
        node.classList.toggle('is-active', on);
        node.setAttribute('aria-selected', on ? 'true' : 'false');
        node.tabIndex = on ? 0 : -1;
      }
      centerActive(smooth);
      if (notify && typeof onSelect === 'function') {
        const tab = model.find((t) => t.id === id);
        if (tab) onSelect(tab);
      }
    };

    const setProgress = (x) => {
      const maxIdx = Math.max(0, model.length - 1);
      progressVal = Math.max(0, Math.min(maxIdx, Number(x) || 0));
      const nearest = model[Math.round(progressVal)];
      if (nearest && nearest.id !== activeId) {
        setActive(nearest.id, { notify: false, smooth: false });
      }
      updateStickyIndicator(progressVal, { syncNavScroll: true });
    };

    const setBadge = (id, count) => {
      const badge = badgeNodes.get(id);
      if (!badge) return;
      const n = Math.max(0, Math.floor(Number(count) || 0));
      badge.textContent = n > 0 ? String(n > 99 ? '99+' : n) : '';
      badge.classList.toggle('is-empty', n <= 0);
      const tabNode = tabNodes.get(id);
      if (tabNode) tabNode.classList.toggle('has-badge', n > 0);
    };

    const render = () => {
      nav.replaceChildren();
      tabNodes.clear();
      badgeNodes.clear();
      for (const tab of model) {
        const btn = el('button', { class: 'tabbar-tab', type: 'button', attrs: { role: 'tab' } });
        btn.dataset.route = tab.route;
        btn.dataset.tabId = tab.id;
        btn.appendChild(el('span', { class: 'tabbar-icon' }, [renderTabbarIcon(tab.icon)]));
        btn.appendChild(el('span', { class: 'tabbar-label', text: tab.label }));
        const badge = el('span', { class: 'tabbar-badge', attrs: { 'aria-hidden': 'true' } });
        if (tab.badge > 0) {
          badge.textContent = tab.badge > 99 ? '99+' : String(tab.badge);
          btn.classList.add('has-badge');
        } else {
          badge.classList.add('is-empty');
        }
        btn.appendChild(badge);
        badgeNodes.set(tab.id, badge);
        tabNodes.set(tab.id, btn);
        btn.addEventListener('click', () => setActive(tab.id, { notify: true }));
        btn.addEventListener('keydown', (ev) => {
          const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
          if (!keys.includes(ev.key)) return;
          ev.preventDefault();
          const idx = model.findIndex((t) => t.id === tab.id);
          let next = idx;
          if (ev.key === 'ArrowLeft') next = (idx - 1 + model.length) % model.length;
          if (ev.key === 'ArrowRight') next = (idx + 1) % model.length;
          if (ev.key === 'Home') next = 0;
          if (ev.key === 'End') next = model.length - 1;
          const target = model[next];
          setActive(target.id, { notify: true });
          tabNodes.get(target.id)?.focus();
        });
        nav.appendChild(btn);
      }
      nav.addEventListener('scroll', updateEdges, { passive: true });
      setActive(activeId, { smooth: false });
    };

    const setTabs = (nextTabs, nextActive = '') => {
      model = normalizeTabs(nextTabs);
      if (nextActive && model.some((t) => t.id === nextActive)) activeId = nextActive;
      else if (!model.some((t) => t.id === activeId)) activeId = model[0]?.id || '';
      render();
    };

    render();
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', () => centerActive(false), { passive: true });
    }

    return {
      element: wrap,
      get active() {
        return activeId;
      },
      get progress() {
        return progressVal;
      },
      get tabs() {
        return model.map((t) => ({ ...t }));
      },
      setActive,
      setProgress,
      setTabs,
      setBadge,
      centerActive,
    };
  }

  // =========================================================================
  // 导航栏三段式弹性进度胶囊（ScrollTimeline 增强 + rAF 降级）
  // =========================================================================

  const NAV_CAP_D = 36;
  const NAV_CAP_R = 18;
  const NAV_BODY_BASE_W = 64;
  const NAV_FOLLOW_DURATION_MS = 270;

  const navIndicatorState = {
    routes: ['overview', 'works', 'calendar', 'inspirations', 'ops'],
    active: false,
    indicatorAnims: [],
    tabAnims: [],
    navTargetScrolls: [],
    navCenters: [],
    navEdges: [],
    usesScrollTimeline: false,
    navScrollRaf: 0,
    navScrollTarget: null,
    lastSnappedNavIdx: -1,
    lastProgress: 0,
  };

  function setNavIndicatorRoutes(routes) {
    if (Array.isArray(routes) && routes.length > 0) {
      navIndicatorState.routes = routes.slice();
    }
  }

  function setNavIndicatorActive(isActive) {
    navIndicatorState.active = Boolean(isActive);
  }

  function clampNum(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function createScrollBoundAnim(elNode, keyframes, scrollTimeline, durationMs = 4000) {
    if (scrollTimeline && typeof KeyframeEffect === 'function' && typeof Animation === 'function') {
      const eff = new KeyframeEffect(elNode, keyframes, { duration: 1000, fill: 'both' });
      const anim = new Animation(eff, scrollTimeline);
      anim.play();
      return anim;
    }
    return createPausedTimeline(elNode, keyframes, durationMs);
  }

  function getNavPureLabel(link) {
    if (!link) return '';
    if (link.dataset.label) return link.dataset.label;
    const clone = link.cloneNode(true);
    clone.querySelectorAll('.nav-badge-count, .nav-lbl-on').forEach((n) => n.remove());
    const label = (clone.textContent || '').trim();
    link.dataset.label = label;
    return label;
  }

  function syncNavScrollFade() {
    const nav = document.getElementById('main-nav');
    const wrap = document.getElementById('main-nav-wrap');
    if (!nav || !wrap) return;
    const maxScroll = Math.max(0, nav.scrollWidth - nav.clientWidth);
    wrap.classList.toggle('has-left', nav.scrollLeft > 4);
    wrap.classList.toggle('has-right', maxScroll > 4 && nav.scrollLeft < maxScroll - 4);
  }

  function calcNavTargetScrollLeft(nav, idx, routeList = navIndicatorState.routes) {
    if (!nav) return 0;
    const maxScroll = Math.max(0, nav.scrollWidth - nav.clientWidth);
    if (maxScroll <= 2) return 0;
    const link = nav.querySelector(`a[data-route="${routeList[idx]}"]`);
    if (!link) return Math.max(0, Math.min(maxScroll, (idx / Math.max(1, routeList.length - 1)) * maxScroll));
    const centerTarget = link.offsetLeft + link.offsetWidth / 2 - nav.clientWidth / 2;
    const minVisible = Math.max(0, link.offsetLeft + link.offsetWidth - nav.clientWidth + 24);
    const maxVisible = Math.max(0, Math.min(maxScroll, link.offsetLeft - 24));
    const lo = Math.min(minVisible, maxVisible);
    const hi = Math.max(minVisible, maxVisible);
    return Math.max(0, Math.min(maxScroll, Math.max(lo, Math.min(hi, centerTarget))));
  }

  function ensureNavIndicatorParts(indicator) {
    let capLeft = indicator.querySelector('.nav-cap-left');
    let capBody = indicator.querySelector('.nav-cap-body');
    let capRight = indicator.querySelector('.nav-cap-right');
    if (!capLeft || !capBody || !capRight) {
      capLeft = el('span', { class: 'nav-cap-left' });
      capBody = el('span', { class: 'nav-cap-body' });
      capRight = el('span', { class: 'nav-cap-right' });
      indicator.replaceChildren(capLeft, capBody, capRight);
    }
    return { capLeft, capBody, capRight };
  }

  function ensureNavDualLabels(nav, routes = navIndicatorState.routes) {
    if (!nav) return;
    for (const r of routes) {
      const link = nav.querySelector(`a[data-route="${r}"]`);
      if (!link) continue;
      const label = getNavPureLabel(link);
      const existingBadge = link.querySelector('.nav-badge-count');
      let baseSpan = link.querySelector('.nav-lbl-base');
      let onSpan = link.querySelector('.nav-lbl-on');
      if (baseSpan && onSpan) {
        if (baseSpan.textContent !== label) baseSpan.textContent = label;
        if (onSpan.textContent !== label) onSpan.textContent = label;
        continue;
      }
      baseSpan = el('span', { class: 'nav-lbl-base', text: label });
      onSpan = el('span', { class: 'nav-lbl-on', 'aria-hidden': 'true', text: label });
      const children = [baseSpan, onSpan];
      if (existingBadge) children.push(existingBadge);
      link.replaceChildren(...children);
    }
  }

  function cancelNavScrollAnim() {
    if (navIndicatorState.navScrollRaf) {
      cancelAnimationFrame(navIndicatorState.navScrollRaf);
      navIndicatorState.navScrollRaf = 0;
    }
    navIndicatorState.navScrollTarget = null;
  }

  function animateNavScrollTo(nav, targetSL, durationMs = NAV_FOLLOW_DURATION_MS) {
    const maxScroll = Math.max(0, nav.scrollWidth - nav.clientWidth);
    const clampedTarget = clampNum(targetSL, 0, maxScroll);
    if (
      navIndicatorState.navScrollRaf &&
      navIndicatorState.navScrollTarget !== null &&
      Math.abs(navIndicatorState.navScrollTarget - clampedTarget) <= 1
    ) {
      return;
    }
    cancelNavScrollAnim();
    const startLeft = nav.scrollLeft;
    const dist = clampedTarget - startLeft;
    if (Math.abs(dist) <= 1.5 || durationMs <= 0) {
      nav.scrollLeft = clampedTarget;
      syncNavScrollFade();
      return;
    }
    const startTs = performance.now();
    navIndicatorState.navScrollTarget = clampedTarget;

    const step = (now) => {
      if (!navIndicatorState.active || navIndicatorState.navScrollTarget !== clampedTarget) {
        navIndicatorState.navScrollRaf = 0;
        return;
      }
      const rawT = clampNum((now - startTs) / durationMs, 0, 1);
      const eased = 1 - Math.pow(1 - rawT, 3);
      nav.scrollLeft = startLeft + dist * eased;
      if (rawT < 1) {
        navIndicatorState.navScrollRaf = requestAnimationFrame(step);
        return;
      }
      navIndicatorState.navScrollRaf = 0;
      navIndicatorState.navScrollTarget = null;
      nav.scrollLeft = clampedTarget;
      syncNavScrollFade();
    };

    navIndicatorState.navScrollRaf = requestAnimationFrame(step);
  }

  function clearNavTimelines() {
    cancelNavScrollAnim();
    for (const a of navIndicatorState.indicatorAnims) cancelAnimSafe(a);
    navIndicatorState.indicatorAnims = [];
    for (const a of navIndicatorState.tabAnims) cancelAnimSafe(a);
    navIndicatorState.tabAnims = [];
    navIndicatorState.navTargetScrolls = [];
    navIndicatorState.navCenters = [];
    navIndicatorState.navEdges = [];
    navIndicatorState.usesScrollTimeline = false;
    navIndicatorState.lastSnappedNavIdx = -1;
  }

  function centerNavTabIfNeeded(idx, { smooth = true, force = false } = {}) {
    const nav = document.getElementById('main-nav');
    if (!nav || !navIndicatorState.active) return;
    if (nav.scrollWidth <= nav.clientWidth + 2) return;
    const edge = navIndicatorState.navEdges[idx];
    const targetSL = navIndicatorState.navTargetScrolls[idx];
    if (!edge || typeof targetSL !== 'number') return;

    if (!force) {
      const pad = 24;
      const visLeft = nav.scrollLeft + pad;
      const visRight = nav.scrollLeft + nav.clientWidth - pad;
      if (edge.left >= visLeft && edge.right <= visRight) {
        return;
      }
    }
    if (smooth) {
      animateNavScrollTo(nav, targetSL, NAV_FOLLOW_DURATION_MS);
    } else {
      cancelNavScrollAnim();
      nav.scrollLeft = targetSL;
      syncNavScrollFade();
    }
  }

  function rebuildNavTimelines(routes = navIndicatorState.routes) {
    const nav = document.getElementById('main-nav');
    const indicator = document.getElementById('nav-indicator');
    const viewRoot = document.getElementById('view-root');
    if (!nav || !indicator || !viewRoot || !navIndicatorState.active) return false;

    setNavIndicatorRoutes(routes);
    ensureNavDualLabels(nav, routes);
    const { capLeft, capBody, capRight } = ensureNavIndicatorParts(indicator);

    const links = routes.map((r) => nav.querySelector(`a[data-route="${r}"]`));
    if (links.some((l) => !l || l.offsetWidth <= 0)) return false;

    clearNavTimelines();

    const centers = links.map((l) => l.offsetLeft + l.offsetWidth / 2);
    const edges = links.map((l) => ({
      left: l.offsetLeft,
      right: l.offsetLeft + l.offsetWidth,
      width: Math.max(1, l.offsetWidth),
    }));
    const maxIdx = Math.max(1, routes.length - 1);
    const navTimelineMs = maxIdx * 1000;

    const capPoints = [];
    const leftFrames = [];
    const bodyFrames = [];
    const rightFrames = [];
    const pushBarFrame = (offset, leftPx, rightPx) => {
      const w = Math.max(NAV_CAP_D, rightPx - leftPx);
      const bodyW = Math.max(0, w - NAV_CAP_D);
      const bodyScaleX = bodyW / NAV_BODY_BASE_W;
      const normOffset = Number(offset.toFixed(6));
      capPoints.push({ offset: normOffset, left: leftPx, right: leftPx + w });
      leftFrames.push({
        offset: normOffset,
        transform: `translate3d(${leftPx.toFixed(2)}px, 0, 0)`,
        easing: 'linear',
      });
      bodyFrames.push({
        offset: normOffset,
        transform: `translate3d(${(leftPx + NAV_CAP_R).toFixed(2)}px, 0, 0) scaleX(${bodyScaleX.toFixed(5)})`,
        easing: 'linear',
      });
      rightFrames.push({
        offset: normOffset,
        transform: `translate3d(${(leftPx + w - NAV_CAP_D).toFixed(2)}px, 0, 0)`,
        easing: 'linear',
      });
    };

    for (let k = 0; k < routes.length - 1; k += 1) {
      const l0 = edges[k].left;
      const r0 = edges[k].right;
      const l1 = edges[k + 1].left;
      const r1 = edges[k + 1].right;
      const dL = l1 - l0;
      const dR = r1 - r0;
      pushBarFrame(k / maxIdx, l0, r0);
      pushBarFrame((k + 0.2) / maxIdx, l0 + 0.12 * dL, r0 + 0.3 * dR);
      pushBarFrame((k + 0.5) / maxIdx, l0 + 0.37 * dL, r0 + 0.63 * dR);
      pushBarFrame((k + 0.8) / maxIdx, l0 + 0.7 * dL, r0 + 0.88 * dR);
    }
    pushBarFrame(1, edges[routes.length - 1].left, edges[routes.length - 1].right);

    let scrollTimeline = null;
    if (typeof ScrollTimeline === 'function') {
      try {
        scrollTimeline = new ScrollTimeline({ source: viewRoot, axis: 'inline' });
      } catch {
        scrollTimeline = null;
      }
    }
    navIndicatorState.usesScrollTimeline = Boolean(scrollTimeline);

    const aLeft = createScrollBoundAnim(capLeft, leftFrames, scrollTimeline, navTimelineMs);
    const aBody = createScrollBoundAnim(capBody, bodyFrames, scrollTimeline, navTimelineMs);
    const aRight = createScrollBoundAnim(capRight, rightFrames, scrollTimeline, navTimelineMs);
    navIndicatorState.indicatorAnims = [aLeft, aBody, aRight].filter(Boolean);

    const dualAnims = [];
    for (let idx = 0; idx < links.length; idx += 1) {
      const link = links[idx];
      const baseSpan = link.querySelector('.nav-lbl-base');
      const onSpan = link.querySelector('.nav-lbl-on');
      if (!baseSpan || !onSpan) continue;
      const e = edges[idx];
      const baseFrames = [];
      const onFrames = [];
      for (const pt of capPoints) {
        const overlapPx = Math.max(0, Math.min(pt.right, e.right) - Math.max(pt.left, e.left));
        const ratio = clampNum(overlapPx / e.width, 0, 1);
        const onOp = ratio >= 0.84 ? 1 : ratio <= 0.52 ? 0 : Number(((ratio - 0.52) / 0.32).toFixed(3));
        const baseOp = Number((1 - onOp).toFixed(3));
        baseFrames.push({ offset: pt.offset, opacity: baseOp, easing: 'linear' });
        onFrames.push({ offset: pt.offset, opacity: onOp, easing: 'linear' });
      }
      const aBase = createScrollBoundAnim(baseSpan, baseFrames, scrollTimeline, navTimelineMs);
      const aOn = createScrollBoundAnim(onSpan, onFrames, scrollTimeline, navTimelineMs);
      if (aBase) dualAnims.push(aBase);
      if (aOn) dualAnims.push(aOn);
    }
    navIndicatorState.tabAnims = dualAnims;

    navIndicatorState.navCenters = centers;
    navIndicatorState.navEdges = edges;
    navIndicatorState.navTargetScrolls = links.map((_, idx) => calcNavTargetScrollLeft(nav, idx, routes));
    return navIndicatorState.indicatorAnims.length === 3;
  }

  function updateStickyIndicator(progress, { syncNavScroll = true } = {}) {
    const nav = document.getElementById('main-nav');
    if (!nav || !navIndicatorState.active) return;

    if (navIndicatorState.indicatorAnims.length < 3 && !rebuildNavTimelines()) return;

    const maxIdx = Math.max(0, navIndicatorState.routes.length - 1);
    const p = clampNum(Number(progress || 0), 0, maxIdx);
    navIndicatorState.lastProgress = p;

    if (navIndicatorState.usesScrollTimeline) {
      return;
    }

    const timeMs = p * 1000;
    for (let k = 0; k < navIndicatorState.indicatorAnims.length; k += 1) {
      const ia = navIndicatorState.indicatorAnims[k];
      if (ia) ia.currentTime = timeMs;
    }
    for (let k = 0; k < navIndicatorState.tabAnims.length; k += 1) {
      const ta = navIndicatorState.tabAnims[k];
      if (ta) ta.currentTime = timeMs;
    }

    if (syncNavScroll && navIndicatorState.navTargetScrolls.length === navIndicatorState.routes.length) {
      const i0 = Math.floor(p);
      const i1 = Math.min(maxIdx, i0 + 1);
      const t = p - i0;
      const s0 = navIndicatorState.navTargetScrolls[i0];
      const s1 = navIndicatorState.navTargetScrolls[i1];
      nav.scrollLeft = s0 + (s1 - s0) * t;
    }
  }


  /* ===== src/demo-main.js ===== */
  /**
   * 2.0 静态演示版主脚本（源文件）
   *
   * 它不直接以 ESM 跑在浏览器里：`build.mjs` 会把它和 2.0 母版的
   * `public/components/*.js` 拼成一个经典脚本 `app.js`，因此直接双击
   * `index.html`（file://）即可打开，无需 Node、无需启动服务。
   *
   * 依赖（构建时由组件层注入到同一 IIFE 作用域）：
   * el / renderPager / registerHelp / renderTitleWithHelp / setCoverProfiles / renderCover /
   * renderPosterWall / renderPosterCard / renderChip / statusChip / showToast /
   * openDialog / openSheet / renderEmpty / createTabBar / DEFAULT_TABS
   */

  const DEMO_TABS = DEFAULT_TABS.map((tab) => ({ ...tab, badge: tab.id === 'ops' ? 2 : 0 }));

  const DAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

  setCoverProfiles({
    slot_1: { ratio: 16 / 9, label: '横版长视频' },
    slot_2: { ratio: 9 / 16, label: '竖版短视频' },
    slot_3: { ratio: 3 / 4, label: '竖版图文' },
    slot_4: { ratio: 16 / 9, label: '长文专栏' },
    slot_5: { ratio: 6 / 7, label: '方竖短片' },
    slot_6: { ratio: 2.35, label: '宽幅图文' },
  });

  const DEMO_DATA = {
    overview: {
      kicker: '静态演示数据 · 双击 index.html 即可体验 2.0 全部通用组件',
      kpis: [
        { label: '待你处理', value: '3', hint: '红灯 1 · 待发 2' },
        { label: '今日待发', value: '2', hint: '均已配好封面与标题' },
        { label: '本周已上线', value: '9', hint: '较上周 +2' },
        { label: '自动化正常', value: '5 项', hint: '取样 · 回流 · 降噪' },
      ],
      tasks: [
        { title: '示例任务 01：核验一条待发作品的封面比例与合规清单', meta: '今天 10:00 · 需要你确认' },
        { title: '示例任务 02：把一条复盘卡归档到知识库', meta: '今天 14:00 · 自动生成，等你过目' },
        { title: '示例任务 03：补一条渠道登录态', meta: '明天 09:00 · 只有你能做' },
        { title: '示例任务 04：检查本周发稿排期的空档', meta: '周四 · 建议提前准备' },
        { title: '示例任务 05：确认下周候选选题清单', meta: '周五 · 5 个候选' },
        { title: '示例任务 06：清理三个月前的旧草稿', meta: '任意时间 · 低优先级' },
        { title: '示例任务 07：核对每日粉丝快照是否更新', meta: '每天 09:30 自动写入' },
        { title: '示例任务 08：复核一条异常提示的作品', meta: '已自动留档，只需看一眼' },
        { title: '示例任务 09：补充一条选题的参考资料', meta: '来自知识库收藏夹' },
        { title: '示例任务 10：确认热点切入角度与变现锚点', meta: '时效 24 小时' },
        { title: '示例任务 11：把长文拆成三条短内容分发', meta: '可选动作' },
        { title: '示例任务 12：汇总本周数据复盘周报', meta: '周日自动汇总' },
      ],
    },
    works: [
      { title: '示例作品 01 · 已上线长文专栏', platform: 'slot_4', ratio: 16 / 9, color: '#0071e3', tag: '已上线' },
      { title: '示例作品 02 · 竖版短视频成片', platform: 'slot_2', ratio: 9 / 16, color: '#1d1d1f', tag: '已上线' },
      { title: '示例作品 03 · 3:4 竖版图文卡片', platform: 'slot_3', ratio: 3 / 4, color: '#ff2442', tag: '待发' },
      { title: '示例作品 04 · 2.35:1 宽幅图文', platform: 'slot_6', ratio: 2.35, color: '#07c160', tag: '待发' },
      { title: '示例作品 05 · 6:7 短片草稿', platform: 'slot_5', ratio: 6 / 7, color: '#fa9d3b', tag: '草稿' },
      { title: '示例作品 06 · 16:9 横版投稿', platform: 'slot_1', ratio: 16 / 9, color: '#00a1d6', tag: '已排期' },
    ],
    calendar: DAY_NAMES.map((day, i) => ({
      day,
      date: '12-' + String(9 + i).padStart(2, '0'),
      items:
        i % 3 === 0
          ? ['示例：长文一篇 · 10:00', '示例：短视频一条 · 20:00']
          : i % 3 === 1
            ? ['示例：图文笔记一篇']
            : [],
    })),
    inspirations: Array.from({ length: 18 }, (_, i) => ({
      title: '示例选题 ' + String(i + 1).padStart(2, '0') + '：用一句话讲清这个选题为什么值得做',
      meta: '来源：知识库收藏夹 · 匹配度 ' + (90 - i) + '%',
    })),
    qa: {
      questions: Array.from({ length: 9 }, (_, i) => ({
        title: '示例问题 ' + String(i + 1).padStart(2, '0') + '：如何切入这个高关注提问',
        meta: '关注 ' + (1200 + i * 37) + ' · 回答 ' + (42 + i),
      })),
      leads: [
        { title: '示例线索 01：评论区询问更细的操作步骤', meta: '意向分 86 · 建议回复已备好' },
        { title: '示例线索 02：私信询问可复用模板', meta: '意向分 78 · 建议回复已备好' },
        { title: '示例线索 03：询问上线周期与落地成本', meta: '意向分 71 · 建议回复已备好' },
      ],
    },
    ops: {
      rows: [
        { name: '知识库连接', state: 'ok', detail: '最近一次检查 2 分钟前' },
        { name: '定时取样', state: 'ok', detail: '24h / 72h 里程碑均正常' },
        { name: '复盘回流', state: 'ok', detail: '本周已写 4 张卡片' },
        { name: '渠道登录态', state: 'warn', detail: '有 1 个渠道需要你重新登录' },
        { name: '离线补发队列', state: 'warn', detail: '2 条等待重试，退避中' },
        { name: '本机备份', state: 'ok', detail: '示例数据，不涉及真实文件' },
      ],
      actions: [
        { title: '导入内容台账', meta: '今天 09:12 · 已完成 · 12 条更新' },
        { title: '全量合规复检', meta: '今天 09:00 · 已完成 · 0 条红灯' },
        { title: '补发队列重试', meta: '今天 08:40 · 已完成 · 2 条成功' },
      ],
    },
  };

  const demoState = {
    route: 'overview',
    pages: { overview: 1, inspirations: 1, qa: 1 },
    sizes: { overview: 5, inspirations: 5, qa: 5 },
  };

  const DEMO_SVG_NS = ['http', '://', 'www.w3.org', '/2000/svg'].join('');

  function demoCoverDataUri(color, ratio, label) {
    const w = 320;
    const h = Math.round(w / ratio);
    const svg =
      '<svg xmlns="' +
      DEMO_SVG_NS +
      '" width="' +
      w +
      '" height="' +
      h +
      '">' +
      '<rect width="100%" height="100%" fill="' +
      color +
      '"/>' +
      '<text x="50%" y="50%" fill="rgba(255,255,255,.78)" font-family="system-ui" font-size="14" text-anchor="middle" dominant-baseline="middle">' +
      label +
      '</text></svg>';
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  }

  function demoPanel(title, desc, children, helpKey) {
    const box = el('section', 'panel');
    const head = el('div', 'panel-head');
    if (helpKey) head.appendChild(renderTitleWithHelp({ text: title, helpKey, helpLabel: '查看这一块的说明' }));
    else head.appendChild(el('h3', { class: 'panel-title', text: title }));
    if (desc) head.appendChild(el('span', { class: 'panel-note', text: desc }));
    box.appendChild(head);
    for (const child of children || []) if (child) box.appendChild(child);
    return box;
  }

  function demoPageHead(title, desc) {
    const head = el('div', 'page-head');
    const wrap = el('div');
    wrap.appendChild(el('h1', { class: 'page-title', text: title }));
    wrap.appendChild(el('p', { class: 'page-desc', text: desc }));
    head.appendChild(wrap);
    return head;
  }

  function demoList(items, pageKey, scrollTarget) {
    const size = demoState.sizes[pageKey] || 5;
    const page = demoState.pages[pageKey] || 1;
    const slice = items.slice((page - 1) * size, page * size);
    const list = el('div', 'list-stack');
    for (const item of slice) {
      const row = el('div', 'list-row');
      const main = el('div', 'list-main');
      main.appendChild(el('div', { class: 'list-title', text: item.title }));
      main.appendChild(el('div', { class: 'list-sub', text: item.meta }));
      row.appendChild(main);
      list.appendChild(row);
    }
    const wrap = el('div');
    wrap.appendChild(list);
    const pager = renderPager({
      total: items.length,
      page,
      pageSize: size,
      pageSizeOptions: [5, 10, 20],
      scrollTarget,
      onChange: ({ page: next, pageSize }) => {
        demoState.pages[pageKey] = next;
        demoState.sizes[pageKey] = pageSize;
        renderDemo();
      },
    });
    if (pager) wrap.appendChild(pager);
    return wrap;
  }

  const DEMO_RENDERERS = {
    overview(root) {
      root.appendChild(
        demoPageHead('今日作战台', '静态演示（2.0）：六个入口、分页、说明气泡、海报墙与弹层均来自真实通用组件')
      );
      const kpiWrap = el('div', 'bento-grid');
      for (const kpi of DEMO_DATA.overview.kpis) {
        const card = el('div', 'kpi-card');
        card.appendChild(el('span', { class: 'kpi-label', text: kpi.label }));
        card.appendChild(el('span', { class: 'kpi-value', text: kpi.value }));
        card.appendChild(el('span', { class: 'kpi-trend', text: kpi.hint }));
        kpiWrap.appendChild(card);
      }
      root.appendChild(demoPanel('关键指标', DEMO_DATA.overview.kicker, [kpiWrap]));
      root.appendChild(
        demoPanel(
          '今天要做的事',
          '翻页自动滚回顶部',
          [demoList(DEMO_DATA.overview.tasks, 'overview', '#view-root')],
          'demoTodayTasks'
        )
      );
    },
    works(root) {
      root.appendChild(demoPageHead('内容与把关', '海报墙按 3 列排布，自动适配六种封面比例，手机端降为单列'));
      const chips = el('div', 'toolbar', [
        renderChip({ tone: 'good', text: '已上线 2' }),
        renderChip({ tone: 'info', text: '待发 2' }),
        renderChip({ tone: 'muted', text: '草稿 1' }),
        renderChip({ tone: 'info', text: '已排期 1' }),
      ]);
      const wall = renderPosterWall({
        items: DEMO_DATA.works,
        renderCard: (item) =>
          renderPosterCard({
            cover: renderCover({
              platform: item.platform,
              src: demoCoverDataUri(item.color, item.ratio, item.tag),
              alt: item.title + '封面',
            }),
            title: item.title,
            meta: [item.tag, '演示样本'],
          }),
      });
      root.appendChild(demoPanel('作品海报墙', '六种封面比例样本', [chips, wall]));
    },
    calendar(root) {
      root.appendChild(demoPageHead('发稿排期', '按天排布，空档一目了然'));
      const grid = el('div', 'list-stack');
      for (const item of DEMO_DATA.calendar) {
        const row = el('div', 'list-row');
        const main = el('div', 'list-main');
        main.appendChild(el('div', { class: 'list-title', text: item.day + ' · ' + item.date }));
        main.appendChild(
          el('div', { class: 'list-sub', text: item.items.length > 0 ? item.items.join('　') : '当天没有安排' })
        );
        row.appendChild(main);
        row.appendChild(
          item.items.length === 0
            ? renderChip({ tone: 'muted', text: '空档' })
            : renderChip({ tone: 'info', text: item.items.length + ' 篇' })
        );
        grid.appendChild(row);
      }
      root.appendChild(demoPanel('本周排期', '静态示例', [grid]));
    },
    inspirations(root) {
      root.appendChild(demoPageHead('选题弹药库', '素材持续增长，列表自动分页并支持翻页回顶'));
      root.appendChild(
        demoPanel(
          '候选选题',
          '每页 5 条，翻页自动回顶',
          [demoList(DEMO_DATA.inspirations, 'inspirations', '#view-root')],
          'demoIdeasList'
        )
      );
    },
    qa(root) {
      root.appendChild(demoPageHead('问答与线索', '问题池与高意向线索分卡展示'));
      root.appendChild(
        demoPanel('问题池', '静态示例，不带真实链接', [demoList(DEMO_DATA.qa.questions, 'qa', '#view-root')])
      );
      const leads = el('div', 'list-stack');
      for (const lead of DEMO_DATA.qa.leads) {
        const row = el('div', 'list-row');
        const main = el('div', 'list-main');
        main.appendChild(el('div', { class: 'list-title', text: lead.title }));
        main.appendChild(el('div', { class: 'list-sub', text: lead.meta }));
        row.appendChild(main);
        row.appendChild(renderChip({ tone: 'warn', text: '待回复' }));
        leads.appendChild(row);
      }
      root.appendChild(demoPanel('高意向线索', '静态示例', [leads]));
    },
    ops(root) {
      root.appendChild(demoPageHead('通道与运维', '只读展示自动化状态与通用反馈组件，不包含任何公域自动发布动作'));
      const rows = el('div', 'list-stack');
      for (const item of DEMO_DATA.ops.rows) {
        const row = el('div', 'list-row');
        const main = el('div', 'list-main');
        main.appendChild(el('div', { class: 'list-title', text: item.name }));
        main.appendChild(el('div', { class: 'list-sub', text: item.detail }));
        row.appendChild(main);
        row.appendChild(statusChip(item.state === 'ok' ? 'ok' : 'warn'));
        rows.appendChild(row);
      }
      const actions = el('div', 'list-stack');
      for (const item of DEMO_DATA.ops.actions) {
        const row = el('div', 'list-row');
        const main = el('div', 'list-main');
        main.appendChild(el('div', { class: 'list-title', text: item.title }));
        main.appendChild(el('div', { class: 'list-sub', text: item.meta }));
        row.appendChild(main);
        actions.appendChild(row);
      }
      root.appendChild(demoPanel('运行状态', '静态示例', [rows]));
      root.appendChild(demoPanel('运维动作记录', '静态示例', [actions]));

      const buttons = el('div', 'toolbar');
      const toastBtn = el('button', { class: 'btn btn-sm', type: 'button', text: '弹一条 Toast' });
      toastBtn.addEventListener('click', () => showToast('演示提示 · 2.0 通用组件运行正常'));
      const dlgBtn = el('button', { class: 'btn btn-sm', type: 'button', text: '打开对话框' });
      dlgBtn.addEventListener('click', () =>
        openDialog({
          title: '演示对话框',
          body: el('p', { class: 'panel-note', text: '原生 dialog 组件，支持遮罩点击与 ESC 关闭。' }),
          actions: [{ label: '取消' }, { label: '确认', tone: 'primary', onClick: () => showToast('已确认') }],
        })
      );
      const sheetBtn = el('button', { class: 'btn btn-sm', type: 'button', text: '打开底部抽屉' });
      sheetBtn.addEventListener('click', () =>
        openSheet({
          title: '演示抽屉',
          body: el('p', { class: 'panel-note', text: '手机端与桌面端共用的底部抽屉组件。' }),
        })
      );
      buttons.appendChild(toastBtn);
      buttons.appendChild(dlgBtn);
      buttons.appendChild(sheetBtn);
      root.appendChild(
        demoPanel('反馈与浮层', '点击验证交互', [
          buttons,
          renderEmpty({ title: '空态组件示例', desc: '无数据时给出清晰中文说明与下一步动作' }),
        ])
      );
    },
  };

  registerHelp('demoTodayTasks', {
    title: '「今天要做的事」怎么来的',
    sections: [
      ['来源', '汇总待发作品、复盘卡、渠道登录态与排期空档，合为一张待办清单。'],
      ['为什么精简', '只展示今天需要你亲自确认的事项；可自动处理的留给后台流水线。'],
      ['自动回顶', '翻页后平滑回到列表顶部，只有 1 页时自动隐藏分页组件。'],
    ],
  });

  registerHelp('demoIdeasList', {
    title: '分页组件说明',
    sections: [
      ['数据持续增长', '知识库每日都有新收藏进入候选池，列表分页保证长列表流畅可读。'],
      ['每页条数可调', '支持 5 / 10 / 20 条切换，切换后自动回到第一页避免空页。'],
    ],
  });

  function renderDemo() {
    const root = document.getElementById('view-root');
    if (!root) return;
    root.replaceChildren();
    const fn = DEMO_RENDERERS[demoState.route] || DEMO_RENDERERS.overview;
    fn(root);
  }

  function bindThemeToggle() {
    const btn = document.getElementById('theme-toggle');
    if (!btn) return;
    const syncLabel = () => {
      const isDark = document.documentElement.dataset.theme === 'dark';
      btn.textContent = isDark ? '切回浅色' : '深色模式';
      btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
    };
    btn.addEventListener('click', () => {
      const nextDark = document.documentElement.dataset.theme !== 'dark';
      if (nextDark) document.documentElement.dataset.theme = 'dark';
      else delete document.documentElement.dataset.theme;
      syncLabel();
    });
    syncLabel();
  }

  function bootDemo() {
    const host = document.getElementById('nav-host');
    if (!host) return;
    const bar = createTabBar({
      tabs: DEMO_TABS,
      active: demoState.route,
      onSelect: (tab) => {
        demoState.route = tab.id;
        demoState.pages[tab.id] = 1;
        renderDemo();
        window.scrollTo({ top: 0, behavior: 'auto' });
      },
    });
    host.appendChild(bar.element);
    bindThemeToggle();
    renderDemo();
  }

  bootDemo();

})();
