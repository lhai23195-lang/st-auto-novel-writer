/**
 * Auto Novel Writer (持续续写小说) - Pure Utility & Prompt Engine
 * Zero DOM / SillyTavern dependencies so it is portable and directly testable.
 */

export const DEFAULT_USER_LAYER_CHAPTER_TEMPLATE = `【当前章节写作指令（发送时自动附带）】
{{outline_section}}
【本章任务】
- 当前进度：第 {{chapter_num}} / {{total_chapters}} 章（{{chapter_title}}）
- 本章大纲要点：
{{current_chapter}}
{{prev_chapter_section}}
{{next_chapter_section}}
{{final_chapter_notice}}
【写作要求】
1. 本次回复**只撰写当前这一章**的完整小说正文，严格贴合大纲情节、人物性格与前后衔接，切勿提前剧透或合并写入后续章节。
2. {{word_count_hint}}
3. 请在正文开头清晰写出本章章节标题（如「{{chapter_title}}」），直接输出小说正文，不要输出多余解释或元评论。`;

export const DEFAULT_USER_LAYER_FREEFORM_TEMPLATE = `【当前章节写作指令（发送时自动附带）】
【小说详细大纲】
{{outline}}

【本章任务】
- 当前正在撰写：第 {{chapter_num}} 章{{total_hint}}
{{final_chapter_notice}}
【写作要求】
1. 紧密承接前文，严格按照大纲脉络推进本阶段剧情，本次回复**只撰写一个完整章节**，不要匆忙压缩跳过大纲细节。
2. {{word_count_hint}}
3. 请在正文开头清晰写出「第{{chapter_num}}章：标题」，直接输出小说正文，不要输出多余解释或元评论。`;

export const DEFAULT_CHAPTER_FIRST_MESSAGE_TEMPLATE = `请严格按照下面的小说详细大纲进行连载创作。

【小说详细大纲】
{{outline}}

【当前写作任务】
- 当前进度：第 {{chapter_num}} / {{total_chapters}} 章（{{chapter_title}}）
- 本章大纲要点：
{{current_chapter}}
{{next_chapter_section}}
{{final_chapter_notice}}
【写作要求】
1. 本次回复**只撰写当前这一章**的完整小说正文，必须严格符合大纲剧情、人物与设定，切勿提前剧透或合并写入后续章节。
2. {{word_count_hint}}
3. 直接输出章节标题与小说正文，不要输出多余的解释或元评论。`;

export const DEFAULT_CHAPTER_NEXT_MESSAGE_TEMPLATE = `请紧接前文剧情，严格按照大纲继续撰写下一章：

【当前写作任务】
- 当前进度：第 {{chapter_num}} / {{total_chapters}} 章（{{chapter_title}}）
- 本章详细大纲要点：
{{current_chapter}}
{{next_chapter_section}}
{{final_chapter_notice}}
【写作要求】
1. 本次回复**只撰写当前这一章**的完整小说正文，严格贴合大纲内容，紧密承接前文人物、时间线与伏笔，切勿提前写入后续章节。
2. {{word_count_hint}}
3. 直接输出章节标题与小说正文，不要输出多余的解释或元评论。`;

export const DEFAULT_FREEFORM_FIRST_MESSAGE_TEMPLATE = `请严格按照下面的小说详细大纲进行逐章连载创作。

【小说详细大纲】
{{outline}}

【当前写作任务】
- 当前正在撰写：第 {{chapter_num}} 章{{total_hint}}
{{final_chapter_notice}}
【写作要求】
1. 严格按照大纲开篇与设定展开，本次回复**只撰写一个完整章节**，保持叙事节奏从容细腻，不要在一章内匆忙压缩写完全部大纲。
2. {{word_count_hint}}
3. 直接输出章节标题与小说正文，不要输出多余的解释或元评论。`;

export const DEFAULT_FREEFORM_NEXT_MESSAGE_TEMPLATE = `请紧接前文已写剧情，严格按照小说详细大纲继续推进下一章：

【当前写作任务】
- 当前正在撰写：第 {{chapter_num}} 章{{total_hint}}
{{final_chapter_notice}}
【写作要求】
1. 紧密承接前文，严格贴合大纲脉络推进下一阶段情节，本次回复**只撰写一个完整章节**，不要匆忙跳过大纲细节（除非剧情确实已到达最终结局）。
2. {{word_count_hint}}
3. 直接输出章节标题与小说正文，不要输出多余的解释或元评论。`;

export const DEFAULT_SETTINGS = Object.freeze({
    outline: '',
    mode: 'auto', // 'auto' | 'chapters' | 'freeform'
    freeformEndMode: 'silent_judge', // 'silent_judge' | 'fixed_count'
    fixedTotalChapters: 10,
    maxChaptersGuard: 50,
    wordCountHint: '每章约 2500~4000 字，细节饱满、场景描写生动，严格符合大纲情节。',
    deliveryMode: 'paper_plane_user_attach', // 'paper_plane_user_attach' | 'paper_plane_frontend' | 'inject'
    outlineAttachScope: 'smart', // 'smart' (token-saving) | 'full'
    autoDetectChapter: true, // auto-detect current written chapter from API replies after reply / delete / swipe / chat switch
    attachOnManualSend: false, // optional: also attach user-layer chapter directive when user manually clicks send outside auto loop
    keepOutlineAnchor: false, // only relevant for legacy frontend/inject mode; disabled by default to save tokens
    autoStartOnPaste: false, // optional: auto-start immediately when outline is imported/pasted
    intervalSeconds: 3,
    maxRetries: 2,
    stopWordEnabled: true,
    stopWords: '',
    stopWordCaseSensitive: false,
    stopWordRealtime: true,
    showFloatingBar: true,
    userLayerChapterTemplate: DEFAULT_USER_LAYER_CHAPTER_TEMPLATE,
    userLayerFreeformTemplate: DEFAULT_USER_LAYER_FREEFORM_TEMPLATE,
    chapterFirstTemplate: DEFAULT_CHAPTER_FIRST_MESSAGE_TEMPLATE,
    chapterNextTemplate: DEFAULT_CHAPTER_NEXT_MESSAGE_TEMPLATE,
    freeformFirstTemplate: DEFAULT_FREEFORM_FIRST_MESSAGE_TEMPLATE,
    freeformNextTemplate: DEFAULT_FREEFORM_NEXT_MESSAGE_TEMPLATE,
    currentChapterIndex: 0,
    freeformChapterNum: 1,
});

// Explicit chapter header regexes (Chinese & English)
const EXPLICIT_CHAPTER_RE = /^\s*(?:#{1,6}\s*)?(?:[*_]{1,2})?(?:[【\[]\s*)?(?:第\s*[0-9一二三四五六七八九十百千万零〇两]+\s*[章节回幕集话]|序章|序幕|楔子|引子|尾声|终章|最终章|大结局|番外\s*[0-9一二三四五六七八九十]*)(?:\s*[】\]])?(?:[*_]{1,2})?(?:\s*[:：、.\-—·|\s].*)?$/;
const ENGLISH_CHAPTER_RE = /^\s*(?:#{1,6}\s*)?(?:[*_]{1,2})?(?:Chapter|Ch\.?|Episode|Ep\.?|Part|Prologue|Epilogue)\s*(?:\d+|[IVXLCDM]+)?(?:[*_]{1,2})?(?:\s*[:：.\-—|\s].*)?$/i;
const MARKDOWN_HEADING_RE = /^\s*#{1,4}\s+\S/;
const NUMBERED_HEADING_RE = /^(?:(\d{1,3})[\.、:：]|[（(](\d{1,3})[）)])\s*\S/;

const CN_DIGITS = {
    '零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4,
    '五': 5, '六': 6, '七': 7, '八': 8, '九': 9,
};
const CN_UNITS = { '十': 10, '百': 100, '千': 1000, '万': 10000 };

/**
 * Parses Arabic numerals, Chinese numerals (e.g. '十二', '一百零五'), or Roman numerals into a positive integer.
 * Returns null if not parseable.
 * @param {string} raw
 * @returns {number|null}
 */
export function parseChineseOrArabicNumber(raw) {
    const str = String(raw || '').trim();
    if (!str) return null;
    if (/^\d+$/.test(str)) {
        const n = Number.parseInt(str, 10);
        return Number.isFinite(n) ? n : null;
    }
    if (/^[IVXLCDM]+$/i.test(str)) {
        const map = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
        const upper = str.toUpperCase();
        let total = 0;
        for (let i = 0; i < upper.length; i++) {
            const cur = map[upper[i]];
            const next = map[upper[i + 1]] || 0;
            total += cur < next ? -cur : cur;
        }
        return total > 0 ? total : null;
    }

    // Chinese numeral parsing
    let hasValid = false;
    let total = 0;
    let section = 0;
    let num = 0;
    for (const ch of str) {
        if (Object.hasOwn(CN_DIGITS, ch)) {
            hasValid = true;
            num = CN_DIGITS[ch];
        } else if (Object.hasOwn(CN_UNITS, ch)) {
            hasValid = true;
            const unit = CN_UNITS[ch];
            if (unit === 10000) {
                section = (section + num) * unit;
                total += section;
                section = 0;
                num = 0;
            } else {
                if (num === 0 && unit === 10 && section === 0 && total === 0) {
                    num = 1;
                }
                section += num * unit;
                num = 0;
            }
        } else {
            return null;
        }
    }
    if (!hasValid) return null;
    const result = total + section + num;
    return Number.isFinite(result) ? result : null;
}

/**
 * Cleans decorative markdown symbols from a heading line for display.
 * @param {string} line
 * @returns {string}
 */
function cleanHeadingTitle(line) {
    return String(line || '')
        .replace(/^\s*>+\s*/, '')
        .replace(/^\s*#{1,6}\s*/, '')
        .replace(/^[*_~`]+|[*_~`]+$/g, '')
        .trim();
}

/**
 * Normalizes text for resilient title matching.
 * @param {string} str
 * @returns {string}
 */
function normalizeForTitleMatch(str) {
    return cleanHeadingTitle(str)
        .replace(/[【】\[\]（）()「」『』《》<>:：、.,，。!?！？\-—·|~`*_\s]/g, '')
        .toLowerCase();
}

/**
 * Extracts chapter metadata (number, subtitle, prologue/finale flag) from a single heading line.
 * @param {string} line
 */
export function extractChapterSignalFromHeading(line) {
    const cleaned = cleanHeadingTitle(line);
    if (!cleaned || cleaned.length > 90) return null;

    const strippedBrackets = cleaned.replace(/^[【\[]\s*|\s*[】\]]$/g, '').trim();

    // Chinese: 第X章 / 第X节 / 第X回 ...
    const cnMatch = strippedBrackets.match(/^(?:[【\[]\s*)?第\s*([0-9一二三四五六七八九十百千万零〇两]+)\s*[章节回幕集话](?:\s*[】\]])?(?:\s*[:：、.\-—·|\s]\s*(.*))?$/);
    if (cnMatch) {
        const num = parseChineseOrArabicNumber(cnMatch[1]);
        if (num !== null && num > 0) {
            const subTitle = cleanHeadingTitle(cnMatch[2] || '');
            return {
                rawTitle: cleaned,
                number: num,
                subTitle,
                isPrologue: false,
                isFinale: /(?:最终章|终章|大结局)/.test(cleaned),
                kind: 'cn_chapter',
            };
        }
    }

    // English: Chapter 1 / Ch. 2 / Episode 3 / Part IV
    const enMatch = strippedBrackets.match(/^(?:Chapter|Ch\.?|Episode|Ep\.?|Part)\s*(\d+|[IVXLCDM]+)(?:\s*[:：.\-—|\s]\s*(.*))?$/i);
    if (enMatch) {
        const num = parseChineseOrArabicNumber(enMatch[1]);
        if (num !== null && num > 0) {
            const subTitle = cleanHeadingTitle(enMatch[2] || '');
            return {
                rawTitle: cleaned,
                number: num,
                subTitle,
                isPrologue: false,
                isFinale: false,
                kind: 'en_chapter',
            };
        }
    }

    // Prologue / Finale
    const prologueMatch = strippedBrackets.match(/^(?:序章|序幕|楔子|引子|Prologue)(?:\s*[:：、.\-—·|\s]\s*(.*))?$/i);
    if (prologueMatch) {
        return {
            rawTitle: cleaned,
            number: 0,
            subTitle: cleanHeadingTitle(prologueMatch[1] || ''),
            isPrologue: true,
            isFinale: false,
            kind: 'prologue',
        };
    }

    const finaleMatch = strippedBrackets.match(/^(?:最终章|终章|大结局|尾声|Epilogue)(?:\s*[:：、.\-—·|\s]\s*(.*))?$/i);
    if (finaleMatch) {
        return {
            rawTitle: cleaned,
            number: null,
            subTitle: cleanHeadingTitle(finaleMatch[1] || ''),
            isPrologue: false,
            isFinale: true,
            kind: 'finale',
        };
    }

    return null;
}

/**
 * Builds a short one-line summary preview for a chapter.
 * @param {string} title
 * @param {string[]} bodyLines
 * @returns {string}
 */
function buildChapterSummary(title, bodyLines) {
    const body = bodyLines
        .map(l => l.trim())
        .filter(Boolean)
        .join(' ');
    const combined = body || title;
    return combined.length > 60 ? `${combined.slice(0, 60)}…` : combined;
}

/**
 * Slices lines into preamble + chapter entries given matched heading indices.
 * @param {string[]} lines
 * @param {number[]} headingIndices
 * @param {string} strategy
 */
function sliceChapters(lines, headingIndices, strategy) {
    const preamble = lines.slice(0, headingIndices[0]).join('\n').trim();
    const chapters = [];

    for (let i = 0; i < headingIndices.length; i++) {
        const start = headingIndices[i];
        const end = i + 1 < headingIndices.length ? headingIndices[i + 1] : lines.length;
        const blockLines = lines.slice(start, end);
        const title = cleanHeadingTitle(blockLines[0]) || `第 ${i + 1} 章`;
        const content = blockLines.join('\n').trim();
        chapters.push({
            index: i,
            number: i + 1,
            title,
            content,
            summary: buildChapterSummary(title, blockLines.slice(1)),
        });
    }

    return { chapters, preamble, strategy };
}

/**
 * Parses a novel outline into structured chapters when chapter headings exist.
 * Falls back cleanly to freeform ({ chapters: [] }) when no chapter markers exist.
 * @param {string} outlineText
 * @returns {{ chapters: Array<{index: number, number: number, title: string, content: string, summary: string}>, preamble: string, strategy: string }}
 */
export function parseOutlineChapters(outlineText) {
    const normalized = String(outlineText || '').replace(/\r\n?/g, '\n').trim();
    if (!normalized) {
        return { chapters: [], preamble: '', strategy: 'empty' };
    }

    const lines = normalized.split('\n');

    // Strategy 1: Explicit Chinese / English chapter headings
    const explicitIndices = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.trim()) continue;
        if (EXPLICIT_CHAPTER_RE.test(line) || ENGLISH_CHAPTER_RE.test(line)) {
            explicitIndices.push(i);
        }
    }
    if (explicitIndices.length >= 2) {
        return sliceChapters(lines, explicitIndices, 'explicit_chapters');
    }

    // Strategy 2: Markdown headings (# / ## / ### / ####)
    const mdIndices = [];
    for (let i = 0; i < lines.length; i++) {
        if (MARKDOWN_HEADING_RE.test(lines[i])) {
            mdIndices.push(i);
        }
    }
    if (mdIndices.length >= 2) {
        return sliceChapters(lines, mdIndices, 'markdown_headings');
    }

    // Strategy 3: Top-level sequential numbered sections (1. / 1、 / (1))
    const numberedHits = [];
    for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(NUMBERED_HEADING_RE);
        if (m) {
            const num = Number(m[1] || m[2]);
            numberedHits.push({ idx: i, num });
        }
    }
    if (numberedHits.length >= 2 && numberedHits[0].num <= 1) {
        const seq = [numberedHits[0]];
        for (let i = 1; i < numberedHits.length; i++) {
            if (numberedHits[i].num === seq[seq.length - 1].num + 1) {
                seq.push(numberedHits[i]);
            }
        }
        if (seq.length >= 2) {
            return sliceChapters(lines, seq.map(x => x.idx), 'numbered_sections');
        }
    }

    // Single explicit chapter heading
    if (explicitIndices.length === 1) {
        return sliceChapters(lines, explicitIndices, 'single_explicit_chapter');
    }

    return { chapters: [], preamble: normalized, strategy: 'freeform' };
}

/**
 * Strips reasoning/thinking tags (e.g. <think>...</think>) from an API reply
 * so internal chain-of-thought mentions of future chapters don't cause false positives.
 * @param {string} replyText
 * @returns {string}
 */
function stripThinkingBlocks(replyText) {
    return String(replyText || '')
        .replace(/<(?:think|thought|thinking|reasoning)>[\s\S]*?<\/(?:think|thought|thinking|reasoning)>/gi, '')
        .trim();
}

/**
 * Extracts candidate heading lines from an API-returned assistant reply.
 * @param {string} replyText
 * @returns {string[]}
 */
function extractCandidateHeadingsFromReply(replyText) {
    const cleanedReply = stripThinkingBlocks(replyText);
    const lines = cleanedReply.replace(/\r\n?/g, '\n').split('\n');
    const candidates = [];
    const seen = new Set();
    let nonEmptySeen = 0;

    for (let i = 0; i < lines.length; i++) {
        const trimmed = lines[i].trim();
        if (!trimmed) continue;
        nonEmptySeen += 1;

        const isEarlyLine = nonEmptySeen <= 12;
        const isMarkdownHeading = MARKDOWN_HEADING_RE.test(trimmed);
        const isShortExplicitHeading = trimmed.length <= 80
            && (EXPLICIT_CHAPTER_RE.test(trimmed) || ENGLISH_CHAPTER_RE.test(trimmed));

        if (isEarlyLine || isMarkdownHeading || isShortExplicitHeading) {
            if (!seen.has(trimmed)) {
                seen.add(trimmed);
                candidates.push(trimmed);
            }
        }
    }
    return candidates;
}

/**
 * Checks whether an assistant reply contains any recognizable explicit chapter heading.
 * @param {string} replyText
 * @returns {boolean}
 */
function hasExplicitChapterHeading(replyText) {
    const candidates = extractCandidateHeadingsFromReply(replyText);
    for (const line of candidates) {
        if (extractChapterSignalFromHeading(line)) return true;
    }
    return false;
}

/**
 * Automatically detects the latest written chapter by inspecting ONLY API-returned assistant replies.
 * Never inspects user messages or system messages.
 * @param {Array<object>} chatMessages - SillyTavern ctx.chat array
 * @param {{ chapters: Array<object>, preamble: string, strategy: string }} parsedOutline
 * @param {{ configuredMode?: string }} [options]
 */
export function detectWrittenProgressFromReplies(chatMessages, parsedOutline, { configuredMode = 'auto' } = {}) {
    const resolvedMode = resolveWritingMode(configuredMode, parsedOutline);
    const rawChat = Array.isArray(chatMessages) ? chatMessages : [];

    // Strictly inspect ONLY API-returned assistant replies (!is_user && !is_system)
    const apiReplies = [];
    for (let i = 0; i < rawChat.length; i++) {
        const m = rawChat[i];
        if (!m || m.is_user || m.is_system) continue;
        const text = typeof m.mes === 'string' ? m.mes.trim() : '';
        if (!text) continue;

        // Skip untouched initial character greeting at chat[0] unless it actually looks like an API reply or chapter
        const looksGeneratedByApi = Boolean(m.gen_started || m.gen_finished || m.extra?.api || m.extra?.model);
        const isLikelyStaticGreeting = i === 0 && !looksGeneratedByApi && !hasExplicitChapterHeading(text);
        if (isLikelyStaticGreeting) continue;

        apiReplies.push({ chatIndex: i, text, looksGeneratedByApi });
    }

    if (resolvedMode === 'chapters' && Array.isArray(parsedOutline?.chapters) && parsedOutline.chapters.length > 0) {
        const chapters = parsedOutline.chapters;
        const chapterMeta = chapters.map((ch, idx) => {
            const sig = extractChapterSignalFromHeading(ch.title);
            return {
                idx,
                chapter: ch,
                signal: sig,
                explicitNumber: sig?.number ?? null,
                isPrologue: Boolean(sig?.isPrologue),
                isFinale: Boolean(sig?.isFinale),
                normFull: normalizeForTitleMatch(ch.title),
                normSub: sig?.subTitle ? normalizeForTitleMatch(sig.subTitle) : '',
            };
        });

        let highestMatchedIdx = -1;
        let lastMatchedReplyPos = -1;
        let lastMatchedHeading = '';

        for (let rIdx = 0; rIdx < apiReplies.length; rIdx++) {
            const candidates = extractCandidateHeadingsFromReply(apiReplies[rIdx].text);
            let replyMatchedIdx = -1;
            let replyMatchedLine = '';

            for (const line of candidates) {
                const sig = extractChapterSignalFromHeading(line);
                const normLine = normalizeForTitleMatch(line);
                const normLineSub = sig?.subTitle ? normalizeForTitleMatch(sig.subTitle) : '';

                let foundIdx = -1;

                // Priority 1: Exact full-title or distinct subtitle match against outline chapters
                for (const meta of chapterMeta) {
                    if (meta.normFull && normLine && normLine === meta.normFull) {
                        foundIdx = meta.idx;
                        break;
                    }
                }
                if (foundIdx === -1 && normLineSub.length >= 2) {
                    const subMatches = chapterMeta.filter(meta => meta.normSub && meta.normSub === normLineSub);
                    if (subMatches.length === 1) {
                        foundIdx = subMatches[0].idx;
                    }
                }

                // Priority 2: Explicit chapter number match (e.g. '第三章' / 'Chapter 3')
                if (foundIdx === -1 && sig && typeof sig.number === 'number' && sig.number > 0) {
                    const explicitHit = chapterMeta.find(meta => meta.explicitNumber === sig.number);
                    if (explicitHit) {
                        foundIdx = explicitHit.idx;
                    } else if (sig.number <= chapters.length) {
                        // Fallback to 1-based outline chapter position if outline used non-numbered headings
                        foundIdx = sig.number - 1;
                    }
                }

                // Priority 3: Prologue / Finale special headings
                if (foundIdx === -1 && sig?.isPrologue) {
                    const proHit = chapterMeta.find(meta => meta.isPrologue);
                    if (proHit) foundIdx = proHit.idx;
                }
                if (foundIdx === -1 && sig?.isFinale) {
                    const finHit = chapterMeta.find(meta => meta.isFinale);
                    foundIdx = finHit ? finHit.idx : chapters.length - 1;
                }

                // Priority 4: Non-explicit Markdown heading matching an outline chapter's full title (e.g. '# 启程')
                if (foundIdx === -1 && !sig && MARKDOWN_HEADING_RE.test(line) && normLine.length >= 2) {
                    const mdMatches = chapterMeta.filter(meta => meta.normFull && meta.normFull === normLine);
                    if (mdMatches.length === 1) {
                        foundIdx = mdMatches[0].idx;
                    }
                }

                if (foundIdx > replyMatchedIdx) {
                    replyMatchedIdx = foundIdx;
                    replyMatchedLine = cleanHeadingTitle(line);
                }
            }

            if (replyMatchedIdx >= 0 && replyMatchedIdx >= highestMatchedIdx) {
                highestMatchedIdx = replyMatchedIdx;
                lastMatchedReplyPos = rIdx;
                lastMatchedHeading = replyMatchedLine;
            }
        }

        if (highestMatchedIdx >= 0) {
            // Count any substantial untitled API replies appearing AFTER the last heading-matched reply
            let trailingUntitled = 0;
            for (let rIdx = lastMatchedReplyPos + 1; rIdx < apiReplies.length; rIdx++) {
                const compactLen = apiReplies[rIdx].text.replace(/\s+/g, '').length;
                if (compactLen >= 150) {
                    trailingUntitled += 1;
                }
            }
            const effectiveLastIdx = Math.min(chapters.length - 1, highestMatchedIdx + trailingUntitled);
            const nextChapterIndex = Math.min(chapters.length, effectiveLastIdx + 1);
            const lastChapter = chapters[effectiveLastIdx];
            const isCompleted = nextChapterIndex >= chapters.length;
            const nextChapter = !isCompleted ? chapters[nextChapterIndex] : null;

            return {
                mode: 'chapters',
                apiReplyCount: apiReplies.length,
                lastWrittenIndex: effectiveLastIdx,
                lastWrittenChapterNum: lastChapter.number,
                lastWrittenTitle: lastChapter.title,
                matchedHeading: lastMatchedHeading,
                nextChapterIndex,
                nextFreeformChapterNum: nextChapterIndex + 1,
                totalChapters: chapters.length,
                isCompleted,
                matchMethod: 'heading',
                summaryText: isCompleted
                    ? `自动检测（仅查API回复）：已写至最终章「${lastChapter.title}」（${chapters.length}/${chapters.length}），全书已完结。`
                    : `自动检测（仅查API回复）：已写至「${lastChapter.title}」（${effectiveLastIdx + 1}/${chapters.length}），下一章将写「${nextChapter.title}」。`,
            };
        }

        // No chapter headings matched in replies -> fallback to counting substantial API replies
        const substantialReplies = apiReplies.filter(r => r.looksGeneratedByApi || r.text.replace(/\s+/g, '').length >= 80);
        if (substantialReplies.length > 0) {
            const completedCount = Math.min(chapters.length, substantialReplies.length);
            const effectiveLastIdx = completedCount - 1;
            const lastChapter = chapters[effectiveLastIdx];
            const isCompleted = completedCount >= chapters.length;
            const nextChapter = !isCompleted ? chapters[completedCount] : null;

            return {
                mode: 'chapters',
                apiReplyCount: substantialReplies.length,
                lastWrittenIndex: effectiveLastIdx,
                lastWrittenChapterNum: lastChapter.number,
                lastWrittenTitle: lastChapter.title,
                matchedHeading: '',
                nextChapterIndex: completedCount,
                nextFreeformChapterNum: completedCount + 1,
                totalChapters: chapters.length,
                isCompleted,
                matchMethod: 'count',
                summaryText: isCompleted
                    ? `自动检测（仅查API回复）：检测到 ${substantialReplies.length} 条回复，已覆盖全部 ${chapters.length} 章。`
                    : `自动检测（仅查API回复）：未见章节标题，按 ${substantialReplies.length} 条回复推算已写至第 ${completedCount} 章，下一章为「${nextChapter.title}」。`,
            };
        }

        return {
            mode: 'chapters',
            apiReplyCount: 0,
            lastWrittenIndex: -1,
            lastWrittenChapterNum: 0,
            lastWrittenTitle: '',
            matchedHeading: '',
            nextChapterIndex: 0,
            nextFreeformChapterNum: 1,
            totalChapters: chapters.length,
            isCompleted: false,
            matchMethod: 'none',
            summaryText: `自动检测（仅查API回复）：当前尚无已写章节，将从「${chapters[0].title}」开始。`,
        };
    }

    // Freeform mode detection (inspect ONLY API-returned assistant replies)
    let highestChapNum = 0;
    let lastMatchedReplyPos = -1;
    let lastMatchedHeading = '';

    for (let rIdx = 0; rIdx < apiReplies.length; rIdx++) {
        const candidates = extractCandidateHeadingsFromReply(apiReplies[rIdx].text);
        for (const line of candidates) {
            const sig = extractChapterSignalFromHeading(line);
            if (sig && typeof sig.number === 'number' && sig.number > 0 && sig.number >= highestChapNum) {
                highestChapNum = sig.number;
                lastMatchedReplyPos = rIdx;
                lastMatchedHeading = cleanHeadingTitle(line);
            }
        }
    }

    if (highestChapNum > 0) {
        let trailingUntitled = 0;
        for (let rIdx = lastMatchedReplyPos + 1; rIdx < apiReplies.length; rIdx++) {
            if (apiReplies[rIdx].text.replace(/\s+/g, '').length >= 150) {
                trailingUntitled += 1;
            }
        }
        const effectiveWritten = highestChapNum + trailingUntitled;
        return {
            mode: 'freeform',
            apiReplyCount: apiReplies.length,
            lastWrittenIndex: effectiveWritten - 1,
            lastWrittenChapterNum: effectiveWritten,
            lastWrittenTitle: lastMatchedHeading || `第 ${effectiveWritten} 章`,
            matchedHeading: lastMatchedHeading,
            nextChapterIndex: 0,
            nextFreeformChapterNum: effectiveWritten + 1,
            totalChapters: null,
            isCompleted: false,
            matchMethod: 'heading',
            summaryText: `自动检测（仅查API回复）：已写至第 ${effectiveWritten} 章，下一章将为第 ${effectiveWritten + 1} 章。`,
        };
    }

    const substantialReplies = apiReplies.filter(r => r.looksGeneratedByApi || r.text.replace(/\s+/g, '').length >= 80);
    const count = substantialReplies.length;
    return {
        mode: 'freeform',
        apiReplyCount: count,
        lastWrittenIndex: count - 1,
        lastWrittenChapterNum: count,
        lastWrittenTitle: count > 0 ? `第 ${count} 章` : '',
        matchedHeading: '',
        nextChapterIndex: 0,
        nextFreeformChapterNum: count + 1,
        totalChapters: null,
        isCompleted: false,
        matchMethod: count > 0 ? 'count' : 'none',
        summaryText: count > 0
            ? `自动检测（仅查API回复）：检测到 ${count} 条正文回复，下一章将为第 ${count + 1} 章。`
            : '自动检测（仅查API回复）：当前尚无已写章节，将从第 1 章开始。',
    };
}

/**
 * Parses user-editable stop words (one per line).
 * @param {string} rawStopWords
 * @returns {string[]}
 */
export function parseStopWords(rawStopWords) {
    if (!rawStopWords) return [];
    const seen = new Set();
    const list = [];
    for (const rawLine of String(rawStopWords).replace(/\r\n?/g, '\n').split('\n')) {
        const word = rawLine.trim();
        if (word && !seen.has(word)) {
            seen.add(word);
            list.push(word);
        }
    }
    return list;
}

/**
 * Checks whether `text` contains any of the user-defined personal stop words.
 * Returns the matched stop word string, or null if none matched.
 * @param {string} text
 * @param {string|string[]} stopWordsInput
 * @param {{ caseSensitive?: boolean }} [options]
 * @returns {string|null}
 */
export function findMatchedStopWord(text, stopWordsInput, { caseSensitive = false } = {}) {
    if (!text) return null;
    const words = Array.isArray(stopWordsInput) ? stopWordsInput : parseStopWords(stopWordsInput);
    if (words.length === 0) return null;

    const haystack = caseSensitive ? String(text) : String(text).toLowerCase();
    for (const word of words) {
        if (!word) continue;
        const needle = caseSensitive ? word : word.toLowerCase();
        if (haystack.includes(needle)) {
            return word;
        }
    }
    return null;
}

/**
 * Determines the effective writing mode ('chapters' or 'freeform').
 * @param {string} configuredMode
 * @param {{ chapters: any[] }} parsedOutline
 * @returns {'chapters'|'freeform'}
 */
export function resolveWritingMode(configuredMode, parsedOutline) {
    const hasChapters = Array.isArray(parsedOutline?.chapters) && parsedOutline.chapters.length > 0;
    if (configuredMode === 'chapters') {
        return hasChapters ? 'chapters' : 'freeform';
    }
    if (configuredMode === 'freeform') {
        return 'freeform';
    }
    return hasChapters ? 'chapters' : 'freeform';
}

/**
 * Builds a focused outline excerpt if the full outline is extraordinarily long (> 12,000 chars),
 * while preserving the complete outline for all typical novels.
 * @param {string} rawOutline
 * @param {{ chapters: any[], preamble: string }} parsedOutline
 * @param {number} chapterIndex
 * @returns {string}
 */
function getOutlineContextText(rawOutline, parsedOutline, chapterIndex) {
    const trimmed = String(rawOutline || '').trim();
    if (trimmed.length <= 12000 || !parsedOutline?.chapters?.length) {
        return trimmed;
    }

    const parts = [];
    if (parsedOutline.preamble) {
        parts.push(parsedOutline.preamble);
    }

    const chapters = parsedOutline.chapters;
    const start = Math.max(0, chapterIndex - 2);
    const end = Math.min(chapters.length - 1, chapterIndex + 3);

    const catalog = chapters
        .map((c, idx) => `${idx === chapterIndex ? '▶ ' : ''}${c.number}. ${c.title}`)
        .join('\n');
    parts.push(`【全书章节目录】\n${catalog}`);

    const windowText = chapters
        .slice(start, end + 1)
        .map(c => c.content)
        .join('\n\n');
    parts.push(`【当前及相邻章节详细大纲】\n${windowText}`);

    return parts.join('\n\n');
}

/**
 * Builds a compact token-saving outline section for ephemeral user-layer attachment:
 * includes the story preamble/settings + compact chapter catalog, WITHOUT dumping every other chapter's full text.
 * @param {string} rawOutline
 * @param {{ chapters: any[], preamble: string }} parsedOutline
 * @param {number} chapterIndex
 * @param {'smart'|'full'} scope
 * @returns {string}
 */
function buildCompactOutlineSection(rawOutline, parsedOutline, chapterIndex, scope = 'smart') {
    if (scope === 'full') {
        const fullCtx = getOutlineContextText(rawOutline, parsedOutline, chapterIndex);
        return fullCtx ? `【小说详细大纲】\n${fullCtx}\n` : '';
    }

    const parts = [];
    const preamble = String(parsedOutline?.preamble || '').trim();
    if (preamble) {
        parts.push(`【故事总览与核心设定】\n${preamble}`);
    }

    const chapters = parsedOutline?.chapters || [];
    if (chapters.length > 1) {
        const catalog = chapters
            .map((c, idx) => `${idx === chapterIndex ? '▶ ' : ''}${c.number}. ${c.title}`)
            .join('\n');
        parts.push(`【全书章节进度（共 ${chapters.length} 章）】\n${catalog}`);
    }

    return parts.length > 0 ? `${parts.join('\n\n')}\n` : '';
}

/**
 * Builds the chapter prompt package:
 * - `userDirective`: Ephemeral user-role instruction attached ONLY to the outgoing API request (NEVER saved in frontend chat -> saves tokens!)
 * - `chatMessage`: Legacy frontend message text (only used if user explicitly selects legacy frontend mode)
 * - `anchorPrompt`: Optional system anchor (only used in legacy frontend/inject mode)
 * IMPORTANT: Strictly NEVER references or injects user personal stop words.
 * @param {object} params
 */
export function buildChapterPrompts({
    settings,
    parsedOutline,
    chapterIndex = 0,
    freeformChapterNum = 1,
    isFirstTurnInRun = true,
}) {
    const resolvedMode = resolveWritingMode(settings.mode, parsedOutline);
    const wordCountHint = String(settings.wordCountHint || '').trim() || '保持章节完整、细节充实，严格符合大纲情节。';
    const attachScope = settings.outlineAttachScope === 'full' ? 'full' : 'smart';

    if (resolvedMode === 'chapters') {
        const chapters = parsedOutline.chapters;
        const safeIndex = Math.max(0, Math.min(chapterIndex, chapters.length - 1));
        const prev = safeIndex > 0 ? chapters[safeIndex - 1] : null;
        const current = chapters[safeIndex];
        const next = safeIndex + 1 < chapters.length ? chapters[safeIndex + 1] : null;
        const isFinalChapter = safeIndex === chapters.length - 1;

        const outlineContext = getOutlineContextText(settings.outline, parsedOutline, safeIndex);
        const compactOutlineSection = buildCompactOutlineSection(settings.outline, parsedOutline, safeIndex, attachScope);
        const prevChapterSection = prev
            ? `- 上一章回顾标题（请紧密承接）：${prev.title}`
            : '';
        const nextChapterSection = next
            ? `- 下一章预告（请勿在本章提前写入）：${next.title}`
            : '';
        const finalChapterNotice = isFinalChapter
            ? '- 【最终章提示】：本章为全书大纲的最后一章，请收束全部主线与伏笔，自然、完整地写完整个故事结局。'
            : '';

        const userLayerTemplate = String(settings.userLayerChapterTemplate || '').trim() || DEFAULT_USER_LAYER_CHAPTER_TEMPLATE;
        const userDirective = userLayerTemplate
            .replaceAll('{{outline_section}}', compactOutlineSection)
            .replaceAll('{{outline}}', outlineContext)
            .replaceAll('{{chapter_num}}', String(current.number))
            .replaceAll('{{total_chapters}}', String(chapters.length))
            .replaceAll('{{chapter_title}}', current.title)
            .replaceAll('{{current_chapter}}', current.content)
            .replaceAll('{{prev_chapter_section}}', prevChapterSection)
            .replaceAll('{{next_chapter_section}}', nextChapterSection)
            .replaceAll('{{final_chapter_notice}}', finalChapterNotice)
            .replaceAll('{{word_count_hint}}', wordCountHint)
            .replace(/\n{3,}/g, '\n\n')
            .trim();

        const template = isFirstTurnInRun
            ? (String(settings.chapterFirstTemplate || '').trim() || DEFAULT_CHAPTER_FIRST_MESSAGE_TEMPLATE)
            : (String(settings.chapterNextTemplate || '').trim() || DEFAULT_CHAPTER_NEXT_MESSAGE_TEMPLATE);

        const chatMessage = template
            .replaceAll('{{outline}}', outlineContext)
            .replaceAll('{{chapter_num}}', String(current.number))
            .replaceAll('{{total_chapters}}', String(chapters.length))
            .replaceAll('{{chapter_title}}', current.title)
            .replaceAll('{{current_chapter}}', current.content)
            .replaceAll('{{next_chapter_section}}', nextChapterSection)
            .replaceAll('{{final_chapter_notice}}', finalChapterNotice)
            .replaceAll('{{word_count_hint}}', wordCountHint)
            .replace(/\n{3,}/g, '\n\n')
            .trim();

        const anchorPrompt = [
            '【小说全书大纲参考（请始终严格遵循，不要偏离设定与剧情）】',
            outlineContext,
            '',
            `当前正在撰写：第 ${current.number} / ${chapters.length} 章（${current.title}）。本次只写这一章的完整正文。`,
        ].join('\n').trim();

        return {
            resolvedMode,
            userDirective,
            chatMessage,
            anchorPrompt,
            chapterLabel: `${current.title}（${current.number}/${chapters.length}）`,
            chapterNumber: current.number,
            isFinalChapter,
        };
    }

    // Freeform outline mode
    const chapNum = Math.max(1, Number(freeformChapterNum) || 1);
    const isFixedCount = settings.freeformEndMode === 'fixed_count';
    const fixedTotal = Math.max(1, Number(settings.fixedTotalChapters) || 10);
    const isFinalChapter = isFixedCount && chapNum >= fixedTotal;

    const totalHint = isFixedCount ? ` / 共 ${fixedTotal} 章` : '';
    const finalChapterNotice = isFinalChapter
        ? '- 【最终章提示】：本章为计划的最终章，请将大纲剩余剧情与结局自然完整地收束。'
        : '';

    const fullOutline = String(settings.outline || '').trim();

    const userLayerTemplate = String(settings.userLayerFreeformTemplate || '').trim() || DEFAULT_USER_LAYER_FREEFORM_TEMPLATE;
    const userDirective = userLayerTemplate
        .replaceAll('{{outline}}', fullOutline)
        .replaceAll('{{chapter_num}}', String(chapNum))
        .replaceAll('{{total_hint}}', totalHint)
        .replaceAll('{{final_chapter_notice}}', finalChapterNotice)
        .replaceAll('{{word_count_hint}}', wordCountHint)
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    const template = isFirstTurnInRun
        ? (String(settings.freeformFirstTemplate || '').trim() || DEFAULT_FREEFORM_FIRST_MESSAGE_TEMPLATE)
        : (String(settings.freeformNextTemplate || '').trim() || DEFAULT_FREEFORM_NEXT_MESSAGE_TEMPLATE);

    const chatMessage = template
        .replaceAll('{{outline}}', fullOutline)
        .replaceAll('{{chapter_num}}', String(chapNum))
        .replaceAll('{{total_hint}}', totalHint)
        .replaceAll('{{final_chapter_notice}}', finalChapterNotice)
        .replaceAll('{{word_count_hint}}', wordCountHint)
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    const anchorPrompt = [
        '【小说完整大纲参考（请始终严格遵循，按章节逐步推进）】',
        fullOutline,
        '',
        `当前正在撰写：第 ${chapNum} 章${totalHint}。每次只写一个完整章节。`,
    ].join('\n').trim();

    return {
        resolvedMode,
        userDirective,
        chatMessage,
        anchorPrompt,
        chapterLabel: isFixedCount ? `第 ${chapNum}/${fixedTotal} 章` : `第 ${chapNum} 章`,
        chapterNumber: chapNum,
        isFinalChapter,
    };
}

/**
 * Attaches the ephemeral chapter writing directive at the `user` role level onto
 * an outgoing Chat Completion message array (mutating ONLY the outgoing API payload,
 * never frontend chat history).
 * - If the latest non-system message is already `role: 'user'`, appends onto its content.
 * - Otherwise inserts a new `{ role: 'user', content }` right after the latest non-system message
 *   (before any trailing system post-history/jailbreak prompts).
 * @param {Array<{ role: string, content: string|Array<any> }>} messages
 * @param {string} directiveText
 * @returns {{ attached: boolean, mode: string, index: number }}
 */
export function attachUserLayerDirectiveToChatMessages(messages, directiveText) {
    const directive = String(directiveText || '').trim();
    if (!Array.isArray(messages) || !directive) {
        return { attached: false, mode: 'noop', index: -1 };
    }

    // Prevent accidental duplicate attachment on the same outgoing payload
    for (const msg of messages) {
        if (!msg) continue;
        if (typeof msg.content === 'string' && msg.content.includes(directive)) {
            return { attached: false, mode: 'already_present', index: -1 };
        }
        if (Array.isArray(msg.content) && msg.content.some(p => p?.type === 'text' && String(p.text || '').includes(directive))) {
            return { attached: false, mode: 'already_present', index: -1 };
        }
    }

    // Locate the latest non-system message (so trailing system post-history/jailbreak stays at the end)
    let lastNonSystemIdx = -1;
    for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i] && messages[i].role !== 'system') {
            lastNonSystemIdx = i;
            break;
        }
    }

    if (lastNonSystemIdx >= 0 && messages[lastNonSystemIdx].role === 'user') {
        const target = messages[lastNonSystemIdx];
        if (typeof target.content === 'string') {
            target.content = target.content.trim()
                ? `${target.content}\n\n${directive}`
                : directive;
        } else if (Array.isArray(target.content)) {
            target.content = [...target.content, { type: 'text', text: `\n\n${directive}` }];
        } else {
            target.content = directive;
        }
        return { attached: true, mode: 'appended_to_user', index: lastNonSystemIdx };
    }

    const insertIdx = lastNonSystemIdx >= 0 ? lastNonSystemIdx + 1 : messages.length;
    messages.splice(insertIdx, 0, { role: 'user', content: directive });
    return { attached: true, mode: 'inserted_user_message', index: insertIdx };
}

/**
 * Attaches the ephemeral chapter writing directive at the user level onto
 * an outgoing Text Completion prompt string (never persisted in frontend chat).
 * If the prompt ends with a trailing character response prefix (e.g. "Assistant:"),
 * inserts the user directive right before that prefix so the model replies in-character.
 * @param {string} promptText
 * @param {string} directiveText
 * @param {{ userName?: string, charName?: string }} [options]
 * @returns {{ attached: boolean, prompt: string }}
 */
export function attachUserLayerDirectiveToTextPrompt(promptText, directiveText, { userName = 'User', charName = '' } = {}) {
    const prompt = String(promptText ?? '');
    const directive = String(directiveText || '').trim();
    if (!directive || prompt.includes(directive)) {
        return { attached: false, prompt };
    }

    const prefixLabel = String(userName || 'User').trim();
    const userBlock = `${prefixLabel}: ${directive}`;

    if (charName) {
        const escapedChar = String(charName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const tailCharRe = new RegExp(`(\\n\\s*${escapedChar}\\s*[:：]\\s*)$`);
        if (tailCharRe.test(prompt)) {
            return {
                attached: true,
                prompt: prompt.replace(tailCharRe, `\n\n${userBlock}$1`),
            };
        }
    }

    const sep = prompt.endsWith('\n') ? '\n' : '\n\n';
    return {
        attached: true,
        prompt: `${prompt}${sep}${userBlock}\n`,
    };
}

/**
 * Builds an off-screen judge prompt for freeform outlines to check whether
 * the outline has been completely written, without adding any tag to story text.
 * @param {{ outline: string, storyProgressSummary: string, writtenChaptersCount: number }} params
 */
export function buildSilentCompletionJudgePrompt({ outline, storyProgressSummary, writtenChaptersCount }) {
    return {
        systemPrompt: '你是一个严格、客观的小说大纲进度核验助手。你只输出合法的 JSON，不要输出任何额外文字。',
        prompt: `请对比下方【小说大纲】和【已写正文摘要与最新章节结尾】，判断大纲规划的所有核心情节和最终结局是否已经全部写完。

【小说大纲】
${String(outline || '').trim()}

【已累计撰写章节数】
${writtenChaptersCount} 章

【已写内容概览与最新章节】
${String(storyProgressSummary || '').trim()}

判定原则：
- 只有当大纲中的主要剧情脉络和最终结局都已经在正文中清晰落地写完时，才返回 "completed": true。
- 如果大纲里仍有未展开的剧情、未到达的高潮或未写完的结局，必须返回 "completed": false。

请仅输出一行 JSON，格式如下：
{"completed": false, "progress_percent": 40, "reason": "大纲中后段剧情尚未展开"}`,
    };
}

/**
 * Robustly parses the JSON output from the silent completion judge.
 * Defaults to completed: false when parsing fails so generation does not stop prematurely.
 * @param {string} rawText
 * @returns {{ completed: boolean, progressPercent: number|null, reason: string, parsed: boolean }}
 */
export function parseJudgeResponse(rawText) {
    const text = String(rawText || '').trim();
    if (!text) {
        return { completed: false, progressPercent: null, reason: '核验响应为空，默认继续续写', parsed: false };
    }

    const candidates = [text];
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced && fenced[1]) {
        candidates.unshift(fenced[1].trim());
    }
    const braceMatch = text.match(/\{[\s\S]*?\}/);
    if (braceMatch) {
        candidates.push(braceMatch[0]);
    }

    for (const candidate of candidates) {
        try {
            const obj = JSON.parse(candidate);
            if (obj && typeof obj === 'object' && typeof obj.completed === 'boolean') {
                const pct = Number.isFinite(Number(obj.progress_percent))
                    ? Math.max(0, Math.min(100, Math.round(Number(obj.progress_percent))))
                    : null;
                return {
                    completed: obj.completed,
                    progressPercent: pct,
                    reason: String(obj.reason || '').trim() || (obj.completed ? '大纲内容已全部写完' : '仍有未写完的大纲内容'),
                    parsed: true,
                };
            }
        } catch {
            // continue to next candidate
        }
    }

    return { completed: false, progressPercent: null, reason: '核验返回非标准 JSON，默认继续续写', parsed: false };
}
