import { assertSourceOnlyPlatformBlocked, guardDraftTransition, recordRiskReview, prefillCheck } from '../rules/risk-review.mjs';
import { sendJson, WbError } from '../http/errors.mjs';
import { readJsonBody } from '../http/guard.mjs';
import { sha256Hex } from '../lib/hash.mjs';
import { validateStoredAssetRel } from '../lib/paths.mjs';
import { assertTransition } from '../lib/state-machine.mjs';
import { isValidDateStr, nowMs, todayShanghai } from '../lib/time.mjs';
import { ulid } from '../lib/ulid.mjs';
import { computeBlueOceanScore } from '../importers/question-pool.mjs';
import { isSourceOnlyPlatform, resolveQaTableName, resolveQaWorkCol, schemaMeta } from '../lib/rules-loader.mjs';
import { lintSuggestedReply, runComplianceCheck } from '../rules/engine.mjs';
import { autoArchivePublishedRedWork, serializeWork, VALID_LINES, VALID_PLATFORMS, VALID_STATUSES } from './works.mjs';
import { serializeLead } from './leads.mjs';
import { evaluateHeartbeats, markHeartbeat } from '../lib/heartbeats.mjs';
import { invalidateFaultsCache } from './ops.mjs';

const IDEM_TTL_MS = 24 * 60 * 60 * 1000;

async function withBotIdempotency(ctx, req, res, traceId, fn) {
  const bot = ctx.auth.requireBotAuth(req);
  const idemKey = String(req.headers['idempotency-key'] || '').trim();
  if (!idemKey || idemKey.length < 8) {
    throw new WbError('INVALID_REQUEST', 400, 'Idempotency-Key header is required for /api/bot/* writes');
  }
  const { raw, body } = await readJsonBody(req);
  const requestSha = sha256Hex(String(req.url || '').split('?')[0].endsWith('/risk-review') ? req.url + '\n' + raw : raw);
  const scope = `bot:${bot.botName}`;
  const now = nowMs();

  const existing = ctx.db
    .prepare(
      'SELECT request_sha256, status_code, response_json, expires_at FROM idempotency_keys WHERE scope = ? AND key = ?'
    )
    .get(scope, idemKey);
  if (existing && Number(existing.expires_at) > now) {
    if (existing.request_sha256 !== requestSha) {
      throw new WbError('IDEMPOTENCY_CONFLICT', 422, 'Idempotency-Key reused with different payload');
    }
    sendJson(res, Number(existing.status_code), JSON.parse(existing.response_json));
    return;
  }

  const { status, data } = await fn(bot, body, now);

  ctx.db
    .prepare(
      `INSERT OR REPLACE INTO idempotency_keys(scope, key, request_sha256, status_code, response_json, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(scope, idemKey, requestSha, status, JSON.stringify(data), now, now + IDEM_TTL_MS);

  sendJson(res, status, data);
}

export async function handleBotUpsertWork(ctx, req, res, params, url, traceId) {
  await withBotIdempotency(ctx, req, res, traceId, async (bot, body, now) => {
    const extKey = String(body.ext_key || '').trim();
    const platform = String(body.platform || '');
    const line = String(body.line || 'B');
    const title = String(body.title || '').trim();
    const status = String(body.status || 'drafting');
    const planDate = body.plan_date ? String(body.plan_date) : todayShanghai(now);

    if (!extKey) throw new WbError('INVALID_REQUEST', 400, 'ext_key is required');
    if (!VALID_PLATFORMS.has(platform)) throw new WbError('INVALID_REQUEST', 400, 'Invalid platform');
    if (isSourceOnlyPlatform(platform, ctx.cfg)) {
      throw new WbError('SOURCE_ONLY_PLATFORM', 400, '知乎仅作选题来源，不支持创建或推进知乎分发作品');
    }
    if (!VALID_LINES.has(line)) throw new WbError('INVALID_REQUEST', 400, 'Invalid line');
    if (!VALID_STATUSES.has(status)) throw new WbError('INVALID_REQUEST', 400, 'Invalid status');
    if (!title) throw new WbError('INVALID_REQUEST', 400, 'title is required');
    if (!isValidDateStr(planDate)) throw new WbError('INVALID_REQUEST', 400, 'plan_date must be YYYY-MM-DD');
    const existing = ctx.db.prepare('SELECT * FROM works WHERE ext_key = ?').get(extKey);
    if (existing && isSourceOnlyPlatform(existing.platform, ctx.cfg)) {
      throw new WbError(
        'SOURCE_ONLY_PLATFORM',
        400,
        '知乎仅作选题来源，存量历史记录禁止修改平台或推进分发状态，仅支持归入复盘留档或取消选题'
      );
    }
    // 首次入库还没有可核对的复检记录，先按目标状态检查，禁止直接创建待发布作品。
    if (!existing) await guardDraftTransition(ctx, null, { status, platform });
    if (status === 'scheduled' && !body.scheduled_at) {
      throw new WbError('INVALID_REQUEST', 400, 'scheduled status requires scheduled_at');
    }
    const publishedAt =
      (status === 'published' || status === 'restricted') && !body.published_at ? now : body.published_at || null;

    const coverPath = body.cover_path ? validateStoredAssetRel(ctx.cfg, body.cover_path) : null;
    const hasPortraitField = Object.prototype.hasOwnProperty.call(body, 'cover_portrait_path');
    const coverPortraitPath = hasPortraitField ? validateStoredAssetRel(ctx.cfg, body.cover_portrait_path) : null;
    const videoPath = body.video_path ? validateStoredAssetRel(ctx.cfg, body.video_path) : null;
    const copyPath = body.copy_path ? validateStoredAssetRel(ctx.cfg, body.copy_path) : null;
    const wechatHtmlPath = body.wechat_html_path ? validateStoredAssetRel(ctx.cfg, body.wechat_html_path) : null;
    const chaptersPath = body.native_chapters_path ? validateStoredAssetRel(ctx.cfg, body.native_chapters_path) : null;
    const assetsArr = Array.isArray(body.assets) ? body.assets.map((p) => validateStoredAssetRel(ctx.cfg, p)) : [];

    const qaCol = resolveQaWorkCol(ctx.db);
    const legacyQaCol = schemaMeta().qaWorkCol || 'qa_question_id';
    const incomingQaId = body.qa_question_id ?? body[legacyQaCol] ?? body.question_id;
    let workId;
    if (existing) {
      await guardDraftTransition(ctx,existing,{...existing,status,platform,title,
        short_title:body.short_title ?? existing.short_title,desc_text:body.desc_text ?? existing.desc_text,
        cover_path:coverPath ?? existing.cover_path,cover_portrait_path:hasPortraitField ? coverPortraitPath : existing.cover_portrait_path,
        video_path:videoPath ?? existing.video_path,copy_path:copyPath ?? existing.copy_path,
        wechat_html_path:wechatHtmlPath ?? existing.wechat_html_path,assets_json:assetsArr.length ? JSON.stringify(assetsArr) : existing.assets_json,
        native_chapters_path:chaptersPath ?? existing.native_chapters_path,chapters_key:body.chapters_key ?? existing.chapters_key});
      workId = existing.id;
      const updated = ctx.db
        .prepare(
          `UPDATE works
              SET platform = ?, line = ?, title = ?, short_title = ?, desc_text = ?,
                  status = ?, plan_date = ?, scheduled_at = ?, published_at = ?, url = ?,
                  platform_ref = ?, ${qaCol} = ?, cover_path = ?, cover_portrait_path = ?, video_path = ?, copy_path = ?,
                  wechat_html_path = ?, assets_json = ?, native_chapters_path = ?, chapters_key = ?,
                  version = version + 1, updated_at = ?
            WHERE id = ? AND version = ?`
        )
        .run(
          platform,
          line,
          title,
          body.short_title ?? existing.short_title,
          body.desc_text ?? existing.desc_text,
          status,
          planDate,
          body.scheduled_at ?? existing.scheduled_at,
          publishedAt ?? existing.published_at,
          body.url ?? existing.url,
          body.platform_ref ?? existing.platform_ref,
          incomingQaId ?? existing[qaCol],
          coverPath ?? existing.cover_path,
          hasPortraitField ? coverPortraitPath : (existing.cover_portrait_path ?? null),
          videoPath ?? existing.video_path,
          copyPath ?? existing.copy_path,
          wechatHtmlPath ?? existing.wechat_html_path,
          assetsArr.length ? JSON.stringify(assetsArr) : existing.assets_json,
          chaptersPath ?? existing.native_chapters_path,
          body.chapters_key ?? existing.chapters_key,
          now,
          workId, existing.version
        );
      if (!updated.changes) throw new WbError('CONFLICT',409,'作品已变化，请重试');
    } else {
      workId = ulid(now);
      ctx.db
        .prepare(
          `INSERT INTO works(
             id, ext_key, platform, line, title, short_title, desc_text,
             status, plan_date, scheduled_at, published_at, url, platform_ref,
             ${qaCol}, cover_path, cover_portrait_path, video_path, copy_path, wechat_html_path,
             assets_json, native_chapters_path, chapters_key, version, created_by, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
        )
        .run(
          workId,
          extKey,
          platform,
          line,
          title,
          body.short_title || null,
          body.desc_text || null,
          status,
          planDate,
          body.scheduled_at || null,
          publishedAt,
          body.url || null,
          body.platform_ref || null,
          incomingQaId || null,
          coverPath,
          coverPortraitPath,
          videoPath,
          copyPath,
          wechatHtmlPath,
          JSON.stringify(assetsArr),
          chaptersPath,
          body.chapters_key || null,
          bot.botName,
          now,
          now
        );
    }

    const row = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(workId);
    const report = await runComplianceCheck(row, ctx.cfg);
    ctx.db
      .prepare('UPDATE works SET compliance_level = ?, compliance_checked_at = ?, compliance_json = ? WHERE id = ?')
      .run(report.level, now, JSON.stringify(report.result), workId);
    if (status === 'published' && report.level === 'red') {
      autoArchivePublishedRedWork(ctx.db, workId, {
        audit: ctx.audit,
        traceId,
        actorRole: 'bot',
        actorLabel: bot.botName,
        cfg: ctx.cfg,
      });
    }

    const finalRow = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(workId);
    ctx.audit.record({
      traceId,
      actorRole: 'bot',
      actorLabel: bot.botName,
      action: 'bot_upsert_work',
      targetType: 'work',
      targetId: workId,
      result: 'ok',
      detail: { ext_key: extKey, compliance_level: report.level },
    });

    return { status: existing ? 200 : 201, data: { work: serializeWork(finalRow,ctx) } };
  });
}

export async function handleBotPatchWork(ctx, req, res, params, url, traceId) {
  await withBotIdempotency(ctx, req, res, traceId, async (bot, body, now) => {
    const ifMatch = String(req.headers['if-match'] || '').trim();
    if (!ifMatch) throw new WbError('PRECONDITION_REQUIRED', 428, 'If-Match header is required');
    const expectedVer = Number(ifMatch.replace(/^"|"$/g, ''));
    if (!Number.isInteger(expectedVer) || expectedVer < 1) {
      throw new WbError('INVALID_REQUEST', 400, 'Invalid If-Match version');
    }

    const row = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(params.id);
    if (!row) throw new WbError('NOT_FOUND', 404, 'Work not found');
    if (Number(row.version) !== expectedVer) {
      throw new WbError('CONFLICT', 409, `Version conflict: expected ${expectedVer}, current ${row.version}`);
    }

    const nextStatus = body.status !== undefined ? String(body.status) : row.status;
    const platformRefOnly = Object.keys(body).length === 1 && Object.hasOwn(body, 'platform_ref');
    if (body.status !== undefined) {
      if (!VALID_STATUSES.has(nextStatus)) throw new WbError('INVALID_REQUEST', 400, 'Invalid status');
      assertSourceOnlyPlatformBlocked(row.platform, { row, nextStatus, action: 'bot_patch', cfg: ctx.cfg, platformRefOnly });
      assertTransition(row.status, nextStatus);
    }

    const nextScheduledAt = body.scheduled_at !== undefined ? body.scheduled_at : row.scheduled_at;
    if (nextStatus === 'scheduled' && !nextScheduledAt) {
      throw new WbError('INVALID_REQUEST', 400, 'scheduled status requires scheduled_at');
    }
    let nextPublishedAt = body.published_at !== undefined ? body.published_at : row.published_at;
    if ((nextStatus === 'published' || nextStatus === 'restricted') && !nextPublishedAt) {
      nextPublishedAt = now;
    }
    const nextCoverPortraitPath =
      body.cover_portrait_path !== undefined
        ? validateStoredAssetRel(ctx.cfg, body.cover_portrait_path)
        : (row.cover_portrait_path ?? null);

    await guardDraftTransition(ctx,row,{...row,status:nextStatus,cover_portrait_path:nextCoverPortraitPath},
      { platformRefOnly, statusExplicit: body.status !== undefined });
    let nextDispatchedAt = row.dispatched_at ? Number(row.dispatched_at) : null;
    let nextDispatchedTo = row.dispatched_to || null;
    if (body.dispatched_at !== undefined) {
      if (body.dispatched_at !== null) {
        throw new WbError('INVALID_REQUEST', 400, 'PATCH 仅支持传 dispatched_at: null 清空派单记录');
      }
      nextDispatchedAt = null;
      nextDispatchedTo = null;
    }

    const resUpd = ctx.db
      .prepare(
        `UPDATE works
            SET status = ?, published_at = ?, url = ?, platform_ref = ?,
                scheduled_at = ?, cover_portrait_path = ?, dispatched_at = ?, dispatched_to = ?,
                version = version + 1, updated_at = ?
          WHERE id = ? AND version = ?`
      )
      .run(
        nextStatus,
        nextPublishedAt,
        body.url ?? row.url,
        body.platform_ref ?? row.platform_ref,
        nextScheduledAt,
        nextCoverPortraitPath,
        nextDispatchedAt,
        nextDispatchedTo,
        now,
        row.id,
        expectedVer
      );
    if (resUpd.changes === 0) throw new WbError('CONFLICT', 409, 'Concurrent modification');

    const updated = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(row.id);
    // 状态 / platform_ref / 路径变了就自动重跑合规，别让合规结果停在旧快照（W256）
    const report = await runComplianceCheck(updated, ctx.cfg);
    ctx.db
      .prepare('UPDATE works SET compliance_level = ?, compliance_checked_at = ?, compliance_json = ? WHERE id = ?')
      .run(report.level, now, JSON.stringify(report.result), row.id);
    const finalRow = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(row.id);
    ctx.audit.record({
      traceId,
      actorRole: 'bot',
      actorLabel: bot.botName,
      action: 'bot_patch_work',
      targetType: 'work',
      targetId: row.id,
      result: 'ok',
      detail: { status: nextStatus, compliance_level: report.level },
    });
    return { status: 200, data: { work: serializeWork(finalRow,ctx) } };
  });
}

export async function handleBotPostMetrics(ctx, req, res, params, url, traceId) {
  await withBotIdempotency(ctx, req, res, traceId, async (bot, body, now) => {
    const workId = String(body.work_id || '').trim();
    const sampledAt = Number(body.sampled_at || now);
    const source = String(body.source || 'bot');
    if (!workId) throw new WbError('INVALID_REQUEST', 400, 'work_id is required');
    if (!['bot', 'import', 'manual'].includes(source)) {
      throw new WbError('INVALID_REQUEST', 400, 'Invalid metric source');
    }
    const work = ctx.db.prepare('SELECT id FROM works WHERE id = ?').get(workId);
    if (!work) throw new WbError('NOT_FOUND', 404, 'Work not found');

    ctx.db
      .prepare(
        `INSERT INTO metric_samples(
           work_id, sampled_at, views, likes, comments, favorites, shares,
           completion_rate, bounce_2s_rate, extra_json, source, created_by, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(work_id, sampled_at) DO UPDATE SET
           views = excluded.views, likes = excluded.likes, comments = excluded.comments,
           favorites = excluded.favorites, shares = excluded.shares,
           completion_rate = excluded.completion_rate, bounce_2s_rate = excluded.bounce_2s_rate,
           extra_json = excluded.extra_json`
      )
      .run(
        workId,
        sampledAt,
        body.views ?? null,
        body.likes ?? null,
        body.comments ?? null,
        body.favorites ?? null,
        body.shares ?? null,
        body.completion_rate ?? null,
        body.bounce_2s_rate ?? null,
        body.extra ? JSON.stringify(body.extra) : '{}',
        source,
        bot.botName,
        now
      );

    ctx.audit.record({
      traceId,
      actorRole: 'bot',
      actorLabel: bot.botName,
      action: 'bot_post_metrics',
      targetType: 'work',
      targetId: workId,
      result: 'ok',
      detail: { sampled_at: sampledAt },
    });
    return { status: 201, data: { ok: true, work_id: workId, sampled_at: sampledAt } };
  });
}

export async function handleBotPostLead(ctx, req, res, params, url, traceId) {
  await withBotIdempotency(ctx, req, res, traceId, async (bot, body, now) => {
    const extKey = String(body.ext_key || '').trim();
    const platform = String(body.platform || '');
    const kind = String(body.kind || 'comment');
    const authorDisplay = String(body.author_display || '匿名用户').slice(0, 64);
    const content = String(body.content || '').trim();
    const intent = String(body.intent || 'other');
    const intentScore = Number.isFinite(Number(body.intent_score)) ? Math.max(0, Math.min(100, Number(body.intent_score))) : 80;
    const suggestedReply = String(body.suggested_reply || '').trim();
    const capturedAt = Number(body.captured_at || now);

    if (!extKey) throw new WbError('INVALID_REQUEST', 400, 'ext_key is required');
    if (!VALID_PLATFORMS.has(platform)) throw new WbError('INVALID_REQUEST', 400, 'Invalid platform');
    if (!['comment', 'dm', 'mention'].includes(kind)) throw new WbError('INVALID_REQUEST', 400, 'Invalid kind');
    if (!['traffic_cost', 'anti_piracy', 'ai_reading', 'keyword', 'other'].includes(intent)) {
      throw new WbError('INVALID_REQUEST', 400, 'Invalid intent');
    }
    if (!content) throw new WbError('INVALID_REQUEST', 400, 'content is required');
    if (!suggestedReply) throw new WbError('INVALID_REQUEST', 400, 'suggested_reply is required');

    const lint = lintSuggestedReply(suggestedReply, platform);
    const existing = ctx.db.prepare('SELECT id FROM leads WHERE ext_key = ?').get(extKey);
    let leadId;
    if (existing) {
      leadId = existing.id;
      ctx.db
        .prepare(
          `UPDATE leads
              SET work_id = ?, platform = ?, kind = ?, author_display = ?,
                  content = ?, intent = ?, intent_score = ?, suggested_reply = ?,
                  reply_lint_json = ?, reply_ok = ?, captured_at = ?, updated_at = ?
            WHERE id = ?`
        )
        .run(
          body.work_id || null,
          platform,
          kind,
          authorDisplay,
          content,
          intent,
          intentScore,
          suggestedReply,
          JSON.stringify(lint),
          lint.ok ? 1 : 0,
          capturedAt,
          now,
          leadId
        );
    } else {
      leadId = ulid(now);
      ctx.db
        .prepare(
          `INSERT INTO leads(
             id, ext_key, work_id, platform, kind, author_display, content, intent, intent_score,
             suggested_reply, reply_lint_json, reply_ok, status, captured_at, created_by, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?, ?)`
        )
        .run(
          leadId,
          extKey,
          body.work_id || null,
          platform,
          kind,
          authorDisplay,
          content,
          intent,
          intentScore,
          suggestedReply,
          JSON.stringify(lint),
          lint.ok ? 1 : 0,
          capturedAt,
          bot.botName,
          now,
          now
        );
    }

    const row = ctx.db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
    ctx.audit.record({
      traceId,
      actorRole: 'bot',
      actorLabel: bot.botName,
      action: 'bot_post_lead',
      targetType: 'lead',
      targetId: leadId,
      result: 'ok',
      detail: { reply_ok: lint.ok },
    });
    return { status: existing ? 200 : 201, data: { lead: serializeLead(row, 'admin') } };
  });
}

export async function handleBotPostZhihuQuestion(ctx, req, res, params, url, traceId) {
  await withBotIdempotency(ctx, req, res, traceId, async (bot, body, now) => {
    const meta = schemaMeta();
    const qaTable = resolveQaTableName(ctx.db);
    const qid = String(body.question_id || '').trim();
    if (!/^[0-9]{6,25}$/.test(qid)) throw new WbError('INVALID_REQUEST', 400, 'question_id must be 6-25 digits');
    const title = String(body.title || '').trim();
    const urlStr = String(body.url || `${meta.qaUrlPrefix || 'https://example.invalid/question/'}${qid}`).trim();
    const pool = String(body.pool || 'main');
    const status = String(body.status || 'todo');
    if (!title) throw new WbError('INVALID_REQUEST', 400, 'title is required');
    if (pool !== 'main' && pool !== 'backup') throw new WbError('INVALID_REQUEST', 400, 'Invalid pool');
    if (!['todo', 'drafting', 'draft_ready', 'answered', 'skip'].includes(status)) {
      throw new WbError('INVALID_REQUEST', 400, 'Invalid status');
    }

    const followers = Number(body.followers || 0);
    const views = Number(body.views || 0);
    const answers = Number(body.answers || 0);
    const ratio = views / Math.max(answers, 1);
    const score = computeBlueOceanScore(views, answers);

    ctx.db
      .prepare(
        `INSERT INTO ${qaTable}(
           question_id, title, url, keyword, followers, views, answers, ratio,
           blue_ocean_score, line_raw, planned_links_raw, pool, round, status, status_raw,
           answer_work_id, checked_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(question_id) DO UPDATE SET
           title = excluded.title, url = excluded.url, keyword = excluded.keyword,
           followers = excluded.followers, views = excluded.views, answers = excluded.answers,
           ratio = excluded.ratio, blue_ocean_score = excluded.blue_ocean_score,
           line_raw = excluded.line_raw, planned_links_raw = excluded.planned_links_raw,
           pool = excluded.pool, round = excluded.round, status = excluded.status,
           status_raw = excluded.status_raw,
           answer_work_id = COALESCE(excluded.answer_work_id, ${qaTable}.answer_work_id),
           checked_at = excluded.checked_at, updated_at = excluded.updated_at`
      )
      .run(
        qid,
        title,
        urlStr,
        String(body.keyword || ''),
        followers,
        views,
        answers,
        ratio,
        score,
        String(body.line_raw || ''),
        String(body.planned_links_raw || ''),
        pool,
        Number(body.round || 1),
        status,
        String(body.status_raw || ''),
        body.answer_work_id || null,
        now,
        now,
        now
      );

    const row = ctx.db.prepare(`SELECT * FROM ${qaTable} WHERE question_id = ?`).get(qid);
    ctx.audit.record({
      traceId,
      actorRole: 'bot',
      actorLabel: bot.botName,
      action: meta.qaBotAction || 'bot_post_qa_question',
      targetType: meta.qaTargetType || 'qa_question',
      targetId: qid,
      result: 'ok',
      detail: { blue_ocean_score: score },
    });
    return { status: 200, data: { question: row } };
  });
}

export async function handleBotPutSnapshot(ctx, req, res, params, url, traceId) {
  await withBotIdempotency(ctx, req, res, traceId, async (bot, body, now) => {
    const kind = String(params.kind || '').trim();
    const mpSnapKind = schemaMeta().mpSnapshotKind || 'article_status';
    const allowedKinds = new Set(['schedule_status', mpSnapKind]);
    if (!allowedKinds.has(kind)) {
      throw new WbError('INVALID_REQUEST', 400, `Snapshot kind must be ${[...allowedKinds].join(' or ')}`);
    }
    ctx.db
      .prepare(
        `INSERT INTO snapshots(kind, json, updated_by, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(kind) DO UPDATE SET
           json = excluded.json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
      )
      .run(kind, JSON.stringify(body), bot.botName, now);

    ctx.audit.record({
      traceId,
      actorRole: 'bot',
      actorLabel: bot.botName,
      action: 'bot_put_snapshot',
      targetType: 'snapshot',
      targetId: kind,
      result: 'ok',
    });
    return { status: 200, data: { ok: true, kind, updated_at: now } };
  });
}

export async function handleBotGetHeartbeats(ctx, req, res, params, url) {
  ctx.auth.requireBotAuth(req);
  const slug = url.searchParams.get('slug') || '';
  const thresholdRaw = url.searchParams.get('threshold_hours');
  try {
    const result = evaluateHeartbeats(ctx.db, ctx.cfg, {
      slugFilter: slug,
      defaultThresholdHours: thresholdRaw || null,
      now: nowMs(),
    });
    sendJson(res, 200, result);
  } catch (err) {
    throw new WbError('INVALID_REQUEST', 400, String(err?.message || err));
  }
}

export async function handleBotPostHeartbeat(ctx, req, res, params, url, traceId) {
  await withBotIdempotency(ctx, req, res, traceId, async (bot, body, now) => {
    let written;
    try {
      written = markHeartbeat(ctx.db, {
        slug: body.slug,
        owner: body.owner || bot.botName,
        label: body.label || '',
        taskId: body.task_id || body.taskId || '',
        status: body.status || 'ok',
        note: body.note || '',
        thresholdHours: body.threshold_hours ?? body.thresholdHours ?? null,
        runId: body.run_id || body.runId || '',
        now,
      });
    } catch (err) {
      throw new WbError('INVALID_REQUEST', 400, String(err?.message || err));
    }

    invalidateFaultsCache(ctx);
    ctx.audit.record({
      traceId,
      actorRole: 'bot',
      actorLabel: bot.botName,
      action: 'heartbeat_mark',
      targetType: 'heartbeat',
      targetId: written.record.slug,
      result: written.record.status === 'ok' ? 'ok' : 'error',
      detail: {
        owner: written.record.owner,
        task_id: written.record.task_id,
        status: written.record.status,
        idempotent: written.idempotent,
      },
    });
    const evaluated = evaluateHeartbeats(ctx.db, ctx.cfg, {
      slugFilter: written.record.slug,
      now,
    });
    return {
      status: 200,
      data: {
        ok: true,
        idempotent: written.idempotent,
        record: written.record,
        item: evaluated.items[0] || null,
      },
    };
  });
}

export async function handleBotRiskReview(ctx,req,res,params,url,traceId) {
  await withBotIdempotency(ctx,req,res,traceId,async (bot,body) => {
    const record=await recordRiskReview(ctx,params.id,{
      state:body.state,note:body.note,confirmWarnings:body.confirm_warnings,version:body.version
    },{traceId,actorRole:'bot',actorLabel:bot.botName});
    return {status:200,data:{work:record}};
  });
}

export async function handleBotPrefillCheck(ctx,req,res,params) {
  ctx.auth.requireBotAuth(req);
  const result=await prefillCheck(ctx,params.id);
  sendJson(res,result.draft_allowed ? 200 : 409,result);
}
