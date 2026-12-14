import {
    DEFAULT_CHAPTER_FIRST_MESSAGE_TEMPLATE,
    DEFAULT_CHAPTER_NEXT_MESSAGE_TEMPLATE,
    DEFAULT_FREEFORM_FIRST_MESSAGE_TEMPLATE,
    DEFAULT_FREEFORM_NEXT_MESSAGE_TEMPLATE,
    DEFAULT_SETTINGS,
    DEFAULT_USER_LAYER_CHAPTER_TEMPLATE,
    DEFAULT_USER_LAYER_FREEFORM_TEMPLATE,
    attachUserLayerDirectiveToChatMessages,
    attachUserLayerDirectiveToTextPrompt,
    buildChapterPrompts,
    buildSilentCompletionJudgePrompt,
    detectWrittenProgressFromReplies,
    findMatchedStopWord,
    parseJudgeResponse,
    parseOutlineChapters,
    parseStopWords,
    resolveWritingMode,
} from './engine-utils.js';

const MODULE_NAME = 'auto_novel_writer';
const SETTINGS_VERSION = 3;
const PROMPT_KEY_ANCHOR = 'auto_novel_writer_anchor';
const PROMPT_KEY_USER = 'auto_novel_writer_user';
const EXTENSION_PROMPT_IN_CHAT = 1;
const EXTENSION_ROLE_SYSTEM = 0;
const EXTENSION_ROLE_USER = 1;

/** @returns {any} */
function getCtx() {
    return globalThis.SillyTavern?.getContext?.() ?? null;
}

/** @type {typeof DEFAULT_SETTINGS & Record<string, any>} */
let settings = { ...DEFAULT_SETTINGS, settingsVersion: SETTINGS_VERSION };

/** @type {{ chapters: any[], preamble: string, strategy: string }} */
let parsedOutline = { chapters: [], preamble: '', strategy: 'empty' };

const runtime = {
    /** @type {'idle'|'running'|'paused'|'completed'|'stopped_keyword'|'error'} */
    status: 'idle',
    pauseAfterCurrent: false,
    runToken: 0,
    startedChatId: null,
    stopKeywordTriggered: null,
    internalAbort: false,
    inJudgeCall: false,
    isAutoTurnRunning: false,
    pendingAutoDirective: '',
    activeGenerationType: null,
    lastDetection: null,
    detectTimer: null,
    currentChapterLabel: '',
    statusDetail: '放入详细大纲后点击「开始续写」：插件将等效于人工点击小飞机发送，并在发送时于用户层级自动附带本章写法（不写入聊天记录，大幅省 Token）。',
    sessionChaptersWritten: 0,
    panelOpen: false,
    logs: [],
};

function nowTime() {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Appends an entry to the panel activity log.
 * @param {string} message
 * @param {'info'|'success'|'warn'|'error'} [level='info']
 */
function addLog(message, level = 'info') {
    runtime.logs.push({ time: nowTime(), message, level });
    if (runtime.logs.length > 120) {
        runtime.logs.shift();
    }
    renderLogs();
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function savePluginSettings() {
    const ctx = getCtx();
    if (!ctx?.extensionSettings) return;
    settings.settingsVersion = SETTINGS_VERSION;
    ctx.extensionSettings[MODULE_NAME] = { ...settings };
    if (typeof ctx.saveSettingsDebounced === 'function') {
        ctx.saveSettingsDebounced();
    }
}

function loadPluginSettings() {
    const ctx = getCtx();
    const stored = ctx?.extensionSettings?.[MODULE_NAME];
    settings = {
        ...DEFAULT_SETTINGS,
        ...(stored && typeof stored === 'object' ? stored : {}),
    };

    // Migrate v1/v2 settings seamlessly to v3 token-saving user-layer attachment + auto-detection
    if (!stored || Number(stored.settingsVersion || 1) < SETTINGS_VERSION) {
        if (
            !stored?.deliveryMode
            || stored.deliveryMode === 'paper_plane'
            || stored.deliveryMode === 'user_message'
        ) {
            settings.deliveryMode = 'paper_plane_user_attach';
        }
        if (stored?.autoDetectChapter === undefined) {
            settings.autoDetectChapter = true;
        }
        if (settings.deliveryMode === 'paper_plane_user_attach') {
            // Avoid duplicating outline in both SYSTEM anchor and USER layer attachment
            settings.keepOutlineAnchor = false;
        }
        settings.settingsVersion = SETTINGS_VERSION;
        if (ctx?.extensionSettings) {
            ctx.extensionSettings[MODULE_NAME] = { ...settings };
            ctx.saveSettingsDebounced?.();
        }
    }

    reparseOutline();
}

function reparseOutline() {
    parsedOutline = parseOutlineChapters(settings.outline);
    if (parsedOutline.chapters.length > 0) {
        const maxIdx = parsedOutline.chapters.length;
        if (settings.currentChapterIndex < 0 || settings.currentChapterIndex > maxIdx) {
            settings.currentChapterIndex = 0;
        }
    } else {
        settings.currentChapterIndex = 0;
    }
}

function clearInjectedPrompts() {
    runtime.pendingAutoDirective = '';
    const ctx = getCtx();
    if (!ctx || typeof ctx.setExtensionPrompt !== 'function') return;
    try {
        ctx.setExtensionPrompt(PROMPT_KEY_ANCHOR, '', EXTENSION_PROMPT_IN_CHAT, 0, false, EXTENSION_ROLE_SYSTEM);
        ctx.setExtensionPrompt(PROMPT_KEY_USER, '', EXTENSION_PROMPT_IN_CHAT, 0, false, EXTENSION_ROLE_USER);
        // Clean legacy v1 key if present
        ctx.setExtensionPrompt('auto_novel_writer_system', '', EXTENSION_PROMPT_IN_CHAT, 0, false, EXTENSION_ROLE_SYSTEM);
    } catch (err) {
        console.warn('[AutoNovelWriter] Failed to clear extension prompts:', err);
    }
}

function isSillyTavernGenerating() {
    if (document.body?.dataset?.generating === 'true') {
        return true;
    }
    const ctx = getCtx();
    if (ctx?.streamingProcessor && !ctx.streamingProcessor.isFinished && !ctx.streamingProcessor.isStopped) {
        return true;
    }
    const stopBtn = document.getElementById('mes_stop');
    if (stopBtn) {
        const style = window.getComputedStyle(stopBtn);
        if (style.display !== 'none' && style.visibility !== 'hidden') {
            return true;
        }
    }
    return false;
}

function isApiConnectedInUI() {
    const sendForm = document.getElementById('send_form');
    if (sendForm && sendForm.classList.contains('no-connection')) {
        return false;
    }
    return true;
}

function getActiveChatId() {
    const ctx = getCtx();
    return ctx?.getCurrentChatId?.() ?? ctx?.chatId ?? null;
}

function hasActiveChatSession(ctx) {
    if (!ctx) return false;
    return (
        ctx.characterId !== undefined
        || ctx.groupId !== undefined
        || Boolean(ctx.chatId)
        || (Array.isArray(ctx.chat) && ctx.chat.length > 0)
    );
}

async function interruptibleSleep(ms, myToken) {
    const end = Date.now() + Math.max(0, ms);
    while (Date.now() < end) {
        if (myToken !== runtime.runToken || runtime.status !== 'running' || runtime.pauseAfterCurrent) {
            return false;
        }
        await new Promise(resolve => setTimeout(resolve, Math.min(150, end - Date.now())));
    }
    return myToken === runtime.runToken && runtime.status === 'running' && !runtime.pauseAfterCurrent;
}

/**
 * Inspects ONLY API-returned assistant replies in ctx.chat to detect current chapter progress.
 * Automatically syncs progress after replies arrive, messages are deleted, swiped, edited, or chats change.
 * @param {{ silent?: boolean, source?: string, force?: boolean, showToast?: boolean }} [options]
 */
function syncChapterProgressFromApiReplies({ silent = false, source = '自动检测', force = false, showToast = false } = {}) {
    const ctx = getCtx();
    const chatArr = Array.isArray(ctx?.chat) ? ctx.chat : [];
    reparseOutline();

    const detected = detectWrittenProgressFromReplies(chatArr, parsedOutline, {
        configuredMode: settings.mode,
    });
    runtime.lastDetection = detected;

    if (!force && !settings.autoDetectChapter) {
        updateUI();
        return detected;
    }

    let changed = false;
    if (detected.mode === 'chapters' && parsedOutline.chapters.length > 0) {
        if (settings.currentChapterIndex !== detected.nextChapterIndex) {
            settings.currentChapterIndex = detected.nextChapterIndex;
            changed = true;
        }
        if (settings.freeformChapterNum !== detected.nextFreeformChapterNum) {
            settings.freeformChapterNum = detected.nextFreeformChapterNum;
            changed = true;
        }
        if (runtime.status === 'completed' && !detected.isCompleted) {
            runtime.status = 'idle';
        }
        if (runtime.status !== 'running') {
            runtime.statusDetail = detected.summaryText;
        }
    } else {
        if (settings.freeformChapterNum !== detected.nextFreeformChapterNum) {
            settings.freeformChapterNum = detected.nextFreeformChapterNum;
            changed = true;
        }
        const fixedLimit = Math.max(1, Number(settings.fixedTotalChapters) || 10);
        if (
            runtime.status === 'completed'
            && (settings.freeformEndMode !== 'fixed_count' || detected.lastWrittenChapterNum < fixedLimit)
        ) {
            runtime.status = 'idle';
        }
        if (runtime.status !== 'running') {
            runtime.statusDetail = detected.summaryText;
        }
    }

    if (changed) {
        savePluginSettings();
    }

    if (!silent && (changed || force)) {
        addLog(`[${source}] ${detected.summaryText}`, 'info');
    }
    if (showToast) {
        globalThis.toastr?.info?.(detected.summaryText, '章节进度检测', { timeOut: 4500 });
    }

    updateUI();
    return detected;
}

function scheduleAutoDetect(source, { silent = false, delayMs = 120 } = {}) {
    if (runtime.detectTimer) {
        clearTimeout(runtime.detectTimer);
    }
    runtime.detectTimer = setTimeout(() => {
        runtime.detectTimer = null;
        if (runtime.inJudgeCall) return;
        syncChapterProgressFromApiReplies({ silent, source });
    }, delayMs);
}

/**
 * Resolves the ephemeral user-layer chapter directive to attach to an outgoing API request.
 * Returns empty string when nothing should be attached.
 * IMPORTANT: Strictly NEVER includes personal stop words.
 */
function resolveOutgoingDirectiveForHook() {
    if (runtime.inJudgeCall) return '';

    // 1. Active auto-writing turn (paper_plane_user_attach mode)
    if (runtime.pendingAutoDirective) {
        return runtime.pendingAutoDirective;
    }

    // 2. Optional: user manually clicked Send (#send_but) while an outline is loaded
    if (
        settings.attachOnManualSend
        && settings.deliveryMode === 'paper_plane_user_attach'
        && runtime.status !== 'running'
        && String(settings.outline || '').trim().length > 0
        && ['normal', 'regenerate', 'swipe'].includes(runtime.activeGenerationType)
    ) {
        reparseOutline();
        const resolvedMode = resolveWritingMode(settings.mode, parsedOutline);
        if (resolvedMode === 'chapters' && settings.currentChapterIndex >= parsedOutline.chapters.length) {
            return '';
        }
        const promptPack = buildChapterPrompts({
            settings,
            parsedOutline,
            chapterIndex: settings.currentChapterIndex,
            freeformChapterNum: settings.freeformChapterNum,
            isFirstTurnInRun: false,
        });
        return promptPack.userDirective || '';
    }

    return '';
}

/**
 * Outgoing hook for Chat Completion APIs (OpenAI / Claude / Gemini / DeepSeek / OpenRouter / Custom).
 * Attaches the current chapter's writing instructions at the `user` role level ONLY on the outgoing
 * API payload — never written into frontend chat history, saving tokens on every subsequent turn.
 * @param {{ chat?: Array<{role: string, content: any}>, dryRun?: boolean }} eventData
 */
function onChatCompletionPromptReady(eventData) {
    if (!eventData || eventData.dryRun || !Array.isArray(eventData.chat)) {
        return;
    }
    const directive = resolveOutgoingDirectiveForHook();
    if (!directive) return;

    const result = attachUserLayerDirectiveToChatMessages(eventData.chat, directive);
    if (result.attached && !runtime.pendingAutoDirective) {
        addLog(`手动发送：已在用户层级自动附带当前章节写法（${result.mode === 'appended_to_user' ? '追加到发送内容' : '附带用户指令'}，不入聊天记录）。`, 'info');
    }
}

/**
 * Outgoing hook for Text Completion APIs (Kobold / TextGen / NovelAI / etc.).
 * Attaches the current chapter directive onto the outgoing prompt string without mutating frontend chat.
 * @param {{ prompt?: string, dryRun?: boolean }} eventData
 */
function onGenerateAfterCombinePrompts(eventData) {
    if (!eventData || eventData.dryRun || typeof eventData.prompt !== 'string') {
        return;
    }
    const directive = resolveOutgoingDirectiveForHook();
    if (!directive) return;

    const ctx = getCtx();
    const result = attachUserLayerDirectiveToTextPrompt(eventData.prompt, directive, {
        userName: ctx?.name1 || 'User',
        charName: ctx?.name2 || '',
    });
    if (result.attached) {
        eventData.prompt = result.prompt;
        if (!runtime.pendingAutoDirective) {
            addLog('手动发送：已在文本补全发送内容上附带当前章节写法（不入聊天记录）。', 'info');
        }
    }
}

function buildStoryProgressSummary(chat, startChatIdx) {
    if (!Array.isArray(chat) || chat.length === 0) return '';
    const assistantMsgs = [];
    for (let i = Math.max(0, startChatIdx); i < chat.length; i++) {
        const m = chat[i];
        if (m && !m.is_user && !m.is_system && typeof m.mes === 'string' && m.mes.trim()) {
            assistantMsgs.push(m.mes.trim());
        }
    }
    if (assistantMsgs.length === 0) return '';

    const parts = [];
    const earlier = assistantMsgs.slice(0, -1).slice(-8);
    earlier.forEach((txt, idx) => {
        const head = txt.slice(0, 180).replace(/\s+/g, ' ');
        const tail = txt.length > 360 ? txt.slice(-140).replace(/\s+/g, ' ') : '';
        parts.push(`[前文片段 ${idx + 1}] ${head}${tail ? ` ... ${tail}` : ''}`);
    });

    const latest = assistantMsgs[assistantMsgs.length - 1];
    const latestExcerpt = latest.length > 4200
        ? `${latest.slice(0, 1000)}\n...（中间略）...\n${latest.slice(-3000)}`
        : latest;
    parts.push(`[最新一章内容]\n${latestExcerpt}`);

    return parts.join('\n\n');
}

function handleStopWordTriggered(matchedWord, fromStreaming) {
    if (runtime.stopKeywordTriggered) return;
    runtime.stopKeywordTriggered = matchedWord;
    runtime.status = 'stopped_keyword';
    runtime.pauseAfterCurrent = false;
    runtime.runToken += 1;
    runtime.statusDetail = `检测到个人停止词「${matchedWord}」，已自动停止生成与续写。`;

    clearInjectedPrompts();

    if (fromStreaming) {
        const ctx = getCtx();
        if (ctx && typeof ctx.stopGeneration === 'function') {
            runtime.internalAbort = true;
            try {
                ctx.stopGeneration();
            } finally {
                setTimeout(() => {
                    runtime.internalAbort = false;
                }, 300);
            }
        }
    }

    const msg = `检测到个人停止词「${matchedWord}」，已自动停止小说生成！`;
    addLog(msg, 'warn');
    if (typeof globalThis.toastr !== 'undefined') {
        globalThis.toastr.warning(msg, '持续续写 - 停止词触发', { timeOut: 8000 });
    }
    updateUI();
}

function stopAutoWrite(reason = '已手动停止持续续写。') {
    runtime.runToken += 1;
    runtime.pauseAfterCurrent = false;
    runtime.stopKeywordTriggered = null;
    runtime.status = 'idle';
    runtime.statusDetail = reason;

    clearInjectedPrompts();

    const ctx = getCtx();
    if (isSillyTavernGenerating() && ctx && typeof ctx.stopGeneration === 'function') {
        runtime.internalAbort = true;
        try {
            ctx.stopGeneration();
        } finally {
            setTimeout(() => {
                runtime.internalAbort = false;
            }, 300);
        }
    }

    addLog(reason, 'warn');
    updateUI();
}

function pauseAutoWrite() {
    if (runtime.status !== 'running') return;
    runtime.pauseAfterCurrent = true;
    if (!isSillyTavernGenerating()) {
        runtime.runToken += 1;
        runtime.status = 'paused';
        runtime.pauseAfterCurrent = false;
        runtime.statusDetail = '已暂停续写，点击「继续续写」可从当前进度恢复。';
        clearInjectedPrompts();
        addLog('已暂停持续续写。', 'warn');
    } else {
        runtime.statusDetail = '已预约暂停：等待当前章节生成完成后自动暂停…';
        addLog('已点击暂停：将在本章完成后暂停（如需立刻中断请点击「立即停止」）。', 'warn');
    }
    updateUI();
}

function resetProgress() {
    if (runtime.status === 'running') {
        stopAutoWrite('已停止并重置续写进度。');
    }
    settings.currentChapterIndex = 0;
    settings.freeformChapterNum = 1;
    runtime.sessionChaptersWritten = 0;
    runtime.stopKeywordTriggered = null;
    runtime.status = 'idle';
    runtime.statusDetail = '进度已重置到第 1 章。';
    savePluginSettings();
    addLog('续写进度已重置到第 1 章。', 'info');
    updateUI();
}

/**
 * Clicks SillyTavern's real paper-plane #send_but button (equivalent to a human clicking Send)
 * and reliably waits until SillyTavern's built-in API generation finishes.
 * - When `emptySend` is true (default token-saving user-layer attach mode), keeps #send_textarea empty
 *   so nothing is saved into frontend chat history, while temporarily safeguarding `continue_on_send`
 *   and `send_if_empty` so SillyTavern runs a clean `'normal'` generation without inserting a dummy user bubble.
 * @param {string} messageText
 * @param {number} myToken
 * @param {{ emptySend?: boolean }} [options]
 */
async function triggerPaperPlaneSendAndWait(messageText, myToken, { emptySend = false } = {}) {
    const ctx = getCtx();
    const textarea = /** @type {HTMLTextAreaElement|null} */ (document.getElementById('send_textarea'));
    const sendBtn = document.getElementById('send_but');

    if (!textarea || !sendBtn) {
        throw new Error('找不到酒馆输入框 (#send_textarea) 或发送小飞机按钮 (#send_but)');
    }

    return new Promise((resolve, reject) => {
        let settled = false;
        let sawStart = false;
        let idleTicksAfterStart = 0;
        const clickedAt = Date.now();
        const START_TIMEOUT_MS = 18000;

        // Safeguard SillyTavern settings during empty-box click so it runs a clean 'normal' turn
        // without switching to 'continue' or inserting a dummy frontend user message.
        let guardsRestored = false;
        let savedContinueOnSend;
        let hasSavedContinueOnSend = false;
        let savedSendIfEmpty;
        let hasSavedSendIfEmpty = false;
        let savedUserDraft = '';
        let hasSavedUserDraft = false;

        const restoreGuards = () => {
            if (guardsRestored) return;
            guardsRestored = true;
            if (hasSavedContinueOnSend && ctx?.powerUserSettings) {
                ctx.powerUserSettings.continue_on_send = savedContinueOnSend;
            }
            if (hasSavedSendIfEmpty && ctx?.chatCompletionSettings) {
                ctx.chatCompletionSettings.send_if_empty = savedSendIfEmpty;
            }
            if (hasSavedUserDraft && textarea && textarea.value === '' && savedUserDraft) {
                textarea.value = savedUserDraft;
                textarea.dispatchEvent(new Event('input', { bubbles: true }));
            }
        };

        const guardFallbackTimer = setTimeout(restoreGuards, 2500);

        const cleanup = () => {
            clearInterval(pollTimer);
            clearTimeout(guardFallbackTimer);
            restoreGuards();
            if (ctx?.eventSource && ctx?.eventTypes) {
                ctx.eventSource.removeListener?.(ctx.eventTypes.GENERATION_STARTED, onGenStart);
                ctx.eventSource.removeListener?.(ctx.eventTypes.GENERATION_ENDED, onGenEnd);
                ctx.eventSource.removeListener?.(ctx.eventTypes.GENERATION_STOPPED, onGenStop);
            }
        };

        const done = (result) => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(result);
        };

        const fail = (err) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(err);
        };

        const onGenStart = () => {
            sawStart = true;
            idleTicksAfterStart = 0;
            // SillyTavern has already read continue_on_send & send_if_empty; restore immediately.
            setTimeout(restoreGuards, 50);
        };

        const onGenEnd = () => {
            if (!sawStart) sawStart = true;
            done({ endedBy: 'event_ended' });
        };

        const onGenStop = () => {
            done({ endedBy: 'event_stopped' });
        };

        if (ctx?.eventSource && ctx?.eventTypes) {
            if (ctx.eventTypes.GENERATION_STARTED) {
                ctx.eventSource.on(ctx.eventTypes.GENERATION_STARTED, onGenStart);
            }
            if (ctx.eventTypes.GENERATION_ENDED) {
                ctx.eventSource.on(ctx.eventTypes.GENERATION_ENDED, onGenEnd);
            }
            if (ctx.eventTypes.GENERATION_STOPPED) {
                ctx.eventSource.on(ctx.eventTypes.GENERATION_STOPPED, onGenStop);
            }
        }

        const pollTimer = setInterval(() => {
            if (myToken !== runtime.runToken || runtime.status !== 'running' || runtime.stopKeywordTriggered) {
                done({ endedBy: 'aborted' });
                return;
            }

            const generating = isSillyTavernGenerating();
            if (generating) {
                sawStart = true;
                idleTicksAfterStart = 0;
                return;
            }

            if (sawStart) {
                idleTicksAfterStart += 1;
                if (idleTicksAfterStart >= 3) {
                    done({ endedBy: 'poll_idle' });
                }
            } else if (Date.now() - clickedAt > START_TIMEOUT_MS) {
                fail(new Error('点击小飞机发送后未能启动生成，请检查酒馆 API 连接及是否已打开角色/聊天界面。'));
            }
        }, 250);

        try {
            if (emptySend) {
                if (ctx?.powerUserSettings && Object.hasOwn(ctx.powerUserSettings, 'continue_on_send')) {
                    savedContinueOnSend = ctx.powerUserSettings.continue_on_send;
                    hasSavedContinueOnSend = true;
                    ctx.powerUserSettings.continue_on_send = false;
                }
                if (ctx?.chatCompletionSettings && Object.hasOwn(ctx.chatCompletionSettings, 'send_if_empty')) {
                    savedSendIfEmpty = ctx.chatCompletionSettings.send_if_empty;
                    hasSavedSendIfEmpty = true;
                    ctx.chatCompletionSettings.send_if_empty = '';
                }
                if (textarea.value) {
                    savedUserDraft = textarea.value;
                    hasSavedUserDraft = true;
                    textarea.value = '';
                    textarea.dispatchEvent(new Event('input', { bubbles: true }));
                }
                // Directly click the real paper-plane send button (identical to human clicking Send)
                sendBtn.click();
            } else {
                textarea.value = messageText;
                textarea.dispatchEvent(new Event('input', { bubbles: true }));
                sendBtn.click();
            }
        } catch (err) {
            fail(err);
        }
    });
}

/**
 * Generates one single chapter turn with retry handling.
 * @param {number} myToken
 * @param {{ userDirective: string, chatMessage: string, anchorPrompt: string, chapterLabel: string }} promptPack
 */
async function runSingleChapterTurn(myToken, promptPack) {
    const ctx = getCtx();
    if (!ctx) throw new Error('无法获取 SillyTavern 上下文');

    const maxRetries = Math.max(0, Math.min(10, Number(settings.maxRetries) || 0));
    let attempt = 0;

    runtime.isAutoTurnRunning = true;
    try {
        while (attempt <= maxRetries) {
            if (myToken !== runtime.runToken || runtime.status !== 'running') {
                return { ok: false, aborted: true };
            }

            attempt += 1;

            // Wait briefly if another generation is still finishing up
            let waitGuard = 0;
            while (isSillyTavernGenerating() && waitGuard < 60) {
                await new Promise(r => setTimeout(r, 250));
                waitGuard += 1;
                if (myToken !== runtime.runToken || runtime.status !== 'running') {
                    return { ok: false, aborted: true };
                }
            }

            const freshCtx = getCtx();
            const prevChatLen = Array.isArray(freshCtx.chat) ? freshCtx.chat.length : 0;
            const prevLastMsg = prevChatLen > 0 ? freshCtx.chat[prevChatLen - 1] : null;
            const prevLastMesText = prevLastMsg?.mes ?? '';
            const prevLastSendDate = prevLastMsg?.send_date ?? null;

            const deliveryMode = settings.deliveryMode || 'paper_plane_user_attach';

            // Set optional SYSTEM anchor only for legacy modes or if explicitly enabled
            if (deliveryMode === 'inject' || (deliveryMode === 'paper_plane_frontend' && settings.keepOutlineAnchor)) {
                freshCtx.setExtensionPrompt(
                    PROMPT_KEY_ANCHOR,
                    promptPack.anchorPrompt,
                    EXTENSION_PROMPT_IN_CHAT,
                    0,
                    false,
                    EXTENSION_ROLE_SYSTEM,
                );
            } else {
                freshCtx.setExtensionPrompt(PROMPT_KEY_ANCHOR, '', EXTENSION_PROMPT_IN_CHAT, 0, false, EXTENSION_ROLE_SYSTEM);
            }

            try {
                if (deliveryMode === 'paper_plane_user_attach') {
                    // Token-saving default:
                    // 1. Do NOT send chapter instructions through frontend chat (never persisted / never re-sent).
                    // 2. Attach `userDirective` at the `user` role level on the outgoing API payload via prompt hooks.
                    // 3. Click the real `#send_but` button so execution is equivalent to a human clicking Send.
                    freshCtx.setExtensionPrompt(PROMPT_KEY_USER, '', EXTENSION_PROMPT_IN_CHAT, 0, false, EXTENSION_ROLE_USER);
                    runtime.pendingAutoDirective = promptPack.userDirective;
                    try {
                        await triggerPaperPlaneSendAndWait('', myToken, { emptySend: true });
                    } finally {
                        runtime.pendingAutoDirective = '';
                    }
                } else if (deliveryMode === 'inject') {
                    runtime.pendingAutoDirective = '';
                    freshCtx.setExtensionPrompt(
                        PROMPT_KEY_USER,
                        promptPack.userDirective,
                        EXTENSION_PROMPT_IN_CHAT,
                        0,
                        false,
                        EXTENSION_ROLE_USER,
                    );
                    await freshCtx.generate('normal', { automatic_trigger: true });
                } else {
                    // Legacy frontend fill + paper-plane click mode
                    runtime.pendingAutoDirective = '';
                    freshCtx.setExtensionPrompt(PROMPT_KEY_USER, '', EXTENSION_PROMPT_IN_CHAT, 0, false, EXTENSION_ROLE_USER);
                    await triggerPaperPlaneSendAndWait(promptPack.chatMessage, myToken, { emptySend: false });
                }
            } catch (err) {
                console.error('[AutoNovelWriter] Generate error:', err);
                addLog(`${promptPack.chapterLabel} 发送/生成异常（第 ${attempt} 次尝试）：${err?.message || err}`, 'error');
                if (attempt <= maxRetries && myToken === runtime.runToken && runtime.status === 'running') {
                    const backoffMs = (Math.max(1, Number(settings.intervalSeconds) || 3) + 3) * 1000;
                    runtime.statusDetail = `请求出错，${Math.round(backoffMs / 1000)} 秒后自动重试（${attempt}/${maxRetries}）…`;
                    updateUI();
                    const slept = await interruptibleSleep(backoffMs, myToken);
                    if (!slept) return { ok: false, aborted: true };
                    continue;
                }
                return { ok: false, error: err?.message || '生成请求失败' };
            }

            // Allow SillyTavern to finalize chat array & DOM rendering
            await new Promise(r => setTimeout(r, 400));

            if (runtime.stopKeywordTriggered) {
                return { ok: false, aborted: true, stoppedByKeyword: true };
            }
            if (myToken !== runtime.runToken || runtime.status !== 'running') {
                return { ok: false, aborted: true };
            }

            // Lazily capture chat ID if Chapter 1 auto-created a new assistant chat
            const postChatId = getActiveChatId();
            if (!runtime.startedChatId && postChatId) {
                runtime.startedChatId = postChatId;
            }

            const afterCtx = getCtx();
            const chatArr = Array.isArray(afterCtx?.chat) ? afterCtx.chat : [];
            const latestMsg = chatArr.length > 0 ? chatArr[chatArr.length - 1] : null;
            const messageAdded = chatArr.length > prevChatLen
                || (latestMsg && (latestMsg.mes !== prevLastMesText || latestMsg.send_date !== prevLastSendDate));
            const latestText = typeof latestMsg?.mes === 'string' ? latestMsg.mes.trim() : '';

            // Verify we received a non-empty assistant chapter reply (API-returned content)
            if (messageAdded && latestMsg && !latestMsg.is_user && !latestMsg.is_system && latestText.length > 0) {
                if (settings.stopWordEnabled) {
                    const matched = findMatchedStopWord(latestText, settings.stopWords, {
                        caseSensitive: settings.stopWordCaseSensitive,
                    });
                    if (matched) {
                        handleStopWordTriggered(matched, false);
                        return { ok: false, aborted: true, stoppedByKeyword: true };
                    }
                }
                return { ok: true, text: latestText };
            }

            addLog(`${promptPack.chapterLabel} 未收到有效章节回复（第 ${attempt} 次尝试）。`, 'warn');
            if (attempt <= maxRetries) {
                const backoffMs = (Math.max(1, Number(settings.intervalSeconds) || 3) + 3) * 1000;
                runtime.statusDetail = `未收到有效回复，${Math.round(backoffMs / 1000)} 秒后重试（${attempt}/${maxRetries}）…`;
                updateUI();
                const slept = await interruptibleSleep(backoffMs, myToken);
                if (!slept) return { ok: false, aborted: true };
            }
        }

        return { ok: false, error: '多次尝试后仍未获得有效章节回复，请检查酒馆 API 连接或模型配置。' };
    } finally {
        runtime.isAutoTurnRunning = false;
        runtime.pendingAutoDirective = '';
    }
}

/**
 * Starts (or resumes) the continuous chapter-by-chapter novel writing loop.
 */
async function startAutoWrite() {
    const ctx = getCtx();
    if (!ctx) {
        globalThis.toastr?.error?.('无法读取 SillyTavern 上下文，请刷新页面后重试。');
        return;
    }

    if (runtime.status === 'running') {
        return;
    }

    const outlineText = String(settings.outline || '').trim();
    if (!outlineText) {
        globalThis.toastr?.warning?.('请先放入小说详细大纲，再启动持续续写！', '持续续写小说');
        return;
    }

    if (!isApiConnectedInUI()) {
        globalThis.toastr?.warning?.('检测到酒馆尚未连接 API（输入框显示未连接），请先连接 API 后再启动！', '持续续写小说');
        return;
    }

    const deliveryMode = settings.deliveryMode || 'paper_plane_user_attach';
    if ((deliveryMode === 'paper_plane_user_attach' || deliveryMode === 'inject') && !hasActiveChatSession(ctx)) {
        globalThis.toastr?.warning?.('请先打开一个角色卡、群聊或进入助手聊天窗口，再启动省 Token 用户层级附带续写！', '持续续写小说');
        return;
    }

    reparseOutline();
    const resolvedMode = resolveWritingMode(settings.mode, parsedOutline);

    // If previous run finished, start fresh from Chapter 1
    if (resolvedMode === 'chapters' && settings.currentChapterIndex >= parsedOutline.chapters.length) {
        settings.currentChapterIndex = 0;
        savePluginSettings();
    }
    if (resolvedMode === 'freeform' && settings.freeformEndMode === 'fixed_count' && settings.freeformChapterNum > settings.fixedTotalChapters) {
        settings.freeformChapterNum = 1;
        savePluginSettings();
    }

    runtime.runToken += 1;
    const myToken = runtime.runToken;
    runtime.status = 'running';
    runtime.pauseAfterCurrent = false;
    runtime.stopKeywordTriggered = null;
    runtime.startedChatId = getActiveChatId();
    runtime.sessionChaptersWritten = 0;

    const sessionStartChatIdx = Array.isArray(ctx.chat) ? ctx.chat.length : 0;
    const modeLabel = resolvedMode === 'chapters'
        ? `按章推进（共 ${parsedOutline.chapters.length} 章）`
        : `自由大纲（${settings.freeformEndMode === 'fixed_count' ? `固定 ${settings.fixedTotalChapters} 章` : 'AI 静默核验完结'}）`;
    const sendLabel = deliveryMode === 'paper_plane_user_attach'
        ? '点击小飞机 + 用户层级附带指令（省Token，不写入聊天记录）'
        : deliveryMode === 'inject'
            ? '无痕注入'
            : '旧版填框点击小飞机';

    addLog(`启动持续续写 · ${modeLabel} · ${sendLabel}`, 'success');
    if (settings.stopWordEnabled && parseStopWords(settings.stopWords).length > 0) {
        addLog(`个人停止词监控已开启（共 ${parseStopWords(settings.stopWords).length} 个停止词，仅本地监控不写入提示词）。`, 'info');
    }
    updateUI();

    try {
        while (myToken === runtime.runToken && runtime.status === 'running') {
            const currentChatId = getActiveChatId();
            if (runtime.startedChatId && currentChatId && currentChatId !== runtime.startedChatId) {
                runtime.status = 'paused';
                runtime.statusDetail = '检测到切换聊天窗口，已自动暂停续写以防误写。';
                addLog(runtime.statusDetail, 'warn');
                break;
            }

            reparseOutline();
            const stepMode = resolveWritingMode(settings.mode, parsedOutline);
            const turnStartChapterIndex = settings.currentChapterIndex;
            const turnStartFreeformNum = settings.freeformChapterNum;
            const isFirstTurnInRun = runtime.sessionChaptersWritten === 0;

            const promptPack = buildChapterPrompts({
                settings,
                parsedOutline,
                chapterIndex: turnStartChapterIndex,
                freeformChapterNum: turnStartFreeformNum,
                isFirstTurnInRun,
            });

            runtime.currentChapterLabel = promptPack.chapterLabel;
            runtime.statusDetail = deliveryMode === 'paper_plane_user_attach'
                ? `正在点击小飞机并在用户层级附带指令生成：${promptPack.chapterLabel}…`
                : deliveryMode === 'inject'
                    ? `正在撰写：${promptPack.chapterLabel}…`
                    : `正在填框并点击小飞机生成：${promptPack.chapterLabel}…`;
            addLog(`触发生成：${promptPack.chapterLabel}`, 'info');
            updateUI();

            const turnResult = await runSingleChapterTurn(myToken, promptPack);

            if (turnResult.aborted) {
                break;
            }
            if (!turnResult.ok) {
                runtime.status = 'error';
                runtime.statusDetail = turnResult.error || '生成异常，已暂停。';
                addLog(runtime.statusDetail, 'error');
                globalThis.toastr?.error?.(runtime.statusDetail, '持续续写已暂停');
                break;
            }

            const charCount = turnResult.text.replace(/\s+/g, '').length;
            runtime.sessionChaptersWritten += 1;
            addLog(`已完成：${promptPack.chapterLabel}（约 ${charCount} 字）`, 'success');

            // After every reply, inspect ONLY API-returned content to sync progress accurately
            let detected = null;
            if (settings.autoDetectChapter) {
                const latestChat = Array.isArray(getCtx()?.chat) ? getCtx().chat : [];
                detected = detectWrittenProgressFromReplies(latestChat, parsedOutline, {
                    configuredMode: settings.mode,
                });
                runtime.lastDetection = detected;
            }

            if (stepMode === 'chapters') {
                let nextIdx = turnStartChapterIndex + 1;
                if (detected && detected.mode === 'chapters' && detected.nextChapterIndex > turnStartChapterIndex) {
                    nextIdx = detected.nextChapterIndex;
                }
                settings.currentChapterIndex = Math.min(parsedOutline.chapters.length, nextIdx);
                settings.freeformChapterNum = settings.currentChapterIndex + 1;
                savePluginSettings();

                if (detected) {
                    addLog(`[自动检测] ${detected.summaryText}`, 'info');
                }

                if (settings.currentChapterIndex >= parsedOutline.chapters.length) {
                    runtime.status = 'completed';
                    runtime.statusDetail = `全书共 ${parsedOutline.chapters.length} 章已全部写完，自动停止！`;
                    addLog(runtime.statusDetail, 'success');
                    globalThis.toastr?.success?.(runtime.statusDetail, '持续续写已完结', { timeOut: 8000 });
                    break;
                }
            } else {
                let nextNum = turnStartFreeformNum + 1;
                if (detected && detected.nextFreeformChapterNum > turnStartFreeformNum) {
                    nextNum = detected.nextFreeformChapterNum;
                }
                const justFinishedChapNum = nextNum - 1;
                settings.freeformChapterNum = nextNum;
                savePluginSettings();

                if (detected) {
                    addLog(`[自动检测] ${detected.summaryText}`, 'info');
                }

                if (settings.freeformEndMode === 'fixed_count' && justFinishedChapNum >= Math.max(1, Number(settings.fixedTotalChapters) || 10)) {
                    runtime.status = 'completed';
                    runtime.statusDetail = `已完成计划的 ${justFinishedChapNum} 章，自动停止！`;
                    addLog(runtime.statusDetail, 'success');
                    globalThis.toastr?.success?.(runtime.statusDetail, '持续续写已完结', { timeOut: 8000 });
                    break;
                }

                if (settings.freeformEndMode === 'silent_judge') {
                    runtime.statusDetail = '正在后台静默核验大纲进度（不向正文添加任何标记）…';
                    updateUI();

                    const judgeResult = await runSilentCompletionJudge(sessionStartChatIdx, justFinishedChapNum);
                    if (myToken !== runtime.runToken || runtime.status !== 'running') {
                        break;
                    }

                    const pctText = judgeResult.progressPercent !== null ? `（约 ${judgeResult.progressPercent}%）` : '';
                    addLog(`大纲进度核验${pctText}：${judgeResult.reason}`, judgeResult.completed ? 'success' : 'info');

                    if (judgeResult.completed) {
                        runtime.status = 'completed';
                        runtime.statusDetail = `大纲内容已全部写完（共 ${justFinishedChapNum} 章），自动停止！`;
                        addLog(runtime.statusDetail, 'success');
                        globalThis.toastr?.success?.(runtime.statusDetail, '持续续写已完结', { timeOut: 8000 });
                        break;
                    }
                }

                const guard = Number(settings.maxChaptersGuard) || 0;
                if (guard > 0 && runtime.sessionChaptersWritten >= guard) {
                    runtime.status = 'paused';
                    runtime.statusDetail = `已达到单次连续生成保护上限（${guard} 章），已自动暂停。可点击「继续续写」或调高上限。`;
                    addLog(runtime.statusDetail, 'warn');
                    globalThis.toastr?.info?.(runtime.statusDetail, '持续续写 - 安全暂停', { timeOut: 8000 });
                    break;
                }
            }

            if (runtime.pauseAfterCurrent) {
                runtime.pauseAfterCurrent = false;
                runtime.status = 'paused';
                runtime.statusDetail = '当前章节已完成，已按请求暂停续写。';
                addLog(runtime.statusDetail, 'warn');
                globalThis.toastr?.info?.('本章已写完，续写已暂停。', '持续续写小说');
                break;
            }

            const intervalSec = Math.max(0, Number(settings.intervalSeconds) || 0);
            if (intervalSec > 0) {
                runtime.statusDetail = `等待 ${intervalSec} 秒后自动点击小飞机继续下一章…`;
                updateUI();
                const keepGoing = await interruptibleSleep(intervalSec * 1000, myToken);
                if (!keepGoing) {
                    if (runtime.pauseAfterCurrent) {
                        runtime.pauseAfterCurrent = false;
                        runtime.status = 'paused';
                        runtime.statusDetail = '已暂停续写。';
                        addLog('已暂停续写。', 'warn');
                    }
                    break;
                }
            }
        }
    } finally {
        clearInjectedPrompts();
        runtime.inJudgeCall = false;
        runtime.isAutoTurnRunning = false;
        updateUI();
    }
}

async function runSilentCompletionJudge(sessionStartChatIdx, writtenChaptersCount) {
    const ctx = getCtx();
    if (!ctx || typeof ctx.generateRaw !== 'function') {
        return { completed: false, progressPercent: null, reason: '当前环境不支持静默核验，默认继续续写', parsed: false };
    }

    const summary = buildStoryProgressSummary(ctx.chat, Math.max(0, sessionStartChatIdx - 2));
    const { systemPrompt, prompt } = buildSilentCompletionJudgePrompt({
        outline: settings.outline,
        storyProgressSummary: summary,
        writtenChaptersCount,
    });

    runtime.inJudgeCall = true;
    try {
        const raw = await ctx.generateRaw({
            prompt,
            systemPrompt,
            responseLength: 220,
            trimNames: false,
        });
        return parseJudgeResponse(raw);
    } catch (err) {
        console.warn('[AutoNovelWriter] Silent judge failed:', err);
        return { completed: false, progressPercent: null, reason: `静默核验请求失败（${err?.message || '未知错误'}），默认继续续写`, parsed: false };
    } finally {
        runtime.inJudgeCall = false;
    }
}

/* ==========================================================================
 * Event Listeners (Streaming Stop-Word, Generation Lifecycle, Reply/Delete Auto-Detection)
 * ========================================================================== */

function onStreamTokenReceived(text) {
    if (runtime.status !== 'running' || runtime.inJudgeCall || runtime.stopKeywordTriggered) {
        return;
    }
    if (!settings.stopWordEnabled || !settings.stopWordRealtime) {
        return;
    }
    if (!text) return;

    const matched = findMatchedStopWord(text, settings.stopWords, {
        caseSensitive: settings.stopWordCaseSensitive,
    });
    if (matched) {
        handleStopWordTriggered(matched, true);
    }
}

function onGenerationStarted(type, _options, dryRun) {
    if (dryRun) return;
    runtime.activeGenerationType = type || 'normal';
}

function onGenerationEnded() {
    runtime.activeGenerationType = null;
}

function onGenerationStopped() {
    runtime.activeGenerationType = null;
    if (runtime.status !== 'running') return;
    if (runtime.stopKeywordTriggered || runtime.internalAbort || runtime.inJudgeCall) {
        return;
    }
    runtime.runToken += 1;
    runtime.pauseAfterCurrent = false;
    runtime.status = 'paused';
    runtime.statusDetail = '检测到你在酒馆中手动中止了生成，已自动暂停续写。';
    clearInjectedPrompts();
    addLog(runtime.statusDetail, 'warn');
    globalThis.toastr?.info?.('检测到手动停止生成，持续续写已暂停。', '持续续写小说');
    updateUI();
}

function onMessageReceived() {
    if (runtime.inJudgeCall) return;
    // During an active auto-write turn, startAutoWrite() performs detection right after the turn settles.
    if (runtime.status === 'running' && runtime.isAutoTurnRunning) return;
    scheduleAutoDetect('回复完成');
}

function onMessageDeleted() {
    if (runtime.inJudgeCall) return;
    scheduleAutoDetect('回复被删除');
}

function onMessageSwiped() {
    if (runtime.inJudgeCall) return;
    if (runtime.status === 'running' && runtime.isAutoTurnRunning) return;
    scheduleAutoDetect('切换回复');
}

function onMessageEdited() {
    if (runtime.inJudgeCall) return;
    if (runtime.status === 'running' && runtime.isAutoTurnRunning) return;
    scheduleAutoDetect('编辑回复', { silent: true });
}

function onChatChanged() {
    const newChatId = getActiveChatId();
    if (runtime.status === 'running') {
        // If we started on a blank chat screen and #send_but just auto-created the chat, adopt it instead of pausing!
        if (!runtime.startedChatId && newChatId) {
            runtime.startedChatId = newChatId;
            return;
        }
        if (runtime.startedChatId && newChatId && newChatId !== runtime.startedChatId) {
            runtime.runToken += 1;
            runtime.pauseAfterCurrent = false;
            runtime.status = 'paused';
            runtime.statusDetail = '检测到切换聊天，已自动暂停持续续写。';
            clearInjectedPrompts();
            addLog(runtime.statusDetail, 'warn');
            updateUI();
        }
    }
    if (runtime.status !== 'running') {
        scheduleAutoDetect('切换聊天', { silent: true, delayMs: 220 });
    }
}

/* ==========================================================================
 * UI Construction & Synchronization
 * ========================================================================== */

function togglePanel(forceOpen) {
    const next = typeof forceOpen === 'boolean' ? forceOpen : !runtime.panelOpen;
    runtime.panelOpen = next;
    const panel = document.getElementById('auto-novel-panel');
    const topBtn = document.getElementById('auto-novel-topbar-btn');
    if (panel) {
        panel.classList.toggle('anw-open', next);
    }
    if (topBtn) {
        topBtn.classList.toggle('openIcon', next);
        topBtn.classList.toggle('closedIcon', !next);
    }
    if (next && settings.autoDetectChapter && runtime.status !== 'running') {
        syncChapterProgressFromApiReplies({ silent: true, source: '打开面板' });
    } else {
        updateUI();
    }
}

function makePanelDraggable(panel, handle) {
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;

    handle.addEventListener('pointerdown', e => {
        if (e.target.closest('button')) return;
        if (window.innerWidth <= 768) return;
        dragging = true;
        const rect = panel.getBoundingClientRect();
        origLeft = rect.left;
        origTop = rect.top;
        startX = e.clientX;
        startY = e.clientY;
        panel.style.right = 'auto';
        panel.style.left = `${origLeft}px`;
        panel.style.top = `${origTop}px`;
        handle.setPointerCapture?.(e.pointerId);
    });

    handle.addEventListener('pointermove', e => {
        if (!dragging) return;
        const nextLeft = Math.max(8, Math.min(window.innerWidth - 120, origLeft + (e.clientX - startX)));
        const nextTop = Math.max(8, Math.min(window.innerHeight - 80, origTop + (e.clientY - startY)));
        panel.style.left = `${nextLeft}px`;
        panel.style.top = `${nextTop}px`;
    });

    const stopDrag = () => { dragging = false; };
    handle.addEventListener('pointerup', stopDrag);
    handle.addEventListener('pointercancel', stopDrag);
}

function renderChapterList() {
    const container = document.getElementById('anw-chapter-list');
    const countBadge = document.getElementById('anw-outline-count-badge');
    if (!container || !countBadge) return;

    const resolvedMode = resolveWritingMode(settings.mode, parsedOutline);
    if (parsedOutline.chapters.length > 0) {
        countBadge.textContent = `已识别 ${parsedOutline.chapters.length} 章${resolvedMode === 'freeform' ? '（当前强制自由模式）' : ''}`;
    } else if (String(settings.outline || '').trim()) {
        countBadge.textContent = '未检测到分章标题 · 自由大纲模式';
    } else {
        countBadge.textContent = '尚未输入大纲';
    }

    if (parsedOutline.chapters.length === 0) {
        container.style.display = 'none';
        container.innerHTML = '';
        return;
    }

    container.style.display = 'flex';
    const html = parsedOutline.chapters.map((ch, idx) => {
        const isDone = idx < settings.currentChapterIndex;
        const isCurrent = idx === settings.currentChapterIndex;
        const cls = isDone ? 'anw-chapter-done' : isCurrent ? 'anw-chapter-current' : '';
        const tag = isDone
            ? '已完成'
            : isCurrent
                ? (runtime.status === 'running' ? '撰写中' : '下一章')
                : '待撰写';
        return `<div class="anw-chapter-item ${cls}" data-chap-idx="${idx}" title="点击将起始/当前进度设为第 ${ch.number} 章：${escapeHtml(ch.summary)}">
            <span class="anw-chapter-name">${ch.number}. ${escapeHtml(ch.title)}</span>
            <span class="anw-chapter-tag">${tag}</span>
        </div>`;
    }).join('');
    container.innerHTML = html;
}

function renderLogs() {
    const box = document.getElementById('anw-log-box');
    if (!box) return;
    if (runtime.logs.length === 0) {
        box.innerHTML = '<div class="anw-log-line" style="opacity:0.6;">暂无运行日志</div>';
        return;
    }
    box.innerHTML = runtime.logs
        .map(item => `<div class="anw-log-line anw-log-${item.level}">[${item.time}] ${escapeHtml(item.message)}</div>`)
        .join('');
    box.scrollTop = box.scrollHeight;
}

function updateUI() {
    const statusMap = {
        idle: { text: '空闲', badgeClass: '' },
        running: { text: runtime.pauseAfterCurrent ? '本章后暂停' : '续写中', badgeClass: 'anw-badge-running' },
        paused: { text: '已暂停', badgeClass: 'anw-badge-paused' },
        completed: { text: '已完结', badgeClass: 'anw-badge-completed' },
        stopped_keyword: { text: '停止词触发', badgeClass: 'anw-badge-keyword' },
        error: { text: '异常暂停', badgeClass: 'anw-badge-error' },
    };
    const st = statusMap[runtime.status] || statusMap.idle;

    const topBtn = document.getElementById('auto-novel-topbar-btn');
    if (topBtn) {
        topBtn.classList.remove('anw-state-running', 'anw-state-paused', 'anw-state-stopped-keyword');
        if (runtime.status === 'running') topBtn.classList.add('anw-state-running');
        else if (runtime.status === 'paused') topBtn.classList.add('anw-state-paused');
        else if (runtime.status === 'stopped_keyword' || runtime.status === 'error') topBtn.classList.add('anw-state-stopped-keyword');
    }

    const badge = document.getElementById('anw-status-badge');
    if (badge) {
        badge.textContent = st.text;
        badge.className = `anw-badge ${st.badgeClass}`;
    }

    const deliveryMode = settings.deliveryMode || 'paper_plane_user_attach';
    const startBtn = document.getElementById('anw-btn-start');
    const pauseBtn = document.getElementById('anw-btn-pause');
    const stopBtn = document.getElementById('anw-btn-stop');
    if (startBtn) {
        startBtn.disabled = runtime.status === 'running';
        const labelSpan = startBtn.querySelector('span');
        if (labelSpan) {
            labelSpan.textContent = runtime.status === 'paused'
                ? '继续续写'
                : deliveryMode === 'paper_plane_user_attach'
                    ? '开始续写（省Token点发送）'
                    : deliveryMode === 'inject'
                        ? '开始续写（无痕）'
                        : '开始续写（旧版填框）';
        }
    }
    if (pauseBtn) {
        pauseBtn.disabled = runtime.status !== 'running' || runtime.pauseAfterCurrent;
    }
    if (stopBtn) {
        stopBtn.disabled = runtime.status !== 'running' && runtime.status !== 'paused';
    }

    const resolvedMode = resolveWritingMode(settings.mode, parsedOutline);
    const modeTextEl = document.getElementById('anw-progress-mode');
    const countTextEl = document.getElementById('anw-progress-count');
    const barFillEl = document.getElementById('anw-progress-fill');
    const detailEl = document.getElementById('anw-status-detail');
    const detectStatusEl = document.getElementById('anw-detect-status');

    let shortProgress = '';
    if (resolvedMode === 'chapters' && parsedOutline.chapters.length > 0) {
        const total = parsedOutline.chapters.length;
        const done = Math.min(settings.currentChapterIndex, total);
        const pct = Math.round((done / total) * 100);
        shortProgress = `第 ${Math.min(done + (runtime.status === 'completed' ? 0 : 1), total)}/${total} 章`;
        if (modeTextEl) modeTextEl.textContent = '模式：按大纲分章推进';
        if (countTextEl) countTextEl.textContent = `已完成 ${done} / ${total} 章（${pct}%）`;
        if (barFillEl) barFillEl.style.width = `${pct}%`;
    } else {
        const chapNum = Math.max(1, Number(settings.freeformChapterNum) || 1);
        const written = Math.max(0, chapNum - 1);
        if (settings.freeformEndMode === 'fixed_count') {
            const total = Math.max(1, Number(settings.fixedTotalChapters) || 10);
            const pct = Math.min(100, Math.round((written / total) * 100));
            shortProgress = `第 ${Math.min(chapNum, total)}/${total} 章`;
            if (modeTextEl) modeTextEl.textContent = '模式：自由大纲（固定章数）';
            if (countTextEl) countTextEl.textContent = `已完成 ${written} / ${total} 章（${pct}%）`;
            if (barFillEl) barFillEl.style.width = `${pct}%`;
        } else {
            shortProgress = `第 ${chapNum} 章`;
            if (modeTextEl) modeTextEl.textContent = '模式：自由大纲（AI 静默核验完结）';
            if (countTextEl) countTextEl.textContent = `已写 ${written} 章 · 下一章：第 ${chapNum} 章`;
            if (barFillEl) barFillEl.style.width = runtime.status === 'completed' ? '100%' : `${Math.min(92, written * 10)}%`;
        }
    }
    if (detailEl) {
        detailEl.textContent = runtime.statusDetail;
    }
    if (detectStatusEl) {
        if (runtime.lastDetection) {
            const d = runtime.lastDetection;
            detectStatusEl.textContent = d.lastWrittenChapterNum > 0
                ? `API 回复检测：已写至第 ${d.lastWrittenChapterNum} 章${d.lastWrittenTitle ? `（${d.lastWrittenTitle}）` : ''}`
                : 'API 回复检测：暂无已写章节（将从第 1 章起）';
        } else {
            detectStatusEl.textContent = 'API 回复检测：等待回复或删楼后自动同步';
        }
    }

    const fixedWrap = document.getElementById('anw-fixed-chapters-wrap');
    if (fixedWrap) {
        fixedWrap.style.display = settings.freeformEndMode === 'fixed_count' ? 'flex' : 'none';
    }
    const scopeWrap = document.getElementById('anw-outline-scope-wrap');
    if (scopeWrap) {
        scopeWrap.style.display = deliveryMode === 'paper_plane_user_attach' ? 'flex' : 'none';
    }

    renderChapterList();

    const floatingBar = document.getElementById('auto-novel-floating-bar');
    if (floatingBar) {
        const shouldShow = settings.showFloatingBar
            && !runtime.panelOpen
            && (runtime.status === 'running' || runtime.status === 'paused');
        floatingBar.classList.toggle('anw-visible', shouldShow);
        floatingBar.classList.toggle('anw-pill-paused', runtime.status === 'paused');
        const pillText = document.getElementById('anw-pill-text');
        if (pillText) {
            pillText.textContent = `${st.text} · ${shortProgress}`;
        }
        const pillPause = document.getElementById('anw-pill-pause');
        if (pillPause) {
            pillPause.style.display = runtime.status === 'running' ? 'inline-flex' : 'none';
        }
        const pillResume = document.getElementById('anw-pill-resume');
        if (pillResume) {
            pillResume.style.display = runtime.status === 'paused' ? 'inline-flex' : 'none';
        }
    }
}

function syncInputsFromSettings() {
    const setVal = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.value = val ?? '';
    };
    const setChecked = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.checked = Boolean(val);
    };

    setVal('anw-outline-input', settings.outline);
    setChecked('anw-autostart-paste', settings.autoStartOnPaste);
    setChecked('anw-auto-detect-chapter', settings.autoDetectChapter);
    setChecked('anw-attach-manual-send', settings.attachOnManualSend);
    setVal('anw-stopwords-input', settings.stopWords);
    setChecked('anw-stopword-enabled', settings.stopWordEnabled);
    setChecked('anw-stopword-realtime', settings.stopWordRealtime);
    setChecked('anw-stopword-case', settings.stopWordCaseSensitive);
    setVal('anw-mode-select', settings.mode);
    setVal('anw-freeform-end-select', settings.freeformEndMode);
    setVal('anw-fixed-chapters-input', settings.fixedTotalChapters);
    setVal('anw-max-guard-input', settings.maxChaptersGuard);
    setVal('anw-wordcount-input', settings.wordCountHint);
    setVal('anw-delivery-select', settings.deliveryMode);
    setVal('anw-outline-scope-select', settings.outlineAttachScope);
    setChecked('anw-keep-anchor', settings.keepOutlineAnchor);
    setVal('anw-interval-input', settings.intervalSeconds);
    setVal('anw-retries-input', settings.maxRetries);
    setChecked('anw-show-floating-bar', settings.showFloatingBar);
    setVal('anw-user-layer-chapter-input', settings.userLayerChapterTemplate);
    setVal('anw-user-layer-freeform-input', settings.userLayerFreeformTemplate);
    setVal('anw-chapter-first-input', settings.chapterFirstTemplate);
    setVal('anw-chapter-next-input', settings.chapterNextTemplate);
    setVal('anw-freeform-first-input', settings.freeformFirstTemplate);
    setVal('anw-freeform-next-input', settings.freeformNextTemplate);
}

function mountUI() {
    // 1. Standalone entry button in SillyTavern's top bar (#top-settings-holder)
    if (!document.getElementById('auto-novel-topbar-drawer')) {
        const topHolder = document.getElementById('top-settings-holder');
        if (topHolder) {
            const drawer = document.createElement('div');
            drawer.id = 'auto-novel-topbar-drawer';
            drawer.className = 'drawer';
            drawer.innerHTML = `
                <div class="drawer-header" title="持续续写小说" id="auto-novel-topbar-toggle">
                    <div id="auto-novel-topbar-btn" class="drawer-icon fa-solid fa-book-open fa-fw closedIcon" title="持续续写小说（独立入口）" role="button" tabindex="0" aria-label="持续续写小说">
                        <span class="anw-topbar-dot"></span>
                    </div>
                </div>
            `;
            topHolder.appendChild(drawer);
            drawer.querySelector('#auto-novel-topbar-btn')?.addEventListener('click', e => {
                e.stopPropagation();
                togglePanel();
            });
            drawer.querySelector('#auto-novel-topbar-btn')?.addEventListener('keydown', e => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    togglePanel();
                }
            });
        }
    }

    // 2. Main Control Panel
    if (!document.getElementById('auto-novel-panel')) {
        const panel = document.createElement('div');
        panel.id = 'auto-novel-panel';
        panel.innerHTML = `
            <div class="anw-header" id="anw-panel-header">
                <div class="anw-header-left">
                    <i class="fa-solid fa-book-open"></i>
                    <span class="anw-title">持续续写小说</span>
                    <span id="anw-status-badge" class="anw-badge">空闲</span>
                </div>
                <button type="button" class="anw-close-btn" id="anw-btn-close" title="收起面板">
                    <i class="fa-solid fa-xmark"></i>
                </button>
            </div>
            <div class="anw-body">
                <!-- Primary Controls -->
                <div class="anw-actions">
                    <button type="button" id="anw-btn-start" class="anw-btn anw-btn-primary">
                        <i class="fa-solid fa-paper-plane"></i>
                        <span>开始续写（省Token点发送）</span>
                    </button>
                    <button type="button" id="anw-btn-pause" class="anw-btn anw-btn-warn" disabled title="等待当前章节完成后暂停">
                        <i class="fa-solid fa-pause"></i>
                        <span>暂停</span>
                    </button>
                    <button type="button" id="anw-btn-stop" class="anw-btn anw-btn-danger" disabled title="立即中止生成并停止循环">
                        <i class="fa-solid fa-stop"></i>
                        <span>立即停止</span>
                    </button>
                    <button type="button" id="anw-btn-reset" class="anw-btn" title="将章节进度重置回第 1 章">
                        <i class="fa-solid fa-rotate-left"></i>
                        <span>重置</span>
                    </button>
                </div>

                <!-- Progress Card -->
                <div class="anw-progress-card">
                    <div class="anw-progress-meta">
                        <span id="anw-progress-mode">模式：自动识别</span>
                        <strong id="anw-progress-count">尚未开始</strong>
                    </div>
                    <div class="anw-progress-bar-track">
                        <div id="anw-progress-fill" class="anw-progress-bar-fill"></div>
                    </div>
                    <div class="anw-progress-meta">
                        <span id="anw-detect-status" class="anw-hint">API 回复检测：等待同步</span>
                        <button type="button" id="anw-btn-detect-chapter" class="anw-btn anw-btn-sm" title="仅检查 API 返回内容，立即同步当前写到第几章">
                            <i class="fa-solid fa-magnifying-glass"></i> 检测当前章节
                        </button>
                    </div>
                    <div id="anw-status-detail" class="anw-status-detail"></div>
                </div>

                <!-- Outline Section -->
                <div class="anw-section">
                    <div class="anw-section-header">
                        <span class="anw-section-title"><i class="fa-solid fa-scroll"></i> 小说详细大纲</span>
                        <div class="anw-toolbar">
                            <span id="anw-outline-count-badge" class="anw-badge">尚未输入大纲</span>
                            <button type="button" id="anw-btn-import-outline" class="anw-btn anw-btn-sm" title="从本地 .txt/.md 导入大纲">
                                <i class="fa-solid fa-file-import"></i> 导入
                            </button>
                            <button type="button" id="anw-btn-clear-outline" class="anw-btn anw-btn-sm" title="清空大纲">
                                <i class="fa-solid fa-trash"></i>
                            </button>
                            <input type="file" id="anw-outline-file" accept=".txt,.md,.markdown" hidden />
                        </div>
                    </div>
                    <textarea id="anw-outline-input" class="anw-textarea anw-textarea-outline" placeholder="请在此粘贴你的小说详细大纲…
支持分章大纲（例如：第一章：启程 / 第二章：遭遇…，或 Chapter 1 / # 标题 / 1. 编号），也支持不分章的整段剧情大纲。
发送时插件等效于人工直接点击小飞机，并在用户层级自动附带本章写法（不写入聊天记录，不重复耗费 Token）。"></textarea>
                    <div id="anw-chapter-list" class="anw-chapter-list" style="display:none;"></div>
                    <div class="anw-checkbox-row">
                        <label class="anw-checkbox-label" title="每次收到 API 回复或有回复被删除/切换后，仅检查 API 返回内容自动同步当前写到第几章">
                            <input type="checkbox" id="anw-auto-detect-chapter" />
                            <span>回复/删楼后自动检测已写章节（仅查 API 回复）</span>
                        </label>
                        <label class="anw-checkbox-label" title="开启后，你自己手动点击酒馆发送按钮时也会在用户层级自动附带本章写法（不写入聊天记录）">
                            <input type="checkbox" id="anw-attach-manual-send" />
                            <span>手动点发送时也附带本章写法（用户层级）</span>
                        </label>
                        <label class="anw-checkbox-label" title="开启后，粘贴或导入大纲时将立刻自动开始调用小飞机生成">
                            <input type="checkbox" id="anw-autostart-paste" />
                            <span>粘贴 / 导入大纲后自动启动续写</span>
                        </label>
                    </div>
                    <div class="anw-hint">省 Token 机制：各章写作指令不会通过前端聊天发出去，仅在发送时以 <b>user 用户层级</b>附带在当次 API 请求上，写完即丢不重复发送；点击上方任意章节也可手动指定下一章。</div>
                </div>

                <!-- Personal Editable Stop Word Section -->
                <div class="anw-section">
                    <div class="anw-section-header">
                        <span class="anw-section-title"><i class="fa-solid fa-hand"></i> 个人自定义停止词</span>
                        <label class="anw-checkbox-label">
                            <input type="checkbox" id="anw-stopword-enabled" />
                            <span>启用停止词监控</span>
                        </label>
                    </div>
                    <textarea id="anw-stopwords-input" class="anw-textarea anw-textarea-small" placeholder="输入你自定义的停止词（支持多个，每行一个）。生成内容一旦出现其中任意词，将立即自动停止生成与续写。"></textarea>
                    <div class="anw-checkbox-row">
                        <label class="anw-checkbox-label">
                            <input type="checkbox" id="anw-stopword-realtime" />
                            <span>流式输出时实时拦截（出现即刻中止）</span>
                        </label>
                        <label class="anw-checkbox-label">
                            <input type="checkbox" id="anw-stopword-case" />
                            <span>区分大小写</span>
                        </label>
                    </div>
                    <div class="anw-hint anw-hint-warning">
                        <i class="fa-solid fa-shield-halved"></i> 严格隔离：个人停止词仅在本地检测输出时触发停机，绝不会写入发送给 AI 的消息或提示词，也不会在小说结尾用它来终止。
                    </div>
                </div>

                <!-- Settings & Advanced Prompts -->
                <details class="anw-section anw-details">
                    <summary>
                        <span><i class="fa-solid fa-sliders"></i> 续写设置与附带指令模板</span>
                        <i class="fa-solid fa-chevron-down"></i>
                    </summary>
                    <div class="anw-details-content">
                        <div class="anw-grid-2">
                            <div class="anw-field">
                                <label for="anw-mode-select">推进模式</label>
                                <select id="anw-mode-select" class="anw-select">
                                    <option value="auto">自动识别（推荐）</option>
                                    <option value="chapters">按大纲分章推进</option>
                                    <option value="freeform">自由大纲持续推进</option>
                                </select>
                            </div>
                            <div class="anw-field">
                                <label for="anw-delivery-select">触发酒馆发送方式</label>
                                <select id="anw-delivery-select" class="anw-select">
                                    <option value="paper_plane_user_attach">点击小飞机 + 用户层级附带指令（省Token·推荐）</option>
                                    <option value="paper_plane_frontend">旧版：填框 + 点击小飞机（会写入聊天记录）</option>
                                    <option value="inject">无痕注入（不点击小飞机）</option>
                                </select>
                            </div>
                            <div class="anw-field" id="anw-outline-scope-wrap">
                                <label for="anw-outline-scope-select">附带大纲范围（省 Token）</label>
                                <select id="anw-outline-scope-select" class="anw-select">
                                    <option value="smart">精简省 Token（总览 + 目录 + 本章细纲，推荐）</option>
                                    <option value="full">完整大纲（每次附带全书完整大纲）</option>
                                </select>
                            </div>
                            <div class="anw-field">
                                <label for="anw-freeform-end-select">自由大纲完结判定</label>
                                <select id="anw-freeform-end-select" class="anw-select">
                                    <option value="silent_judge">AI 后台静默核验（无正文标记）</option>
                                    <option value="fixed_count">写满指定总章数后停止</option>
                                </select>
                            </div>
                            <div class="anw-field" id="anw-fixed-chapters-wrap">
                                <label for="anw-fixed-chapters-input">计划总章数（自由模式）</label>
                                <input type="number" id="anw-fixed-chapters-input" class="anw-input" min="1" max="999" />
                            </div>
                            <div class="anw-field">
                                <label for="anw-interval-input">每章完成后的等待间隔（秒）</label>
                                <input type="number" id="anw-interval-input" class="anw-input" min="0" max="300" />
                            </div>
                            <div class="anw-field">
                                <label for="anw-retries-input">失败自动重试次数</label>
                                <input type="number" id="anw-retries-input" class="anw-input" min="0" max="10" />
                            </div>
                            <div class="anw-field">
                                <label for="anw-max-guard-input">自由模式连续上限（0=不限）</label>
                                <input type="number" id="anw-max-guard-input" class="anw-input" min="0" max="9999" />
                            </div>
                            <div class="anw-field">
                                <label for="anw-wordcount-input">每章字数与风格提示</label>
                                <input type="text" id="anw-wordcount-input" class="anw-input" placeholder="例如：每章约 2500~4000 字" />
                            </div>
                        </div>

                        <div class="anw-checkbox-row">
                            <label class="anw-checkbox-label" title="仅在旧版填框模式下需要；默认省Token模式已每次于用户层级附带大纲，无需重复开启">
                                <input type="checkbox" id="anw-keep-anchor" />
                                <span>旧版模式防遗忘：后台置顶大纲背景</span>
                            </label>
                            <label class="anw-checkbox-label">
                                <input type="checkbox" id="anw-show-floating-bar" />
                                <span>收起面板后显示右下角状态浮条</span>
                            </label>
                        </div>

                        <div class="anw-field">
                            <div class="anw-section-header">
                                <label for="anw-user-layer-chapter-input">用户层级附带模板 · 分章模式（发送时自动附带，不入聊天记录）</label>
                                <button type="button" id="anw-btn-reset-prompts" class="anw-btn anw-btn-sm">恢复默认模板</button>
                            </div>
                            <textarea id="anw-user-layer-chapter-input" class="anw-textarea anw-textarea-prompt"></textarea>
                        </div>

                        <div class="anw-field">
                            <label for="anw-user-layer-freeform-input">用户层级附带模板 · 自由大纲模式</label>
                            <textarea id="anw-user-layer-freeform-input" class="anw-textarea anw-textarea-prompt"></textarea>
                        </div>

                        <details class="anw-details">
                            <summary>
                                <span class="anw-hint">旧版前端填框模板（仅切换到旧版填框模式时使用）</span>
                                <i class="fa-solid fa-chevron-down"></i>
                            </summary>
                            <div class="anw-details-content">
                                <div class="anw-field">
                                    <label for="anw-chapter-first-input">分章模式 · 首轮填框模板</label>
                                    <textarea id="anw-chapter-first-input" class="anw-textarea anw-textarea-prompt"></textarea>
                                </div>
                                <div class="anw-field">
                                    <label for="anw-chapter-next-input">分章模式 · 后续章节填框模板</label>
                                    <textarea id="anw-chapter-next-input" class="anw-textarea anw-textarea-prompt"></textarea>
                                </div>
                                <div class="anw-field">
                                    <label for="anw-freeform-first-input">自由大纲 · 首轮填框模板</label>
                                    <textarea id="anw-freeform-first-input" class="anw-textarea anw-textarea-prompt"></textarea>
                                </div>
                                <div class="anw-field">
                                    <label for="anw-freeform-next-input">自由大纲 · 后续章节填框模板</label>
                                    <textarea id="anw-freeform-next-input" class="anw-textarea anw-textarea-prompt"></textarea>
                                </div>
                            </div>
                        </details>

                        <div class="anw-toolbar">
                            <button type="button" id="anw-btn-export-cfg" class="anw-btn anw-btn-sm">
                                <i class="fa-solid fa-download"></i> 导出大纲与配置
                            </button>
                            <button type="button" id="anw-btn-import-cfg" class="anw-btn anw-btn-sm">
                                <i class="fa-solid fa-upload"></i> 导入大纲与配置
                            </button>
                            <input type="file" id="anw-cfg-file" accept=".json" hidden />
                        </div>
                    </div>
                </details>

                <!-- Activity Log -->
                <details class="anw-section anw-details">
                    <summary>
                        <span><i class="fa-solid fa-terminal"></i> 运行日志</span>
                        <button type="button" id="anw-btn-clear-log" class="anw-btn anw-btn-sm">清空</button>
                    </summary>
                    <div class="anw-details-content">
                        <div id="anw-log-box" class="anw-log-box"></div>
                    </div>
                </details>
            </div>
        `;
        document.body.appendChild(panel);
        makePanelDraggable(panel, panel.querySelector('#anw-panel-header'));
        bindPanelEvents();
    }

    // 3. Compact Floating Status Pill
    if (!document.getElementById('auto-novel-floating-bar')) {
        const bar = document.createElement('div');
        bar.id = 'auto-novel-floating-bar';
        bar.innerHTML = `
            <span class="anw-pill-dot"></span>
            <span id="anw-pill-text">续写中</span>
            <button type="button" id="anw-pill-open" class="anw-btn anw-btn-sm" title="展开控制面板">面板</button>
            <button type="button" id="anw-pill-pause" class="anw-btn anw-btn-sm anw-btn-warn" title="本章后暂停"><i class="fa-solid fa-pause"></i></button>
            <button type="button" id="anw-pill-resume" class="anw-btn anw-btn-sm anw-btn-primary" style="display:none;" title="继续续写"><i class="fa-solid fa-play"></i></button>
            <button type="button" id="anw-pill-stop" class="anw-btn anw-btn-sm anw-btn-danger" title="立即停止"><i class="fa-solid fa-stop"></i></button>
        `;
        document.body.appendChild(bar);
        bar.querySelector('#anw-pill-open')?.addEventListener('click', () => togglePanel(true));
        bar.querySelector('#anw-pill-pause')?.addEventListener('click', () => pauseAutoWrite());
        bar.querySelector('#anw-pill-resume')?.addEventListener('click', () => startAutoWrite());
        bar.querySelector('#anw-pill-stop')?.addEventListener('click', () => stopAutoWrite());
    }

    // 4. Optional shortcut inside SillyTavern's Extensions Settings drawer
    const extSettings = document.getElementById('extensions_settings2');
    if (extSettings && !document.getElementById('anw-ext-settings-shortcut')) {
        const wrapper = document.createElement('div');
        wrapper.id = 'anw-ext-settings-shortcut';
        wrapper.className = 'inline-drawer';
        wrapper.innerHTML = `
            <div class="inline-drawer-toggle inline-drawer-header">
                <b>持续续写小说 (Auto Novel Writer)</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content">
                <div class="anw-ext-shortcut">
                    <span>主入口已作为独立书本按键 <i class="fa-solid fa-book-open"></i> 放置在顶部导航栏。</span>
                    <button type="button" id="anw-ext-open-panel" class="menu_button">打开续写面板</button>
                </div>
            </div>
        `;
        extSettings.appendChild(wrapper);
        wrapper.querySelector('#anw-ext-open-panel')?.addEventListener('click', () => togglePanel(true));
    }
}

function bindPanelEvents() {
    document.getElementById('anw-btn-close')?.addEventListener('click', () => togglePanel(false));
    document.getElementById('anw-btn-start')?.addEventListener('click', () => startAutoWrite());
    document.getElementById('anw-btn-pause')?.addEventListener('click', () => pauseAutoWrite());
    document.getElementById('anw-btn-stop')?.addEventListener('click', () => stopAutoWrite());
    document.getElementById('anw-btn-reset')?.addEventListener('click', () => resetProgress());
    document.getElementById('anw-btn-detect-chapter')?.addEventListener('click', () => {
        syncChapterProgressFromApiReplies({ silent: false, source: '手动检测', force: true, showToast: true });
    });

    const outlineInput = document.getElementById('anw-outline-input');
    outlineInput?.addEventListener('input', e => {
        settings.outline = e.target.value;
        reparseOutline();
        savePluginSettings();
        updateUI();
        if (settings.autoDetectChapter && runtime.status !== 'running') {
            scheduleAutoDetect('大纲更新', { silent: true, delayMs: 350 });
        }
    });
    outlineInput?.addEventListener('paste', () => {
        if (settings.autoDetectChapter && runtime.status !== 'running') {
            setTimeout(() => {
                syncChapterProgressFromApiReplies({ silent: false, source: '大纲粘贴' });
            }, 80);
        }
        if (!settings.autoStartOnPaste) return;
        setTimeout(() => {
            if (runtime.status !== 'running' && String(settings.outline || '').trim()) {
                addLog('已粘贴大纲，自动启动持续续写…', 'info');
                startAutoWrite();
            }
        }, 160);
    });
    document.getElementById('anw-auto-detect-chapter')?.addEventListener('change', e => {
        settings.autoDetectChapter = e.target.checked;
        savePluginSettings();
        if (settings.autoDetectChapter && runtime.status !== 'running') {
            syncChapterProgressFromApiReplies({ silent: false, source: '开启自动检测' });
        }
    });
    document.getElementById('anw-attach-manual-send')?.addEventListener('change', e => {
        settings.attachOnManualSend = e.target.checked;
        savePluginSettings();
    });
    document.getElementById('anw-autostart-paste')?.addEventListener('change', e => {
        settings.autoStartOnPaste = e.target.checked;
        savePluginSettings();
    });

    document.getElementById('anw-chapter-list')?.addEventListener('click', e => {
        const item = e.target.closest('.anw-chapter-item');
        if (!item) return;
        if (runtime.status === 'running') {
            globalThis.toastr?.info?.('请先暂停或停止续写，再切换目标章节。');
            return;
        }
        const idx = Number(item.dataset.chapIdx);
        if (Number.isInteger(idx) && idx >= 0 && idx < parsedOutline.chapters.length) {
            settings.currentChapterIndex = idx;
            settings.freeformChapterNum = idx + 1;
            savePluginSettings();
            addLog(`已手动将起始/下一章设为：${parsedOutline.chapters[idx].title}`, 'info');
            updateUI();
        }
    });

    document.getElementById('anw-btn-import-outline')?.addEventListener('click', () => {
        document.getElementById('anw-outline-file')?.click();
    });
    document.getElementById('anw-outline-file')?.addEventListener('change', async e => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const text = await file.text();
            settings.outline = text;
            settings.currentChapterIndex = 0;
            settings.freeformChapterNum = 1;
            reparseOutline();
            savePluginSettings();
            syncInputsFromSettings();
            addLog(`已导入大纲文件「${file.name}」（识别 ${parsedOutline.chapters.length} 章）。`, 'success');
            if (settings.autoDetectChapter && runtime.status !== 'running') {
                syncChapterProgressFromApiReplies({ silent: false, source: '导入大纲' });
            } else {
                updateUI();
            }
            if (settings.autoStartOnPaste && runtime.status !== 'running' && text.trim()) {
                startAutoWrite();
            }
        } catch (err) {
            globalThis.toastr?.error?.(`导入失败：${err?.message || err}`);
        } finally {
            e.target.value = '';
        }
    });
    document.getElementById('anw-btn-clear-outline')?.addEventListener('click', () => {
        if (runtime.status === 'running') {
            globalThis.toastr?.warning?.('请先停止续写再清空大纲。');
            return;
        }
        settings.outline = '';
        settings.currentChapterIndex = 0;
        settings.freeformChapterNum = 1;
        runtime.lastDetection = null;
        reparseOutline();
        savePluginSettings();
        syncInputsFromSettings();
        updateUI();
    });

    document.getElementById('anw-stopwords-input')?.addEventListener('input', e => {
        settings.stopWords = e.target.value;
        savePluginSettings();
    });
    document.getElementById('anw-stopword-enabled')?.addEventListener('change', e => {
        settings.stopWordEnabled = e.target.checked;
        savePluginSettings();
    });
    document.getElementById('anw-stopword-realtime')?.addEventListener('change', e => {
        settings.stopWordRealtime = e.target.checked;
        savePluginSettings();
    });
    document.getElementById('anw-stopword-case')?.addEventListener('change', e => {
        settings.stopWordCaseSensitive = e.target.checked;
        savePluginSettings();
    });

    document.getElementById('anw-mode-select')?.addEventListener('change', e => {
        settings.mode = e.target.value;
        savePluginSettings();
        if (settings.autoDetectChapter && runtime.status !== 'running') {
            syncChapterProgressFromApiReplies({ silent: true, source: '切换模式' });
        } else {
            updateUI();
        }
    });
    document.getElementById('anw-freeform-end-select')?.addEventListener('change', e => {
        settings.freeformEndMode = e.target.value;
        savePluginSettings();
        updateUI();
    });
    document.getElementById('anw-fixed-chapters-input')?.addEventListener('change', e => {
        settings.fixedTotalChapters = Math.max(1, Number(e.target.value) || 10);
        savePluginSettings();
        updateUI();
    });
    document.getElementById('anw-max-guard-input')?.addEventListener('change', e => {
        settings.maxChaptersGuard = Math.max(0, Number(e.target.value) || 0);
        savePluginSettings();
    });
    document.getElementById('anw-wordcount-input')?.addEventListener('input', e => {
        settings.wordCountHint = e.target.value;
        savePluginSettings();
    });
    document.getElementById('anw-delivery-select')?.addEventListener('change', e => {
        settings.deliveryMode = e.target.value;
        savePluginSettings();
        updateUI();
    });
    document.getElementById('anw-outline-scope-select')?.addEventListener('change', e => {
        settings.outlineAttachScope = e.target.value;
        savePluginSettings();
    });
    document.getElementById('anw-keep-anchor')?.addEventListener('change', e => {
        settings.keepOutlineAnchor = e.target.checked;
        savePluginSettings();
    });
    document.getElementById('anw-interval-input')?.addEventListener('change', e => {
        settings.intervalSeconds = Math.max(0, Number(e.target.value) || 0);
        savePluginSettings();
    });
    document.getElementById('anw-retries-input')?.addEventListener('change', e => {
        settings.maxRetries = Math.max(0, Math.min(10, Number(e.target.value) || 0));
        savePluginSettings();
    });
    document.getElementById('anw-show-floating-bar')?.addEventListener('change', e => {
        settings.showFloatingBar = e.target.checked;
        savePluginSettings();
        updateUI();
    });
    document.getElementById('anw-user-layer-chapter-input')?.addEventListener('input', e => {
        settings.userLayerChapterTemplate = e.target.value;
        savePluginSettings();
    });
    document.getElementById('anw-user-layer-freeform-input')?.addEventListener('input', e => {
        settings.userLayerFreeformTemplate = e.target.value;
        savePluginSettings();
    });
    document.getElementById('anw-chapter-first-input')?.addEventListener('input', e => {
        settings.chapterFirstTemplate = e.target.value;
        savePluginSettings();
    });
    document.getElementById('anw-chapter-next-input')?.addEventListener('input', e => {
        settings.chapterNextTemplate = e.target.value;
        savePluginSettings();
    });
    document.getElementById('anw-freeform-first-input')?.addEventListener('input', e => {
        settings.freeformFirstTemplate = e.target.value;
        savePluginSettings();
    });
    document.getElementById('anw-freeform-next-input')?.addEventListener('input', e => {
        settings.freeformNextTemplate = e.target.value;
        savePluginSettings();
    });
    document.getElementById('anw-btn-reset-prompts')?.addEventListener('click', () => {
        settings.userLayerChapterTemplate = DEFAULT_USER_LAYER_CHAPTER_TEMPLATE;
        settings.userLayerFreeformTemplate = DEFAULT_USER_LAYER_FREEFORM_TEMPLATE;
        settings.chapterFirstTemplate = DEFAULT_CHAPTER_FIRST_MESSAGE_TEMPLATE;
        settings.chapterNextTemplate = DEFAULT_CHAPTER_NEXT_MESSAGE_TEMPLATE;
        settings.freeformFirstTemplate = DEFAULT_FREEFORM_FIRST_MESSAGE_TEMPLATE;
        settings.freeformNextTemplate = DEFAULT_FREEFORM_NEXT_MESSAGE_TEMPLATE;
        savePluginSettings();
        syncInputsFromSettings();
        globalThis.toastr?.success?.('已恢复全部默认指令模板。');
    });

    document.getElementById('anw-btn-export-cfg')?.addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `auto-novel-writer-config-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
    });
    document.getElementById('anw-btn-import-cfg')?.addEventListener('click', () => {
        document.getElementById('anw-cfg-file')?.click();
    });
    document.getElementById('anw-cfg-file')?.addEventListener('change', async e => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const imported = JSON.parse(await file.text());
            if (!imported || typeof imported !== 'object') {
                throw new Error('无效的 JSON 配置文件');
            }
            settings = { ...DEFAULT_SETTINGS, ...imported, settingsVersion: SETTINGS_VERSION };
            reparseOutline();
            savePluginSettings();
            syncInputsFromSettings();
            if (settings.autoDetectChapter && runtime.status !== 'running') {
                syncChapterProgressFromApiReplies({ silent: false, source: '导入配置' });
            } else {
                updateUI();
            }
            addLog(`已导入配置文件「${file.name}」。`, 'success');
            globalThis.toastr?.success?.('配置导入成功！');
        } catch (err) {
            globalThis.toastr?.error?.(`配置导入失败：${err?.message || err}`);
        } finally {
            e.target.value = '';
        }
    });

    document.getElementById('anw-btn-clear-log')?.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        runtime.logs = [];
        renderLogs();
    });

    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && runtime.panelOpen) {
            togglePanel(false);
        }
    });
}

function initExtension() {
    if (globalThis.__stAutoNovelWriterInitialized) return;
    const ctx = getCtx();
    if (!ctx) {
        setTimeout(initExtension, 300);
        return;
    }
    globalThis.__stAutoNovelWriterInitialized = true;

    loadPluginSettings();
    mountUI();
    syncInputsFromSettings();
    renderLogs();
    updateUI();

    if (ctx.eventSource && ctx.eventTypes) {
        if (ctx.eventTypes.STREAM_TOKEN_RECEIVED) {
            ctx.eventSource.on(ctx.eventTypes.STREAM_TOKEN_RECEIVED, onStreamTokenReceived);
        }
        if (ctx.eventTypes.GENERATION_STARTED) {
            ctx.eventSource.on(ctx.eventTypes.GENERATION_STARTED, onGenerationStarted);
        }
        if (ctx.eventTypes.GENERATION_ENDED) {
            ctx.eventSource.on(ctx.eventTypes.GENERATION_ENDED, onGenerationEnded);
        }
        if (ctx.eventTypes.GENERATION_STOPPED) {
            ctx.eventSource.on(ctx.eventTypes.GENERATION_STOPPED, onGenerationStopped);
        }
        if (ctx.eventTypes.MESSAGE_RECEIVED) {
            ctx.eventSource.on(ctx.eventTypes.MESSAGE_RECEIVED, onMessageReceived);
        }
        if (ctx.eventTypes.MESSAGE_DELETED) {
            ctx.eventSource.on(ctx.eventTypes.MESSAGE_DELETED, onMessageDeleted);
        }
        if (ctx.eventTypes.MESSAGE_SWIPED) {
            ctx.eventSource.on(ctx.eventTypes.MESSAGE_SWIPED, onMessageSwiped);
        }
        if (ctx.eventTypes.MESSAGE_EDITED) {
            ctx.eventSource.on(ctx.eventTypes.MESSAGE_EDITED, onMessageEdited);
        }
        if (ctx.eventTypes.CHAT_CHANGED) {
            ctx.eventSource.on(ctx.eventTypes.CHAT_CHANGED, onChatChanged);
        }
        if (ctx.eventTypes.CHAT_COMPLETION_PROMPT_READY) {
            ctx.eventSource.on(ctx.eventTypes.CHAT_COMPLETION_PROMPT_READY, onChatCompletionPromptReady);
        }
        if (ctx.eventTypes.GENERATE_AFTER_COMBINE_PROMPTS) {
            ctx.eventSource.on(ctx.eventTypes.GENERATE_AFTER_COMBINE_PROMPTS, onGenerateAfterCombinePrompts);
        }
    }

    if (settings.autoDetectChapter) {
        scheduleAutoDetect('启动同步', { silent: true, delayMs: 400 });
    }

    console.info('[AutoNovelWriter] 持续续写小说插件已加载完成（省 Token 用户层级附带 + API 回复章节自动检测）。');
}

if (typeof globalThis.jQuery === 'function') {
    globalThis.jQuery(() => initExtension());
} else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => initExtension());
} else {
    initExtension();
}
