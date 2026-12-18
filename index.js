// 开场白切换 · SillyTavern / TauriTavern 前端扩展
// 列出角色全部开场白（编号 + 自动标题 + 预览），点哪个跳哪个；可给每个开场白改名（按角色保存）。
const MODULE = 'greetswitch';
const VERSION = '1.1.1';
const NAME = '开场白切换';
const CHANGELOG = [
    '1.1.1：点开场白时列表直接出现，不再从底下飞上来',
    '1.1.0：开场白里写的标题和分类会自动认出来，比如 <!-- title:第一次在生日大屏上看见你 --> <!-- category: 爱豆 -->',
    '也认：标题/分类 中文写法、全角冒号、写在同一行（title:xx | category:xx）、{{// title:xx}} 这种不显示的注释',
    '有分类时列表上方出现分类标签：全部 / 各个分类 / 未分类，点一下只看这一类',
    '全新扩展「开场白切换」（从「世界书跟随」里拆出来单独做）',
    '每个开场白都标清楚：「开场白 1（主开场白）」「开场白 2」…，再加一句从正文自动提取的小标题和两行预览',
    '正在用的那个标「当前」',
    '点铅笔可以给开场白改名，按角色分别保存，下次还在',
    '点哪个直接跳过去；顶部「回到主开场白」一键回去',
    '入口：第一条消息下面的「开场白」按钮、魔杖菜单、扩展设置',
];

const ctx = () => SillyTavern.getContext();
function S() {
    const all = ctx().extensionSettings;
    if (!all[MODULE] || typeof all[MODULE] !== 'object') all[MODULE] = {};
    const s = all[MODULE];
    if (s.mesBtn === undefined) s.mesBtn = true;
    if (!s.labels || typeof s.labels !== 'object') s.labels = {};
    return s;
}
const save = () => { try { ctx().saveSettingsDebounced(); } catch (e) { /* ignore */ } };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
function toast(msg, kind = 'info') {
    try { if (window.toastr) { window.toastr[kind](msg, '', { timeOut: 2000, preventDuplicates: true }); return; } } catch (e) { /* ignore */ }
    const t = el(`<div class="gs-root gs-toast">${esc(msg)}</div>`);
    document.body.appendChild(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2000);
}
const ICON = {
    hello: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12z"/><path d="M8.5 11h7M8.5 14h4"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>',
};

/* ---------------- 文本处理 ---------------- */
function clean(t) {
    return String(t ?? '')
        .replace(/<(style|script)[\s\S]*?<\/\1>/gi, '')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/\{\{[\s\S]*?\}\}/g, '')
        .replace(/<[^>]+>/g, '')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/```[\s\S]*?```/g, '')
        .replace(/^\s*(#{1,6}|>+|[-*+]\s|\d+\.\s)\s*/gm, '')
        .replace(/[*_~`|]+/g, '')
        .replace(/&nbsp;/g, ' ');
}
function autoTitle(t) {
    const lines = clean(t).split(/\n+/).map(x => x.replace(/\s+/g, ' ').trim());
    const line = lines.find(x => /[\p{L}\p{N}]/u.test(x) && x.replace(/[\p{P}\p{S}\s]/gu, '').length >= 2) || '';
    const chars = [...line];
    return chars.length > 20 ? chars.slice(0, 20).join('') + '…' : line;
}
const preview = t => clean(t).replace(/\s+/g, ' ').trim().slice(0, 160);

/* ---------------- 开场白里写的标题 / 分类 ----------------
   认这些写法（大小写、全角半角冒号、等号都行）：
   <!-- title:标题 -->            <!-- category: 分类 -->
   <!-- 标题：xx -->               <!-- 分类：xx -->
   <!-- title:xx | category:xx -->（一行里写两个，用 | ; ，或换行隔开）
   {{// title:xx }}               {{// category:xx }}（酒馆注释，聊天里不显示）
   标题的别名：title 标题 名称 name 题目；分类的别名：category cat 分类 类别 分组 group tag 标签 */
const TITLE_KEYS = ['title', '标题', '名称', 'name', '题目'];
const CAT_KEYS = ['category', 'cat', '分类', '类别', '分组', 'group', 'tag', '标签'];
function meta(raw) {
    const out = { title: '', cat: '' };
    const s = String(raw ?? '');
    const blocks = [...s.matchAll(/<!--([\s\S]*?)-->/g), ...s.matchAll(/\{\{\s*\/\/([\s\S]*?)\}\}/g)].map(m => m[1]);
    for (const b of blocks) {
        for (const part of b.split(/[|;；\n]|，(?=\s*[\p{L}]+\s*[:：=])/u)) {
            const m = part.match(/^\s*([\p{L}_]+)\s*[:：=]\s*([\s\S]*?)\s*$/u);
            if (!m) continue;
            const k = m[1].toLowerCase(), v = m[2].trim();
            if (!v) continue;
            if (!out.title && TITLE_KEYS.includes(k)) out.title = v.slice(0, 60);
            else if (!out.cat && CAT_KEYS.includes(k)) out.cat = v.slice(0, 30);
        }
    }
    return out;
}

/* ---------------- 开场白数据 ---------------- */
function curChar() {
    const c = ctx();
    const chars = c.characters || [];
    if (!c.groupId) {
        const id = c.characterId;
        if (id === undefined || id === null || id === '' || Number.isNaN(Number(id))) return null;
        return chars[Number(id)] || null;
    }
    const m0 = c.chat?.[0];
    if (!m0) return null;
    return chars.find(x => m0.original_avatar && x.avatar === m0.original_avatar) || chars.find(x => x.name === m0.name) || null;
}
function greetings() {
    const c = ctx();
    const m0 = c.chat?.[0];
    if (!m0 || m0.is_user) return null;
    if (!document.querySelector('#chat .mes[mesid="0"]') && document.querySelector('#chat .mes')) return null;
    const ch = curChar();
    let list, cur;
    if (Array.isArray(m0.swipes) && m0.swipes.length) { list = m0.swipes.slice(); cur = Number(m0.swipe_id) || 0; }
    else {
        const raw = ch ? [ch.first_mes ?? ch.data?.first_mes, ...((ch.data?.alternate_greetings) || [])].filter(x => x != null && String(x).trim()) : [];
        const sub = t => { try { return c.substituteParams ? c.substituteParams(t) : t; } catch (e) { return t; } };
        list = raw.length ? raw.map(sub) : [m0.mes];
        cur = Math.max(0, list.indexOf(m0.mes));
    }
    // 原文（没替换宏之前）用来认 {{// title:xx}}
    const rawAll = ch ? [ch.first_mes ?? ch.data?.first_mes, ...((ch.data?.alternate_greetings) || [])].filter(x => x != null && String(x).trim()) : [];
    const metas = list.map((t, i) => { const a = meta(t), b = rawAll.length === list.length ? meta(rawAll[i]) : { title: '', cat: '' }; return { title: a.title || b.title, cat: a.cat || b.cat }; });
    return { m0, list, cur, metas, key: ch?.avatar || ('name:' + (m0.name || '')), name: ch?.name || m0.name || '' };
}
const numLabel = i => i === 0 ? '开场白 1（主开场白）' : `开场白 ${i + 1}`;
function customLabel(key, i) { return S().labels[key]?.[i] || ''; }
function setLabel(key, i, v) {
    const s = S();
    v = String(v || '').trim().slice(0, 40);
    if (!s.labels[key]) s.labels[key] = {};
    if (v) s.labels[key][i] = v; else delete s.labels[key][i];
    if (!Object.keys(s.labels[key]).length) delete s.labels[key];
    save();
}
const shortName = (g, i) => customLabel(g.key, i) || g.metas?.[i]?.title || numLabel(i);

async function jumpGreeting(i) {
    const c = ctx();
    const g = greetings();
    if (!g) { toast('请先上滑加载到第一条消息', 'warning'); return false; }
    const { m0, list } = g;
    if (!Array.isArray(m0.swipes) || !m0.swipes.length) { m0.swipes = list.slice(); m0.swipe_info = list.map(() => ({ send_date: m0.send_date, gen_started: null, gen_finished: null, extra: {} })); }
    if (i < 0 || i >= m0.swipes.length) return false;
    m0.swipe_id = i;
    m0.mes = m0.swipes[i];
    const si = m0.swipe_info?.[i];
    if (si) {
        if (si.send_date) m0.send_date = si.send_date;
        if (si.extra) m0.extra = structuredClone(si.extra);
        if ('gen_started' in si) m0.gen_started = si.gen_started;
        if ('gen_finished' in si) m0.gen_finished = si.gen_finished;
    }
    const block = document.querySelector('#chat .mes[mesid="0"]');
    try {
        if (typeof c.updateMessageBlock === 'function') c.updateMessageBlock(0, m0);
        else if (block) {
            const txt = block.querySelector('.mes_text');
            if (txt) txt.innerHTML = typeof c.messageFormatting === 'function' ? c.messageFormatting(m0.mes, m0.name, !!m0.is_system, !!m0.is_user, 0) : esc(m0.mes).replace(/\n/g, '<br>');
        }
    } catch (e) { console.warn('[开场白切换] 刷新消息失败', e); }
    if (block) {
        block.querySelectorAll('.swipes-counter').forEach(n => { n.textContent = `${i + 1}\u200b/\u200b${m0.swipes.length}`; });
        block.setAttribute('swipeid', String(i));
    }
    try { await c.eventSource?.emit?.(c.eventTypes?.MESSAGE_SWIPED || 'message_swiped', 0); } catch (e) { /* ignore */ }
    try { if (typeof c.saveChat === 'function') await c.saveChat(); else await c.saveChatConditional?.(); } catch (e) { console.warn('[开场白切换] 保存聊天失败', e); }
    decorate();
    return true;
}

/* ---------------- 列表弹层 ---------------- */
// 分类标签：全部 / 各分类（按出现顺序）/ 未分类
function catChips(g) {
    const cats = []; let none = 0;
    g.metas.forEach(m => { if (m.cat) { if (!cats.includes(m.cat)) cats.push(m.cat); } else none++; });
    if (!cats.length) return '';
    const n = c => g.metas.filter(m => m.cat === c).length;
    return `<div class="gs-cats"><button type="button" class="gs-ct on" data-cat="*">全部 <i>${g.list.length}</i></button>${cats.map(c => `<button type="button" class="gs-ct" data-cat="${esc(c)}">${esc(c)} <i>${n(c)}</i></button>`).join('')}${none ? `<button type="button" class="gs-ct" data-cat="">未分类 <i>${none}</i></button>` : ''}</div>`;
}
function itemHTML(g, t, i) {
    const lab = customLabel(g.key, i) || g.metas?.[i]?.title || '';
    const title = autoTitle(t) || '（空白开场白）';
    const cat = g.metas?.[i]?.cat || '';
    return `
      <div class="gs-item ${i === g.cur ? 'cur' : ''}" data-i="${i}" data-cat="${esc(cat)}">
        <div class="gs-num">${i + 1}</div>
        <div class="gs-main">
          <div class="gs-top"><span class="gs-tag ${i === 0 ? 'main' : ''}">${numLabel(i)}</span>${cat ? `<span class="gs-cat">${esc(cat)}</span>` : ''}${i === g.cur ? `<em class="gs-cur">${ICON.check}当前</em>` : ''}
            <button class="gs-pen" type="button" data-pen="${i}" aria-label="改名">${ICON.pen}</button></div>
          ${lab ? `<div class="gs-name">${esc(lab)}</div><div class="gs-auto">${esc(title)}</div>` : `<div class="gs-name">${esc(title)}</div>`}
          <p>${esc(preview(t)) || '（空）'}</p>
        </div>
      </div>`;
}
function openSheet() {
    const g = greetings();
    if (!g) { toast(ctx().chat?.length ? '请先上滑加载到第一条消息' : '先打开一个角色聊天', 'warning'); return; }
    closeSheet(true);
    const late = (ctx().chat?.length || 0) > 1;
    const ov = el(`
<div id="gs-overlay" class="gs-root">
  <div class="gs-sheet" role="dialog">
    <div class="gs-grab"></div>
    <div class="gs-head">
      <div class="gs-title"><span class="gs-logo">${ICON.hello}</span><div><b>开场白</b><small>${esc(g.name)} · 共 ${g.list.length} 个 · 当前：${esc(shortName(g, g.cur))}</small></div></div>
      <button class="gs-icon-btn gs-close" type="button" aria-label="关闭">${ICON.x}</button>
    </div>
    <button class="gs-first" type="button" ${g.cur === 0 ? 'disabled' : ''}>${ICON.back}<span>${g.cur === 0 ? '已在主开场白' : '回到主开场白'}</span></button>
    ${late ? '<div class="gs-note">聊天已经往下进行了，切换只会替换第一条消息</div>' : ''}
    ${catChips(g)}
    <div class="gs-list">${g.list.map((t, i) => itemHTML(g, t, i)).join('')}</div>
  </div>
</div>`);
    document.body.appendChild(ov);
    requestAnimationFrame(() => ov.classList.add('open'));
    const rerender = i => { const gg = greetings(); if (!gg) return; const old = ov.querySelector(`.gs-item[data-i="${i}"]`); if (old) { const nw = el(itemHTML(gg, gg.list[i], i)); nw.style.display = old.style.display; old.replaceWith(nw); } };
    ov.addEventListener('click', async e => {
        if (e.target === ov || e.target.closest('.gs-close')) return closeSheet();
        const ct = e.target.closest('.gs-ct');
        if (ct) {
            const c = ct.dataset.cat;
            ov.querySelectorAll('.gs-ct').forEach(x => x.classList.toggle('on', x === ct));
            ov.querySelectorAll('.gs-item').forEach(it => { it.style.display = c === '*' || it.dataset.cat === c ? '' : 'none'; });
            return;
        }
        if (e.target.closest('.gs-edit')) return;
        const pen = e.target.closest('[data-pen]');
        if (pen) {
            e.stopPropagation();
            const i = Number(pen.dataset.pen);
            const item = ov.querySelector(`.gs-item[data-i="${i}"]`);
            const box = el(`<div class="gs-edit"><input type="text" maxlength="40" placeholder="${esc(autoTitle(g.list[i]) || numLabel(i))}" value="${esc(customLabel(g.key, i))}"><button type="button" class="gs-ok">保存</button><button type="button" class="gs-reset">恢复</button></div>`);
            item.querySelector('.gs-main').appendChild(box);
            item.classList.add('editing');
            const inp = box.querySelector('input'); inp.focus();
            const done = v => { setLabel(g.key, i, v); rerender(i); toast(v && v.trim() ? '已改名' : '已恢复默认名称', 'success'); };
            box.querySelector('.gs-ok').onclick = ev => { ev.stopPropagation(); done(inp.value); };
            box.querySelector('.gs-reset').onclick = ev => { ev.stopPropagation(); done(''); };
            inp.onkeydown = ev => { if (ev.key === 'Enter') done(inp.value); if (ev.key === 'Escape') rerender(i); };
            return;
        }
        if (e.target.closest('.gs-first')) { if (await jumpGreeting(0)) { closeSheet(); toast('已回到主开场白', 'success'); } return; }
        const it = e.target.closest('.gs-item');
        if (it && !it.classList.contains('editing')) { const i = Number(it.dataset.i); if (await jumpGreeting(i)) { closeSheet(); toast(`已切换到${shortName(g, i)}`, 'success'); } }
    });
}
function closeSheet(now) {
    const ov = document.getElementById('gs-overlay'); if (!ov) return;
    if (now) return ov.remove();
    ov.classList.remove('open'); setTimeout(() => ov.remove(), 260);
}

/* ---------------- 第一条消息按钮 ---------------- */
function decorate() {
    const on = S().mesBtn;
    document.querySelectorAll('.gs-mes-btn').forEach(b => { if (!b.closest('.mes[mesid="0"]') || !on) b.remove(); });
    if (!on) return;
    const block = document.querySelector('#chat .mes[mesid="0"]');
    if (!block || block.getAttribute('is_user') === 'true') return;
    const g = greetings();
    if (!g || g.list.length < 2) { block.querySelectorAll('.gs-mes-btn').forEach(b => b.remove()); return; }
    let b = block.querySelector('.gs-mes-btn');
    if (!b) {
        b = el(`<button class="gs-root gs-mes-btn" type="button">${ICON.hello}<span></span></button>`);
        b.addEventListener('click', e => { e.stopPropagation(); openSheet(); });
        (block.querySelector('.mes_block') || block).appendChild(b);
    }
    b.querySelector('span').textContent = `${shortName(g, g.cur)} · 共 ${g.list.length} 个`;
}

/* ---------------- 设置 / 魔杖 ---------------- */
function addSettingsPanel() {
    if (document.getElementById('gs-settings')) return;
    const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!host) return;
    const html = el(`
<div id="gs-settings">
  <div class="inline-drawer">
    <div class="inline-drawer-toggle inline-drawer-header"><b>${NAME}</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div>
    <div class="inline-drawer-content"><div class="gs-root gs-panel"></div></div>
  </div>
</div>`);
    host.appendChild(html);
    html.querySelector('.gs-panel').addEventListener('click', e => {
        const t = e.target.closest('[data-act]'); if (!t) return;
        if (t.dataset.act === 'mesBtn') { const s = S(); s.mesBtn = !s.mesBtn; save(); decorate(); renderPanel(); }
        if (t.dataset.act === 'open') openSheet();
    });
    renderPanel();
}
function renderPanel() {
    const p = document.querySelector('#gs-settings .gs-panel'); if (!p) return;
    const s = S();
    p.innerHTML = `
      <button type="button" class="gs-btn dark wide" data-act="open">${ICON.hello}<span>打开开场白列表</span></button>
      <div class="gs-row" data-act="mesBtn"><div><b>第一条消息显示「开场白」按钮</b><small>有多个开场白时显示</small></div><span class="gs-sw ${s.mesBtn ? 'on' : ''}"><i></i></span></div>
      <div class="gs-foot">已改名 ${Object.values(s.labels).reduce((n, o) => n + Object.keys(o).length, 0)} 个开场白 · v${VERSION}</div>`;
}
function addWandItem() {
    if (document.getElementById('gs-wand')) return;
    const menu = document.getElementById('extensionsMenu'); if (!menu) return;
    const it = el(`<div id="gs-wand" class="list-group-item flex-container flexGap5 interactable" tabindex="0" title="开场白"><div class="fa-solid fa-comment-dots extensionsMenuExtensionButton"></div><span>开场白</span></div>`);
    it.addEventListener('click', () => { openSheet(); try { menu.style.display = 'none'; } catch (e) { /* ignore */ } });
    menu.appendChild(it);
}

/* ---------------- 更新弹窗 ---------------- */
function showChangelog() {
    const s = S();
    if (s.lastSeenVersion === VERSION) return;
    if (document.querySelector('.wf-cl-overlay, [class*="cl-overlay"]:not(.gs-cl-overlay)')) return setTimeout(showChangelog, 800); // 别的扩展弹窗先看完
    const b = el(`
<div class="gs-root gs-cl-overlay">
  <div class="gs-cl">
    <div class="gs-cl-top"><span class="gs-logo">${ICON.hello}</span><span class="gs-cl-badge">v${VERSION}</span></div>
    <h3>${NAME} · 更新内容</h3>
    <ul>${CHANGELOG.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
    <button class="gs-btn dark wide" type="button">知道了</button>
  </div>
</div>`);
    const close = () => { b.classList.remove('open'); setTimeout(() => b.remove(), 220); s.lastSeenVersion = VERSION; save(); };
    b.querySelector('button').addEventListener('click', close);
    b.addEventListener('click', e => { if (e.target === b) close(); });
    document.body.appendChild(b);
    requestAnimationFrame(() => b.classList.add('open'));
}

function init() {
    S();
    const ui = () => { addSettingsPanel(); addWandItem(); };
    ui();
    try {
        const { eventSource, eventTypes: E } = ctx();
        const on = (t, f) => { if (eventSource && t) eventSource.on(t, f); };
        on(E?.APP_READY, ui);
        ['CHAT_CHANGED', 'MESSAGE_SWIPED', 'CHARACTER_MESSAGE_RENDERED', 'MORE_MESSAGES_LOADED', 'MESSAGE_DELETED'].forEach(k => on(E?.[k], () => setTimeout(decorate, 80)));
    } catch (e) { /* ignore */ }
    let tries = 0;
    const t = setInterval(() => { ui(); decorate(); if ((document.getElementById('gs-settings') && document.getElementById('gs-wand')) || ++tries > 30) clearInterval(t); }, 1000);
    setTimeout(decorate, 300);
    setTimeout(showChangelog, 1500);
    window.GreetingSwitch = { version: VERSION, open: openSheet, jump: jumpGreeting };
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
