"""page_text.py: turns the bytes of a web page into text a person would read.

`read(body, content_type, url)` gives {"title", "text", "kind", "cut", ...} or
raises Unreadable with one sentence that says what to do next. Nothing here
opens a file or a connection, and nothing is added that the page did not say:
the only words of our own are the notes in square brackets at the end.

IT RUNS IN A PROGRAM OF ITS OWN, one for each page: __init__.py starts this file
with main() at its end and never calls read() inside Hermes. A page is built by
strangers, and one that finds a slow place in here (a pattern holds Python's lock
for as long as it takes) stops that program alone, which is ended from outside.
What __init__.py uses of this file itself is one_line(), refuse_type(), finish()
and the sentences. They see short text, or go over it once.

Python's own html.parser takes quadratic time on some broken pages in the
versions Hermes runs on, so the HTML is read by the small scanner below. It
only moves forward, never calls itself, and stops after PIECES_MAX tags or when
its time is over. Keep everything here linear all the same: what is not makes an
honest long page fail too.

WHAT COUNTS AS HIDDEN. A page can carry text that people never see, and that is
a way to give the assistant instructions. Dropped: the `hidden` and `popover`
attributes, aria-hidden="true", styles that hide (see _css_says: display,
visibility, opacity, size, place, colour), written on the element or in a <style>
of the page under a simple selector (tag, .class, #id, [attribute] and those
together), comments, scripts, <noscript>, <template>, closed dialogs, form fields.
THIS IS BEST EFFORT, NOT A WALL. A style sheet in a file of its own is not read:
what only it hides passes, beside the main part too, because text there stays.
Only words with a class for screen readers go there, see _drop_spoken(). Nor is a
selector with more than one step (`.a .b`) read, nor text in the colour of its
background, and a page that wants to can find more. Hermes marks every page as
untrusted data; that and the approvals are what counts.

WHICH PART IS THE PAGE. See _strip_frame() and choose(). Both judge a block by
its OWN text, the characters outside links. Mostly links: a menu, it goes. Else
only what names itself as frame goes (a footer, a form, a cookie note), and only
while it is small. All other text stays, wherever it stands: a menu too many
costs a few lines, a table or a warning too few makes the answer wrong. A menu
stays in one case: it is short and names the other parts of the same guide, see
_parts(). What went and was no menu is counted, and from LEFT_MIN characters on
a line at the end says so.
"""
import codecs
import html
import json
import os
import re
import sys
import time
import urllib.parse

PIECES_MAX = 300_000        # tags and attributes read; a page with more is cut
PARSE_S = 6.0               # seconds for a whole page; the scanner gets two thirds
DEPTH_MAX = 300             # open tags kept; deeper ones add no level
DEAD_DEPTH_MAX = 20_000     # the same inside something hidden, where every level counts
TEXT_MAX = 1_000_000        # characters given back
TITLE_MAX = 300
FEED_ITEMS = 100
SUMMARY_MAX = 600
JSON_PRETTY_MAX = 1_000_000
CSS_MAX = 400_000
RULES_MAX = 20              # style rules looked at for one name
CHECKS_MAX = 6_000_000      # comparisons of an element with a style rule, for the whole page

CUT_NOTE = "[The page goes on. The reader stopped here.]"
FADES_NOTE = "[This page is blank until its scripts run. A browser may show something else.]"
PARTLY_NOTE = "[Scripts fill in a part of this page, and it is not in here. A browser may show it.]"
LEFT_NOTE = "[Left out: about %s characters of text in %s. A browser shows them.]"
HIDDEN_NOTE = "[This page also holds about %s characters of folded or hidden text. They are not in here.]"
LEFT_MIN = 400              # fewer characters are not worth a line
HIDDEN_MIN = 1000           # the same for hidden ones, unless they are half as many as the page shows
LINKS_NOTE = "[This page has %d links. The addresses of links inside sentences are left out.]"


class Unreadable(Exception):
    """One plain sentence: why there is no text, and what to do next."""


class Onward(Unreadable):
    """The page only sends its reader on to the address `to`."""

    def __init__(self, to):
        super().__init__("This page only leads on to another address. Look for another source")
        self.to = to


SAY_PDF = ("This is a PDF, and the page reader reads web pages only. Look for the "
           "same text as a web page, or give the user the address")
SAY_FILE = ("This address is a file (%s), not a page with text. Give the user the "
            "address, or look for a page about it")
SAY_BROWSER = ("This page needs a browser: without one it holds almost no text. "
               "Open it with a browser tool if you have one, or look for another source")
SAY_RAW = ("This page shows a file, and only a browser gets to see it here. The file itself is "
           "at %s")
SAY_EMPTY = "This page holds no text. Look for another source"
SAY_SIGN_IN = ("This page asks for a sign-in, and the page reader has no accounts. "
               "Look for an open source, or ask the user for the text")
SAY_ROBOT = ("This site stops readers that are not a browser. Look for another "
             "source, or ask the user to open the page")

# ---------------------------------------------------------------------------
# characters
# ---------------------------------------------------------------------------
# Characters a person does not see: zero-width and bidi characters, tag
# characters, variation selectors, control characters, lone surrogates. The braille
# blank (U+2800) looks like a space and becomes one.
_HIDDEN_RE = re.compile(
    "[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e"
    "\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb"
    "\U000110bd\U000110cd\U00013430-\U00013455\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0000-\U000e0fff"
    "\x00-\x08\x0e-\x1f\x7f-\x84\x86-\x9f\ud800-\udfff]+")
_SPACE_RE = re.compile("[ \t\r\n\x0b\x0c\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u2800\u3000]+")
_LINE_END_RE = re.compile("\r\n|[\r\x0b\x0c\x85\u2028\u2029]")


def clean(s):
    """Text without characters a person does not see; lines stay lines."""
    return _HIDDEN_RE.sub("", _LINE_END_RE.sub("\n", s)).replace("\u2800", " ")


def one_line(s, most=0):
    s = _SPACE_RE.sub(" ", _HIDDEN_RE.sub("", s)).strip()
    if most and len(s) > most:
        s = s[:most - 1].rstrip() + "…"
    return s


# --- a copy of the rules of dashboard/untrusted.py, neutralise() -------------
_SPECIAL_RE = re.compile(r"<\|([^|<>\n]{0,40})\|>")
_MARK_RE = re.compile(
    r"<(/?)(tool_call|tool_response|tool_output|atem:\w+|think|tools|function|system"
    r"|im_start|im_end)\b",
    re.IGNORECASE)
# --- end of the copy; the one difference is in the next line ----------------
_RUN_RE = re.compile(r"^[ \t]*>>>(?=[ \n]|\Z)|<{3,}|>{3,}", re.M)


def _split_run(m):
    w = m.group(0)
    if w[-1] == ">" and w.strip(" \t") == ">>>" and (m.start() == 0 or m.string[m.start() - 1] == "\n"):
        return w
    return " ".join(w[i:i + 2] for i in range(0, len(w), 2))


def neutralise(s):
    """A page can spell out the marks that begin a turn, a tool call or a fence
    in a prompt; the model's own tokenizer would take them for real ones. They
    get a space inside and stay readable. Change this and dashboard/untrusted.py
    together (t_page_reader.py compares them). Only Python's own prompt, ">>> "
    at the start of a line, stays as it is: it closes no fence, because a fence
    needs its "<<<" too, and every Python manual is full of it."""
    s = _SPECIAL_RE.sub(lambda m: "<| " + m.group(1) + " |>", s)
    s = _MARK_RE.sub(lambda m: "< " + m.group(1) + m.group(2), s)
    return _RUN_RE.sub(_split_run, s)


# Hermes 0.18 looks through every answer of web_extract for pictures written out as
# text (convert_base64_images_to_links() in tools/web_tools.py), twice, inside itself
# and not in a program of its own. Its patterns read on from every "![" to the next
# "]", and from every "data:image/" to the next ";": 1 MB of "![" stopped all of
# Hermes for 12 minutes.
_PIC_RE = re.compile(r"!\[|\]")
_DATA_RE = re.compile(r"data:image/(?![^;]{1,200};)")
CALM_MAX = 2_000_000            # characters it may read more than once


def calm(s):
    """A blank in each "![" that has no "]", or too far away with others in
    between, and in each "data:image/" without a ";" soon after it. Pictures and
    the vec![vec![0; 3]; 3] of a program stay as they are."""
    cuts, open_, room = [], [], CALM_MAX
    for m in _PIC_RE.finditer(s):
        if m.group(0) != "]":
            open_.append(m.start())
            continue
        for at in open_[:-1]:
            room -= m.start() - at
            if room < 0:
                cuts.append(at)
        open_ = []
    cuts += open_
    if cuts:
        out, last = [], 0
        for at in cuts:
            out.append(s[last:at + 1])
            last = at + 1
        s = " ".join(out + [s[last:]])
    return _DATA_RE.sub("data: image/", s)


def calm_url(url):
    """The same for an address, which stays the same address."""
    return url.replace("![", "!%5B").replace("data:image/", "data%3Aimage/")


_LONG_REF_RE = re.compile(r"&#(?:0*[0-9]{8,}|[xX]0*[0-9a-fA-F]{8,});?")


def unescape(s):
    if "&" not in s:
        return s
    # a character number with thousands of digits would stop html.unescape
    return html.unescape(_LONG_REF_RE.sub("\ufffd", s))


# ---------------------------------------------------------------------------
# which alphabet
# ---------------------------------------------------------------------------
# Only these: Python knows codecs ("unicode_escape", "utf-7") that would turn
# plain text into something the page never showed.
_CHARSETS = {}
for _codec, _names in (
        ("utf-8", "utf8 unicode11utf8"), ("utf-16-le", "utf16 utf16le"), ("utf-16-be", "utf16be"),
        ("cp1252", "windows1252 cp1252 iso88591 latin1 l1 ascii usascii iso885915"),
        ("gb18030", "gb2312 gbk gb18030 xgbk"), ("big5hkscs", "big5 big5hkscs"),
        ("cp932", "shiftjis sjis xsjis windows31j mskanji"), ("euc_jp", "eucjp xeucjp"),
        ("iso2022_jp", "iso2022jp"), ("cp949", "euckr ksc5601 ksc56011987 windows949"),
        ("koi8-r", "koi8r koi8"), ("koi8-u", "koi8u"), ("mac_roman", "macintosh xmacroman"),
        ("cp866", "ibm866 cp866"), ("cp874", "windows874 tis620 iso885911")):
    for _n in _names.split():
        _CHARSETS[_n] = _codec
for _i in (0, 1, 3, 4, 5, 6, 7, 8):
    _CHARSETS["windows125%d" % _i] = _CHARSETS["cp125%d" % _i] = "cp125%d" % _i
for _i in (2, 3, 4, 5, 6, 7, 8, 10, 13, 14, 16):
    _CHARSETS["iso8859%d" % _i] = "iso8859-%d" % _i
_CHARSETS["iso88599"] = "cp1254"

# the blanks have a limit: without one, 3,000 of them behind 80 "<meta" took 3.5 s
_META_CHARSET_RE = re.compile(
    rb"""<(?:meta|\?xml)\b[^>]{0,400}?\b(?:charset|encoding)\s{0,8}=\s{0,8}(?:["']\s{0,8})?([A-Za-z0-9_.:-]{2,40})""",
    re.I)


def _codec_for(name):
    return _CHARSETS.get(re.sub(r"[^a-z0-9]", "", (name or "").lower()))


def decode(body, content_type=""):
    """The text of `body`. A byte order mark says for certain what the file is,
    so it comes before the header; then the page's own meta tag, then a guess."""
    for mark, codec in ((codecs.BOM_UTF8, "utf-8"), (codecs.BOM_UTF16_LE, "utf-16-le"),
                        (codecs.BOM_UTF16_BE, "utf-16-be")):
        if body.startswith(mark):
            return body[len(mark):].decode(codec, "replace")
    m = re.search(r"""charset\s{0,8}=\s{0,8}["']?([^\s"';,]{1,40})""", (content_type or "")[:1000], re.I)
    codec = _codec_for(m.group(1)) if m else None
    if codec is None:
        m = _META_CHARSET_RE.search(body[:4096])
        codec = _codec_for(m.group(1).decode("ascii")) if m else None
        if codec in ("utf-16-le", "utf-16-be"):     # it could not have been read
            codec = "utf-8"
    if codec is None:
        try:
            return body.decode("utf-8")
        except UnicodeDecodeError:
            codec = "cp1252"
    return body.decode(codec, "replace")


# ---------------------------------------------------------------------------
# HTML: the scanner
# ---------------------------------------------------------------------------
def _set(s):
    return frozenset(s.split())


_VOID = _set("area base basefont bgsound br col embed frame hr img input keygen link meta "
             "param source track wbr")
# text up to the closing tag, never more tags
_RAW = _set("script style xmp iframe noembed noframes noscript textarea title plaintext")
# "special" in the HTML standard: an inline end tag never closes past one of these
_SPECIAL = _set(
    "address applet article aside blockquote body button caption center colgroup dd details "
    "dialog dir div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header "
    "hgroup html li listing main marquee menu nav object ol p pre search section select summary "
    "table tbody td template tfoot th thead tr ul")
_BLOCK = _SPECIAL - _set("button object applet marquee select template td th") | _set("hr legend")
_CLOSES_P = _BLOCK - _set("body html head legend caption colgroup tbody tfoot thead tr")
_TABLE_TAGS = _set("table tbody thead tfoot tr td th caption colgroup")
_SCOPE = _set("table td th caption template marquee object applet")
_HEADING = _set("h1 h2 h3 h4 h5 h6")
# never part of what a page says
_DEAD = _set("template select datalist svg object applet audio video canvas map menuitem "
             "progress meter rp frameset optgroup option")
# what is hidden in these is no text that a click would show
_DEAD_QUIET = _DEAD | _set("button math dialog")
_QUIET = _set("a button nav")
# HTML ends an <svg> or <math> at one of these...
_BREAKOUT = _set("b big blockquote body br center code dd div dl dt em embed h1 h2 h3 h4 h5 h6 head hr "
                 "i img li listing menu meta nobr ol p pre ruby s small span strong strike sub sup "
                 "table tt u ul var")
# ...but not inside one of these: there it is a part of the drawing, hidden with it
_POINTS = _set("foreignobject desc title annotation-xml mi mo mn ms mtext")
_WRITE = {"", "text", "email", "tel", "url", "search", "password"}   # kinds of <input> to write into
_KEEP_ATTRS = _set("alt alttext aria-controls aria-disabled aria-expanded aria-hidden aria-modal charset class "
                   "colspan content disabled for hidden href "
                   "http-equiv id inputmode name open popover property rel role src style type")

_TAG_RE = re.compile(r"<(?:(/?)([a-zA-Z][^\s/>]*)|(!--)|([!?/]))")
_WS_RE = re.compile(r"[\s/]*")
_ATTR_RE = re.compile(r"=?[^\s/>=]*")
_EQ_RE = re.compile(r"\s*=\s*")
_BARE_RE = re.compile(r"[^\s>]*")
_COMMENT_END_RE = re.compile(r"--!?>")
_SCRIPT_RE = re.compile(r"<!--|-->|<(/?)script(?=[\s/>])", re.I)
_RAW_END = {}


class Node:
    __slots__ = ("tag", "attrs", "kids", "t", "l", "n", "a", "m", "has")

    def __init__(self, tag, attrs=None):
        self.tag, self.attrs, self.kids = tag, attrs, []
        self.t = self.l = self.n = 0        # characters, of them in links, links
        self.a = self.m = 0                 # the same with links to a place on this page
        self.has = 0                        # H1, HEAD, QUOTE...: what stands somewhere inside


class Page:
    def __init__(self):
        self.root = Node("body")
        self.url = ""           # its own address, for _parts()
        self.title = ""
        self.base = ""
        self.meta = {}
        self.refresh = ""
        self.scripts = 0
        self.noscript = ""
        self.password = False
        self.cut = False
        self.fades = False      # a style makes something transparent or invisible
        self.unseen = 0         # characters outside links and menus that are hidden
        self.left = {}          # where text of its own was left out -> characters
        self.facts = []         # what stays of a footer that went, see _contact()
        self.room = FACTS_MAX   # characters that may still be added to it
        self.closed = set()     # ids of radio buttons that cannot be chosen
        self.looks = FACT_LINES # lines that may still be looked at for it
        self.short = set()      # where something is missing that belongs to the rest: say so


def _raw_end(s, name, pos):
    """(where the text of a raw element ends, where its end tag starts to be
    read). A script that opened <!-- <script> goes on past the first </script>,
    as in a browser: what follows is still script."""
    if name == "plaintext":
        return len(s), len(s)
    if name != "script":
        rx = _RAW_END.get(name)
        if rx is None:
            rx = _RAW_END[name] = re.compile(r"</%s(?=[\s/>])" % name, re.I)
        m = rx.search(s, pos)
        return (m.start(), m.end()) if m else (len(s), len(s))
    state = 0                   # 0 script, 1 inside <!--, 2 a <script> in there
    for m in _SCRIPT_RE.finditer(s, pos):
        w = m.group(0)
        if w == "<!--":
            state = state or 1
        elif w == "-->":
            state = 0
        elif not m.group(1):
            state = 2 if state else 0
        elif state == 2:
            state = 1
        else:
            return m.start(), m.end()
    return len(s), len(s)


def _attrs(s, pos, spent, keep=_KEEP_ATTRS):
    """(attributes we use, position after '>', self-closing, pieces) or None at
    the end of the file."""
    got, n = {}, len(s)
    while True:
        at = pos
        pos = _WS_RE.match(s, pos).end()
        if pos >= n:
            return None
        if s[pos] == ">":
            return got, pos + 1, pos > at and s[pos - 1] == "/", spent
        spent += 1
        if spent > PIECES_MAX:
            return None
        m = _ATTR_RE.match(s, pos)
        key, pos, val = m.group(0), m.end(), ""
        m = _EQ_RE.match(s, pos)
        if m:
            pos = m.end()
            if pos >= n:
                return None
            q = s[pos]
            if q == '"' or q == "'":
                e = s.find(q, pos + 1)
                if e < 0:
                    return None
                val, pos = s[pos + 1:e], e + 1
            else:
                m = _BARE_RE.match(s, pos)
                val, pos = m.group(0), m.end()
        if len(key) < 60:
            key = key.lower()
            if key in keep and key not in got:
                got[key] = unescape(val)


# ---------------------------------------------------------------------------
# HTML: what a style hides
# ---------------------------------------------------------------------------
_CSS_ESC_RE = re.compile(r"\\([0-9a-fA-F]{1,6})\s?|\\(.)", re.S)
# ".md\:block": the sign goes on as another character, so that it is no selector's
_SIGNS = {ord(c): 0xe000 + ord(c) for c in ":/.[]()%#,!@&*+'\"=<>~|"}
_SIZE_RE = re.compile(r"(?:calc\( ?)?([-+]?(?:\d{1,9}(?:\.\d{0,30})?|\.\d{1,30}))([a-z%]*) ?\)?\Z")
_UNITS = {"": 1, "px": 1, "pt": 1.33, "em": 16, "rem": 16, "ex": 8, "ch": 8, "vw": 12.8, "vh": 8, "%": 12.8}
_CLIP_RE = re.compile(r"rect\( ?[01](?:px)?[, ]|inset\( ?(?:50|100)%|circle\( ?0(?:px|%)?[ )]")
_SCALE_RE = re.compile(r"(?:\A|scale(?:3d|x|y)?\( ?)0*(?:\.0*)?(?=[ ,)]|\Z)|translate(?:3d|x|y)?\([^)]{0,20}?-\d{4,}")
# These a child can take back for itself: only the text right inside is unseen.
_INHERITED = {"visibility": 1, "font-size": 2, "color": 4}
_FADES = _set("opacity visibility")
_PLACES = _set("left right top bottom text-indent margin-left margin-top")
_SIZES = _set("height max-height width max-width")


def _css_plain(css, sheet=False):
    """Without comments and escapes."""
    if "/*" in css:
        parts = css.split("/*")
        css = parts[0] + "".join(p[p.find("*/") + 2:] for p in parts[1:] if "*/" in p)
    if "\\" in css:
        def one(m):
            c = m.group(2) or chr(min(int(m.group(1), 16), 0x10ffff))
            return c.translate(_SIGNS) if sheet else c
        css = _CSS_ESC_RE.sub(one, css)
    return css


def _px(v):
    m = _SIZE_RE.match(v)
    return float(m.group(1)) * _UNITS.get(m.group(2), 16) if m else None


def _no_colour(v):
    if v == "transparent" or re.match(r"#(?:...0|......00)\Z", v):
        return True
    m = re.match(r"[a-z]{3,6}\((.{1,100})\)\Z", v)
    parts = re.split(r"[ ,/]+", m.group(1).strip()) if m else ()
    return len(parts) == 4 and _px(parts[3]) == 0


def _css_says(css):
    """{property: (important, it hides)} for the declarations that decide
    whether text can be seen; the last one of a kind counts."""
    says = {}
    for d in css.lower().split(";"):
        name, colon, v = d.partition(":")
        if not colon:
            continue
        name, v = name.strip(), " ".join(v[:400].split())
        strong = "!" in v
        v = v.split("!")[0].strip()
        if name == "display":
            hides = v == "none"
        elif name == "visibility":
            hides = v in ("hidden", "collapse")
        elif name == "content-visibility":
            hides = v == "hidden"
        elif name == "opacity":
            n = _px(v)
            hides = n is not None and n / (1280 if v[-1:] == "%" else 1) <= .1
        elif name == "font-size":
            n = _px(v)
            if n is not None and v[-1:] == "%":
                n *= 16 / 1280
            hides = n is not None and n <= 2
            if not hides and re.search(r"(?:%|\dem|smaller|larger|inherit)\Z", v):
                continue                            # a part of nothing is nothing
        elif name in ("color", "-webkit-text-fill-color"):
            name, hides = "color", _no_colour(v)
        elif name in ("background-clip", "-webkit-background-clip"):
            name, hides = "background-clip", v != "text"
        elif name in _PLACES:
            n = _px(v)
            part = re.search(r"(?:vw|%) ?\)?\Z", v)       # of the page's width: "-50vw" is no hiding
            if name[:6] == "margin":
                hides = n is not None and n <= -900 and not part
            else:
                hides = n is not None and n <= (-1000 if part else -500)
        elif name in _SIZES:
            n = _px(v)
            hides = n is not None and n <= 1
        elif name in ("padding-top", "padding-bottom"):     # a box kept in shape by its padding
            n = _px(v)
            if n is None or n <= 1:
                continue
            name, hides = "padding", False
        elif name in ("overflow", "overflow-x", "overflow-y"):
            name, hides = "overflow", v.startswith(("hidden", "clip"))
        elif name in ("clip", "clip-path"):
            hides = bool(_CLIP_RE.match(v))
        elif name in ("transform", "scale"):
            hides = bool(_SCALE_RE.search(v)) and v != ""
        else:
            continue
        if strong or not says.get(name, (False,))[0]:
            says[name] = (strong, hides)
    return says


def _verdict(says):
    """(the element is gone with all that is in it, unseen for its own text,
    seen again) from {property: it hides}."""
    if says.get("color") and says.get("background-clip") is False:
        says["color"] = False                       # letters filled with a picture
    gone = any(v for k, v in says.items()
               if k not in _INHERITED and k not in _SIZES and k not in ("overflow", "background-clip"))
    gone = gone or bool(says.get("overflow") and "padding" not in says
                        and any(says.get(k) for k in _SIZES))
    off = on = 0
    for k, bit in _INHERITED.items():
        if k in says:
            off |= bit * says[k]
            on |= bit * (not says[k])
    return gone, off, on


def _applies(at_rule):
    """Do the rules inside this @ rule count on a screen 1280 wide?"""
    m = re.match(r"@(media|layer|supports)\b(.*)", at_rule[:2000].lower(), re.S)
    if not m or m.group(1) != "media":
        return bool(m) and "not" not in m.group(2).split()
    for q in m.group(2).split(","):
        words = q.replace("(", " ").split()
        if "not" in words and "print" not in words or "print" in words and "not" not in words:
            continue
        if re.search(r"speech|portrait|scheme ?: ?dark|motion ?: ?reduce", q):
            continue
        ok = True
        for low, v in re.findall(r"(min|max)-width ?: ?([\d.]{1,8}[a-z]{0,3})", q) + [
                ("min" if sign == ">" else "max", v)
                for sign, v in re.findall(r"width ?([<>])=? ?([\d.]{1,8}[a-z]{0,3})", q)]:
            n = _px(v)
            if n is not None and (n > 1280 if low == "min" else n < 1280):
                ok = False
        if ok:
            return True
    return False


_SELECTOR_RE = re.compile(
    r"""([a-zA-Z][\w-]*)?((?:[.#][\w\ue021-\ue07e-]+|"""
    r"""\[ ?[\w-]+ ?(?:[~|^$*]?= ?(?:"[^"\]]*"|'[^'\]]*'|[\w-]+) ?)?\])*)\Z""")
_STEP_RE = re.compile(r"""([.#])([\w\ue021-\ue07e-]+)|\[ ?([\w-]+) ?(?:([~|^$*]?)= ?["']?([^"'\]]*?)["']? ?)?\]""")
_STYLE_RE = re.compile(r"<(?:(/?)(style|noscript|script)(?=[\s/>])|!--)", re.I)


class _Sheet:
    """What the page's own <style> elements say about an element."""

    def __init__(self, s):
        self.by, self.attrs = {}, set()
        self.checks = 0                 # work done, for the clock and CHECKS_MAX in parse()
        order = 0
        for head, body in self._rules(_css_plain(self._text(s), True)):
            says = _css_says(body)
            if not says:
                continue
            for sel in head.split(","):
                sel = sel.strip()
                m = _SELECTOR_RE.match(sel) if 0 < len(sel) < 200 else None
                if not m:
                    continue
                order += 1
                self._add((m.group(1) or "").lower(), _STEP_RE.findall(m.group(2)), says, order)

    def _add(self, tag, steps, says, order):
        names = [a + b for a, b, _c, _d, _e in steps if a]
        attrs = [(c.lower(), d, e) for a, _b, c, d, e in steps if not a]
        key = names[0] if names else "[" + attrs[0][0] if attrs else tag
        # a list for one name may not grow without end: every element with it asks each
        rules = self.by.setdefault(key, {})
        same = (tag, tuple(names), tuple(attrs))
        if same not in rules and len(rules) >= RULES_MAX:
            return
        self.attrs.update(a[0] for a in attrs)
        weight = (sum(n[0] == "#" for n in names), sum(n[0] == "." for n in names) + len(attrs), bool(tag))
        have = rules.setdefault(same, {})
        for k, (strong, hides) in says.items():
            if k not in have or strong or not have[k][0][0]:
                have[k] = ((strong, False, weight, order), hides)

    @staticmethod
    def _text(s):
        """The style sheets in the page, not those in comments, scripts and <noscript>."""
        css, size, pos, off = [], 0, 0, False
        while size < CSS_MAX:
            m = _STYLE_RE.search(s, pos)
            if not m:
                break
            pos, name = m.end(), (m.group(2) or "").lower()
            if not name:
                pos = s.find("-->", pos - 2) + 3
                if pos < 3:
                    break
            elif name == "noscript":
                off = not m.group(1)
            elif not m.group(1):
                e = s.find(">", pos)
                if e < 0:
                    break
                end, after = _raw_end(s, name, e + 1)
                if name == "style" and not off and "print" not in s[pos:min(e, pos + 2000)].lower():
                    css.append(s[e + 1:min(end, e + 1 + CSS_MAX)])
                    size += len(css[-1])
                pos = after
        return "\n".join(css)[:CSS_MAX]

    @staticmethod
    def _rules(css):
        open_, last = [], 0
        for m in re.finditer(r"[{};]", css):
            c = m.group(0)
            if c == "{":
                head = " ".join(css[last:m.start()].split())
                if open_ and open_[-1][0] != "in":
                    kind = "skip"
                elif head[:1] == "@":
                    kind = "in" if _applies(head) else "skip"
                else:
                    kind = "rule"
                open_.append((kind, head, m.end()))
            elif c == "}" and open_:
                kind, head, at = open_.pop()
                if kind == "rule":
                    yield head, css[at:m.start()]
            last = m.end()

    def look(self, tag, attrs, but=()):
        """_verdict() for one element, from its own style and the rules that fit
        it, without the properties in `but`; and whether one of _FADES hides."""
        got = {}
        if self.by and self.checks <= CHECKS_MAX:
            names = {"." + c for c in attrs.get("class", "").translate(_SIGNS).split()}
            if attrs.get("id"):
                names.add("#" + attrs["id"].strip().translate(_SIGNS))
            self.checks += len(names)
            for key in [tag, *names, *("[" + a for a in attrs if a in self.attrs)]:
                for (t, need, want), says in self.by.get(key, {}).items():
                    self.checks += 1 + len(need)
                    if self.checks > CHECKS_MAX:
                        break
                    if (not t or t == tag) and names.issuperset(need) and all(
                            self._fits(attrs.get(a), how, v) for a, how, v in want):
                        for k, x in says.items():
                            if k not in got or x[0] > got[k][0]:
                                got[k] = x
        if "style" in attrs:
            for k, (strong, hides) in _css_says(_css_plain(attrs["style"])).items():
                if k not in got or not got[k][0][0] or strong:
                    got[k] = ((strong, True), hides)
        says = {k: x[1] for k, x in got.items() if k not in but}
        return (*_verdict(says), any(says.get(k) for k in _FADES)) if says else (False, 0, 0, False)

    def _fits(self, have, how, want):
        """[a], [a=b], [a~=b], [a|=b], [a^=b], [a$=b], [a*=b]. A long value
        costs more than a short one, and it counts as more."""
        self.checks += 1
        if have is None or self.checks > CHECKS_MAX:
            return False
        if not want:
            return True
        if how == "~" or how == "*":
            self.checks += len(have) >> 4
            return want in (have.split() if how == "~" else have)
        if how == "$":
            return have.endswith(want)
        return have == want or (how == "^" and have.startswith(want)) or (how == "|" and have.startswith(want + "-"))


_PROSE_RE = re.compile(r"(?:(?<![\\A-Za-z])[A-Za-z]{2,}[ ,.;:]+){3}[A-Za-z]{2,}")


def _formula(s):
    """The words behind a formula, when they look like one. Nobody sees them, so
    a sentence in there is not passed on."""
    s = one_line(s[:2000])
    return s if len(s) < 1000 and not _PROSE_RE.search(s) else ""


def parse(s, seconds=PARSE_S, fades=False):
    """A Page from HTML text. One pass, forward only. `fades`: transparent and
    invisible text counts, see read_html()."""
    page, n = Page(), len(s)
    end_by = time.monotonic() + min(PARSE_S, seconds)
    sheet = _Sheet(s)
    keep = _KEEP_ATTRS | sheet.attrs
    # One row per open tag: (tag, node or None inside something dead, and the
    # row numbers that were nearest before it: special, scope, list, table,
    # item, foreign, dead) and `mute`, the inherited ways in which text is unseen.
    rows = [("body", page.root)]
    saved = [None]
    special = scope = lst = table = item = 0
    foreign = dead = -1
    mute = 0
    where = {}                  # tag -> its open row numbers; h1..h6 share "h"
    cur = page.root
    pos = spent = 0
    looks = next_look = 0       # work done: tags, attributes, comparisons with style rules

    def unseen(name, attrs):
        """As _verdict(), with what HTML itself hides."""
        gone, off, on, fade = sheet.look(name, attrs) if "style" in attrs or sheet.by else (False, 0, 0, False)
        if fade:
            page.fades = True
            if fades:
                gone, off, on = sheet.look(name, attrs, _FADES)[:3]
        # (over the limit nobody asked every rule: better a word too few)
        return (gone or name in _DEAD or sheet.checks > CHECKS_MAX or "hidden" in attrs or "popover" in attrs
                or attrs.get("aria-hidden", "").strip().lower() == "true"
                or (name == "dialog" and "open" not in attrs)
                or (name == "button" and not _is_label(attrs, where))), off, on

    def pop_to(i):
        nonlocal special, scope, lst, table, item, foreign, dead, mute, cur
        while len(rows) > i:
            tag = rows.pop()[0]
            special, scope, lst, table, item, foreign, dead, mute = saved.pop()
            where["h" if tag in _HEADING else tag].pop()
        cur = rows[-1][1]

    while True:
        m = _TAG_RE.search(s, pos)
        if cur is not None and not mute:
            t = s[pos:m.start()] if m else s[pos:]
            if t:
                cur.kids.append(unescape(t))
        elif not (dead >= 0 and rows[dead][0] in _DEAD_QUIET) and not any(where.get(k) for k in _QUIET):
            page.unseen += len(s[pos:m.start()].strip() if m else s[pos:].strip())
        if not m:
            break
        pos = m.end()
        spent += 1
        looks += 1
        if looks + spent + sheet.checks >= next_look:
            next_look = looks + spent + sheet.checks + 4096
            if time.monotonic() > end_by:
                page.cut = True
                break
        if spent > PIECES_MAX or sheet.checks > CHECKS_MAX:     # what comes now could be hidden
            page.cut = True
            break
        if m.group(3):                              # <!--
            c = _COMMENT_END_RE.search(s, pos - 2)
            if c and c.group(0) == "--!>" and c.start() < pos:
                c = _COMMENT_END_RE.search(s, pos)
            if not c:
                break
            pos = c.end()
            continue
        if m.group(4):                              # <!doctype, <?x, </ >
            pos = s.find(">", pos) + 1
            if not pos:
                break
            continue
        name = m.group(2).lower()
        if s.startswith(">", pos):
            attrs, shut = {}, False
            pos += 1
        else:
            got = _attrs(s, pos, spent, keep)
            if got is None:                         # the file ends in this tag
                page.cut = page.cut or spent < PIECES_MAX <= spent + n - pos
                break
            attrs, pos, shut, spent = got

        if m.group(1):                              # an end tag
            if name == "br" and cur is not None:
                cur.kids.append(Node("br"))
            open_ = where.get("h" if name in _HEADING else name)
            if not open_:
                continue
            i = open_[-1]
            if name in _POINTS and i >= scope:
                ok = True
            elif name not in _SPECIAL:
                ok = i > special or i == foreign
            elif name in _TABLE_TAGS:
                ok = i >= table
            else:
                ok = i >= (lst if name == "li" else scope)
            if ok:
                pop_to(i)
            continue

        if foreign >= 0 and name in _BREAKOUT:      # HTML ends an <svg> left open
            pop_to(foreign)
        if name in _RAW and foreign < 0:
            end, after = _raw_end(s, name, pos)
            if name == "title" and not page.title:
                page.title = one_line(unescape(s[pos:min(end, pos + 4000)]), TITLE_MAX)
            elif name == "script":
                kind = attrs.get("type", "").lower()
                page.scripts += not kind or "script" in kind or kind == "module"
            elif name == "noscript":
                page.noscript += s[pos:min(end, pos + 2000)] if len(page.noscript) < 8000 else ""
            elif name == "textarea" and cur is not None and not mute:
                cur.kids.append(Node("input", {"type": "text"}))
            elif name == "xmp" and cur is not None and not mute:
                node = Node("pre")
                node.kids.append(s[pos:end])
                cur.kids.append(node)
            pos = after
            if pos < n:
                pos = s.find(">", pos) + 1
                if not pos:
                    break
            continue
        if name in ("html", "body", "head"):
            continue                                # a page that hides its body shows it soon
        if name in _CLOSES_P:
            open_ = where.get("p")
            if open_ and open_[-1] > scope:
                pop_to(open_[-1])
        if name in _VOID:
            if name == "meta":
                key = (attrs.get("property") or attrs.get("name") or "").lower()[:60]
                if key and len(page.meta) < 200:
                    page.meta.setdefault(key, attrs.get("content", "")[:2000])
                if attrs.get("http-equiv", "").lower() == "refresh" and not page.refresh:
                    page.refresh = attrs.get("content", "")[:2000]
            elif name == "base":
                page.base = page.base or attrs.get("href", "")[:2000]
            elif name == "input":
                kind = attrs.get("type", "").strip().lower()
                page.password = page.password or kind == "password"
                if kind != "radio" and attrs.get("inputmode", "").strip().lower() not in ("numeric", "decimal"):
                    kind = "text" if kind in _WRITE else ""     # "how many" is none of these
                if kind == "radio" and "disabled" in attrs:
                    kind = "closed"
                    if len(page.closed) < 1000:
                        page.closed.add(attrs.get("id", "").strip()[:200])
                if kind and cur is not None and not mute:
                    cur.kids.append(Node("input", {"type": kind}))      # nothing to read: see _offers()
            elif cur is not None and name in ("br", "hr", "img"):
                if name == "img":
                    gone, off, on = unseen(name, attrs) if attrs.get("alt") else (True, 0, 0)
                    if gone or (mute | off) & ~on:
                        continue
                cur.kids.append(Node(name, attrs))
            continue
        if name in _HEADING and rows[-1][0] in _HEADING:
            pop_to(len(rows) - 1)
        elif name in ("li", "dd", "dt"):
            for k in (("li",) if name == "li" else ("dd", "dt")):
                open_ = where.get(k)
                if open_ and open_[-1] >= item and open_[-1] >= scope:
                    pop_to(open_[-1])
        elif name in ("rb", "rt", "rp", "rtc"):
            if rows[-1][0] in ("rb", "rt", "rp"):
                pop_to(len(rows) - 1)
        elif name in ("tr", "td", "th", "tbody", "thead", "tfoot", "caption"):
            for k in (("td", "th", "caption") + (() if name in ("td", "th") else ("tr",))
                      + (() if name in ("td", "th", "tr") else ("tbody", "thead", "tfoot"))):
                open_ = where.get(k)
                if open_ and open_[-1] > table:
                    pop_to(open_[-1])
        elif name == "a":
            open_ = where.get("a")
            if open_ and open_[-1] > special:
                pop_to(open_[-1])

        dies, off, on = unseen(name, attrs) if dead < 0 else (False, 0, 0)
        if name == "math" and dead < 0 and not dies and attrs.get("alttext"):
            words = _formula(attrs["alttext"])
            if words:
                if not (mute | off) & ~on:
                    cur.kids.append(" %s " % words)
                dies = True
        if shut and (foreign >= 0 or name in ("svg", "math")):
            continue
        depth = len(rows)
        if dead < 0 and not dies and depth >= DEPTH_MAX:
            continue                                # deeper levels add nothing
        if depth >= DEAD_DEPTH_MAX:
            page.cut = True
            break
        saved.append((special, scope, lst, table, item, foreign, dead, mute))
        if dies:
            dead = depth
        mute = (mute | off) & ~on
        if dead < 0:
            node = Node(name, attrs or None)
            cur.kids.append(node)
        else:
            node = None
        rows.append((name, node))
        cur = node
        where.setdefault("h" if name in _HEADING else name, []).append(depth)
        if name in _SPECIAL:
            special = depth
            if name not in ("address", "div", "p"):
                item = depth
            if name in _SCOPE:
                scope = lst = depth
            elif name in ("ul", "ol"):
                lst = depth
            if name in ("table", "template"):
                table = depth
        elif name in ("svg", "math"):
            foreign = depth
        elif name in _POINTS and foreign >= 0:      # HTML again, closed off from what is outside
            special = scope = lst = item = depth
            foreign = -1
    return page


_PICKS = _set("option radio")
_TABS = _PICKS | {"tab"}


def _is_label(attrs, where):
    """Is this button the heading of a part that folds, a tab, or one of several
    choices (the sizes of a product)? Its words say what the text below is about,
    or what there is. All other buttons are only to be pressed."""
    if where.get("h") or where.get("dt") or where.get("summary"):
        return True
    return ("aria-controls" in attrs or "aria-expanded" in attrs
            or attrs.get("role", "").strip().lower() in _TABS) \
        and not (where.get("nav") or where.get("header"))


# ---------------------------------------------------------------------------
# HTML: which part is the page
# ---------------------------------------------------------------------------
# The share of the page's text that a menu may have and still go.
_OFF_TAGS = {"nav": .5, "footer": .3, "aside": .4, "dialog": .3, "search": .3, "menu": .3}
_OFF_ROLES = {"navigation": .5, "contentinfo": .3, "complementary": .4, "banner": .3, "search": .3,
              "dialog": .3, "alertdialog": .3, "menu": .3, "menubar": .3, "toolbar": .3}
# Text of its own that such a block may have and still go, and what it is called
# in LEFT_NOTE; "" is not counted. More than that is no frame, or nobody knows.
FRAME_MAX, FOOTER_MAX = 300, 1500
TOP_NAV_MAX = 1000                  # a menu in the page's header, with a line about each entry
CHUNK_MIN, LINE_MIN = 40, 15        # a line of text beside the content; the same in a <p>, a list...
SUMMARY_MIN = 200                   # text between the links that makes a menu a list of news
_OFF_KINDS = {
    "nav": (FRAME_MAX, "menus"), "menu": (FRAME_MAX, "menus"), "header": (CHUNK_MIN, ""),
    "form": (FRAME_MAX, "forms"), "footer": (FOOTER_MAX, "the footer"),
    "dialog": (1 << 30, "a window over the page"), "notice": (FRAME_MAX, "notices and adverts"),
    "consent": (1 << 30, "notices and adverts")}
_KIND_OF = {"nav": "nav", "navigation": "nav", "menu": "menu", "menubar": "menu", "toolbar": "menu",
            "search": "form", "form": "form", "footer": "footer", "contentinfo": "footer",
            "header": "header", "banner": "header", "dialog": "dialog", "alertdialog": "dialog"}
# In the content these are often a warning, a quote, a footnote or a signature.
_SOFT = _set("aside footer menu contentinfo banner complementary")
_KEEP_ROLES = _set("note doc-footnote doc-footnotes doc-endnote doc-endnotes doc-tip doc-notice")
# Whole words of a class name ("share-bar" has two). First those that name a list
# of links, then those that name a notice in the frame. "promo", "overlay" and
# the like name a card in a list of news as often: they count for links only.
_OFF_WORDS = _set(
    "breadcrumb breadcrumbs catlinks editsection jumplink menu nav navbar navbox navigation pager "
    "pagination recommendations recommended related share sharebar sharing sidebar skiplink skip "
    "social socials toolbar masthead noprint overlay promo")
_OFF_NOTES = _set(
    "ad ads adslot advert advertisement advertising footer modal newsletter popup signup sponsored subscribe")
_CONSENT_RE = re.compile(r"(?:\A|[\s_-])(?:gdpr|consent)(?:[\s_-]|\Z)|cookies?[_-]?(?:banner|notice|bar|consent|popup"
                         r"|policy|law|message|alert|warning|disclaimer|overlay|modal|dialog|wall)", re.I)
_ALWAYS_OFF_RE = re.compile(r"mw-editsection|onetrust|cybotcookiebot|didomi|usercentrics|cookiebanner"
                            r"|truste-consent", re.I)
# An id is the author's name for a place and, on many sites, for a chapter
# ("cookies", "navigation") or a random word ("mwAds"). Only these count, whole.
_OFF_IDS = _set("breadcrumb breadcrumbs catlinks footer nav navbar navigation sidebar")
_OFF_WORD_TAGS = _set("div section ul ol p table dl header span sup li figure")
H1, HEAD, QUOTE, NOTE, TABLE = 1, 2, 4, 8, 16
# links: to the address over the page's own, to one not below it, to one not below the page's own
OVER, FAR, OUT = 32, 64, 128
# in a form: sizes, colours, kinds of ticket to choose from, as buttons and as
# radio buttons, and a field to write into
PICK, RADIO, WRITE = 256, 512, 1024
PARTS_MAX = 20                      # a guide has no more parts; a longer list is the menu of a site
_MARK_TEXT_RE = re.compile(r"[\[(]?(?:\d{1,3}|[a-z*\u2020\u2021\u00a7]{1,2})[\])]?\Z")
# A small block beside the article that begins like this is a label.
_LABEL_RE = re.compile(r"(?:related|share|advertis|ad\b|sponsored|comments?\b|follow|subscribe|print|save|menu|"
                       r"more\b|read more|sign (?:up|in)|log in|newsletter|tags?\b|topics?\b|search|skip|back to)", re.I)


def _walk(root):
    """[(node, parent's number)] with every parent before its children."""
    out = [(root, -1)]
    i = 0
    while i < len(out):
        for k in out[i][0].kids:
            if type(k) is Node:
                out.append((k, i))
        i += 1
    return out


def _href(node):
    return node.attrs.get("href", "#").strip() if node.tag == "a" and node.attrs else ""


_INDEX_RE = re.compile(r"(?:/(?:index|default))?\.[a-z]{2,5}\Z", re.I)


def _where(url):
    """(the page's site, folder, path, the path over it) for _leads()."""
    try:
        p = urllib.parse.urlsplit(url)
    except ValueError:
        return "", "", "", ""
    path = _INDEX_RE.sub("", p.path.rstrip("/"))
    return "//" + p.netloc.lower(), p.path[:p.path.rfind("/") + 1], path, path[:max(0, path.rfind("/"))]


def _leads(href, at):
    """OVER, FAR and OUT for one link. Plain words only, no urljoin(): a page
    can have 100,000 links."""
    site, folder, path, over = at
    if href[:4] == "http":
        href = href[href.find(":") + 1:]
    if href[:2] == "//":
        if not (href + "/").lower().startswith(site + "/"):
            return FAR | OUT
        href = href[len(site):] or "/"
    elif href[:1] == "?" or ":" in href[:12] or ".." in href:
        return FAR | OUT
    elif href[:1] != "/":
        href = folder + href[2 if href[:2] == "./" else 0:]
    href = _INDEX_RE.sub("", href[:2000].split("#")[0].split("?")[0].rstrip("/"))
    has = 0 if path and href.startswith(path + "/") else OUT
    if over and href == over:
        return has | OVER
    return has if over and href.startswith(over + "/") else has | FAR


def _parts(node):
    """A short list of the parts of the guide that this page belongs to: every
    link leads to an address below the page's own, or below the one over it
    that is in the list too. For a reader it is the way to the rest of the text."""
    return 2 <= node.n <= PARTS_MAX and (not node.has & OUT or node.has & (OVER | FAR) == OVER)


def _measure(root, url=""):
    rows, at = _walk(root), _where(url) if url else None
    marks = set()                                   # the notes that a mark in the text leads to
    for node, _up in rows:
        node.t = node.has = 0
        for k in node.kids:
            if type(k) is str:
                w = k.strip()
                node.t += len(k) if w and len(k) < 3 else len(w)
                if w[:1] in ("*", "\u2020", "\u2021") and len(w) > LINE_MIN:
                    node.has = NOTE
        node.l = node.n = node.a = node.m = 0
        if _href(node)[:1] == "#" and node.kids:
            k = node.kids[0]
            k = k.kids[0] if type(k) is Node and k.kids else k
            if type(k) is str and _MARK_TEXT_RE.match(k.strip()):
                marks.add(_href(node)[1:])
    for node, up in reversed(rows):
        if node.tag == "a" and node.attrs:
            node.a, node.m = node.t, 1
            href = _href(node)
            if href[:1] != "#":
                node.l, node.n = node.t, 1          # a footnote mark is no way out of the page
                if at:
                    node.has |= _leads(href, at)
        elif node.tag in _HEADING:
            node.has |= HEAD | (H1 if node.tag == "h1" and node.l * 2 <= node.t and node.t > 3 else 0)
        elif node.tag == "blockquote":
            node.has |= QUOTE
        elif node.tag == "th":
            node.has |= TABLE
        elif node.tag == "input":
            node.has |= WRITE if node.attrs["type"] == "text" else RADIO
        elif node.tag == "button" and _role(node) in _PICKS:
            node.has |= PICK
        if marks and node.attrs and node.attrs.get("id") in marks and node.a < node.t:
            node.has |= NOTE
        if up >= 0:
            _add_up(rows[up][0], node)
    return rows


def _add_up(p, node):
    p.t += node.t
    p.l += node.l
    p.n += node.n
    p.a += node.a
    p.m += node.m
    p.has |= node.has


def _remove(rows, gone):
    if gone:
        for node, _up in rows:
            if any(id(k) in gone for k in node.kids if type(k) is Node):
                node.kids = [k for k in node.kids if type(k) is str or id(k) not in gone]


def _role(node):
    return node.attrs.get("role", "").strip().lower() if node.attrs else ""


def _linky(node):
    """Mostly links: at least three fifths of its characters."""
    return node.l * 5 >= node.t * 3


def _menu(node):
    """A menu: mostly links, one next to the other. "Note: [A] replaces [B]" is
    none, its words between the links say something."""
    own = node.t - node.a
    return node.a * 5 >= node.t * 3 and (node.m >= 5 or own < LINE_MIN * node.m)


def _named_off(node, inside, cell):
    """Does its name say that it belongs to the frame? "menu" for a list of
    links, "consent", "notice" or "footer" for a text, or "". Inside the content
    only a list of links without a heading of its own does: a class there is as
    often about the subject."""
    a = node.attrs or {}
    cls, own = a.get("class", "")[:400].lower(), a.get("id", "").strip()[:100].lower()
    if not (cls or own) or node.tag not in _OFF_WORD_TAGS:
        return ""
    if _ALWAYS_OFF_RE.search(cls + " " + own):
        return "consent"
    words = set(re.split(r"[\s_-]+", cls))
    if inside:
        return "menu" if (not cell and node.tag not in ("p", "figure") and _linky(node) and not node.has & HEAD
                          and (own in _OFF_IDS or words & (_OFF_WORDS | _OFF_NOTES))) else ""
    if "footer" in words or (own == "footer" and not node.has & HEAD):
        return "footer"
    if _CONSENT_RE.search(cls) or (node.tag != "section" and _CONSENT_RE.search(own)):
        return "consent"
    if words & _OFF_NOTES:
        return "notice"
    return "menu" if _linky(node) and (own in _OFF_IDS or words & _OFF_WORDS) else ""


_PRICE_RE = re.compile(r"[$\u20ac\u00a3\u00a5\u20b9] ?\d|\d ?(?:[$\u20ac\u00a3\u00a5\u20b9]|(?:eur|usd|gbp|chf|kr|z\u0142)\b)", re.I)
_DIGIT_RE = re.compile(r"\d")


def _offers(node, inside):
    """Is this form more than a thing to fill in? In a shop it holds the price,
    the sizes, what is left and when it comes. 2: it stays, because of a price or,
    in the content, a choice or a number. 1: such a form in the content that also
    has a field to write into, as "Was this page helpful?" has: it goes, but is named."""
    if inside and node.has & PICK:
        return 2
    says, todo, looks = inside and bool(node.has & RADIO), [node], 0
    while todo and looks < 1000:                    # forms can stand in forms
        looks += 1
        x = todo.pop()
        if type(x) is Node:
            todo.extend(reversed(x.kids[:1000]))
        elif _PRICE_RE.search(x[:1000]):
            return 2
        elif inside and not says and _DIGIT_RE.search(x[:1000]):
            says = True
    return 0 if not says else 1 if node.has & WRITE else 2


def _off(node, inside, cell, topped, alone=False):
    """(the share of the page that this block may have and still go, which kind
    of frame it is), or (0, ""). `topped`: it stands in the page's header or footer.
    `alone`: nothing on this page says which part is the content."""
    tag, role = node.tag, _role(node)
    if role in _KEEP_ROLES or (tag == "aside" and node.has & QUOTE):
        return 0, ""
    most = max(_OFF_TAGS.get(tag, 0), _OFF_ROLES.get(role, 0))
    menu = _menu(node)
    if most and inside and not menu and (tag in _SOFT or role in _SOFT):
        most = 0                                    # and its name may still say more
    kind = (_KIND_OF.get(role) or _KIND_OF.get(tag, "")) if most else ""
    if tag == "form":
        if not topped and not menu and _offers(node, inside or alone) == 2:
            return 0, ""
        most, kind = .25, "form"
    elif tag == "header" and not inside:
        most, kind = .3, "header"
    if not kind:
        if most and menu:                           # an <aside>
            return (most, "menu") if node.t - node.a < SUMMARY_MIN else (0, "")
        most, kind = .25, _named_off(node, inside, cell)
        if not kind:
            return 0, ""
        if kind == "menu":
            return most, kind
    if menu:
        return most, kind
    if kind == "footer" and tag != "footer" and (topped or _NAME_RE.search((node.attrs or {}).get("class", "")[:400])):
        return 0, ""                                # class="footer__title" is a part of one, and names the rest of it
    room = _OFF_KINDS[kind][0]
    if kind == "nav":                               # in the content: the steps of a guide, a line about each
        room = CHUNK_MIN if inside else TOP_NAV_MAX if topped else room
    if node.t - node.a >= room:
        return 0, ""
    if (kind in ("header", "footer") and node.has & (H1 | NOTE)) or (
            kind not in ("nav", "notice", "consent") and node.has & TABLE):
        return 0, ""
    return most, kind


def _strip_frame(page):
    """Take out menus, footers, cookie notes, share bars and forms, see _off().
    Nothing goes that holds a large share of the page's text: a page whose whole
    content sits in a <form> or in class="modal" keeps it."""
    rows = _measure(page.root, page.url)
    total, gone = max(1, page.root.t), set()
    inside, cell, menu, topped, out = ([False] * len(rows) for _ in range(5))
    menus = 0
    for i, (node, up) in enumerate(rows):
        if up >= 0:
            p = rows[up][0]
            inside[i] = inside[up] or p.tag in ("main", "article") or _role(p) in ("main", "article")
            cell[i] = cell[up] or p.tag in ("td", "th")
            topped[i] = topped[up] or p.tag in ("header", "footer")
            menu[i] = menu[up]
        if not menu[i] and (node.tag == "nav" or _role(node) == "navigation") and node.a * 5 >= node.t * 3:
            menu[i] = True
            menus += node.t
    # A menu goes however large it is, when something else is left: a page that a
    # script fills in later is nothing but its menu.
    alone = total - menus < 200 and not page.scripts
    plain = not any(x.tag in ("main", "article") or _role(x) in ("main", "article") for x, _up in rows)
    for i, (node, up) in enumerate(rows):
        if up >= 0 and out[up]:
            out[i] = True
            continue
        # a quote, a list or a chapter has a footer of its own
        own = inside[i] or (up >= 0 and rows[up][0].tag in ("section", "blockquote", "li", "figure", "td", "dd")
                            and rows[up][0].t > 2 * node.t)
        most, kind = _off(node, own if node.tag == "footer" else inside[i], cell[i], topped[i], plain)
        if kind == "nav" and node.a * 5 >= node.t * 3 and not alone:
            most = 1
        if inside[i] and kind in ("nav", "menu") and page.url and _parts(node):
            most = 0
        # A header or a banner that holds the page's own heading stays.
        if most and node.t <= most * total and not (
                node.has & H1 and node.tag in ("header", "div", "section") and node.l * 2 <= node.t):
            gone.add(id(node))
            out[i] = True
            if kind == "footer":
                where = "" if _menu(node) else _OFF_KINDS[kind][1]
                left = _contact(page, node)
                if where:
                    page.left[where] = page.left.get(where, 0) + left
            else:
                _count(page, _OFF_KINDS[kind][1], node)
                if node.tag == "form" and inside[i] and not topped[i] and _offers(node, True):
                    page.short.add(_OFF_KINDS[kind][1])
        elif node.tag == "footer" and not topped[i]:
            _spell_out(node)
            if not inside[i]:
                _hush(page, node)
    _remove(rows, gone)


# What people ask an assistant for, and what many sites say in their footer
# alone: a time of day, a telephone number, an address for mail.
_FACT_RE = re.compile(
    r"(?<![\d:.])(?:(?:[01]?\d|2[0-4])(?:[:.][0-5]\d)? ?(?:[ap]\.?m\b|uhr\b|h\b|h ?[0-5]\d\b)"
    r"|(?:[01]?\d|2[0-4]):[0-5]\d(?![\d:]| ?min\b))"
    r"|(?<!\d)(?:\+\d{1,3}[ (./-]{0,3}\d|\(\d{2,5}\) ?\d|\d{2,5}[-.]\d{2,4}[-.]\d|0\d{2,4}[ /-]\d)[\d ()/.-]{2,16}\d(?![\d-])"
    r"|[\w.+-]{1,64}@[\w-]{1,60}\.\w", re.I)
_CONTACT_RE = re.compile(r"(?:mailto:([\w.+-]{1,64}@[\w.-]{3,100})(?:\?|\Z)|tel:(\+?[\d ().-]{5,25})\Z)", re.I)
_DAY_RE = re.compile(r"(?:19|20)\d\d[-.]\d\d?[-.]\d|\d\d?[-.]\d\d?[-.](?:19|20)\d\d")
_DATED_RE = re.compile(r"(?<!\d)(?:19|20)\d\d(?!\d)")      # a year right before a time: when the page was changed
# characters: of one line with such a fact, or of all the lines in a small footer; of all
# that the footers of a page add; of a line that comes along; of a line that is a name
FACT_MAX, FACTS_MAX, BESIDE_MAX, NAME_MAX = 400, 2000, 200, 60
FACT_LINKS = 3                      # with more other links than this it is a menu too
FACT_LINES = 1000                   # lines in the footers of a page that are looked at
_GROUPS = _set("table ul ol dl address")
_OLD_RE = re.compile(r"\u00a9|\(c\)|copyright|all rights reserved|alle rechte vorbehalten", re.I)
_NAME_RE = re.compile(r"(?:\A|[\s_-])(?:title|heading|headline)(?:[\s_-]|\Z)", re.I)
# "Mon-Fri 9:00-17:00" does not say of what
_DAYS_RE = re.compile(
    r"\b(?:(?:mon|tue|tues|wed|wednes|thu|thur|thurs|fri|sat|satur|sun)(?:day)?s?|(?:mon|diens|donners|frei|sams|sonn)tags?"
    r"|mittwochs?|mo|di|mi|do|fr|sa|so|lun|mar|mer|jeu|ven|sam|dim|to|till?|until|and|from|bis|und|von|uhr"
    r"|[ecmp][sd]t|gmt|utc|ces?t|bst)\b", re.I)


def _tells(s):
    """Does it hold such a fact? "Last edited on 10 May 2030, at 11:17" does not."""
    for m in _FACT_RE.finditer(s[:4000]):
        if _DAY_RE.match(m.group(0)):
            continue
        if m.group(0)[-3:-2] != ":" or not _DATED_RE.search(s[max(0, m.start() - 24):m.start()]):
            return True
    return False


def _spell_out(foot):
    """Write the address behind "Write to us" and the number behind "Call" after
    these words, when the footer does not say them anyway."""
    all_, asked = _words(foot).lower(), 0
    digits = re.sub(r"\D", "", all_)
    for x, _up in _walk(foot):
        m = _reaches(x)
        if m and asked < 50:
            asked += 1
            at = m.group(1) or m.group(2).strip()
            if at.lower() not in all_ and (m.group(1) or re.sub(r"\D", "", at)[-6:] not in digits):
                x.kids.append((" (%s)" if x.t else "%s") % at)


def _reaches(node):
    """A link to write to or to call, as a match."""
    return _CONTACT_RE.match(urllib.parse.unquote(_href(node)[:200])) if node.tag == "a" else None


class _Line:
    """One line of a footer. `level`: it is a name for what follows (1 to 6 as
    in <h1>, 7 for a <dt>). `many`: a run of lines with links, seen as one."""
    __slots__ = ("node", "box", "fact", "level", "menu", "many", "old", "known", "quiet")

    def __init__(self, node, box, sure, quiet):
        _measure(node)
        self.node, self.box, self.many = node, box, False
        inside = _walk(node)
        text, ways = _words(node), [x for x, _up in inside if _reaches(x)]
        tells = _tells(_words(node, False))
        if ways and not tells and node.n - len(ways) > FACT_LINKS and _menu(node):
            node.kids = [k for x in ways for k in (x, " ")]     # the rest of the line is a menu
            _measure(node)
        self.fact = bool(sure or ways or tells or _tells(text))
        self.menu = not self.fact and _menu(node)
        self.old = not self.fact and bool(_OLD_RE.search(text))
        # does it say itself what the number is?
        self.known = "@" in text or bool(re.search(r"[^\W\d_]{3,}", _DAYS_RE.sub(" ", _FACT_RE.sub(" ", text))))
        self.quiet = any(id(x) in quiet for x, _up in inside)
        self.level = 0 if self.fact or self.old else (
            int(node.tag[1]) if node.tag in _HEADING else 7 if node.tag in ("dt", "summary")
            else 6 if node.t <= NAME_MAX and _bold(node) else 0)


def _bold(node):
    """Nothing but bold words, or a class that calls it a title."""
    while True:
        if node.attrs and _NAME_RE.search(node.attrs.get("class", "")[:400]):
            return True
        kids = [k for k in node.kids if (k.strip() if type(k) is str else k.t)]
        if len(kids) != 1 or type(kids[0]) is str:
            return False
        node = kids[0]
        if node.tag in ("b", "strong"):
            return True


def _lines(foot, quiet, most):
    """The lines of a footer from top to bottom, the boxes they stand in, as
    [node, number of the box around it, first line, line after the last], and
    whether these are all. Words right inside a box get a node of their own."""
    rows = _walk(foot)
    split, block = [False] * len(rows), set()       # there is a block in it; it is one, or there is
    for i in range(len(rows) - 1, -1, -1):
        node, up = rows[i]
        if split[i] or node.tag in _BLOCK or node.tag in ("td", "th"):
            block.add(id(node))
            if up >= 0:
                split[up] = True
    split = {id(node) for (node, _up), x in zip(rows, split) if x}
    lines, boxes, todo = [], [], [(foot, -1, False)]
    while todo:
        node, up, sure = todo.pop()
        if node is None:
            boxes[up][3] = len(lines)
            continue
        if id(node) not in split or node.tag in _HEADING or node.tag == "dt" or (
                node.tag == "tr" and node.t <= FACT_MAX and node.n <= FACT_LINKS):
            x = _Line(node, up, sure or node.tag == "address", quiet)
            if not node.t and not x.fact:
                continue
            if x.menu and lines and lines[-1].menu and lines[-1].box == up:
                lines[-1].many = True
                continue
            if len(lines) >= most:
                break
            lines.append(x)
            continue
        kids, run = [], None
        for k in node.kids:
            if type(k) is Node and id(k) in block:
                kids.append(k)
                run = None
                continue
            if run is None:
                run = Node("div")
                kids.append(run)
            run.kids.append(k)
        node.kids = kids
        todo.append((None, len(boxes), False))
        sure = sure or node.tag == "address" or bool(_reaches(node))
        todo.extend((k, len(boxes), sure) for k in reversed(kids))
        boxes.append([node, up, len(lines), None])
    for x in boxes:
        x[3] = len(lines) if x[3] is None else x[3]
    return lines, boxes, not todo


def _wider(boxes, box, a, b):
    """The next box around the lines a to b that holds more than these."""
    while box >= 0 and boxes[box][2] >= a and boxes[box][3] <= b:
        box = boxes[box][1]
    return box


def _names(lines, boxes):
    """{number of a line that is a name: the lines after it that it is for}.
    They end with its box: the name of one column says nothing about the next."""
    out, heads = {}, [i for i, x in enumerate(lines) if x.level]
    for n, i in enumerate(heads):
        box = _wider(boxes, lines[i].box, i, i + 1)
        end = boxes[box][3] if box >= 0 else i + 1
        for j in heads[n + 1:]:
            if j >= end:
                break
            if lines[j].level <= lines[i].level and not (lines[i].level == 7 and lines[j - 1].level == 7):
                end = j                             # two <dt> in a row name the same
                break
        out[i] = range(i + 1, end)
    return out


def _beside(lines, boxes, names, i):
    """(the lines that belong to the fact in line `i`, whether all came along);
    None for a bare number of which nothing says what it is."""
    x, a, b, box = lines[i], i, i + 1, lines[i].box
    k = box
    while k >= 0:                                   # a list or a table stays together
        node, up, first, end = boxes[k]
        if node.tag in _GROUPS:
            if not any(0 < y.level < 7 for y in lines[first:end]):
                a, b, box = first, end, k
            break
        k = up
    over = max((j for j, to in names.items() if i in to), default=-1)       # the nearest name
    named = x.known or over >= 0 or any(y.known and not y.old for y in lines[a:i])
    got, all_ = set(range(a, b)), True
    box, top = _wider(boxes, box, a, b), a
    if box >= 0 and not named:                      # "Live chat" in a box, the hours in the next one
        k, up, j = box, box, a
        while up >= 0:
            while j > boxes[up][2] and lines[j - 1].fact and not lines[j - 1].known:
                j -= 1
            if j > boxes[up][2]:
                if up == k or j - boxes[up][2] == 1:
                    box, top = up, j
                break
            up = boxes[up][1]
    if box >= 0:
        before, j = [], top - 1
        while j >= boxes[box][2] and not lines[j].level:
            before.append(j)
            j -= 1
        if j >= boxes[box][2] and i in names[j]:
            got.update(before)
        else:                                       # no heading: the short lines right over it
            for n, j in enumerate(before):
                y = lines[j]
                if y.fact or y.old or y.node.t > (NAME_MAX if named or n else BESIDE_MAX) or (
                        y.menu and (n or y.many or y.node.m != 1)):
                    break
                got.add(j)
                named = True
                if y.menu:                          # "Berlin", a link to the page of that shop
                    break
        for j in range(b, boxes[box][3]):
            if lines[j].level:
                break
            got.add(j)
    if not named:
        return None
    if over >= 0:                                   # what else stands under this name
        rest = [j for j in names[over] if j not in got and not (lines[j].level or lines[j].old or lines[j].menu)]
        if sum(lines[j].node.t for j in rest) <= FACT_MAX:
            got.update(rest)
        else:
            all_ = False
    for j in list(got):
        y = lines[j]
        if y.level or y.old or (y.menu and not (j < a and y.node.m == 1 and not y.many)):
            got.discard(j)
        elif y.node.t > (FACT_MAX if y.fact else BESIDE_MAX):
            got.discard(j)
            all_ = False
    return got, all_


def _hush(page, foot):
    """Take the words that only a screen reader says out of a footer, also out of
    one that stays: nobody sees them, see _drop_spoken(). (The places in a line
    where such a word stood, "Fax" where others see a sign; how many characters)."""
    quiet, went, off = set(), 0, []
    for node, up in _walk(foot):
        off.append((up >= 0 and off[up]) or node.tag in ("main", "article"))
        if not off[-1] and not node.has & H1 and _spoken(node):
            off[-1] = True
            went += node.t - node.a
            if node.tag not in _BLOCK and re.search(r"[^\W\d_]", _words(node)):
                quiet.add(id(node))
            node.kids = []
    page.unseen += went
    return quiet, went


def _contact(page, foot):
    """What a footer that goes says about hours, numbers and addresses, in
    page.facts, and how many characters outside links stay left out. A bare
    "9:00-17:00" is worse than nothing: it could be the other shop's. So a small
    footer stays whole but for its menus, and of a larger one each such line
    stays with the names over it, the list or table it is in, and the lines up
    to the next name ("Closed on Sunday"). When one of these cannot come along,
    or nothing says what a number is, the note at the end says that text is missing."""
    _spell_out(foot)
    quiet, went = _hush(page, foot)
    own = foot.t - foot.a - went
    if page.looks < 1 or page.room < 1:
        page.short.add("the footer")
        return own
    lines, boxes, done = _lines(foot, quiet, page.looks)
    page.looks -= len(lines)
    if not any(x.fact for x in lines):
        return own
    names, keep, short = _names(lines, boxes), set(), not done
    says = [i for i, x in enumerate(lines) if not (x.level or x.menu or x.old)]
    if sum(lines[i].node.t for i in says) <= min(FACT_MAX, page.room):
        facts = [i for i, x in enumerate(lines) if x.fact]
        one = facts[-1] - facts[0] < len(facts)     # one group of them: of whom is no question
        keep.update(says)
        for i in facts:
            got = None if one else _beside(lines, boxes, names, i)
            if got:
                keep |= got[0]
            elif not one:
                keep.discard(i)
                short = True
        for i, x in enumerate(lines[:-1]):          # "Berlin", a link to the page of that shop
            if x.menu and not x.many and x.node.m == 1 and lines[i + 1].fact and lines[i + 1].box == x.box:
                keep.add(i)
    else:
        room = page.room
        for i, x in enumerate(lines):
            if not x.fact or i in keep:
                continue
            got = _beside(lines, boxes, names, i) if x.node.t <= FACT_MAX else None
            if got is None:
                short = True
                continue
            new = got[0] - keep
            size = sum(lines[j].node.t for j in new)
            if size > room:
                short = True
                break
            room -= size
            keep |= new
            short = short or not got[1]
    for i, x in enumerate(lines):
        if x.quiet and x.fact and not x.known:
            keep.discard(i)
            short = True
    keep.update([i for i, to in names.items() if any(j in keep for j in to)])
    if short:
        page.short.add("the footer")
    page.room -= sum(lines[i].node.t for i in keep)
    held = {id(lines[i].node) for i in keep}
    for node, _up, _a, _b in reversed(boxes):       # without all the rest
        node.kids = [k for k in node.kids if id(k) in held]
        if node.kids:
            held.add(id(node))
    if keep:
        page.facts.append(foot)
    return max(0, own - sum(lines[i].node.t - lines[i].node.a for i in keep))


# Class names that every kit uses for words that only a screen reader says. Its
# style sheet is a file of its own, so parse() cannot know that nobody sees them.
_SPOKEN_RE = re.compile(r"(?:\A|\s)(?!not-)(?:[\w-]{1,30}-)?(?:sr-only|visually-hidden|screen-reader-text)(?=\s|\Z)")
_SHOWN_RE = re.compile(r"(?:\A|\s)(?:sm|md|lg|xl):not-sr-only(?=\s|\Z)")


def _spoken(node):
    cls = node.attrs.get("class", "")[:400].lower() if node.attrs else ""
    return bool(cls and _SPOKEN_RE.search(cls) and not _SHOWN_RE.search(cls))


def _drop_spoken(page, rows, heart):
    """Take out such words outside `heart`, the marked content; True when some
    went. In the content they stay: "N/a" in a cell, the stars of a review and,
    in many shops, the only price that is not aria-hidden stand in them."""
    gone, safe, way = set(), [False] * len(rows), set()
    at = next((i for i, (node, _up) in enumerate(rows) if node is heart), -1)
    while at >= 0:                                  # what the heart stands in stays with it
        way.add(at)
        at = rows[at][1]
    for i, (node, up) in enumerate(rows):
        safe[i] = (up >= 0 and safe[up]) or node is heart or node.tag in ("main", "article")
        if safe[i] or i in way or not node.attrs or node.has & H1:
            continue
        if _spoken(node):
            safe[i] = True                          # counted once
            gone.add(id(node))
            page.unseen += node.t - node.a
    _remove(rows, gone)
    return bool(gone)


def _count(page, where, node):
    """Remember text that is left out and is no menu."""
    if where and not _menu(node):
        page.left[where] = page.left.get(where, 0) + node.t - node.a


def _edge_menus(pick):
    """Long lists of nearly nothing but links at the very start or end of a
    block that no <main> or <article> marks as the content: a menu that does
    not say so. In the middle of a text such a list belongs to it."""
    gone, lost = set(), 0
    for back in (False, True):
        node = pick
        while node is not None:
            kids = [k for k in node.kids if (k.strip() if type(k) is str else k.t)]
            node = None
            for k in reversed(kids) if back else kids:
                if type(k) is str:
                    break
                if k.tag in ("ul", "ol", "div", "section", "dl") and k.n >= 10 and k.l >= .8 * k.t \
                        and k.l < 30 * k.n and not k.has & HEAD:
                    if id(k) not in gone:
                        gone.add(id(k))
                        lost += k.t
                    continue
                node = k if k.tag in ("div", "section") else None
                break
    return gone if lost <= .35 * pick.t else set()


def choose(page, end_by=float("inf")):
    """The node that holds what the page says.

    First its heart:
    1. <main> (or role=main), and the one <article> in it, when it holds at
       least 250 characters and a quarter of the text.
    2. Else the smallest block that still holds four fifths of the running
       text. Running text = characters outside links, so a menu weighs nothing.
    3. When that leaves less than 250 characters of a page that has more, the
       whole body.
    With 2 and 3 long lists of links at its two ends go too.
    Then everything around the heart that has text of its own, see _around()."""
    root = page.root
    _strip_frame(page)
    rows = _measure(root, page.url)
    total = root.t
    pick = None

    def biggest(tag, role=""):
        best = None
        for node, _up in rows:
            if node.tag == tag or (role and _role(node) == role):
                if best is None or node.t > best.t:
                    best = node
        return best

    main, article = biggest("main", "main"), biggest("article")
    if main is not None and main.t >= 250 and main.t * 4 >= total:
        pick = main
    else:
        main = None
    if article is not None and article.t >= 250 and article.t * 2 >= (pick or root).t:
        if pick is None or any(k is article for k, _u in _walk(pick)):
            pick = article
    marked, lead = pick is not None, None
    if not marked:
        pick, need = root, .8 * (root.t - root.l)
        while need > 0:
            down = next((k for k in pick.kids if type(k) is Node and k.t - k.l >= need), None)
            if down is None or down.tag not in _BLOCK | _set("td th span"):
                break
            if down.tag in ("p", "pre", "table", "tr", "tbody", "ul", "ol", "li", "blockquote"):
                break
            lead = _titled(pick, down, page.title) or lead
            pick = down
    if pick.t < 250 and total >= 2 * max(1, pick.t):
        pick, marked, lead = root, False, None

    if not marked:
        _remove(_walk(pick), _edge_menus(pick))
    elif _drop_spoken(page, rows, main or pick):
        rows = _measure(root, page.url)
    return _around(page, rows, pick, main, lead, end_by)


# inside one of these a text is not taken apart
_WHOLE = _set("p table ul ol dl pre blockquote figure tr h1 h2 h3 h4 h5 h6 address details")
# and these say themselves that they hold text
_TEXTS = _WHOLE | _set("aside")


_LINE = {}                      # the attributes of a block that chunks() made itself


def _around(page, rows, pick, main, lead, end_by):
    """`pick` with the blocks around it that have text of their own, in the
    page's order. In <main> all of them stay but menus and labels; elsewhere
    those with a line of text, and in a list of news its headings too. When the
    time is over, `pick` alone."""
    at = next((i for i, (k, _u) in enumerate(rows) if k is pick), -1)
    if at < 0:
        return pick
    way = {id(pick)}
    while rows[at][1] >= 0:
        at = rows[at][1]
        way.add(id(rows[at][0]))
    way.discard(id(pick))

    def chunks(node, near):
        """The blocks right inside `node`, last one first; words and inline tags
        between two blocks are one block together."""
        out, line = [], None
        for k in node.kids:
            if type(k) is Node and (k.tag in _BLOCK or k.tag in ("td", "th") or k.t > 200
                                    or k is pick or k is lead or id(k) in way):
                out.append((k, near))
                line = None
                continue
            if line is None:
                line = Node("div", _LINE)
                out.append((line, near))
            line.kids.append(k)
            if type(k) is Node:
                _add_up(line, k)
            else:
                line.t += len(k.strip())
        return reversed(out)

    kept, todo, looks = [], [(page.root, 0)], 0     # 1: in a list of news, 2: in <main>
    while todo:
        node, near = todo.pop()
        looks += 1
        if looks & 255 == 0 and time.monotonic() > end_by:
            page.cut = True
            return pick
        own = node.t - node.a
        if node is pick or node is lead:
            kept.append(node)
        elif id(node) in way:
            todo.extend(chunks(node, 2 if near or node is main else 0))
        elif near == 2 and (node.has & TABLE or (page.url and _parts(node))):
            kept.append(node)
        elif _menu(node) and (node.tag not in _WHOLE or own < min(SUMMARY_MIN, LINE_MIN * node.m)):
            if own >= min(SUMMARY_MIN, LINE_MIN * node.m):      # headlines with a summary each
                if node.attrs is _LINE:                         # taken apart it would be itself again
                    kept.append(node)
                else:
                    todo.extend(chunks(node, near or 1))
            elif node.tag == "footer" or _role(node) == "contentinfo":
                _contact(page, node)
        elif _label(node):
            continue
        elif own >= (1 if near == 2 or (near and node.tag in _HEADING) else
                     LINE_MIN if near or node.tag in _TEXTS else CHUNK_MIN) \
                or node.has & (TABLE | NOTE) or (node.has & H1 and not pick.has & H1):
            kept.append(node)
        else:
            _count(page, "small blocks around the main part", node)
    if len(kept) == 1:
        return kept[0]
    both = Node("div")
    both.kids = kept
    for k in kept:
        _add_up(both, k)
    both.n = pick.n + (lead.n if lead is not None else 0)       # they decide which addresses are shown
    return both


def _words(node, links=True):
    """Its text on one line, on request without the words of links."""
    out, todo = [], [node]
    while todo:
        x = todo.pop()
        if type(x) is str:
            out.append(x)
        elif links or x.tag != "a":
            todo.extend(reversed(x.kids))
    return one_line(" ".join(out))


def _label(node):
    """A few words that name a part of the frame, or no words at all."""
    if node.t > CHUNK_MIN or node.has & TABLE:
        return False
    text = _words(node)
    return not re.search(r"\w", text) or (not re.search(r"\d", text) and bool(_LABEL_RE.match(text)))


def _titled(parent, down, title):
    """The block next before `down` when it is small and repeats the title: the
    head of a discussion, with who wrote it and when."""
    before = None
    for k in parent.kids:
        if k is down:
            break
        if type(k) is Node and k.t:
            before = k
    if before is None or before.t > 600 or before.t - before.l < 10:
        return None
    words = (one_line(k) for node, _u in _walk(before) for k in node.kids if type(k) is str)
    return before if any(len(w) >= 10 and w in title for w in words) else None


# ---------------------------------------------------------------------------
# HTML: writing it down
# ---------------------------------------------------------------------------
_BR = "\x02"                    # cannot come from a page: clean() takes it out
_WORDLESS_LINKS = _set("edit link permalink")
_GAP_TAGS = _set("span a time button")
MANY_LINKS = 60
MARKS_MAX = 10
COLS_MAX = 1000


def link_to(base, href):
    """A whole http(s) address, or "" when the link leads nowhere useful."""
    href = (href or "").strip()
    if not href or href[0] == "#" or len(href) > 2000:
        return ""
    try:
        p = urllib.parse.urlsplit(urllib.parse.urljoin(base, href))
        if p.scheme not in ("http", "https") or not p.hostname or "@" in p.netloc:
            return ""
        b = urllib.parse.urlsplit(base)
        if p.fragment and (p.netloc, p.path, p.query) == (b.netloc, b.path, b.query):
            return ""
        url = urllib.parse.urlunsplit(p)
    except ValueError:
        return ""
    if _HIDDEN_RE.search(url):
        return ""
    url = urllib.parse.quote(url, safe="%/:?#[]@!$&'*+,;=~-._")       # not ( and )
    return url if len(url) <= 500 else ""


class _Writer:
    """Text blocks with the marks of the lists and quotes they stand in."""

    def __init__(self, base, many=False, flat=False, end_by=None, closed=()):
        self.base, self.many, self.flat = base, many, flat
        self.end_by = end_by or time.monotonic() + PARSE_S
        self.host = urllib.parse.urlsplit(base).hostname or ""
        self.out, self.size = [], 0
        self.buf = []
        self.marks = []         # [first line, other lines, used], MARKS_MAX at most
        self.deeper = 0         # open ones beyond that, which get no mark
        self.lists = []         # [ordered, number]
        self.head = 0
        self.link = None        # [address, start in buf, blocks written before]
        self.blocks = 0
        self.tight = False
        self.card = False       # the last block was a line of the link that is still open
        self.seen = set()
        self.full = False
        self.small = {}         # "code" and "sup": the outermost open one
        self.bare = 0           # links whose address was left out to save room
        self.near = self.gap = False
        self.closed = closed    # see Page
        self.last = ""          # "option" or "label": the choice that ended right before this

    # -- blocks ----------------------------------------------------------
    def put(self, lines, close=False):
        """`close`: right under the last one. The price in a card belongs to the
        name over it, not to the name of the next card."""
        in_list = any(m[0] != m[1] for m in self.marks)
        if self.out and not (in_list and self.tight) and not close:
            self.out.append("".join(m[1] for m in self.marks if m[0] == m[1] and m[2]).rstrip())
        lead = "".join(m[1] if m[2] else m[0] for m in self.marks)
        for m in self.marks:
            m[2] = True
        for i, line in enumerate(lines):
            if i == 1:
                lead = "".join(m[1] for m in self.marks)
            row = (lead + line).rstrip()
            self.out.append(row)
            self.size += len(row) + 1
            if self.size > TEXT_MAX:
                break
        self.tight, self.card = in_list, False
        self.blocks += 1
        if self.size > TEXT_MAX:
            self.full = True

    def mark(self, first, other):
        if len(self.marks) < MARKS_MAX:
            self.marks.append([first, other, False])
        else:
            self.deeper += 1

    def flush(self):
        if not self.buf:
            return
        if self.head or self.flat:
            self.buf.append(" ")
            return
        k = self.link
        if k and k[0] and k[2] == self.blocks and 0 < k[1] <= len(self.buf):
            # a block begins inside a link: what stands before the link is not a part of it
            rest, self.buf, self.link = self.buf[k[1]:], self.buf[:k[1]], None
            self.flush()
            self.buf, self.link = rest, [k[0], 0, self.blocks, k[3]]
        s = "".join(self.buf)
        self.buf = []
        lines = [_SPACE_RE.sub(" ", x).strip() for x in s.split(_BR)]
        lines = [x for x in lines if x]
        if not lines:
            return
        k = self.link
        if k and k[0]:                      # a link around whole blocks: on the first
            lines[0] = "[%s](%s)" % (lines[0], k[0])
            self.seen.add(k[0])
            k[0] = ""
        inside = self.link is not None
        self.put(lines, inside and self.card and self.link[2] != self.blocks and len(lines[0]) < 200)
        self.card = inside

    # -- links -----------------------------------------------------------
    def useful(self, url, text, alone):
        """Is the address worth its room? Once per address. On a page full of
        links only those that lead to another site or stand alone on their line."""
        if not url or url in self.seen or not re.search(r"\w", text):
            return False
        if not self.many or alone or (urllib.parse.urlsplit(url).hostname or "") != self.host:
            return True
        self.bare += 1
        return False

    def before(self, i, past_blank=False):
        """The last piece of the line in front of place `i`. It looks back over a
        few empty pieces only, or a line full of them would be read over and over."""
        for k in range(i - 1, max(-1, i - 40), -1):
            if self.buf[k].strip() if past_blank else self.buf[k]:
                return self.buf[k]
        return ""

    def between(self, x):
        """A space between two neighbours that the page sets apart by its style
        ("4.7 out of 5." and "342 ratings"), but not inside a word: neither for a
        single letter nor in a script that writes without spaces."""
        last = self.before(len(self.buf))
        a, b, was = last[-1:], x[0], last.strip()
        if a.isalnum() and _PRICE_RE.match(x):      # "Adult" and "$20"
            self.buf.append(" ")
            return
        if not b.isalnum() or not (a.isalnum() or a in ".)") or a >= "\u0590" or b >= "\u0590":
            return
        if (len(was) == 1 and was.isalpha()) or (len(x.strip()) == 1 and b.isalpha()):
            return
        if a == "." and not re.search(r"[^\W\d].* ", was[-200:]):    # "json." and "dump", "12." and "99"
            return
        self.buf.append(" ")

    def end_link(self, node):
        k, self.link = self.link, None
        if k is None or k[2] != self.blocks or k[1] > len(self.buf):
            return
        text = one_line("".join(self.buf[k[1]:]).replace(_BR, " "))
        raw = "".join(self.buf[k[1]:])
        if not text:
            return
        href = (node.attrs or {}).get("href", "").strip()
        if href[:1] == "#" and len(text) <= 40:         # a mark, or a way around this page
            if text.lower().strip("[]") in _WORDLESS_LINKS or not re.search(r"[\w*\u2020\u2021]", text) \
                    or re.match(r"(?:skip|jump) to |skip (?:contents|navigation|menu)\Z", text, re.I):
                del self.buf[k[1]:]
            elif text.isdigit() and len(text) <= 3 and not re.search(r"(?:\A|[\s\[(%s])\Z" % _BR,
                                                                      self.before(k[1])[-1:]):
                self.buf[k[1]:] = ["[" + text + "]"]    # "in 2020" and note 1 is not "in 20201"
            return
        alone = not self.before(k[1], past_blank=True)
        if self.useful(k[0], text, alone):
            self.seen.add(k[0])
            self.buf[k[1]:] = [" " if raw[:1].isspace() else "",
                               text if text in (k[0], k[0].rstrip("/"))
                               else "[%s](%s)" % (text, k[0]),
                               " " if raw[-1:].isspace() else ""]

    # -- the walk ----------------------------------------------------------
    def run(self, root):
        todo, looks = [(root, 0)], 0
        while todo and not self.full:
            x, leave = todo.pop()
            looks += 1
            if looks & 1023 == 0 and time.monotonic() > self.end_by:
                self.full = True
            if type(x) is str:
                x = clean(x)
                if x:
                    if self.gap and "code" not in self.small:
                        self.between(x)
                    self.near = self.gap = False
                    self.last = self.last if x.isspace() else ""
                    self.buf.append(x)
                continue
            if leave:
                self.leave(x)
                continue
            if self.enter(x):
                todo.append((x, 1))
                todo.extend((k, 0) for k in reversed(x.kids))
        self.flush()
        return self

    def enter(self, node):
        """True: go on with the children."""
        tag = node.tag
        if tag == "input":
            return False
        if tag == "button" and _role(node) in _PICKS:
            self.pick(node)
            return False
        if tag == "label" and self.last == "label":
            self.apart()
        self.gap = self.gap or (self.near and tag in _GAP_TAGS)
        self.near = False
        if tag == "br":
            self.buf.append(" " if self.head or self.flat else _BR)
            return False
        if tag == "img":
            a = node.attrs
            if re.search(r"math|tex\b|latex", a.get("class", ""), re.I) and _formula(a["alt"]):
                self.buf.append(" %s " % _formula(a["alt"]))
            return False
        if tag == "pre" and not (self.flat or self.head):
            self.flush()
            self.pre(node)
            return False
        if tag == "table" and not (self.flat or self.head):
            self.flush()
            if self.table(node):
                return False
        if tag in _BLOCK or tag in ("td", "th"):
            self.flush()
            if self.flat or self.head:
                return True
            if tag in _HEADING:
                self.head = int(tag[1])
            elif tag in ("ul", "ol", "menu", "dir"):
                self.lists.append([tag == "ol", 0])
                self.tight = self.tight and bool(self.marks)
            elif tag == "li":
                at = self.lists[-1] if self.lists else [False, 0]
                at[1] += 1
                first = "%d. " % at[1] if at[0] else "- "
                self.mark(first, " " * len(first))
            elif tag == "blockquote":
                self.mark("> ", "> ")
        elif tag == "a":
            if self.link is None:
                href = (node.attrs or {}).get("href", "")
                self.link = [link_to(self.base, href), len(self.buf), self.blocks, node]
        elif tag in ("code", "kbd", "samp", "tt", "sup"):
            self.small.setdefault("sup" if tag == "sup" else "code", (node, len(self.buf), self.blocks))
        elif tag == "rt":                           # how a word is said, over the word
            self.buf.append("(")
        return True

    def leave(self, node):
        tag = node.tag
        self.near, self.gap = tag in _GAP_TAGS, False
        if tag == "label":
            of = (node.attrs or {}).get("for", "").strip()[:200]
            if (of and of in self.closed) or any(
                    type(k) is Node and k.tag == "input" and k.attrs["type"] == "closed" for k in node.kids):
                self.buf.append(" (not available)")
            self.last = tag
        if tag in _BLOCK or tag in ("td", "th"):
            if self.flat:
                self.flush()
                return
            if tag in _HEADING and self.head:
                if tag != "h%d" % self.head:
                    return
                level, self.head = self.head, 0
                k = self.link
                text = one_line("".join(self.buf).replace(_BR, " "))
                self.buf = []
                if text:
                    if k and k[0]:
                        text = "[%s](%s)" % (text, k[0])
                        self.seen.add(k[0])
                        k[0] = ""
                    self.put(["#" * level + " " + text])
                return
            self.flush()
            if self.head:
                return
            if tag in ("ul", "ol", "menu", "dir"):
                if self.lists:
                    self.lists.pop()
                if not self.lists:
                    self.tight = False
            elif tag in ("li", "blockquote"):
                if self.deeper:
                    self.deeper -= 1
                elif self.marks:
                    self.marks.pop()
        elif tag == "a":
            if self.link and self.link[3] is node:
                if self.link[2] != self.blocks:
                    self.flush()            # the rest of a link around blocks, not the next one's
                self.end_link(node)
        elif tag in ("code", "kbd", "samp", "tt", "sup"):
            kind = "sup" if tag == "sup" else "code"
            if self.small.get(kind, (None,))[0] is not node:
                return                              # inside another one
            _node, at, blocks = self.small.pop(kind)
            if blocks != self.blocks or at > len(self.buf):
                return
            raw = "".join(self.buf[at:])
            text = one_line(raw.replace(_BR, " "))
            if tag == "sup":                        # 10^6, but 1st
                if text.lstrip("-\u2212+").isdigit() and len(text) <= 6 \
                        and self.before(at)[-1:].isalnum():
                    self.buf[at:] = ["^", text]
            elif text and "`" not in text and self.link is None:
                self.buf[at:] = [" " if raw[:1].isspace() else "", "`" + text + "`",
                                     " " if raw[-1:].isspace() else ""]

        elif tag == "rt":
            if self.buf and self.buf[-1] == "(":
                self.buf.pop()
            else:
                self.buf.append(")")

    def apart(self):
        """Between two choices: a line for each; in a cell or a heading a stroke."""
        self.buf.append(" / " if self.head or self.flat else _BR)

    def pick(self, node):
        """One of the sizes or colours to choose from."""
        text = self.cell(node)
        if not text:
            return
        a = node.attrs
        if "disabled" in a or a.get("aria-disabled", "").strip().lower() == "true":
            text += " (not available)"
        if self.last == "option" or not (self.head or self.flat):
            self.apart()
        else:
            self.buf.append(" ")
        self.buf += [text, " " if self.head or self.flat else _BR]
        self.last, self.near, self.gap = "option", False, False

    def pre(self, node):
        """A block of code or of set lines, as it stands."""
        parts, todo, lang = [], [(node, 0)], ""
        while todo:
            x, leave = todo.pop()
            if type(x) is str:
                parts.append(clean(x))
            elif x.tag == "br":
                parts.append("\n")
            elif leave:
                if parts and not parts[-1].endswith("\n"):
                    parts.append("\n")
            else:
                if not lang and x.attrs:
                    m = re.search(r"\b(?:language|lang|highlight-source)-([A-Za-z0-9+#]{1,20})",
                                  x.attrs.get("class", ""))
                    lang = m.group(1).lower() if m else ""
                if x is not node and x.tag in _BLOCK:
                    todo.append((x, 1))
                todo.extend((k, 0) for k in reversed(x.kids))
        text = "".join(parts).strip("\n")
        if not text.strip():
            return
        ticks = max([2] + [len(t) for t in re.findall(r"`{3,}", text)]) + 1
        self.put(["`" * ticks + lang] + text.split("\n") + ["`" * ticks])

    def table(self, node):
        """Rows as | a | b |. False for a table that only places blocks on the
        page (one column, a table inside it, a cell with a long text)."""
        rows, todo, cells, caption = [], [node], [], None
        while todo:
            x = todo.pop()
            if type(x) is str:
                continue
            if x.tag == "table" and x is not node:
                return False
            if x.tag == "tr":
                cells = []
                rows.append(cells)
            elif x.tag in ("td", "th"):
                if x.t > 600 or not rows:
                    return False
                cells.append(x)
                todo.extend(k for k in reversed(x.kids) if type(k) is Node)
                continue
            elif x.tag == "caption":
                caption = x
                continue
            elif x.tag == "pre":
                return False
            todo.extend(reversed(x.kids))
        rows = [r for r in rows if r]
        if not rows or max(len(r) for r in rows) < 2 \
                or (node.attrs or {}).get("role") in ("presentation", "none"):
            return False
        if caption is not None:
            text = self.cell(caption)
            if text:
                self.put([text])
        lines, first = [], True
        for r in rows:
            if self.full:
                break
            texts = []
            self.full = len(r) > COLS_MAX or time.monotonic() > self.end_by
            for c in r[:COLS_MAX]:
                texts.append(self.cell(c).replace("|", "\\|"))
                span = (c.attrs or {}).get("colspan", "")
                if span.isascii() and span.isdigit() and len(span) < 3:
                    texts += [""] * min(int(span) - 1, 20)
            if not any(texts):
                continue
            lines.append("| " + " | ".join(texts) + " |")
            if first and all(c.tag == "th" for c in r):
                lines.append("|" + " --- |" * len(texts))
            first = False
        if lines:
            self.put(lines)
        return True

    def cell(self, node):
        w = _Writer(self.base, self.many, True, self.end_by, self.closed)
        w.seen = self.seen
        node_tag, node.tag = node.tag, "x"      # its own edge is not a block
        try:
            w.run(node)
        finally:
            node.tag = node_tag
        self.bare += w.bare
        self.full = self.full or w.full
        return one_line("".join(w.buf).replace(_BR, " "))

    def text(self):
        return re.sub(r"\n{3,}", "\n\n", "\n".join(self.out)).strip("\n")


_CHALLENGE_RE = re.compile(r"(?:just a moment|attention required|checking your browser|"
                           r"client challenge|verify(?:ing)? (?:that )?you are (?:a )?human|are you a robot|"
                           r"access denied|security check)", re.I)
_SHELL_ID_RE = re.compile(r"(?:root|app|main-app|app-root|__next|__nuxt|___gatsby|svelte)\Z", re.I)
# a place that a script fills in later: these words alone, or nothing in a block with such a name
_WAIT_RE = re.compile(r"(?:loading|please wait)[ .\u2026]*\Z", re.I)
_WAIT_NAME_RE = re.compile(r"(?:\A|[\s_-])(?:spinner|loader|loading)(?:[\s_-]|\Z)", re.I)
_WAIT_ID_RE = re.compile(r"js-(?:[\w-]{0,60}-)?app\Z", re.I)


def _waits(node):
    if node.t > 20 or node.tag in ("a", "img"):
        return False
    if any(type(k) is str and len(k) < 80 and _WAIT_RE.match(k.strip()) for k in node.kids):
        return True
    a = node.attrs if node.t < 1 else None
    return bool(a and (_WAIT_NAME_RE.search(a.get("class", "")[:400]) or _WAIT_ID_RE.match(a.get("id", ""))))


def _raw_file(url):
    """Where a code host keeps the file that its page shows, or ""."""
    p = urllib.parse.urlsplit(url)
    m = re.match(r"/([^/]+/[^/]+)/blob/(.+)\Z", p.path)
    if p.hostname == "github.com" and m:
        return "https://raw.githubusercontent.com/%s/%s" % m.groups()
    if "/-/blob/" in p.path:
        return urllib.parse.urlunsplit((p.scheme, p.netloc, p.path.replace("/-/blob/", "/-/raw/", 1), "", ""))
    return ""


def _title(page, h1, base, end_by):
    """The page's title; not the bare name of the site when it says more elsewhere."""
    site = page.meta.get("og:site_name", "").strip().lower()
    head = one_line(_Writer(base, end_by=end_by).cell(h1), TITLE_MAX) if h1 is not None else ""
    if page.title and page.title.lower() != site:
        return page.title
    return one_line(page.meta.get("og:title", ""), TITLE_MAX) or head or page.title


def read_html(s, url, seconds=PARSE_S):
    """The text of an HTML page. Some pages are transparent as a whole until
    their scripts have run. When nothing else is left, such a page is read as
    those scripts would show it, and the answer says so."""
    end_by = time.monotonic() + min(PARSE_S, seconds)
    page = parse(s, (end_by - time.monotonic()) * 2 / 3)
    try:
        return _read_html(page, url, end_by)
    except Unreadable as e:
        if not page.fades or str(e) not in (SAY_BROWSER, SAY_EMPTY):
            raise
        try:
            out = _read_html(parse(s, (end_by - time.monotonic()) * 2 / 3, True), url, end_by)
        except Unreadable:
            raise e from None
        return dict(out, text=out["text"] + "\n\n" + FADES_NOTE)


def _read_html(page, url, end_by):
    base = url
    if page.base:
        try:
            b = urllib.parse.urljoin(url, page.base)
            if urllib.parse.urlsplit(b).scheme in ("http", "https"):
                base = b
        except ValueError:
            pass
    _measure(page.root)
    seen_all = page.root.t
    shell = any(k.attrs and _SHELL_ID_RE.match(k.attrs.get("id", "")) and k.t < 40
                for k, _u in _walk(page.root))
    waits = page.scripts and any(_waits(k) for k, _u in _walk(page.root))
    h1 = next((k for k, _u in _walk(page.root) if k.tag == "h1" and k.t > 1), None)
    page.url = url
    pick = choose(page, end_by)
    w = _Writer(base, many=pick.n > MANY_LINKS, end_by=end_by, closed=page.closed).run(pick)
    text = w.text()
    if h1 is not None and text and not any(k is h1 for k, _u in _walk(pick)):
        head = one_line(_Writer(base, end_by=end_by).cell(h1))
        if head and head not in (re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", x) for x in
                                 re.findall(r"^#{1,6} (.*)", text[:2000], re.M)):
            text = "# %s\n\n%s" % (head, text)
    title = _title(page, h1, base, end_by)

    words = len(_SPACE_RE.sub("", text))
    if words < 600 and _CHALLENGE_RE.search(title) and page.scripts:
        raise Unreadable(SAY_ROBOT)
    if words < 800 and page.password:
        raise Unreadable(SAY_SIGN_IN)
    if words < 200 and page.refresh:
        m = re.match(r"\s*(\d{1,4})[\d.]{0,9}\s*[;,]\s*(?:url\s*=\s*)?[\"']?([^\"'\s>]+)", page.refresh, re.I)
        to = link_to(url, m.group(2)[:5000]) if m and int(m.group(1)) <= 10 else ""
        if to and to != url:
            raise Onward(to)
    # What it says itself, without the menu words that may still be there.
    says = words if page.root.t < 1 else min(words, _own_words(pick))
    raw = _raw_file(url)
    if says < 200 and page.scripts and (
            raw or shell or says < 40 or re.search(r"javascript|\bjs\b", page.noscript, re.I)
            or re.search(r"(?:enable|requires?|needs?|turn on)\W+(?:\w+\W+){0,3}javascript",
                         text, re.I)):
        raise Unreadable(SAY_RAW % raw if raw else SAY_BROWSER)
    if not words:
        raise Unreadable(SAY_BROWSER if seen_all or page.scripts else SAY_EMPTY)
    more = {}
    for key, names in (("published", ("article:published_time", "date", "dc.date")),
                       ("description", ("description", "og:description"))):
        for nm in names:
            v = one_line(page.meta.get(nm, ""), 400)
            if v:
                more[key] = v
                break
    for x in page.facts:
        fact = _Writer(base, end_by=end_by).run(x).text()
        if fact and fact not in text:
            text += "\n\n" + fact
    if w.bare:
        text += "\n\n" + LINKS_NOTE % pick.n
    if waits and says < 200:
        text += "\n\n" + PARTLY_NOTE
    for where in page.short:
        page.left[where] = max(100, page.left.get(where, 0))
    left = sum(page.left.values())
    if left >= LEFT_MIN or page.short:
        text += "\n\n" + LEFT_NOTE % (_about(left), " and ".join(
            sorted(page.left, key=lambda w: -page.left[w])[:2]))
    if page.unseen >= LEFT_MIN and page.unseen * (2 if page.unseen < HIDDEN_MIN else 10) >= words:
        text += "\n\n" + HIDDEN_NOTE % _about(page.unseen)
    return dict(more, title=title, text=text, kind="html", cut=page.cut or w.full)


def _about(n):
    return "{:,}".format(round(n, -2))


def _own_words(pick):
    """Characters outside links, and in links long enough to be a headline."""
    n = 0
    for node, _up in _measure(pick):
        if node.tag == "a" and node.l >= 25:
            n += node.l
    return n + pick.t - pick.l


# ---------------------------------------------------------------------------
# feeds, JSON, plain text
# ---------------------------------------------------------------------------
def _summary(s, url, end_by):
    """The text of a feed's summary, which may be HTML."""
    if "<" in s or "&" in s:
        s = _Writer(url, flat=True, end_by=end_by).run(
            parse(s[:200_000], end_by - time.monotonic()).root)
        s = "".join(s.buf).replace(_BR, " ")
    return one_line(s, SUMMARY_MAX)


class _Stop(Exception):
    pass


def read_feed(body, url, seconds=PARSE_S):
    """RSS or Atom as a list of items; None when the XML is no feed. A document
    type with entities or attributes of its own is refused: a few lines of it can
    grow to gigabytes, or give every element 30,000 attributes. No feed needs one."""
    from xml.parsers import expat
    end_by = time.monotonic() + min(PARSE_S, seconds)
    p = expat.ParserCreate()
    p.buffer_text = True
    st = {"root": "", "item": None, "items": [], "head": {}, "path": [], "text": []}
    want = {"title": "title", "link": "link", "pubdate": "date", "published": "date",
            "updated": "date", "date": "date", "description": "summary", "summary": "summary",
            "content": "summary", "encoded": "summary", "subtitle": "summary"}

    def start(name, attrs):
        if time.monotonic() > end_by:
            raise _Stop
        tag = name.rsplit(":", 1)[-1].lower()
        if not st["root"]:
            st["root"] = tag
            if tag not in ("rss", "feed", "rdf"):
                raise _Stop
        st["path"].append(tag)
        if tag in ("item", "entry") and st["item"] is None:
            st["item"] = {}
        into = st["head"] if st["item"] is None else st["item"]
        if tag == "link" and attrs.get("href") and attrs.get("rel", "alternate") == "alternate":
            into.setdefault("link", attrs["href"])
        st["text"] = []

    def data(s):
        if len(st["text"]) < 5000:
            st["text"].append(s)

    def end(name):
        tag = name.rsplit(":", 1)[-1].lower()
        path = st["path"]
        parent = path[-2] if len(path) > 1 else ""
        path.pop()
        if tag in ("item", "entry") and st["item"] is not None:
            st["items"].append(st["item"])
            st["item"] = None
            if len(st["items"]) >= FEED_ITEMS:
                raise _Stop
        elif tag in want and parent in ("item", "entry", "channel", "feed"):
            into = st["head"] if st["item"] is None else st["item"]
            text = "".join(st["text"]).strip()
            if text:
                into.setdefault(want[tag], text)
        st["text"] = []

    def refuse(*_a):
        raise Unreadable("This feed is built in a way the page reader does not open. "
                         "Read the site's own page instead")

    p.StartElementHandler, p.EndElementHandler, p.CharacterDataHandler = start, end, data
    p.EntityDeclHandler = p.AttlistDeclHandler = refuse
    cut = False
    try:
        p.Parse(body, True)
    except _Stop:
        cut = True
    except expat.ExpatError:
        cut = True                  # broken from here on: what came before it counts
    except (ValueError, LookupError):       # an alphabet it does not know
        return None
    if st["root"] not in ("rss", "feed", "rdf") or not (st["items"] or st["head"]):
        return None
    head = st["head"]
    title = _summary(head.get("title", ""), url, end_by)
    out = ["# " + title] if title else []
    if head.get("summary"):
        out.append(_summary(head["summary"], url, end_by))
    for it in st["items"]:
        if time.monotonic() > end_by:
            cut = True
            break
        name = _summary(it.get("title", ""), url, end_by) or "(no title)"
        to = link_to(url, it.get("link", ""))
        row = ["## [%s](%s)" % (name, to) if to else "## " + name]
        if it.get("date"):
            row.append(one_line(it["date"], 60))
        text = _summary(it.get("summary", ""), url, end_by)
        if text and text != name:
            row.append(text)
        out.append("\n".join(row))
    if not out:
        return None
    return {"title": one_line(title, TITLE_MAX), "text": "\n\n".join(out), "kind": "feed", "cut": cut}


def read_json(s):
    """JSON with two spaces a level; as it stands when it is too large, too
    deep or not JSON after all."""
    cut = False
    if len(s) <= JSON_PRETTY_MAX:
        try:
            parts, size = [], 0
            for x in json.JSONEncoder(indent=2, ensure_ascii=False).iterencode(json.loads(s)):
                parts.append(x)
                size += len(x)
                if size > TEXT_MAX:
                    cut = True
                    break
            s = "".join(parts)
        except (ValueError, RecursionError):
            pass
    return {"title": "", "text": clean(s), "kind": "json", "cut": cut}


_MAGIC = ((b"%PDF", "a PDF"), (b"PK\x03\x04", "an archive or an office document"),
          (b"\x89PNG", "a picture"), (b"\xff\xd8\xff", "a picture"), (b"GIF8", "a picture"),
          (b"\x1f\x8b", "an archive"), (b"\xd0\xcf\x11\xe0", "an office document"),
          (b"ID3", "a sound file"), (b"OggS", "a sound file"), (b"\x00\x00\x00", "a media file"),
          (b"7z\xbc\xaf", "an archive"), (b"Rar!", "an archive"), (b"\x7fELF", "a program"),
          (b"MZ\x90", "a program"), (b"\xcf\xfa\xed\xfe", "a program"),
          (b"SQLite format", "a database"))
_KINDS = (("image/svg", ""), ("image/", "a picture"), ("audio/", "a sound file"),
          ("video/", "a film"), ("font/", "a font"),
          ("application/zip", "an archive"), ("application/gzip", "an archive"),
          ("application/x-tar", "an archive"), ("application/msword", "an office document"),
          ("application/vnd.openxml", "an office document"),
          ("application/vnd.ms-", "an office document"),
          ("application/epub", "an e-book"))
_TEXT_TYPES = _set("application/javascript application/x-javascript application/ecmascript "
                   "application/yaml application/x-yaml application/toml application/sql "
                   "application/x-sh application/rtf application/x-tex application/x-ndjson "
                   "application/graphql")


def looks_binary(body, codec_16=False):
    head = body[:4096]
    if head.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)) or codec_16:
        return False
    return b"\0" in head or sum(c < 32 and c not in b"\t\n\r\x0c\x1b" for c in head) * 20 > len(head)


def refuse_type(content_type):
    """Raise Unreadable when the header alone says that this is no text."""
    kind = (content_type or "").split(";")[0].strip().lower()
    if kind in ("application/pdf", "application/x-pdf"):
        raise Unreadable(SAY_PDF)
    for lead, what in _KINDS:
        if kind.startswith(lead) and what:
            raise Unreadable(SAY_FILE % what)


def _first_tag(lead):
    """`lead` from its first tag on, past blanks, <?xml ... ?> and comments. A
    loop and not a pattern: one pattern for all of this takes for ever on a long
    run of comments."""
    at = 0
    while True:
        while lead[at:at + 1].isspace():
            at += 1
        if lead.startswith(b"<!--", at):
            end = lead.find(b"-->", at)
        elif lead.startswith(b"<?xml", at):
            end = lead.find(b">", at) - 2
        else:
            return lead[at:]
        if end < at:
            return b""
        at = end + 3


def read(body, content_type, url, seconds=PARSE_S):
    """What the page says, or Unreadable."""
    refuse_type(content_type)
    kind = (content_type or "").split(";")[0].strip().lower()
    for mark, what in _MAGIC:
        if body.startswith(mark):
            raise Unreadable(SAY_PDF if what == "a PDF" else SAY_FILE % what)
    if looks_binary(body, "utf-16" in (content_type or "").lower()):
        raise Unreadable(SAY_FILE % "not text")
    if not body.strip():
        raise Unreadable(SAY_EMPTY)
    lead = body[:2048].lstrip(b"\xef\xbb\xbf \t\r\n").lower()
    first = _first_tag(lead)
    is_html = kind in ("text/html", "application/xhtml+xml") or (
        kind in ("", "application/octet-stream", "application/xml", "text/xml")
        and re.match(rb"<(?:!doctype html|html|head|body)\b", first) is not None)
    is_json = kind == "application/json" or kind.endswith("+json") or (
        kind in ("", "application/octet-stream") and lead[:1] in (b"{", b"["))
    is_xml = not is_html and (kind in ("application/xml", "text/xml") or kind.endswith("+xml")
                              or (lead.startswith(b"<?xml") and kind != "text/plain"))
    if is_html and re.match(rb"<(?:rss|feed|rdf:rdf)[\s>]", first):
        is_html, is_xml = False, True               # a feed under the wrong name
    out = None
    if is_xml:
        out = read_feed(body, url, seconds)
    if out is None and is_html:
        out = read_html(decode(body, content_type), url, seconds)
    if out is None and is_json:
        out = read_json(decode(body, content_type))
    if out is None:
        if not (kind.startswith("text/") or is_xml or kind in _TEXT_TYPES
                or kind in ("", "application/octet-stream")):
            raise Unreadable(SAY_FILE % (
                kind if re.match(r"[a-z0-9.+-]{1,30}/[a-z0-9.+-]{1,60}\Z", kind) else "an unknown kind"))
        text = clean(decode(body, content_type)).strip("\n")
        m = re.match(r"(?:---\n(?:.*\n){0,20}?title:[ \t]*[\"']?(.+?)[\"']?|#[ \t]+(.+?)[ \t#]*)(?:\n|\Z)",
                     text[:4000])
        out = {"title": one_line(m.group(1) or m.group(2), TITLE_MAX) if m else "", "text": text,
               "kind": "xml" if is_xml else "text", "cut": False}
    if len(out["text"]) > TEXT_MAX:
        out["text"], out["cut"] = out["text"][:TEXT_MAX], True
    if not out["text"].strip():
        raise Unreadable(SAY_EMPTY)
    return out


def finish(out):
    """What read() gave, as the model may see it. Hermes does this itself and not
    the program that read the page: no answer gets round it. Both rules come
    before the cut, because they make the text longer."""
    out = dict(out)
    for k in ("text", "title", "description", "published"):
        if k in out:
            out[k] = calm(neutralise(out[k]))
    if len(out["text"]) > TEXT_MAX:
        text, out["cut"] = out["text"][:TEXT_MAX], True
        at = text.rfind("<", TEXT_MAX - 60)         # the cut must not make a mark of "<tool_calling"
        out["text"] = text if at < 0 else text[:at]
    if out["cut"]:
        out["text"] = out["text"].rstrip() + "\n\n" + CUT_NOTE
    return out


# ---------------------------------------------------------------------------
# the program (see __init__.py, "the reader, in a program of its own")
# ---------------------------------------------------------------------------
def _limits(wall, memory):
    """Ends that macOS itself sees to, also while a pattern holds Python's lock
    and also when Hermes is gone: a clock, processor time, memory, no other
    program started, no core, and no byte written to a file. That last one is no
    wall: a new file can still be made and an old one emptied by opening it, and
    nothing here stops the program from reading files or opening connections."""
    import resource
    import signal
    signal.signal(signal.SIGALRM, signal.SIG_DFL)
    signal.pthread_sigmask(signal.SIG_UNBLOCK, [signal.SIGALRM, signal.SIGXCPU])
    signal.setitimer(signal.ITIMER_REAL, wall + .5)
    for what, most in (("CPU", int(wall) + 2), ("CORE", 0), ("FSIZE", 0), ("NPROC", 0), ("NOFILE", 32)):
        try:
            resource.setrlimit(getattr(resource, "RLIMIT_" + what), (most, most))
        except (OSError, ValueError):
            pass
    # Address space. Only a second fence behind Hermes, which measures the memory
    # in use: some Pythons reserve much more than they use (hence four times as
    # much here), and a part of what they reserve early does not count. macOS takes
    # no limit under what is mapped already, some 400 GB of shared libraries, so
    # look for the lowest it takes.
    low, high, hard = 0, 1 << 50, resource.getrlimit(resource.RLIMIT_AS)[1]
    while high - low > 1 << 20:
        at = (low + high) // 2
        try:
            resource.setrlimit(resource.RLIMIT_AS, (at, hard))
            high = at
        except (OSError, ValueError):
            low = at
    try:
        resource.setrlimit(resource.RLIMIT_AS, (high + 4 * memory,) * 2)
    except (OSError, ValueError):
        pass


def _end_with_hermes():
    """Nothing more comes on stdin, but it stays open for as long as Hermes lives."""
    import signal
    try:
        while os.read(0, 4096):
            pass
    except OSError:
        pass
    os.kill(os.getpid(), signal.SIGKILL)


def main(argv):
    """argv: seconds, bytes of memory. stdin: a line of JSON {type, url, length},
    then the page. stdout: one JSON object, the page or {"no": sentence},
    {"onward": address}, {"broken": name of the error}."""
    import threading
    wall = float(argv[1])
    _limits(wall, int(argv[2]))
    source = open(0, "rb", closefd=False)
    ask = json.loads(source.readline(100_000))
    body = source.read(ask["length"])
    if len(body) != ask["length"]:
        return
    threading.Thread(target=_end_with_hermes, daemon=True).start()
    try:
        out = read(body, ask["type"], ask["url"], min(PARSE_S, wall * .6))
    except Onward as e:
        out = {"onward": e.to}
    except Unreadable as e:
        out = {"no": str(e)}
    except Exception as e:
        out = {"broken": type(e).__name__}
    try:                                            # to end with an error is to blame this program, not the page
        data = json.dumps(out, ensure_ascii=False).encode("utf-8", "replace")
    except Exception as e:
        data = json.dumps({"broken": type(e).__name__}).encode()
    with open(1, "wb", closefd=False) as f:
        f.write(data)


if __name__ == "__main__":
    main(sys.argv)
    os._exit(0)
