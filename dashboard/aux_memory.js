// aux_memory.js — Editable Memory panel (P1.1). Served at /aux_memory.js,
// loaded after expand.js so it sees every inline helper (esc, HA, animate,
// relTime, revealStagger). Takes over the Mind view "What it remembers" card.
// Zero emoji; line SVG only (stroke 1.5); 12-hour times; Motion One entrances.
(function(){
  "use strict";

  var MEMP = {list:null, trash:null, limits:null, sel:null, file:null,
              etag:null, saving:false, timer:null, pending:null, ask:null,
              retried:false, editing:-1, typed:null, held:{}, clash:null, newName:''};

  function el(id){ return document.getElementById(id); }
  function E(s){ return (typeof esc==='function') ? esc(s) : String(s==null?'':s); }
  // Motion goes through the runtime (docs/plans/motion-system-2026-10.md §6.5):
  // index.html's HA() is window.HermesAnim, or ANIM_NULL without aux_anim.js.
  // A() keeps animate()'s call shape (HA().legacy); the runtime lands the last
  // keyframe at once while EITHER reduce switch is on, the window is hidden or
  // the call is quiet. The load-time REDUCE flag it tested only saw the OS one.
  function ha(){
    try{ if(typeof HA==='function') return HA(); }catch(e){}
    return (typeof window!=='undefined' && window.HermesAnim) || null;
  }
  function A(node, kf, opt){
    var H = ha();
    try{ if(H) return H.legacy(node, kf, opt); if(typeof animate==='function') animate(node, kf, opt); }catch(e){}
  }
  // a background refresh repaints without motion (§6.6): every HermesAnim call
  // made synchronously inside fn, revealStagger's included, is instant
  // (a render that throws still throws: the runtime rethrows out of quiet(),
  // so a broken repaint is not hidden behind a "Hermes just updated this")
  function quietly(fn){
    var H = ha();
    if(H && typeof H.quiet==='function') return H.quiet(fn);
    return fn();
  }

  // ---- line SVG glyphs (stroke 1.5, currentColor) --------------------------
  var GLY = {
    plus:'<path d="M12 5.5v13M5.5 12h13" stroke-linecap="round"/>',
    pencil:'<path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1z" stroke-linejoin="round"/><path d="M14.5 6.5l3 3" stroke-linecap="round"/>',
    x:'<path d="M6.5 6.5l11 11M17.5 6.5l-11 11" stroke-linecap="round"/>',
    trash:'<path d="M5 7h14l-1 12.5a2 2 0 0 1-2 1.9H8a2 2 0 0 1-2-1.9z" stroke-linejoin="round"/><path d="M3.5 7h17M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7M10 11v6M14 11v6" stroke-linecap="round"/>',
    restore:'<path d="M4.2 9.4a8 8 0 1 1-1 5.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M3.6 4.4v5h5" stroke-linecap="round" stroke-linejoin="round"/>',
    lock:'<rect x="5" y="10.5" width="14" height="9.2" rx="2.1"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" stroke-linecap="round"/>',
    check:'<path d="M20 6.5L9.2 17.3 4.5 12.6" stroke-linecap="round" stroke-linejoin="round"/>',
    dot:'<circle cx="12" cy="12" r="5" fill="currentColor"/>',
    file:'<path d="M13 3.5v5h5" stroke-linejoin="round"/><path d="M6.5 3.5h7l5 5v11a1.4 1.4 0 0 1-1.4 1.4H6.5A1.4 1.4 0 0 1 5.1 19.5V4.9A1.4 1.4 0 0 1 6.5 3.5z" stroke-linejoin="round"/>'
  };
  function memIcon(kind, cls){
    return '<svg class="mic '+(cls||'')+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" '+
           'stroke-width="1.5" aria-hidden="true">'+(GLY[kind]||'')+'</svg>';
  }

  function mem12(ts){
    if(!ts) return '';
    try{
      var d = new Date(ts*1000), o = {month:'short',day:'numeric'};
      if(d.getFullYear()!==new Date().getFullYear()) o.year = 'numeric';
      return d.toLocaleDateString('en-US',o)+', '+
        d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true});
    }catch(e){ return ''; }
  }
  function nf(n){ return Number(n||0).toLocaleString('en-US'); }

  // Why something failed, in words the owner can read: never an exception name
  // or an error code. `resp` null = nothing came back.
  var WHY = {locked:'Hermes is writing to this file', missing:'the file is no longer on disk',
             exists:'a file with that name already exists', bad_name:'that name is not allowed',
             too_big:'the text is too long', too_many_files:'there are too many memory files',
             conflict:'Hermes updated the file meanwhile', over_limit:'it is over the character limit'};
  function why(resp){
    if(!resp) return 'the dashboard did not answer';
    var t = String(resp.hint || WHY[resp.error] || '').replace(/\.\s*$/,'');
    if(t) return t;
    t = String(resp.error||'');
    return / /.test(t) && !/\w(?:Error|Exception)\b/.test(t) && !/^internal:/.test(t) ? t : '';
  }
  // the two sentences every failure here is said in (no reason: '' from why())
  function refusal(lead, resp){ return lead+': '+E(why(resp)||'the dashboard hit an error')+'.'; }
  function noLoad(noun, resp){ var w = why(resp); return 'Could not load '+E(noun)+(w ? ': '+E(w) : ''); }
  // the parsed answer; null when nothing came back, {} when it was not JSON
  async function ask(url, opt){
    var r; try{ r = await fetch(url, opt || {cache:'no-store'}); }catch(e){ return null; }
    var d; try{ d = await r.json(); }catch(e){ d = null; }
    if(!d || typeof d!=='object') d = {ok:false};
    d.__status = r.status;
    return d;
  }
  function post(url, body){
    return ask(url, {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body)});
  }

  // ---- focus -------------------------------------------------------------
  // a repaint hands the focus back to the same control, or to the card's
  // heading (aux_watchtower.js's keeper; without it this just draws)
  function keep(draw){
    if(typeof window.hermesKeepFocus==='function') window.hermesKeepFocus('mem-list', draw); else draw();
  }
  function focused(){                    // is the owner in this card at all?
    var ml = el('mem-list'), a = document.activeElement, card = ml && ml.closest && ml.closest('.card');
    return !!(a && (card||ml) && (card||ml).contains(a));
  }
  function focusIn(sel){
    var ml = el('mem-list'), n = ml && ml.querySelector(sel);
    if(!n || n.disabled) return false;
    try{ n.focus({preventScroll:true}); }catch(e){}
    return true;
  }
  function fbytes(n){
    n = n||0;
    if(n<1024) return n+' B';
    if(n<1048576) return (n/1024).toFixed(n<10240?1:0)+' KB';
    return (n/1048576).toFixed(1)+' MB';
  }
  function chipLabel(name){
    if(name==='USER.md') return 'Core facts';
    if(name==='MEMORY.md') return 'Agent notes';
    // labels are sentence case: a shouting file name (INTERESTS.md,
    // LOOKING-FOR.md) reads "Interests", "Looking for". A name the owner typed
    // in mixed case is shown as typed. The stored name never changes: it stays
    // in data-open and the title.
    var base = name.replace(/\.md$/i,'');
    if(/[A-Z]/.test(base) && !/[a-z]/.test(base)){
      base = base.replace(/[-_]+/g,' ').toLowerCase();
      base = base.charAt(0).toUpperCase()+base.slice(1);
    }
    return base;
  }

  // ---- one-time CSS ------------------------------------------------------
  function injectCss(){
    if(el('memcss')) return;
    var s = document.createElement('style');
    s.id = 'memcss';
    s.textContent = [
      '.mem-wrap{display:flex;flex-direction:column;gap:16px}',
      '.mem-banner{border-radius:var(--radius-sm);padding:8px 12px;font-size:13px;line-height:20px;',
      'display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.mem-banner .bx{display:flex;gap:8px;margin-left:auto}',
      '.mem-banner.warn{background:color-mix(in srgb,var(--warn) 13%,transparent);color:var(--ink)}',
      '.mem-banner.bad{background:color-mix(in srgb,var(--bad) 12%,transparent);color:var(--ink)}',
      '.mem-banner.info{background:var(--glass-2);color:var(--muted)}',
      '.mem-rows>.mem-say{margin:8px 0}',
      '.mem-say{scroll-margin:16px}',
      // a read that failed: what could not be read, why, and Retry
      '.mem-banner.fail,.mem-fail{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;padding:0;',
      'font-size:13px;line-height:20px;color:var(--muted)}',
      // the file picker: quiet tabs, the open one a chip fill
      '.mem-strip{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding-bottom:16px;border-bottom:1px solid var(--hairline)}',
      // a segmented row: one quiet track, the open file a chip step with a hairline
      '.mem-seg{display:inline-flex;flex-wrap:wrap;align-items:center;gap:0;padding:2px;border-radius:var(--radius-sm);',
      'background:var(--glass-2);box-shadow:inset 0 0 0 1px var(--hairline)}',
      // X5: the full-size segment — 28px options at 13/500 in a 32px track
      '.mem-chip{position:relative;display:inline-flex;align-items:center;gap:8px;padding:4px 12px;min-height:28px;border-radius:var(--radius-xs);',
      'border:0;background:transparent;color:var(--muted);font-size:13px;line-height:20px;',
      'font-weight:500;cursor:pointer;white-space:nowrap;transition-property:background-color,color;transition-duration:.15s;transition-timing-function:var(--ease-out)}',
      '.mem-chip:hover{color:var(--ink);background:var(--chip)}',
      '.mem-chip.on{background:var(--chip);box-shadow:inset 0 0 0 1px var(--hairline);color:var(--ink)}',
      '.mem-chip.ghost{color:var(--muted)}',
      // Hermes writes these files, so only the exception has a mark: one neutral
      // dot on a file the owner edited last (its detail line says it in words)
      '.mem-chip .cdot,.mem-prov .cdot{width:6px;height:6px;border-radius:50%;flex:0 0 auto;background:var(--muted)}',
      '.mem-chip .mic{width:16px;height:16px}',
      '.mem-detail{display:flex;flex-direction:column;gap:12px}',
      '.mem-metaline{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;line-height:16px;color:var(--muted);font-variant-numeric:tabular-nums}',
      '.mem-prov{display:inline-flex;align-items:center;gap:8px;font-weight:500}',
      '.mem-meter{flex:1 1 120px;min-width:88px;max-width:260px;height:4px;border-radius:2px;',
      'background:var(--hairline);overflow:hidden;position:relative}',
      // the fill scales from the left (compositor only, never a width): the
      // track's radius + overflow:hidden shape both ends, so the fill has none
      '.mem-meter i{position:absolute;inset:0;transform-origin:left center;transform:scaleX(var(--p,0));',
      'background:color-mix(in srgb,var(--ink) 40%,transparent);transition:transform .3s ease}',
      '.mem-meter.warn i{background:var(--warn)}.mem-meter.bad i{background:var(--bad)}',
      '.mem-meter-n{font-size:12px;color:var(--muted);white-space:nowrap;font-variant-numeric:tabular-nums}',
      // facts: one list split by hairlines, not a box per fact
      '.mem-rows{display:flex;flex-direction:column;gap:0}',
      '.mem-row{display:flex;align-items:flex-start;gap:8px;padding:8px 0;',
      'border-bottom:1px solid var(--hairline);transition:opacity .2s}',
      '.mem-row:last-child{border-bottom:none}',
      '.mem-row .t{flex:1;min-width:0;font-size:13px;line-height:20px;padding:6px 0;word-break:break-word;white-space:pre-wrap}',
      '.mem-row.saving{opacity:.5}',
      '.mem-row input,.mem-composer input{flex:1;min-width:0;font:inherit;font-size:13px;',
      'padding:4px 12px;min-height:32px;box-sizing:border-box;border-radius:var(--radius-sm);border:1px solid var(--field-edge);',
      'background:var(--field);color:var(--ink)}',
      '.mem-iconbtn{position:relative;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;',
      'width:32px;height:32px;min-height:32px;padding:0;border-radius:var(--radius-sm);border:0;background:transparent;',
      'color:var(--muted);cursor:pointer;transition-property:background-color,color;transition-duration:.15s;transition-timing-function:var(--ease-out)}',
      '.mem-iconbtn::after{content:"";position:absolute;inset:-4px}',
      '.mem-iconbtn:hover{background:var(--chip);color:var(--ink)}',
      '.mem-iconbtn.del:hover{color:var(--bad-ink)}',
      '.mem-iconbtn .mic{width:16px;height:16px}',
      // per-row actions: quiet until the row is hovered or holds keyboard focus
      // (Edit and Remove only: the Save and Cancel of an open editor stay)
      '.mem-row .mem-iconbtn[data-edit],.mem-row .mem-iconbtn[data-rm]{opacity:0}',
      '.mem-row .mem-iconbtn{transition-property:opacity,background-color,color;transition-duration:.15s}',
      '.mem-row:hover .mem-iconbtn,.mem-row:focus-within .mem-iconbtn{opacity:1}',
      '.mem-composer{display:flex;align-items:center;gap:8px;margin-top:0}',
      '.mem-btn{position:relative;font:inherit;font-size:13px;line-height:20px;font-weight:500;padding:4px 12px;min-height:32px;border-radius:var(--radius-sm);',
      'border:1px solid var(--field-edge);background:var(--field);color:var(--ink);cursor:pointer;',
      'white-space:nowrap;transition:background .15s,border-color .15s}',
      '.mem-btn:hover{background:var(--chip)}',
      // 32px to the eye, 40px to the pointer (measured inside the 1px border)
      '.mem-btn::after{content:"";position:absolute;inset:-5px 0}',
      '.mem-btn.danger{color:var(--bad-ink);border-color:color-mix(in srgb,var(--bad) 35%,transparent)}',
      '.mem-ta{width:100%;box-sizing:border-box;min-height:180px;resize:vertical;font-size:12px;',
      'line-height:20px;font-family:var(--mono);padding:12px;',
      'border-radius:var(--radius-sm);border:1px solid var(--field-edge);background:var(--field);color:var(--ink)}',
      '.mem-danger{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:0;',
      'padding-top:12px;border-top:1px solid var(--hairline);font-size:12px;color:var(--muted)}',
      '.mem-danger .bx{margin-left:auto}',
      '.mem-inlinehint{font-size:12px;color:var(--bad-ink)}',
      '.mem-secret,.mem-danger>span:first-child,.mem-detail .hint{max-width:72ch}',
      '.mem-secret{font-size:12px;color:var(--muted);line-height:16px}',
      '.mem-trash{border-top:1px solid var(--hairline);padding-top:8px}',
      // an empty part draws no line and takes no gap
      '.mem-trash:empty,.mem-strip:empty{display:none}',
      '.mem-trash-h{position:relative;display:inline-flex;align-items:center;gap:8px;font-size:12px;font-weight:500;',
      'color:var(--muted);cursor:pointer;background:none;border:none;padding:4px 0}',
      '.mem-trash-h::after{content:"";position:absolute;inset:-8px 0}',
      '.mem-trash-h:hover{color:var(--ink);background:none}',
      '.mem-trash-h .chev{transition:transform .2s var(--ease-out)}.mem-trash.open .mem-trash-h .chev{transform:rotate(90deg)}',
      '.mem-trash-body{display:none;flex-direction:column;gap:8px;margin-top:8px}',
      '.mem-trash.open .mem-trash-body{display:flex}',
      '.mem-trashrow{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--muted)}',
      '.mem-trashrow .n{color:var(--ink);font-weight:500}',
      '.mem-trashrow .w{color:var(--muted);font-size:12px}.mem-trashrow .bx{margin-left:auto}',
      '@media (prefers-reduced-motion:reduce){.mem-meter i,.mem-chip{transition:none}}'
    ].join('');
    document.head.appendChild(s);
  }

  // ---- banners -----------------------------------------------------------
  // an empty banner is hidden so the column's gap is not counted twice
  function bannerHide(){ var b=el('mem-banner'); if(b) keep(function(){ b.innerHTML=''; b.style.display='none'; }); }
  function bannerClear(){ bannerHide(); sayClear(); }
  function bannerIn(n){
    A(n, {opacity:[0,1], transform:['translateY(-6px)','translateY(0)']}, {duration:0.18, easing:'ease-out'});
    return n;
  }
  function bannerShow(cls, html){
    var b = el('mem-banner'); if(!b) return;
    b.style.display = '';
    keep(function(){
      b.innerHTML = '<div class="mem-banner '+cls+'" role="'+(cls==='bad'||cls==='fail'?'alert':'status')+'">'+html+'</div>';
    });
    return bannerIn(b.firstChild);
  }

  // The answer to a control in the pane stands right after it: the banner is a
  // screen away from the add row of a long list. `at` is a fact's index, -1 the
  // row that adds or saves, or the element that was pressed.
  function sayClear(){ var n = el('mem-say'); if(n) keep(function(){ n.remove(); }); }
  function say(at, cls, html, loud){
    var rows = document.querySelectorAll('#mem-rows .mem-row');
    var n = at && at.nodeType ? at : (at>=0 && rows.length ? rows[Math.min(at, rows.length-1)]
      : document.querySelector('#mem-detail .mem-composer'));
    if(!n) return bannerShow(cls, html);
    keep(function(){
      var o = el('mem-say'); if(o) o.remove();
      n.insertAdjacentHTML('afterend', '<div id="mem-say" class="mem-say mem-banner '+cls+'" role="'+
        (cls==='bad'||loud?'alert':'status')+'">'+html+'</div>');
    });
    return bannerIn(el('mem-say'));
  }
  // What a save waits for (Load theirs or Keep mine, Re-create, its one retry).
  // Nothing else is sent while MEMP.pending is set, so its question must be on
  // screen: every redraw of the facts, and every press it blocks, draws it again.
  function question(draw){ MEMP.ask = draw; draw(); }

  // ---- top-level render --------------------------------------------------
  function renderMemoryPanel(mem){
    var ml = el('mem-list');
    if(!ml) return;
    injectCss();
    var card = ml.closest ? ml.closest('.card') : null;
    if(card) card.classList.add('span2');
    var shell =
      '<div class="mem-wrap">'+
        '<div id="mem-banner" style="display:none"></div>'+
        '<div id="mem-strip" class="mem-strip"></div>'+
        '<div id="mem-detail" class="mem-detail"></div>'+
        '<div id="mem-trash" class="mem-trash"></div>'+
      '</div>';
    keep(function(){ ml.innerHTML = shell; });
    memFetchList(true);
    startPoll();
  }

  // E92 (C88): a hidden window is not polled; a tick skipped while hidden is
  // made up once on visibilitychange.
  var pollMissed = false, pollVisWired = false;
  function startPoll(){
    if(MEMP.timer){ clearInterval(MEMP.timer); MEMP.timer=null; }
    MEMP.timer = setInterval(function(){
      if(document.hidden){ pollMissed = true; return; }
      return pollTick();
    }, 15000);
    if(!pollVisWired){
      pollVisWired = true;
      document.addEventListener('visibilitychange', function(){
        if(document.hidden || !pollMissed || !MEMP.timer) return;
        pollMissed = false; pollTick();
      });
    }
  }

  async function memFetchList(preferCore){
    var d = await ask('/api/memory/list');
    if(!d || !d.ok) return listError(d);
    bannerClear();
    MEMP.list = d.files || [];
    MEMP.trash = d.trash || [];
    MEMP.limits = d.limits || {};
    // choose a selection
    var names = MEMP.list.map(function(f){ return f.name; });
    if(!MEMP.sel || names.indexOf(MEMP.sel)<0){
      MEMP.sel = null;
      if(preferCore && names.indexOf('USER.md')>=0) MEMP.sel='USER.md';
      else if(names.length) MEMP.sel=names[0];
    }
    renderStrip();
    renderTrash();
    if(MEMP.sel) await memOpen(MEMP.sel, true);
    else renderDetailHint();
  }

  function listError(resp){
    var d = el('mem-detail');
    bannerShow('fail','<span>'+noLoad('your memory files', resp)+'</span>'+
      '<button class="ghost" id="mem-retry">Retry</button>');
    var rb = el('mem-retry'); if(rb) rb.addEventListener('click', function(){ focusIn('#mem-retry'); memFetchList(true); });
    if(d && !d.innerHTML) d.innerHTML='';
  }

  function renderDetailHint(){
    var d = el('mem-detail'); if(!d) return;
    if(!MEMP.saving) letGo();
    MEMP.file = MEMP.pending = null;
    keep(function(){
      d.innerHTML = '<div class="hint">Nothing stored yet. As you chat, Hermes writes durable '+
        'facts about you here (its built-in USER.md memory) and recalls them in future '+
        'conversations — on every platform. Add one now, or create a topic file.</div>'+ADD_ROW;
      el('mem-add').value = held('USER.md').add;
    });
    wireAdd('USER.md', firstFact);
  }

  // ---- file strip --------------------------------------------------------
  function renderStrip(){
    var strip = el('mem-strip'); if(!strip) return;
    var names = MEMP.list.map(function(f){ return f.name; });
    // the files are one quiet segmented row; "New file" sits after it
    var h = '<span class="mem-seg">';
    MEMP.list.forEach(function(f){
      var you = f.last_writer==='user';
      h += '<button class="mem-chip'+(f.name===MEMP.sel?' on':'')+'" data-open="'+E(f.name)+'" title="'+E(f.name)+
             (you?' (you edited it last)':'')+'">'+(you?'<span class="cdot"></span>':'')+E(chipLabel(f.name))+'</button>';
    });
    if(names.indexOf('MEMORY.md')<0){
      h += '<button class="mem-chip ghost" data-create="MEMORY.md" title="MEMORY.md does not exist yet">Create agent notes</button>';
    }
    h += '</span>';
    h += '<button class="mem-chip ghost" id="mem-new">'+memIcon('plus')+'New file</button>';
    keep(function(){ strip.innerHTML = h; });
    [].forEach.call(strip.querySelectorAll('[data-open]'), function(b){
      b.addEventListener('click', function(){ memOpen(b.getAttribute('data-open')); });
    });
    [].forEach.call(strip.querySelectorAll('[data-create]'), function(b){
      b.addEventListener('click', function(e){ if(!again(e)) inTurn(memCreate, b.getAttribute('data-create')); });
    });
    var nb = el('mem-new');
    if(nb) nb.addEventListener('click', function(e){ if(!again(e)) newFilePrompt(); });
  }

  function newFilePrompt(){
    var raw = window.prompt('Name the new memory file (letters, numbers, dashes):', MEMP.newName);
    if(raw==null) return;
    var name = MEMP.newName = raw.trim();        // a refused name is there to correct
    if(!name) return;
    if(!/\.md$/i.test(name)) name += '.md';
    if(!/^[A-Za-z0-9][A-Za-z0-9._ -]{0,62}\.md$/.test(name)){
      bannerShow('bad','That name isn’t allowed — use letters, numbers, dots, spaces or dashes, ending in .md.');
      return;
    }
    inTurn(memCreate, name);
  }

  // ---- open a file -------------------------------------------------------
  // a file that could not be read: what, why, and Retry in its own pane
  function openFailed(d, name, resp){
    keep(function(){
      d.innerHTML = '<div class="mem-fail" role="alert"><span>'+noLoad(name, resp)+'</span>'+
        '<button class="ghost" id="mem-retry-file">Retry</button></div>';
    });
    el('mem-retry-file').addEventListener('click', function(){ focusIn('#mem-retry-file'); memOpen(name, true); });
  }

  // `refused`: the read that follows a refused save, with what was typed for it.
  // If it fails too, the pane keeps the facts as they were before the save
  // instead of an error in their place. True: the change is on disk after all
  // (only its answer was lost), so nothing was refused.
  async function memOpen(name, silent, refused){
    if(!MEMP.saving) letGo();
    MEMP.sel = name; MEMP.editing=-1; MEMP.pending=null; MEMP.retried=false;
    if(!silent) bannerClear();
    renderStrip();
    var d = el('mem-detail'); if(!d) return;
    var f0 = MEMP.file, body = await ask('/api/memory/file?name='+encodeURIComponent(name));
    var landed = !!(refused && body && body.ok && f0 && f0.stored &&
                    same(body.entries, f0.entries) && !same(body.entries, f0.stored));
    if(refused && !landed) giveTo(refused);
    if(MEMP.sel!==name) return landed;   // another tab was opened meanwhile
    if(!body || !body.ok){
      if(refused && f0 && f0.name===name && f0.stored &&
         ['too_big_to_edit','not_utf8','missing'].indexOf(body && body.error)<0){
        f0.entries = f0.stored; f0.stored = null;
        memRenderEntries(f0);
        return;
      }
      if(!body) openFailed(d, name, null);
      else if(body.error==='too_big_to_edit')
        d.innerHTML='<div class="hint">'+E(body.hint||'This file is too large to edit here.')+'</div>';
      else if(body.error==='not_utf8')
        d.innerHTML='<div class="hint">'+E(body.hint||'This file isn’t valid UTF-8 and can’t be edited here.')+'</div>';
      else if(body.error==='missing')
        d.innerHTML='<div class="hint">'+E(name)+' is no longer on disk.</div>';
      else openFailed(d, name, body);
      return;
    }
    MEMP.file = body; MEMP.etag = body.etag;
    if(body.kind==='entries') memRenderEntries(body);
    else memRenderFreeform(body);
    A(d,{opacity:[0,1],transform:['translateY(6px)','translateY(0)']},{duration:0.22,easing:'ease-out'});
    return landed;
  }
  function same(a, b){ return JSON.stringify(a||[])===JSON.stringify(b||[]); }

  function provChip(f){
    var you = f.last_writer==='user';
    return '<span class="mem-prov">'+(you?'<span class="cdot"></span>':'')+
           (you?'You edited':'Hermes wrote this')+
           (f.last_writer_at?(' · '+E(mem12(f.last_writer_at))):'')+'</span>';
  }

  function memMeter(used, limit){
    var pct = limit>0 ? Math.min(100, Math.round(used/limit*100)) : 0;
    var cls = used>=limit ? 'bad' : (pct>85 ? 'warn' : '');
    return '<span class="mem-meter '+cls+'"><i style="--p:'+(pct/100)+'"></i></span>'+
           '<span class="mem-meter-n">'+nf(used)+' / '+nf(limit)+'</span>';
  }

  // ---- entries editor (core files) ---------------------------------------
  function memRenderEntries(f){
    var d = el('mem-detail'); if(!d) return;
    var ents = f.entries || [];
    var full = ents.length >= 1 && f.char_used >= (f.char_limit||1);
    var h = '<div class="mem-metaline">'+provChip(f)+
            '<span>· '+fbytes(f.size)+'</span>'+
            memMeter(f.char_used||0, f.char_limit||0)+'</div>';
    h += '<div class="mem-rows" id="mem-rows">';
    if(!ents.length) h += '<div class="hint">No facts yet — add the first one below</div>';
    var wait = !!MEMP.pending;           // not stored yet: dimmed, and what it waits for beside it
    ents.forEach(function(t,i){
      h += '<div class="mem-row'+(wait?' saving':'')+'" data-i="'+i+'"><span class="t">'+E(t)+'</span>'+
           '<button class="mem-iconbtn" data-edit="'+i+'" title="Edit">'+memIcon('pencil')+'</button>'+
           '<button class="mem-iconbtn del" data-rm="'+i+'" title="Remove">'+memIcon('x')+'</button></div>';
    });
    h += '</div>';
    h += ADD_ROW;
    h += '<div class="mem-inlinehint" id="mem-limithint"'+(full?'':' style="display:none"')+'>'+
         'Core memory is full ('+nf(f.char_limit)+' chars). Remove or shorten a fact to add more.</div>';
    h += '<div class="mem-danger"><span>Core memory can be emptied, never deleted.</span></div>';
    h += '<div class="mem-secret">Memory is injected into the model’s context — don’t store passwords or keys here.</div>';
    keep(function(){ d.innerHTML = h; el('mem-addb').disabled = full; el('mem-add').value = held(f.name).add; });

    var rows = d.querySelectorAll('.mem-row');
    if(!wait && typeof revealStagger==='function') revealStagger(rows, 45);
    [].forEach.call(d.querySelectorAll('[data-edit]'), function(b){
      b.addEventListener('click', function(e){ if(!again(e) && !asked()) startEditFact(parseInt(b.getAttribute('data-edit'),10)); });
    });
    [].forEach.call(d.querySelectorAll('[data-rm]'), function(b){
      b.addEventListener('click', function(e){ if(!again(e) && !waiting()) memDeleteFact(parseInt(b.getAttribute('data-rm'),10)); });
    });
    wireAdd(f.name, memAddFact);
    giveBack(f);
    if(wait && !MEMP.saving && MEMP.ask) MEMP.ask();
  }

  // A double-click acts once: a redraw between its clicks puts another row's
  // button (or Remove where Cancel was) under the second. Keyboard clicks have
  // detail 0.
  function again(e){ return !!(e && e.detail>1); }

  // Creates, deletes and restores run one after another, in the order they were
  // asked for; one that is already on its way is not sent twice.
  var line = [];
  function onItsWay(fn, arg){ return line.some(function(x){ return x.fn===fn && x.arg===arg; }); }
  function inTurn(fn, arg){
    if(onItsWay(fn, arg)) return;
    var me = {fn:fn, arg:arg}, last = line[line.length-1];
    line.push(me);
    me.done = (async function(){
      if(last) try{ await last.done; }catch(e){}
      try{ await fn(arg); } finally { line.splice(line.indexOf(me), 1); }
    })();
  }

  // a save's question is not answered yet: it goes first, so it is brought up
  function asked(){
    if(!MEMP.pending || MEMP.saving) return false;
    if(MEMP.ask) MEMP.ask();
    focusIn('#mem-say button');
    var q = el('mem-say'); if(q && q.scrollIntoView) q.scrollIntoView({block:'nearest'});
    return true;
  }
  function waiting(){ return MEMP.saving || asked(); }

  // the add row: the entries view and the empty state
  var ADD_ROW = '<div class="mem-composer"><input id="mem-add" type="text" placeholder="Add a fact" '+
    'maxlength="1000" autocomplete="off"><button class="mem-btn pri" id="mem-addb">Add</button></div>';
  function wireAdd(name, act){
    var add = el('mem-add'), h = held(name);
    function doAdd(){
      var v = (add.value||'').trim();
      if(!v || waiting()) return;
      add.value = h.add = '';            // it comes back if it is refused
      act(v);
    }
    el('mem-addb').addEventListener('click', doAdd);
    add.addEventListener('keydown', function(e){ if(e.key==='Enter'){ e.preventDefault(); if(!e.repeat) doAdd(); } });
    add.addEventListener('input', function(){ h.add = add.value; });
  }

  // Text the owner typed that is stored nowhere, one draft per file, in memory
  // only: `add` the add field, `eds` the open editors {i, was, text}, `ta` the
  // free-form text {text, etag}, `late` what waits for a free add field. The
  // fields write to it on every keystroke, because another tab, the Hub and back
  // or a refused save takes the field away; the next draw of that file gives it back.
  function held(name){ return MEMP.held[name] || (MEMP.held[name] = {add:'', eds:[], ta:null, late:[]}); }
  function openEditor(i){
    return i>=0 ? document.querySelector('#mem-rows .mem-row[data-i="'+i+'"] input') : null;
  }
  function giveTo(t){                   // a refused add or edit
    var h = held(t.name);
    if(!t.text) return;
    if(t.i>=0) h.eds.push({i:t.i, was:t.was, text:t.text});
    else if(!h.add) h.add = t.text;
    else h.late.push(t.text);
  }
  function letGo(){                     // a change that waits for an answer, given up
    var t = MEMP.typed; MEMP.typed = null;
    if(t) giveTo(t);
  }
  function giveBack(f){
    var h = held(f.name), eds = h.eds, ents = f.entries||[];
    h.eds = [];
    eds.forEach(function(t){
      var i = ents[t.i]===t.was ? t.i : ents.indexOf(t.was);
      if(i>=0 && !openEditor(i)) startEditFact(i, t.text);
      else if(t.text.trim() && t.text!==t.was) h.late.push(t.text);   // its fact is gone: a new one
    });
    if(!h.add && h.late.length) h.add = h.late.shift();   // a newer draft goes first
    if(h.add) el('mem-add').value = h.add;
  }
  function toText(i){                   // the focus goes to what was typed
    var r = openEditor(i), n = r || el('mem-add') || el('mem-ta');
    if(n) try{ n.focus({preventScroll:true}); if(r) r.select(); }catch(e){}
  }

  function startEditFact(i, text){      // text: an editor given back, focus untouched
    var d = el('mem-detail'); if(!d) return;
    var row = d.querySelector('.mem-row[data-i="'+i+'"]'); if(!row) return;
    var name = MEMP.file.name, cur = (MEMP.file.entries||[])[i] || '';
    var t = {i:i, was:cur, text:text==null ? cur : text};
    held(name).eds.push(t);
    MEMP.editing = i;
    row.innerHTML = '<input type="text" value="'+E(t.text)+'" maxlength="1000">'+
      '<button class="mem-iconbtn ok" data-save="1" title="Save">'+memIcon('check')+'</button>'+
      '<button class="mem-iconbtn" data-cancel="1" title="Cancel">'+memIcon('x')+'</button>';
    var inp = row.querySelector('input');
    if(text==null) try{ inp.focus({preventScroll:true}); inp.select(); }catch(e){}
    function drop(){ var h = held(name); h.eds = h.eds.filter(function(x){ return x!==t; }); }
    function stop(){
      drop();
      MEMP.editing=-1; memRenderEntries(MEMP.file);
      focusIn('[data-edit="'+i+'"]');
    }
    function save(){
      var v = (inp.value||'').trim();
      if(waiting()) return;
      drop();                            // it comes back if it is refused
      if(!v){ memDeleteFact(i); return; }
      memEditFact(i, v);
    }
    inp.addEventListener('input', function(){ t.text = inp.value; });
    inp.addEventListener('keydown', function(e){
      if(e.key==='Enter'){ e.preventDefault(); if(!e.repeat) save(); }   // a held Enter saves once
      if(e.key==='Escape'){ e.preventDefault(); stop(); }
    });
    row.querySelector('[data-save]').addEventListener('click', function(e){ if(!again(e)) save(); });
    row.querySelector('[data-cancel]').addEventListener('click', stop);
  }

  function curEntries(){ return (MEMP.file.entries||[]).slice(); }

  function memAddFact(text){
    var next = curEntries(); next.push(text);
    memSave(MEMP.file.name, function(body){ body.entries = next; }, next, {i:-1, text:text});
  }
  function memEditFact(i, text){
    var next = curEntries(), was = next[i]; next[i] = text;
    memSave(MEMP.file.name, function(body){ body.entries = next; }, next, {i:i, text:text, was:was});
  }
  function memDeleteFact(i){
    var next = curEntries(); next.splice(i,1);
    // the focus goes to the row that took its place: Edit, never its Remove
    memSave(MEMP.file.name, function(body){ body.entries = next; }, next, {i:Math.min(i, next.length-1), row:i});
  }
  // nothing is stored yet: the first fact makes USER.md
  async function firstFact(text){
    MEMP.saving = true;
    sayClear();
    var resp = await post('/api/memory/create', {name:'USER.md', entries:[text]});
    MEMP.saving = false;
    if(resp && (resp.ok || resp.error==='exists')){
      await memFetchList(true);
      if(resp.ok) return;
      // Hermes made the file meanwhile: the fact goes into its list
      if(MEMP.file && MEMP.file.kind==='entries' && MEMP.file.name==='USER.md') return memAddFact(text);
    }
    giveTo({name:'USER.md', i:-1, text:text});
    if(!MEMP.sel && el('mem-add')) el('mem-add').value = held('USER.md').add;
    say(-1, 'bad', refusal('Not saved', resp));
  }

  // ---- freeform editor ---------------------------------------------------
  function memRenderFreeform(f){
    var d = el('mem-detail'); if(!d) return;
    var max = (MEMP.limits && MEMP.limits.max_file_bytes) || 131072;
    var h = '<div class="mem-metaline">'+provChip(f)+'<span>· '+fbytes(f.size)+'</span>'+
            '<span class="mem-meter-n" id="mem-cc" style="margin-left:auto"></span></div>';
    h += '<textarea class="mem-ta" id="mem-ta" spellcheck="false"></textarea>';
    h += '<div class="mem-inlinehint" id="mem-limithint" style="display:none">'+
         'This file is over the '+Math.round(max/1024)+' KB limit — trim it before saving.</div>';
    h += '<div class="mem-composer" id="mem-ff-actions" style="display:none">'+
         '<button class="mem-btn pri" id="mem-save">Save</button>'+
         '<button class="mem-btn" id="mem-revert">Revert</button></div>';
    h += '<div class="mem-danger"><span>Deleting moves this file to the dashboard trash — you can restore it.</span>'+
         '<span class="bx"><button class="mem-btn danger" id="mem-del">Delete file</button></span></div>';
    h += '<div class="mem-secret">Memory is injected into the model’s context — don’t store passwords or keys here.</div>';
    var orig = f.content || '', hd = held(f.name), t = hd.ta;
    keep(function(){ d.innerHTML = h; el('mem-ta').value = t ? t.text : orig; });
    if(t) MEMP.etag = t.etag;            // over a newer file it must be a conflict, not a save
    var ta = el('mem-ta');
    autogrow(ta);
    function cc(){
      var by = (new TextEncoder().encode(ta.value)).length;
      el('mem-cc').textContent = nf(by)+' / '+nf(max)+' bytes';
      var over = by>max, dirty = ta.value!==orig;
      hd.ta = dirty ? {text:ta.value, etag:MEMP.etag} : null;
      if(!dirty){ MEMP.etag = f.etag; MEMP.pending = null; }   // nothing is left to save
      el('mem-ff-actions').style.display = dirty ? 'flex' : 'none';
      el('mem-limithint').style.display = over ? 'block' : 'none';
      var sb = el('mem-save'); if(sb) sb.disabled = over;
    }
    cc();
    ta.addEventListener('input', function(){ autogrow(ta); cc(); });
    el('mem-save').addEventListener('click', function(){
      memSave(f.name, function(body){ body.content = ta.value; }, null);
    });
    el('mem-revert').addEventListener('click', function(){ ta.value=orig; autogrow(ta); cc(); sayClear(); });
    el('mem-del').addEventListener('click', function(e){
      if(again(e) || onItsWay(memDelete, f.name)) return;
      if(window.confirm('Move '+f.name+' to the dashboard trash? You can restore it.')) inTurn(memDelete, f.name);
    });
    A(ta,{opacity:[0,1]},{duration:0.2});
    if(hd.ta && hd.ta.etag!==f.etag) sayConflict(f.etag);
  }
  function autogrow(ta){ ta.style.height='auto'; ta.style.height=Math.max(180, ta.scrollHeight+2)+'px'; }

  // ---- save pipeline (shared) --------------------------------------------
  // `typed` says what the owner did, so the focus lands where they go on, a
  // refused save gives the typed text back and its reason stands beside that row:
  // {i:-1, text} an added fact, {i, text, was} an edited one, {i, row} a removed one.
  function spot(t){ return !t ? -1 : t.row!=null ? t.row : t.i; }
  async function memSave(name, patchFn, optimisticEntries, typed){
    if(MEMP.saving) return;
    MEMP.saving = true;
    MEMP.ask = null;
    sayClear();
    if(typed){ typed.name = name; MEMP.typed = typed; }
    typed = MEMP.typed;
    var h = held(name), at = spot(typed);
    if(h.ta) h.ta.etag = MEMP.etag;
    var body = {name:name, base_etag: MEMP.etag};
    patchFn(body);
    var sent = MEMP.pending = {name:name, body:body};
    // optimistic UI for entries
    if(optimisticEntries){
      MEMP.file.stored = MEMP.file.stored || MEMP.file.entries || [];
      MEMP.file.entries = optimisticEntries;
      MEMP.editing = -1;
      var here = focused();
      memRenderEntries(MEMP.file);
      if(here && typed) (typed.i>=0 && focusIn('[data-edit="'+typed.i+'"]')) || focusIn('#mem-add');
    }
    var resp = await post('/api/memory/save', body);
    MEMP.saving = false;
    var ok = !!(resp && resp.ok);
    if(ok && h.ta){                      // typed on during the save: still a draft
      if(h.ta.text===body.content) h.ta = null; else h.ta.etag = resp.etag;
    }
    if(MEMP.sel!==name || !MEMP.file || MEMP.file.name!==name){   // another tab is open by now
      MEMP.pending = null;
      if(ok){ MEMP.typed = null; quietRelist(); }
      else { letGo(); bannerShow('bad', refusal(E(chipLabel(name))+' was not saved', resp)); }
      return;
    }
    if(ok){
      MEMP.pending = MEMP.typed = MEMP.file.stored = null; MEMP.retried=false;
      MEMP.etag = resp.etag;
      MEMP.file.etag = resp.etag; MEMP.file.mtime = resp.mtime; MEMP.file.size = resp.size;
      MEMP.file.last_writer='user'; MEMP.file.last_writer_at = Math.floor(Date.now()/1000);
      if(resp.char_used!=null) MEMP.file.char_used = resp.char_used;
      bannerClear();
      if(MEMP.file.kind==='entries'){ MEMP.file.entries = body.entries; memRenderEntries(MEMP.file); }
      else { if(body.content!=null) MEMP.file.content=body.content;
        var inCard = focused();
        memRenderFreeform(MEMP.file);
        if(inCard) focusIn('#mem-ta');       // Save hides itself once nothing is unsaved
      }
      // refresh the strip chip provenance dot + trash counts in the background
      quietRelist();
      return;
    }
    // error paths
    MEMP.pending = sent;                 // a read meanwhile lets go of it
    if(resp && (resp.__status===423 || resp.error==='locked')){
      if(!MEMP.retried){
        question(function(){ say(at, 'warn', 'Hermes is writing to this file — retrying in a moment…'); });
        MEMP.retried = true;
        setTimeout(function(){ retryPending(); }, 1500);
      } else {
        // the reload clears what is waiting; Retry still needs it. Drawn after
        // the reload, so Retry never adds to a list that already shows the fact.
        undo(function(){
          say(at, 'warn', 'Not saved: Hermes is still writing — try again shortly.'+
            '<span class="bx"><button class="mem-btn" id="mem-retry2">Retry</button></span>', true);
          el('mem-retry2').addEventListener('click', function(){
            if(typed && typed.text) return retryTyped(typed);
            MEMP.pending = sent; MEMP.typed = typed; retryPending();
          });
        });
      }
      return;
    }
    if(resp && (resp.__status===409 || resp.error==='conflict')) return sayConflict((resp.current||{}).etag, at, true);
    if(resp && resp.error==='missing') return sayGone(at, E(name)+' is gone on disk.');
    undo(function(){
      say(at, 'bad', resp && resp.error==='over_limit'
        ? 'Not saved: '+nf(resp.char_used)+' characters, over the '+nf(resp.char_limit)+' limit. Remove or shorten a fact.'
        : refusal('Not saved', resp));
    });
  }

  // After a refused save: the facts list goes back to what is stored and the
  // text that was typed goes back into its field. The free-form editor is left
  // alone, it still holds everything the owner wrote. `then` says why, after the
  // reload, which would wipe it; nothing is said when the change is on disk.
  async function undo(then){
    var name = MEMP.file.name, t = MEMP.typed, here = focused();
    MEMP.typed = MEMP.pending = null;
    if(MEMP.file.kind==='entries'){
      if(await memOpen(name, true, t || {name:name})) return quietRelist();
      if(here && t && t.text) toText(t.i);
    }
    if(MEMP.sel===name) then();
  }

  // Retry beside "still writing": the same change again. Its text leaves the
  // field it was given back to, so the next Enter does not store it twice.
  function retryTyped(t){
    var h = held(t.name), r = openEditor(t.i);
    if(r){                               // as it reads now
      h.eds = h.eds.filter(function(x){ return x.i!==t.i; });
      return memEditFact(t.i, r.value.trim() || t.text);
    }
    if(h.add.trim()===t.text) h.add = el('mem-add').value = '';
    else h.late = h.late.filter(function(x){ return x!==t.text; });
    if(t.i>=0 && curEntries()[t.i]===t.was) return memEditFact(t.i, t.text);
    memAddFact(t.text);
  }

  function retryPending(){
    if(!MEMP.pending) return;
    var p = MEMP.pending;
    memSave(p.name, function(b){ for(var k in p.body) b[k]=p.body[k]; },
      p.body.entries || null);
  }

  // the two core files are created from a list of facts, any other from text
  function newBody(name, b){
    return name==='USER.md' || name==='MEMORY.md' ? {name:name, entries:(b||{}).entries||[]}
                                                  : {name:name, content:(b||{}).content||''};
  }
  function sayGone(at, words){
    question(function(){
      say(at, 'bad', words+
        '<span class="bx"><button class="mem-btn pri" id="mem-recreate">Re-create with your content</button></span>');
      el('mem-recreate').addEventListener('click', function(e){ if(!again(e)) inTurn(recreatePending, at); });
    });
  }
  async function recreatePending(at){
    if(!MEMP.pending) return;
    var p = MEMP.pending, here = focused(), resp = await post('/api/memory/create', newBody(p.name, p.body));
    if(!resp || !resp.ok){
      if(MEMP.pending!==p) return bannerShow('bad', refusal(E(p.name)+' was not re-created', resp));
      if(resp && resp.error==='exists') return sayConflict('', at, true);   // Hermes made it meanwhile
      return sayGone(at, refusal('Not re-created', resp));
    }
    var h = held(p.name);
    if(h.ta && h.ta.text===p.body.content) h.ta = null;
    MEMP.typed = null;                   // it is stored now
    await memFetchList(false);
    if(here) focusIn('#mem-strip .mem-chip.on');
  }

  // ---- conflict ------------------------------------------------------------
  // Hermes wrote the file under a save (409, `refused`) or under unsaved text
  // (the 15 s poll, or a draft given back to a newer file). `etag`: its version.
  function sayConflict(etag, at, refused){
    if(!refused && MEMP.clash===etag && el('mem-loadtheirs')) return;   // it is up already
    MEMP.clash = etag;
    if(at==null) at = MEMP.pending ? spot(MEMP.typed) : MEMP.editing;
    question(function(){
      say(at, 'warn', 'Hermes updated this file while you were editing.'+
        '<span class="bx"><button class="mem-btn" id="mem-loadtheirs">Load theirs</button>'+
        '<button class="mem-btn pri" id="mem-keepmine">Keep mine</button></span>', refused);
      el('mem-loadtheirs').addEventListener('click', function(e){ if(!again(e)) loadTheirs(); });
      el('mem-keepmine').addEventListener('click', function(e){ if(!again(e)) keepMine(etag); });
    });
  }
  async function loadTheirs(){
    var name = MEMP.file.name, i = MEMP.typed ? MEMP.typed.i : MEMP.editing, h = held(name), mine = h.ta;
    h.ta = null;                         // a typed fact goes back into its field
    bannerClear();
    await memOpen(name, true);
    if(mine && !el('mem-ta')) h.ta = mine;   // theirs could not be read
    toText(i);
  }
  // take the newer etag, then save ours over it (their bytes are already
  // snapshotted server-side, so nothing is lost)
  async function keepMine(etag){
    var p = MEMP.pending, name = MEMP.file.name, i = MEMP.editing, r = openEditor(i), ta = el('mem-ta');
    bannerClear();
    if(p){
      var fj = await ask('/api/memory/file?name='+encodeURIComponent(p.name));
      if(MEMP.pending!==p) return;       // another tab was opened: what was typed waits in its field
      if(fj && fj.ok) MEMP.etag = fj.etag;
      return memSave(p.name, function(bd){ for(var k in p.body) if(k!=='base_etag') bd[k]=p.body[k]; },
        p.body.entries || null);
    }
    MEMP.etag = etag;
    if(ta) return memSave(name, function(b){ b.content=ta.value; }, null);
    if(r && r.value.trim()){
      var h = held(name);
      h.eds = h.eds.filter(function(x){ return x.i!==i; });
      return memEditFact(i, r.value.trim());
    }
    memOpen(name, true);                 // nothing of the owner's to store: never their list over the newer one
  }

  // ---- create / delete / restore ----------------------------------------
  async function memCreate(name){
    var here = focused(), resp = await post('/api/memory/create', newBody(name));
    if(!resp || !resp.ok){
      if(resp && resp.error==='exists') bannerShow('bad','A file named '+E(name)+' already exists.');
      else bannerShow('bad', refusal('Could not create '+E(name), resp));
      return;
    }
    bannerClear();
    MEMP.newName = '';
    MEMP.sel = name;
    await memFetchList(false);
    if(here) focusIn('#mem-strip .mem-chip.on');
  }

  async function memDelete(name){
    var chip = document.querySelector('#mem-strip [data-open="'+name+'"]');
    // the chip shrinks away while the request runs. exit()'s done hides it
    // (visibility: the strip keeps its layout) and the runtime then hands its
    // opacity/transform back to CSS; a refused delete cancels a still-running
    // exit and shows the chip again — it used to stay at opacity 0 for good.
    var H = ha(), gone = null;
    if(chip && H && typeof H.exit==='function'){
      try{ gone = H.exit(chip, 'shrinkOut', function(){ chip.style.visibility='hidden'; }); }catch(e){}
    }
    function chipBack(){
      try{ if(gone) gone.cancel(); }catch(e){}
      if(chip) chip.style.visibility='';
    }
    var here = focused(), resp = await post('/api/memory/delete', {name:name});
    if(!resp || !resp.ok){
      chipBack();
      var by = document.querySelector('#mem-detail .mem-danger');
      if(resp && resp.__status===423) say(by, 'warn', 'Hermes is writing to this file — try again in a moment.', true);
      else if(resp && resp.error==='core_file') say(by, 'bad', E(resp.hint||'Core memory can’t be deleted.'));
      else say(by, 'bad', refusal('Could not delete '+E(name), resp));
      return;
    }
    bannerClear();
    delete MEMP.held[name];
    if(MEMP.sel===name) MEMP.sel = null;
    // the file it opens next has its own Delete button, so the focus goes to
    // that file's tab instead
    if(here) focusIn('#mem-strip #mem-new');
    await memFetchList(true);
    if(here) focusIn('#mem-strip .mem-chip.on');
  }

  async function memRestore(trashName){
    var here = focused(), resp = await post('/api/memory/restore', {trash_name:trashName});
    if(!resp || !resp.ok){               // beside its row, as it is drawn by now
      var b = document.querySelector('#mem-trash [data-restore="'+trashName+'"]');
      say(b && b.closest('.mem-trashrow'), 'bad', refusal('Not restored', resp));
      return;
    }
    bannerClear();
    MEMP.sel = resp.name;
    await memFetchList(false);
    if(here) focusIn('#mem-strip .mem-chip.on');
  }

  // ---- trash disclosure --------------------------------------------------
  function renderTrash(){
    var t = el('mem-trash'); if(!t) return;
    var items = MEMP.trash || [];
    if(!items.length){ keep(function(){ t.innerHTML=''; }); return; }
    var open = t.classList.contains('open');
    var h = '<button class="mem-trash-h" id="mem-trash-h" aria-expanded="'+(open?'true':'false')+'">'+
      '<svg class="mic chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" '+
      'style="width:16px;height:16px"><path d="M9 6l6 6-6 6" stroke-linecap="round" stroke-linejoin="round"/></svg>'+
      'Recently deleted ('+items.length+')</button>';
    h += '<div class="mem-trash-body">';
    items.forEach(function(it){
      h += '<div class="mem-trashrow"><span class="n">'+E(it.orig)+'</span>'+
           '<span class="w">deleted '+E(mem12(it.deleted_at))+' · '+fbytes(it.size)+'</span>'+
           '<span class="bx"><button class="mem-iconbtn ok" data-restore="'+E(it.trash_name)+'" '+
           'title="Restore">'+memIcon('restore')+'</button></span></div>';
    });
    h += '</div>';
    keep(function(){ t.innerHTML = h; });
    if(open) t.classList.add('open');
    el('mem-trash-h').addEventListener('click', function(){
      this.setAttribute('aria-expanded', t.classList.toggle('open') ? 'true' : 'false');
    });
    [].forEach.call(t.querySelectorAll('[data-restore]'), function(b){
      b.addEventListener('click', function(e){
        if(!again(e)) inTurn(memRestore, b.getAttribute('data-restore'));
      });
    });
  }

  // ---- background relist (chips/trash) without disturbing the editor -----
  async function quietRelist(){
    try{
      var r = await fetch('/api/memory/list',{cache:'no-store'});
      var d = await r.json();
      if(d && d.ok){ MEMP.list=d.files||[]; MEMP.trash=d.trash||[]; renderStrip(); renderTrash(); }
    }catch(e){}
  }

  // ---- 15s etag poll -----------------------------------------------------
  async function pollTick(){
    if(typeof curView!=='undefined' && curView!=='mind') return;
    if(!MEMP.sel || MEMP.saving || !MEMP.file) return;
    var name = MEMP.sel, tag = MEMP.etag, h = held(name), r, body;
    try{ r = await fetch('/api/memory/file?name='+encodeURIComponent(name),{cache:'no-store'}); }
    catch(e){ return; }
    try{ body = await r.json(); }catch(e){ return; }
    if(!body.ok || body.etag===MEMP.etag) return;
    if(MEMP.saving || MEMP.sel!==name || MEMP.etag!==tag) return;   // read before a change made here
    // a fact typed in the add field is no conflict: it is added to the newer list
    if(MEMP.file.name===name && (MEMP.pending || h.eds.length || h.ta)){
      sayConflict(body.etag);
    } else {
      // silent refresh: a background repaint, so the rows and the detail pane
      // land in place (quiet); only the notice below enters
      MEMP.file = body; MEMP.etag = body.etag;
      quietly(function(){ if(body.kind==='entries') memRenderEntries(body); else memRenderFreeform(body); });
      bannerShow('info','Hermes just updated this.');
      setTimeout(bannerHide, 4000);
      renderStrip();
    }
  }

  window.renderMemoryPanel = renderMemoryPanel;
})();
