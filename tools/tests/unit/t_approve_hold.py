#!/usr/bin/env python3
"""Approve takes no press for its first half second on screen, and a Stop that
failed gives the waiting card back.

A click a few milliseconds after an approval card was drawn under the pointer
approved it, and the second click of a double click on Approve approved the
NEXT request, whose card is drawn in the same place. After a Stop that could
not be delivered, the main window's card stayed dead.

Now, in both windows that can approve (index.html streamJob, aux_quickask.js
approvalBox):
  * the half second runs from when the button can be SEEN, and again each time
    it comes back, from under a sheet, a pop-out or a toast too; with no IntersectionObserver, or a silent one, from the draw;
  * a press counts by when it BEGAN, by its own time; a double click that began
    elsewhere is not a press on Approve, however slow it is;
  * keyboard and assistive technology follow the same half second;
  * a press that does not count sends, disables and says nothing; Deny is live
    at once;
  * a failed Stop turns back on only the card of its own job, and not while
    that card's own answer is out.
The text between the HOLD-BODY markers is one text in both files.

Drives the REAL streamJob / stopTurn and the REAL poll / approvalBox / qaStop
in node, on a clock the test moves. Offline.
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import _chat_ui as ui  # noqa: E402
import t_b11_quickask_busy as qb  # noqa: E402

FAILS = []
PASSES = [0]


def check(name, cond, extra=""):
    if cond:
        PASSES[0] += 1
        print("  ok   %s" % name)
    else:
        FAILS.append(name)
        print("  FAIL %s %s" % (name, str(extra)[:600]))


# a clock that only the test moves, and what a browser tells the page about it
WORLD = r"""
El.prototype.removeAttribute=function(k){ delete this.attrs[k]; };
El.prototype.contains=function(n){ for(;n;n=n.parent)if(n===this)return true; return false; };
El.prototype.focus=function(){ document.activeElement=this; };
const find=(root,sel)=>String(sel).split(',').flatMap(one=>one.trim().split(/\s+/).reduce((set,part)=>{
  const m=/^(.*?)(?::not\(\[(.*)\]\))?$/.exec(part);
  return [...new Set(set.flatMap(n=>n._all().filter(e=>e._match(e,m[1])&&!(m[2]&&m[2] in e.attrs))))]; },[root]));
document.querySelectorAll=sel=>find(DOC_ROOT,sel);

let T=1000, N=0, Q=[];
globalThis.performance={now:()=>T};
globalThis.setTimeout=(f,ms)=>{ Q.push({t:T+Math.max(0,+ms||0),n:++N,f}); return N; };
globalThis.clearTimeout=id=>{ Q=Q.filter(q=>q.n!==id); };
globalThis.setInterval=(f,ms)=>{ const id=++N, again=()=>Q.push({t:T+ms,n:id,f:()=>{ again(); f(); }}); again(); return id; };
globalThis.clearInterval=clearTimeout;
globalThis.requestAnimationFrame=f=>setTimeout(()=>f(T),16);
const settle=async()=>{ for(let i=0;i<12;i++)await new Promise(r=>setImmediate(r)); };
const go=async ms=>{ const end=T+ms;
  for(;;){ await settle(); const q=Q.filter(x=>x.t<=end).sort((a,b)=>a.t-b.t||a.n-b.n)[0]; if(!q)break;
    T=Math.max(T,q.t); Q=Q.filter(x=>x!==q); q.f(); }
  T=end; await settle(); };

// what lies over Approve: nothing, or LID across the part of it from LIDX on
let LID=null, LIDX=0;
El.prototype.getBoundingClientRect=()=>({left:0,top:0,width:100,height:30,right:100,bottom:30});
document.elementFromPoint=x=>LID&&x>=LIDX?LID:A();
const LS={};
document.hidden=false;
document.addEventListener=(k,f)=>{ (LS[k]=LS[k]||new Set()).add(f); };
document.removeEventListener=(k,f)=>{ if(LS[k])LS[k].delete(f); };
const fire=(k,e)=>[...(LS[k]||[])].forEach(f=>f(Object.assign({type:k},e)));

let INVIEW=true; const EYES=new Set();
class Eye{ constructor(f){ this.f=f; EYES.add(this); }
  observe(b){ this.b=b; this.was=null; this.tick(); }
  disconnect(){ this.b=null; }
  tick(){ requestAnimationFrame(()=>{ if(!this.b)return; const r=INVIEW&&this.b.isConnected?1:0;
    if(r!==this.was){ this.was=r; this.f([{target:this.b,intersectionRatio:r,isIntersecting:!!r}]); } }); } }
globalThis.IntersectionObserver=Eye;
const inview=v=>{ INVIEW=v; EYES.forEach(e=>{ if(e.b)e.tick(); }); };
const shown=v=>{ document.hidden=!v; fire('visibilitychange',{}); };

// what the engine sends for a press: `n` is the system's click count, `t` when
// it happened. A disabled button gets no click.
const elsewhere=document.createElement('button'); DOC_ROOT.appendChild(elsewhere);
const down=(b,n,t)=>fire('mousedown',{target:b,detail:n||1,timeStamp:t||T});
const click=(b,n,t)=>{ if(b&&!b.disabled&&b.onclick)b.onclick({type:'click',target:b,detail:n===undefined?1:n,timeStamp:t||T}); };
const press=async(b,n)=>{ down(b,n); await go(8); click(b,n); await go(1); };
const enter=async(b,rep)=>{ fire('keydown',{key:'Enter',target:b,repeat:!!rep,timeStamp:T}); click(b,0); await go(1); };
const space=async(b,ms,k)=>{ k=k||' '; fire('keydown',{key:k,code:'Space',target:b,repeat:false,timeStamp:T}); await go(ms);
  fire('keyup',{key:k,code:'Space',target:b,timeStamp:T}); click(b,0); await go(1); };

// the server: what the poll says, and what it answers
let CUR=null; const SENT=[]; const OUT={};
const LATER=(ms,v)=>new Promise(r=>setTimeout(()=>r(v),ms));
let ANSWER=()=>({ok:true}), STOP=()=>({ok:true,stopping:true});
const SERVER=async(url,b)=>{
  if(url==='/api/chat/approve'){ SENT.push(b.choice+' '+b.approval_id); return await ANSWER(b); }
  if(url==='/api/chat/stop'){ SENT.push('stop '+b.job); return await STOP(b); }
  if(url.startsWith('/api/chat/poll'))return CUR;
  return {};
};
const RUN={state:'running',done:false,text:'',status:'',approval:null};
const ask=aid=>{ CUR={state:'approval',done:false,text:'',status:'',approval:{command:'rm '+aid,approval_id:aid}}; };
const btn=(what,aid)=>{ const c=cards().find(x=>x.dataset.aid===(aid||x.dataset.aid));
  return c?find(c,'.row button').find(b=>b.textContent===what):null; };
const A=aid=>btn('Approve',aid), D=aid=>btn('Deny',aid);
const drawn=async aid=>{ ask(aid); for(let i=0;i<4000&&!A(aid);i++)await go(1); };
const look=aid=>{ const a=A(aid),d=D(aid); return {posts:SENT.join(','), said:said(),
  aria:a&&a.getAttribute('aria-disabled'), off:[a&&a.disabled,d&&d.disabled], cards:cards().map(c=>c.dataset.aid).join(',')}; };
const CASES=[];
const it=(name,f)=>CASES.push([name,f]);
const main=async()=>{
  for(const [name,f] of CASES){
    SENT.length=0; quiet(); CUR=RUN; INVIEW=true; LID=null; LIDX=0; document.hidden=false; document.activeElement=null;
    globalThis.IntersectionObserver=Eye; ANSWER=()=>({ok:true}); STOP=()=>({ok:true,stopping:true});
    try{ begin(); await go(1); OUT[name]=await f(); }catch(e){ OUT[name]={error:String(e&&e.stack||e)}; }
    CUR={state:'done',done:true,text:'fin',reply:'fin'}; await go(6000);
    Object.keys(LS).forEach(k=>fire(k,{target:elsewhere,detail:1,timeStamp:T}));
    OUT[name].left=Object.values(LS).reduce((n,s)=>n+s.size,0);
  }
  console.log(JSON.stringify(OUT));
};
"""

CASES = r"""
it('early', async()=>{ await drawn('a'); A().focus(); await go(15); await press(A()); const o=look();
  o.kept=document.activeElement===A(); await go(600); o.later=look(); return o; });
it('just before', async()=>{ await drawn('a'); await go(470); await press(A()); return look(); });
it('just after', async()=>{ await drawn('a'); await go(520); await press(A()); return look(); });
it('early, released late', async()=>{ await drawn('a'); await go(200); down(A()); await go(700); click(A()); await go(1);
  const o=look(); await go(200); await press(A()); o.again=look(); return o; });
it('busy page', async()=>{ await drawn('a'); const t0=T; await go(800);
  down(A(),1,t0+100); click(A(),1,t0+110); await go(1); const o=look();
  down(A(),1,t0+700); click(A(),1,t0+710); await go(1); o.again=look(); return o; });
it('double click', async()=>{ await drawn('a'); await go(700); await press(A(),1); await drawn('b'); await go(20);
  await press(A(),2); const o=look(); await go(700); o.later=look(); return o; });
it('slow double click', async()=>{ await drawn('a'); await go(700); await press(A(),1); await drawn('b'); await go(900);
  await press(A(),2); const o=look(); await go(50); await press(A(),3); o.third=look(); return o; });
it('double click from elsewhere', async()=>{ await drawn('a'); await go(900); down(elsewhere,1); await go(50);
  await press(A(),2); const o=look(); await go(900); await press(A(),1); o.again=look(); return o; });
it('keeps clicking', async()=>{ await drawn('a'); await go(40); let at=0;
  for(let i=1;i<=9&&!at;i++){ await press(A(),i); if(SENT.length)at=i; else await go(120); } const o=look(); o.at=at; return o; });
it('seen later', async()=>{ INVIEW=false; await drawn('a'); await go(3000); const o={unseen:look()};
  inview(true); await go(60); await press(A()); Object.assign(o,look());
  inview(false); await go(900); inview(true); await go(200); await press(A()); o.back=look();
  await go(500); await press(A()); o.again=look(); return o; });
it('covered', async()=>{ LID=elsewhere; await drawn('a'); await go(1200); const o={under:look()};
  down(elsewhere,1); LID=null; await go(35); await press(A(),1); Object.assign(o,look());
  await go(300); await press(A(),1); o.still=look(); await go(400); await press(A(),1); o.again=look(); return o; });
it('covered later', async()=>{ await drawn('a'); await go(900); LID=elsewhere; await go(900); const o={under:look()};
  click(A(),0); await go(1); o.key=look(); LID=null; await go(250); await press(A(),1); Object.assign(o,look());
  await go(500); await press(A(),1); o.again=look(); return o; });
it('covered at one end', async()=>{ LID=elsewhere; LIDX=80; await drawn('a'); await go(1200);
  LID=null; await go(35); await press(A(),1); const o=look(); await go(700); await press(A(),1); o.again=look(); return o; });
it('no elementFromPoint', async()=>{ const was=document.elementFromPoint; document.elementFromPoint=undefined;
  await drawn('a'); await go(60); await press(A()); const o=look(); await go(500); await press(A()); o.again=look();
  document.elementFromPoint=was; return o; });
// the click that only brought the window forward never reaches the page: the next one says 2
it('first press seen is a second click', async()=>{ await drawn('a'); await go(900); await press(A(),2); const o=look();
  await go(60); await press(A(),3); o.third=look(); return o; });
it('window shown again', async()=>{ await drawn('a'); await go(900); shown(false); await go(900); const o={away:look()};
  shown(true); await go(100); await press(A()); Object.assign(o,look()); await go(500); await press(A()); o.again=look(); return o; });
it('enter', async()=>{ await drawn('a'); await go(60); await enter(A()); const o=look();
  await go(600); await enter(A(),true); o.held=look(); await enter(A()); o.again=look(); return o; });
it('space', async()=>{ await drawn('a'); await go(60); await space(A(),700); const o=look();
  await space(A(),60); o.again=look(); return o; });
// Option held: the key arrives as a no-break space
it('option space', async()=>{ await drawn('a'); await go(60); await space(A(),700,'\u00a0'); const o=look();
  await space(A(),60,'\u00a0'); o.again=look(); return o; });
it('assistive', async()=>{ await drawn('a'); await go(60); click(A(),0); await go(1); const o=look();
  await go(600); click(A(),0); await go(1); o.again=look(); return o; });
it('deny', async()=>{ await drawn('a'); down(D()); click(D()); await go(1); return look(); });
it('deny by key', async()=>{ await drawn('a'); await enter(D()); return look(); });
it('no observer', async()=>{ globalThis.IntersectionObserver=undefined; await drawn('a'); await go(60);
  await press(A()); const o=look(); await go(450); await press(A()); o.again=look(); return o; });
it('silent observer', async()=>{ globalThis.IntersectionObserver=class{observe(){}disconnect(){}}; await drawn('a'); await go(60);
  await press(A()); const o=look(); await go(450); await press(A()); o.again=look(); return o; });
it('stop failed', async()=>{ STOP=()=>LATER(300,{ok:false}); await drawn('a'); await go(700); stop(); await go(100);
  const o={out:look()}; await go(400); Object.assign(o,look()); await press(A()); o.again=look(); return o; });
it('stop failed, answer out', async()=>{ STOP=()=>LATER(300,{ok:false}); ANSWER=()=>LATER(1500,{ok:false});
  await drawn('a'); await go(700); await press(A()); stop(); await go(600); const o=look();
  await go(1200); o.back=look(); return o; });
it('answer failed, stop out', async()=>{ STOP=()=>LATER(1500,{ok:false}); ANSWER=()=>LATER(300,{ok:false});
  await drawn('a'); await go(700); await press(A()); stop(); await go(600); const o=look();
  await go(1200); o.back=look(); return o; });
"""

MAIN_JS = r"""
%(dom)s
%(world)s
function addBubble(text,who,isMd){ const b=document.createElement('div'); b.className='bubble '+who;
  if(isMd){ const m=document.createElement('div'); m.className='md'; b.appendChild(m); } else b._text=String(text||'');
  $('msgs').appendChild(b); return b; }
globalThis.chatAnnounce=()=>{};
let session='chat-a', histLoading=0, turns=0;
async function loadHistory(){}
const chatInflight=new Set(), chatStreams=new Set();
%(fns)s
globalThis.fetch=async(url,o)=>{ const r=await SERVER(url,o&&o.body?JSON.parse(o.body):null); return {json:async()=>r}; };
const cards=()=>find($('msgs'),'.approval');
const said=()=>TOASTS.length, quiet=()=>{ TOASTS.length=0; };
const begin=()=>{ $('msgs').innerHTML=''; chatAttach('J'+(++turns),'chat-a'); };
const stop=()=>stopTurn();
%(cases)s
// the card of another job, whose own answer is out, is on screen when the Stop fails
it('stop failed, another job', async()=>{ STOP=()=>LATER(300,{ok:false}); await drawn('a'); await go(700); stop(); await go(50);
  const c=cards()[0], mine=c.dataset.job; c.dataset.job='other'; await go(600); const o=look(); o.job=mine==='J'+turns; return o; });
main();
"""

QA_JS = r"""
%(harness)s
%(world)s
globalThis.j=SERVER;
const cards=()=>find(THREAD,'.qa-appr');
THREAD.querySelectorAll=sel=>find(THREAD,sel);
let turns=0;
const said=()=>LINES.length, quiet=()=>{ LINES.length=0; };
const begin=()=>{ THREAD.innerHTML=''; POP.busy=true; POP.stopping=null; POP.job='J'+(++turns); poll(POP.job,busyLine('')); };
const stop=()=>qaStop();
%(cases)s
main();
"""


def body_of(path, what):
    with open(path, encoding="utf-8") as f:
        src = f.read()
    a, b = src.find("// HOLD-BODY-BEGIN"), src.find("// HOLD-BODY-END")
    ok = 0 <= a < b and src.count("// HOLD-BODY-BEGIN") == 1 and src.count("// HOLD-BODY-END") == 1
    check("%s carries the HOLD-BODY markers, once" % what, ok)
    return [ln.strip() for ln in src[a:b].split("\n")[1:] if ln.strip()] if ok else None


def one_text():
    print("== the two holds are one text ==")
    idx, qa = body_of(ui.INDEX, "index.html"), body_of(qb.QA, "aux_quickask.js")
    check("the body is identical in index.html and aux_quickask.js (indentation aside)",
          bool(idx) and idx == qa,
          [(i, a, b) for i, (a, b) in enumerate(zip(idx or [], qa or [])) if a != b][:2]
          or (len(idx or []), len(qa or [])))
    check("...is more than a stub, and plain ASCII",
          len(idx or []) >= 30 and all(ord(c) < 128 for ln in idx for c in ln), len(idx or []))


def behaves(where, data):
    print("\n== %s ==" % where)

    def got(case, part=None):
        o = data.get(case) or {}
        return (o.get(part) or {}) if part else o

    def nothing(name, case, part=None, posts=""):
        """no answer sent but `posts`, none disabled, nothing said, the card still there"""
        o = got(case, part)
        check(name, o.get("posts") == posts and o.get("off") == [False, False] and o.get("cards")
              and o.get("said", 9) <= len(posts.split()), o or got(case))

    def approved(name, case, part=None, posts="approve a"):
        o = got(case, part)
        check(name, o.get("posts") == posts, o or got(case))

    nothing("a click 15 ms after the draw does nothing", "early")
    e = got("early")
    check("...says nothing, and the button keeps the focus", e.get("said") == 0 and e.get("kept") is True, e)
    check("...it reads as not ready, then as ready", e.get("aria") == "true"
          and got("early", "later").get("aria") == "false", e)
    nothing("a click just before the half second is over does nothing", "just before")
    approved("a click just after it approves, once", "just after")
    nothing("pressed early, released late: nothing", "early, released late")
    approved("...the next press approves", "early, released late", "again")
    nothing("a busy page: an early press handled late does nothing", "busy page")
    approved("...one made after the half second counts", "busy page", "again")
    nothing("a double click on Approve answers only the first request", "double click", posts="approve a")
    d = got("double click", "later")
    check("...the second card still waits, and is ready", d.get("cards") == "b" and d.get("aria") == "false", d)
    nothing("a SLOW double click neither", "slow double click", posts="approve a")
    approved("...the click after it answers", "slow double click", "third", "approve a,approve b")
    nothing("a double click begun elsewhere does nothing", "double click from elsewhere")
    approved("...a click of its own does", "double click from elsewhere", "again")
    k = got("keeps clicking")
    check("clicking on and on gets through once the half second is over",
          k.get("posts") == "approve a" and 4 <= k.get("at", 0) <= 6, k)
    nothing("a card first seen later: the half second starts then", "seen later")
    check("...out of sight it is not ready", got("seen later", "unseen").get("aria") == "true", got("seen later"))
    nothing("...and starts again when it comes back", "seen later", "back")
    approved("...after which it approves", "seen later", "again")
    nothing("drawn under a sheet, which goes: the half second starts then", "covered")
    check("...under it, it is not ready", got("covered", "under").get("aria") == "true", got("covered"))
    nothing("...however late in it the click comes", "covered", "still")
    approved("...after which it approves", "covered", "again")
    nothing("a sheet over a card that was ready: the half second starts again", "covered later")
    check("...under it, it is not ready, and no key approves", got("covered later", "under").get("aria") == "true"
          and got("covered later", "key").get("posts") == "", got("covered later"))
    approved("...after which it approves", "covered later", "again")
    nothing("one end covered, as by a toast: the same", "covered at one end")
    approved("...after which it approves", "covered at one end", "again")
    nothing("a page that cannot say what lies over it: the half second alone", "no elementFromPoint")
    approved("...and Approve is not dead", "no elementFromPoint", "again")
    nothing("a second click whose first the page never saw does nothing", "first press seen is a second click")
    approved("...the third approves", "first press seen is a second click", "third")
    nothing("the window shown again: the half second starts then", "window shown again")
    check("...hidden it is not ready", got("window shown again", "away").get("aria") == "true", got("window shown again"))
    approved("...after which it approves", "window shown again", "again")
    nothing("Enter too early does nothing", "enter")
    nothing("...a held Enter neither", "enter", "held")
    approved("...a new Enter approves", "enter", "again")
    nothing("Space pressed early and released late does nothing", "space")
    approved("...a new Space approves", "space", "again")
    nothing("Option+Space pressed early and released late does nothing", "option space")
    approved("...a new one approves", "option space", "again")
    nothing("an assistive technology's press too early does nothing", "assistive")
    approved("...and works after it", "assistive", "again")
    approved("Deny works in the first instant", "deny", posts="deny a")
    approved("...by keyboard too", "deny by key", posts="deny a")
    for case, what in (("no observer", "no IntersectionObserver"), ("silent observer", "one that never reports")):
        nothing("%s: the half second runs from the draw" % what, case)
        approved("...and Approve is not dead", case, "again")

    s = got("stop failed", "out")
    check("a Stop on its way: the card is off", s.get("off") == [True, True], s)
    s = got("stop failed")
    check("THE FIX: the Stop failed: the card answers again", s.get("off") == [False, False]
          and s.get("cards") == "a" and got("stop failed", "again").get("posts", "").endswith(",approve a"), s)
    s = got("stop failed, answer out")
    check("a card whose own answer is out stays off when the Stop fails", s.get("off") == [True, True], s)
    s = got("stop failed, answer out", "back")
    check("...until that comes back", s.get("off") == [False, False], s)
    s = got("answer failed, stop out")
    check("a card whose answer failed while a Stop is out stays off", s.get("off") == [True, True], s)
    s = got("answer failed, stop out", "back")
    check("...until the Stop fails too", s.get("off") == [False, False], s)
    left = {c: o.get("left") for c, o in data.items() if o.get("left") != 0}
    check("a card that went listens to nothing", bool(data) and not left, left)


def main():
    one_text()

    names = ("chatJobMark", "syncStop", "stopTurn", "streamJob", "chatAttach")
    fns = [ui.extract_line("const chatJobOf=")] + [ui.extract(n) for n in names]
    check("index.html has %s" % " / ".join(names), all(fns))
    rc, data, out = ui.run_node(MAIN_JS % {"dom": ui.FAKE_DOM, "world": WORLD, "cases": CASES,
                                           "fns": "\n".join(f or "" for f in fns)})
    check("the main window's harness ran", rc == 0 and isinstance(data, dict), out[-1500:])
    data = data if isinstance(data, dict) else {}
    behaves("the main window", data)
    s = data.get("stop failed, another job") or {}
    check("another job's card stays as it was when this one's Stop fails",
          s.get("job") is True and s.get("off") == [True, True], s)

    names = ("poll", "qaStop", "qaMarkHidden", "qaShape", "approvalBox")
    fns = [qb.qa_fn(n) for n in names]
    check("aux_quickask.js has %s" % " / ".join(names), all(fns))
    harness = qb.HARNESS % {"dom": ui.FAKE_DOM, "fns": "\n".join(f or "" for f in fns)}
    rc, data, out = ui.run_node(QA_JS % {"harness": harness, "world": WORLD, "cases": CASES})
    check("Quick Ask's harness ran", rc == 0 and isinstance(data, dict), out[-1500:])
    behaves("Quick Ask", data if isinstance(data, dict) else {})

    print("\n== how it looks ==")
    for what, path, sel in (("index.html", ui.INDEX, r"\.approval \.ok"),
                            ("aux_quickask.js", qb.QA, r"\.qa-appr \.row button\.ok")):
        with open(path, encoding="utf-8") as f:
            css = f.read()
        m = re.search(sel + r"\{transition-property:([^}]*)\}", css)
        check("%s: ready at once, the colours never fade" % what,
              bool(m) and not re.search(r"color|background|filter|opacity|all", m.group(1)), m and m.group(0))
        m = re.search(r'button\.ok\[aria-disabled="true"\][^{}]*\{([^}]*)\}', css)
        rule = re.sub(r"',\s*'", "", m.group(1)) if m else ""
        check("%s: not ready is the quiet fill with readable text, same size" % what,
              "background:var(--chip)" in rule and "color:color-mix(in srgb,var(--ink) 50%,var(--muted))" in rule
              and not re.search(r"opacity|padding|width|height|font|margin", rule), rule)

    print("\nTESTS %d passed %d failed" % (PASSES[0], len(FAILS)))
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(main())
