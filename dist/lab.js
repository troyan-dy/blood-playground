(()=>{var P={"server/api.blood":`namespace playground

priv const PING: u32 = 1
priv const QUERY: u32 = 2
priv const ECHO: u32 = 3
priv const FIB: u32 = 4
priv const RECURSIVE: u32 = 5
priv const PRIMES: u32 = 6
priv const HEALTH: u32 = 7
priv const SEGMENT: u32 = 8
priv const STATIC: u32 = 100

priv fn query_echo(req: http.Request) -> http.Response {
    let query = std.text.from_utf8_slice(req.query()) ?? return bad_query()
    let pairs = http.parse_query_pairs(query) ?? return bad_query()
    http.Response.ok(http.Form.get_cloned(pairs, "message") ?? "")
}

priv fn bad_query() -> http.Response {
    http.Response.error_json(400, "bad_encoding", "Expected a UTF-8 URL")
}

priv fn path_echo(req: http.Request) -> http.Response {
    let segment = req.param(0) ?? return bad_query()
    let message = ""
    std.url.decode_segment(segment, mut message) ?? return bad_query()
    http.Response.ok(move message)
}

priv fn echo_bytes(req: http.Request) -> http.Response {
    let body = req.body_bytes()
    let bytes = std.bytes.Bytes.with_capacity(body.len())
    bytes.push_bytes(body)
    http.Response.bytes(200, std.bytes.Bytes.into_vec(move bytes))
}

@derive(std.Json)
priv struct Term {
    pub n: u64
    // JSON clients can lose precision above 2^53. Keep every digit.
    pub value: str
    pub algorithm: str
}

@derive(std.Json, Copy)
priv struct Primes {
    pub limit: u64
    pub count: u64
}

priv fn bad_number(limit: u64) -> http.Response {
    http.Response.error_json(400, "out_of_range", "Expected an integer in 0..$limit")
}

priv fn compute(req: http.Request) -> http.Response {
    let cap: u64 = match req.route_id { RECURSIVE => 32, PRIMES => 1_000_000, _ => 93 }
    let raw = req.param(0) ?? return bad_number(cap)
    let n = std.num.parse_u64(raw) ?? return bad_number(cap)
    if n > cap { return bad_number(cap) }
    if req.route_id == PRIMES {
        return http.Response.json(200, Primes { limit: n, count: count_primes(n) })
    }
    let slow = req.route_id == RECURSIVE
    let value = if slow { recursive(n) } else { fibonacci(n) }
    let algorithm = if slow { "recursive" } else { "iterative" }
    http.Response.json(200, Term { n, value: "$value", algorithm })
}

priv layer Site: http.App needs { std.sys.Fs } {
    fn routes(mut b: http.RouterBuilder) fails { http.RouteConflict } {
        b.add(.Get, "/ping", PING)?
        b.add(.Get, "/echo", QUERY)?
        b.add(.Get, "/echo/{message}", SEGMENT)?
        b.add(.Post, "/echo", ECHO)?
        b.add(.Get, "/fib/{n}", FIB)?
        b.add(.Get, "/fib/recursive/{n}", RECURSIVE)?
        b.add(.Get, "/primes/{limit}", PRIMES)?
        b.add(.Get, "/health", HEALTH)?
        let assets = files()
        for i in 0..assets.len() {
            b.add(.Get, assets[i].0, STATIC + i.to_u32())?
        }
    }

    fn handle(mut req: http.Request) -> http.Response {
        if http.unmatched_response(req) is .Some(answer) { return answer }
        match req.route_id {
            PING => http.Response.ok("pong")
            QUERY => query_echo(req)
            SEGMENT => path_echo(req)
            ECHO => echo_bytes(req)
            FIB | RECURSIVE | PRIMES => compute(req)
            HEALTH => http.Response.ok(r#"{"ok":true,"runtime":"Blood","version":"0.0.26"}"#)
                .with_content_type("application/json")
            _ => asset(req.route_id - STATIC)
        }
    }
}
`,"server/work.blood":`namespace playground

// Hold F(n-1) and F(n) so even the last representable term never needs F(94).
priv fn fibonacci(n: u64) -> u64 {
    if n < 2 { return n }
    let previous: u64 = 0
    let current: u64 = 1
    for _ in 1..n {
        let next = previous + current
        previous = current
        current = next
    }
    current
}

// Intentionally exponential. The HTTP handler rejects n > 32 before calling it.
@inline(never)
priv fn recursive(n: u64) -> u64 {
    if n < 2 { n } else { recursive(n - 1) + recursive(n - 2) }
}

// Each flag stands for the odd number 2*i+1. Two is counted separately.
priv fn count_primes(limit: u64) -> u64 {
    if limit < 2 { return 0 }
    let composite = Vec.filled<u8>(limit / 2 + 1, 0)
    let p: u64 = 3
    while p * p <= limit {
        if composite[p / 2] == 0 {
            let j = p * p
            while j <= limit {
                composite[j / 2] = 1
                j += 2 * p
            }
        }
        p += 2
    }
    let count: u64 = 1
    for i in 1..=(limit - 1) / 2 {
        count += 1 - composite[i].to_u64()
    }
    count
}
`,"server/main.blood":`namespace playground

pub fn main() fails { std.sys.IoError, http.RouteConflict } {
    provide { std.sys.Host, Site } {
        let docker = (std.sys.Env.var("PLAYGROUND_DOCKER") ?? "") == "1"
        let bind = if docker { http.ANY_ADDR } else { http.LOOPBACK }
        let listener = http.listen_on(bind, 8787)?
        defer { std.sys.Net.close(move listener) ?? () }
        let signals = std.sys.Signals.open([.Int, .Term])?
        defer signals.close() ?? ()
        std.sys.Stdio.eprintln("Blood Playground  http://127.0.0.1:8787/  /lab  /pool")
        let config = http.Config { max_body: 1_048_576, idle_ms: 30_000, read_progress_ms: 5000 }
        let options = http.ServeOptions { config, max_conns: 1024 }
        http.serve_on_signals(listener, signals, options, { _ => .Continue })?
    }
}
`,"server/preview.blood":`namespace playground

// GitHub Pages has no socket listener. Run the same http.App in memory,
// using the library's loopback transport. Only the text console uses this
// export. The native POST /echo handler still accepts arbitrary bytes.
@export("pulse_dispatch")
pub fn preview(post: bool, path: [u8], payload: [u8], mut output: [u8]) -> u32 {
    if path.len() > 7300 || payload.len() > 8192 { return 0 }
    let target = std.text.from_utf8_slice(path) ?? return 0
    let body = std.text.from_utf8_slice(payload) ?? return 0
    provide { std.sys.MemFs, Site } {
        let method: http.Method = if post { .Post } else { .Get }
        let response = http.call(method, target, "", body)
        let bytes = response.body.as_bytes()
        if bytes.len() > output.len() || bytes.len() > 65535 { return 0 }
        for i in 0..bytes.len() { output[i] = bytes[i] }
        // Keep the response status and exact byte count in a single word.
        (response.status.to_u32() << 16) | bytes.len().to_u32()
    }
}
`,"server/bench.blood":`namespace playground

// Microbenchmarks isolate the arithmetic and allocation costs from HTTP.
pub fn bench_fib(mut b: std.perf.Bencher) -> u64 {
    let n: u64 = 93
    let result: u64 = 0
    while b.step() { result = fibonacci(n.black_box()).black_box() }
    result
}

pub fn bench_recursive(mut b: std.perf.Bencher) -> u64 {
    let n: u64 = 30
    let result: u64 = 0
    while b.step() { result = recursive(n.black_box()).black_box() }
    result
}

pub fn bench_sieve(mut b: std.perf.Bencher) -> u64 {
    let limit: u64 = 100_000
    let result: u64 = 0
    while b.step() { result = count_primes(limit.black_box()).black_box() }
    result
}
`,"server/api_tests.blood":`namespace playground

priv fn as_text(r: http.Response) -> str {
    std.text.from_utf8_slice(r.body.as_bytes()) ?? ""
}

test "echo preserves UTF-8, plus and arbitrary bytes" {
    provide { std.sys.MemFs, Site } {
        assert as_text(http.call(.Get, "/ping")) == "pong"
        assert as_text(http.call(.Get, "/echo?message=%D0%94+%2B+X")) == "\u0414 + X"
        assert as_text(http.call(.Get, "/echo/a+b%20c")) == "a+b c"
        assert as_text(http.call(.Post, "/echo", "", "\u041A\u0430\u043D\u0442\\n0")) == "\u041A\u0430\u043D\u0442\\n0"
        assert http.call(.Post, "/echo").body.len() == 0
    }
}

test "CPU endpoints produce exact results and reject excessive work" {
    provide { std.sys.MemFs, Site } {
        assert as_text(http.call(.Get, "/fib/93")).contains("12200160415121876738")
        assert as_text(http.call(.Get, "/fib/recursive/10")).contains("55")
        assert as_text(http.call(.Get, "/primes/100")).contains(r#""count":25"#)
        for url in ["/fib/-1", "/fib/94", "/fib/recursive/33", "/fib/100000000000000000000", "/primes/1000001", "/primes/abc"] {
            assert http.call(.Get, url).status == 400
        }
    }
}

test "router distinguishes unknown paths and unsupported methods" {
    provide { std.sys.MemFs, Site } {
        assert http.call(.Get, "/package.lock").status == 404
        assert http.call(.Post, "/ping").status == 405
        std.sys.Fs.make_dir_all("web")?
        std.sys.write_text("web/index.html", "home")?
        assert as_text(http.call(.Get, "/")) == "home"
    }
}

test "static-site adapter sends requests through the same HTTP handlers" {
    let output = Vec.filled<u8>(1024, 0)
    let reply = preview(false, "/fib/10", "", mut output.items.slice_mut(0, 1024))
    assert reply >> 16 == 200
    let n = (reply & 65535).to_u64()
    assert std.text.from_utf8_slice(output.view_of()[0..n])?.contains("55")
    let echoed = preview(true, "/echo", "snow", mut output.items.slice_mut(0, 1024))
    assert echoed == (200 << 16) + 4
    assert std.text.from_utf8_slice(output.view_of()[0..4])? == "snow"
    let limited = preview(false, "/fib/94", "", mut output.items.slice_mut(0, 1024))
    assert limited >> 16 == 400
}
`};var t=e=>document.getElementById(e);var K={snow:'<path d="m2 19 7-14 4 8 3-6 6 12ZM6 11l3 2 2-1.5"/>',pulse:'<path d="M1 12h5l4-9 4 18 4-9h5"/>',waves:'<path d="M2 6q2.5 3 5 0t5 0 5 0 5 0M2 12q2.5 3 5 0t5 0 5 0 5 0M2 18q2.5 3 5 0t5 0 5 0 5 0"/>',left:'<path d="m15 6-6 6 6 6"/>',right:'<path d="m9 6 6 6-6 6"/>',arrow:'<path d="M3 12h17m-7-7 7 7-7 7"/>',sound:'<path d="M3 9h4l5-4v14l-5-4H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',mute:'<path d="M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6"/>',expand:'<path d="M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"/>',collapse:'<path d="M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6"/>',keys:'<rect x="1.5" y="5" width="21" height="14" rx="2.5"/><path d="M5 9h.1m3.3 0h.1m3.4 0h.1m3.4 0h.1m3.3 0h.1M5 12h.1m3.3 0h.1m3.4 0h.1m3.4 0h.1m3.3 0h.1M8 15h8"/>',enter:'<path d="M20 5v10H4m5 5-5-5 5-5"/>',flag:'<path d="M5 22V3m0 1c5-4 9 4 15 0v10c-6 4-10-4-15 0"/>',camera:'<rect x="2" y="6" width="20" height="15" rx="3"/><path d="m7 6 2-3h6l2 3"/><circle cx="12" cy="13" r="4"/>',zoomIn:'<circle cx="10" cy="10" r="7"/><path d="M15 15l6 6M7 10h6M10 7v6"/>',zoomOut:'<circle cx="10" cy="10" r="7"/><path d="M15 15l6 6M7 10h6"/>',pause:'<path stroke-width="4" d="M8 5v14m8-14v14"/>',play:'<path d="M6 4v16l14-8z" fill="currentColor" stroke="none"/>',close:'<path d="m5 5 14 14m0-14L5 19"/>',reset:'<path d="M3 12a9 9 0 1 1 3 6.7M3 6v6h6"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',drop:'<path d="M12 2C8 8 5 11 5 15a7 7 0 0 0 14 0c0-4-3-7-7-13Z"/>',pour:'<path d="M4 3h7v4H4zM7 7v4c0 3 2 6 6 6m-2-9c0 3 1 5 4 5m-6 7h12M16 17l3-2m-13 2-3-2"/>',rain:'<path d="M5 14a4 4 0 0 1 1-8 6 6 0 0 1 12 1 4 4 0 0 1 1 7M8 14l-2 5m7-5-2 7m7-7-2 5"/>',ball:'<circle cx="12" cy="12" r="9.5"/><path d="M3 10c6 4 12 4 18 0M15 21c-6-6-6-12 0-18"/>',sliders:'<path d="M4 5h16M4 12h16M4 19h16M8 3v4m8 3v4m-6 3v4"/>',copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V3H3v12h2"/>',check:'<path d="m4 12 5 5L20 6"/>',stop:'<rect x="5" y="5" width="14" height="14" fill="currentColor" rx="1"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>',down:'<path d="M6 9l6 6 6-6"/>',share:'<path d="M12 15V3m-5 5 5-5 5 5M5 11H3v10h18V11h-2"/>',code:'<path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/>'};function w(e){return'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+K[e]+"</svg>"}function C(e,n,s){e.innerHTML=w(n),e.title=s,e.setAttribute("aria-label",s)}var g=globalThis.document?.documentElement.hasAttribute("data-pages")??!1;function S(e){if(window.embedded?.[e])return window.embedded[e];if(!g)return e;let n=e.startsWith("/assets/")?e.replace(/\.png$/,".webp"):e;return new URL(n.replace(/^\//,""),document.baseURI).href}function U(e){$(e),g&&Z();let n=[["game","/","snow","\u0421\u043D\u043E\u0443\u0431\u043E\u0440\u0434"],["lab","/lab","pulse","HTTP"],["pool","/pool","waves","\u0411\u0430\u0441\u0441\u0435\u0439\u043D"]],s=location.protocol==="file:";t("nav").innerHTML=n.filter(([o])=>!s||o!=="lab").map(([o,r,i,a])=>'<a href="'+(s?o+".html":g?S(r==="/"?"/":r+"/"):r)+'" '+(o===e?'aria-current="page"':"")+">"+w(i)+a+"</a>").join(""),t("brand").innerHTML='<svg viewBox="0 0 32 36" aria-hidden="true"><path fill="currentColor" d="M16 1C13 8 3 16 3 23a13 13 0 0 0 26 0C29 16 19 8 16 1Z"/><path d="M9 22q0 7 7 7" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg><b>Blood</b><span>Playground</span>',document.querySelectorAll("[data-icon]").forEach(o=>o.innerHTML=w(o.dataset.icon));for(let o of document.querySelectorAll("[data-fullscreen]")){if(!document.fullscreenEnabled){o.hidden=!0;continue}let r=()=>C(o,document.fullscreenElement?"collapse":"expand",document.fullscreenElement?"\u0421\u0432\u0435\u0440\u043D\u0443\u0442\u044C":"\u041D\u0430 \u0432\u0435\u0441\u044C \u044D\u043A\u0440\u0430\u043D");o.onclick=()=>(document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>{}),document.addEventListener("fullscreenchange",r),r()}}function Z(){let e=document.createElement("button");e.className="ico share-page";let n="\u041F\u043E\u0434\u0435\u043B\u0438\u0442\u044C\u0441\u044F \u0441\u0441\u044B\u043B\u043A\u043E\u0439";C(e,"share",n),document.querySelector(".mast .tools").prepend(e),e.onclick=async()=>{let s=location.origin+location.pathname;if(navigator.share&&matchMedia("(pointer:coarse)").matches)try{await navigator.share({title:document.title,url:s});return}catch(o){if(o.name==="AbortError")return}try{await navigator.clipboard.writeText(s),C(e,"check","\u0421\u0441\u044B\u043B\u043A\u0430 \u0441\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u043D\u0430"),e.classList.add("copied"),setTimeout(()=>{e.classList.remove("copied"),C(e,"share",n)},1900)}catch{window.prompt("\u0421\u0441\u044B\u043B\u043A\u0430 \u043D\u0430 \u0434\u0435\u043C\u043E",s)}}}function $(e){let n=P,s={game:"\u041A\u043E\u043C\u043F\u0438\u043B\u044F\u0442\u043E\u0440 Blood \u0441\u043E\u0431\u0440\u0430\u043B \u0444\u0438\u0437\u0438\u043A\u0443 \u0432 ride.wasm. \u041D\u0430 \u043A\u0430\u0436\u0434\u043E\u043C \u0448\u0430\u0433\u0435 firn_step \u043C\u0435\u043D\u044F\u0435\u0442 \u0441\u043E\u0441\u0442\u043E\u044F\u043D\u0438\u0435 \u0440\u0430\u0439\u0434\u0435\u0440\u0430. \u0422\u0435 \u0436\u0435 \u0444\u0443\u043D\u043A\u0446\u0438\u0438 \u0440\u0435\u043B\u044C\u0435\u0444\u0430 \u0441\u0442\u0440\u043E\u044F\u0442 \u0442\u0440\u0430\u0441\u0441\u0443 \u0432 WebGL.",lab:"\u041D\u0430\u0442\u0438\u0432\u043D\u044B\u0439 \u0441\u0435\u0440\u0432\u0435\u0440 Blood \u0441\u043B\u0443\u0448\u0430\u0435\u0442 \u043F\u043E\u0440\u0442 8787. \u041F\u0430\u043A\u0435\u0442 http \u0440\u0430\u0437\u0431\u0438\u0440\u0430\u0435\u0442 \u0437\u0430\u043F\u0440\u043E\u0441 \u0438 \u043D\u0430\u0445\u043E\u0434\u0438\u0442 \u043C\u0430\u0440\u0448\u0440\u0443\u0442, \u043F\u043E\u0441\u043B\u0435 \u0447\u0435\u0433\u043E Site.handle \u0444\u043E\u0440\u043C\u0438\u0440\u0443\u0435\u0442 \u043E\u0442\u0432\u0435\u0442.",pool:"Blood \u0440\u0430\u0441\u0441\u0447\u0438\u0442\u044B\u0432\u0430\u0435\u0442 \u0434\u0432\u0438\u0436\u0435\u043D\u0438\u0435 \u0438 \u0441\u0442\u043E\u043B\u043A\u043D\u043E\u0432\u0435\u043D\u0438\u044F \u0447\u0430\u0441\u0442\u0438\u0446, \u0432\u043E\u043B\u043D\u044B, \u043F\u0435\u043D\u0443 \u0438 \u0441\u0442\u043E\u043A \u043F\u043E \u0434\u043E\u0441\u043A\u0430\u043C. WebGL \u0447\u0438\u0442\u0430\u0435\u0442 \u044D\u0442\u0438 \u0434\u0430\u043D\u043D\u044B\u0435 \u0438\u0437 \u043F\u0430\u043C\u044F\u0442\u0438 pool.wasm, \u0432\u043E\u0441\u0441\u0442\u0430\u043D\u0430\u0432\u043B\u0438\u0432\u0430\u0435\u0442 \u043F\u043E\u0432\u0435\u0440\u0445\u043D\u043E\u0441\u0442\u044C \u0441\u0442\u0440\u0443\u0438 \u0438 \u0440\u0430\u0441\u0441\u0447\u0438\u0442\u044B\u0432\u0430\u0435\u0442 \u0441\u0432\u0435\u0442."},o=document.createElement("button");o.className="ico view-code",C(o,"code","\u0418\u0441\u0445\u043E\u0434\u043D\u044B\u0439 \u043A\u043E\u0434 Blood"),document.querySelector(".mast .tools").prepend(o);let i=document.createElement("dialog");if(i.className="sources",i.setAttribute("aria-label","\u0418\u0441\u0445\u043E\u0434\u043D\u044B\u0439 \u043A\u043E\u0434 Blood"),i.innerHTML='<div class="source-heading"><div class="eyebrow"><i></i>BLOOD 0.0.26</div><button class="ico"></button></div><p></p><label><select aria-label="\u0424\u0430\u0439\u043B Blood"></select></label><pre tabindex="0"></pre>',g){let c=document.createElement("a");c.href="https://github.com/troyan-dy/blood-playground",c.target="_blank",c.rel="noopener noreferrer",c.textContent="GitHub \u2197",i.querySelector(".source-heading").insertBefore(c,i.querySelector("button"))}let a=i.querySelector("button");C(a,"close","\u0417\u0430\u043A\u0440\u044B\u0442\u044C \u043A\u043E\u0434"),a.onclick=()=>i.close(),i.querySelector("p").textContent=s[e];let u=i.querySelector("select"),p=i.querySelector("pre");for(let c of Object.keys(n))u.add(new Option(c,c));function h(){let c=document.createDocumentFragment(),l=/\b(pub|priv|fn|let|mut|needs|fails|if|else|while|for|in|return|match|struct|namespace|layer|test|const|provide|assert|true|false|defer|move)\b/,f=/\/\/.*|"(?:[^"\\]|\\.)*"|@\w+|[A-Za-z_]\w*|\d[\d_.]*/g;for(let E of n[u.value].trimEnd().split(/\r?\n/)){let y=document.createElement("span"),T=0;for(let M of E.matchAll(f)){let d=M[0];y.append(E.slice(T,M.index));let x=d.startsWith("//")?"note":d.startsWith('"')?"str":l.test(d)?"key":/^([A-Z@]|[ufi]\d+)/.test(d)?"type":/^\d/.test(d)?"num":"";if(x){let v=document.createElement("span");v.className=x,v.textContent=d,y.append(v)}else y.append(d);T=M.index+d.length}y.append(E.slice(T)+`
`),c.append(y)}p.replaceChildren(c),p.scrollTop=0,p.scrollLeft=0}u.onchange=h,o.onclick=()=>{h(),i.showModal()},i.addEventListener("click",c=>{if(c.target!==i)return;let l=i.getBoundingClientRect();(c.clientX<l.left||c.clientX>l.right||c.clientY<l.top||c.clientY>l.bottom)&&i.close()}),document.body.append(i)}var B=[],X=0;function Q(){let e=new Worker(S("/pulse-worker.js")),n=new Map;return e.onmessage=({data:s})=>{let o=n.get(s.id);n.delete(s.id),o&&o(s)},e.onerror=s=>{for(let r of n.values())r({error:s.message});n.clear();let o=B.findIndex(r=>r.worker===e);o>=0&&(B[o]=null),e.terminate()},{worker:e,pending:n}}async function j(e,n={},s=0){let{worker:o,pending:r}=B[s]??=Q(),i=++X,a=n.signal;a?.throwIfAborted();let u=await new Promise((h,c)=>{let l=()=>{r.delete(i),c(a.reason)};a?.addEventListener("abort",l,{once:!0}),r.set(i,f=>{a?.removeEventListener("abort",l),f.error?c(new Error(f.error)):h(f)}),o.postMessage({id:i,path:e,method:n.method||"GET",body:n.body??""})}),p=e==="/health"||e.startsWith("/fib/")||e.startsWith("/primes/");return new Response(u.bytes,{status:u.status,statusText:u.status===200?"OK":"",headers:{"content-type":p?"application/json":"text/plain"}})}U("lab");var F=[{id:"ping",url:"/ping",text:"\u041A\u043E\u0440\u043E\u0442\u043A\u0438\u0439 \u043E\u0442\u0432\u0435\u0442 pong. \u0418\u0437\u043C\u0435\u0440\u044F\u0435\u0442 \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u043A\u0443 HTTP \u0431\u0435\u0437 \u0432\u044B\u0447\u0438\u0441\u043B\u0438\u0442\u0435\u043B\u044C\u043D\u043E\u0439 \u043D\u0430\u0433\u0440\u0443\u0437\u043A\u0438."},{id:"echo",url:"/echo",text:"POST \u0432\u043E\u0437\u0432\u0440\u0430\u0449\u0430\u0435\u0442 \u0438\u0441\u0445\u043E\u0434\u043D\u044B\u0435 \u0431\u0430\u0439\u0442\u044B, GET \u2014 \u043F\u0430\u0440\u0430\u043C\u0435\u0442\u0440 message. \u0412 \u0437\u0430\u043C\u0435\u0440\u0430\u0445 wrk \u0442\u0435\u043B\u043E POST \u0437\u0430\u043D\u0438\u043C\u0430\u0435\u0442 1 \u041A\u0438\u0411."},{id:"fib",url:"/fib/",limit:93,n:93,label:"\u041D\u043E\u043C\u0435\u0440 \u0447\u0438\u0441\u043B\u0430",text:"\u0418\u0442\u0435\u0440\u0430\u0442\u0438\u0432\u043D\u044B\u0439 \u0440\u0430\u0441\u0447\u0451\u0442. \u041E\u0442\u0432\u0435\u0442 \u043F\u0440\u0438\u0445\u043E\u0434\u0438\u0442 \u0441\u0442\u0440\u043E\u043A\u043E\u0439, \u0447\u0442\u043E\u0431\u044B \u0432 \u0431\u0440\u0430\u0443\u0437\u0435\u0440\u0435 \u0441\u043E\u0445\u0440\u0430\u043D\u0438\u043B\u0438\u0441\u044C \u0432\u0441\u0435 \u0446\u0438\u0444\u0440\u044B."},{id:"recursive",url:"/fib/recursive/",limit:32,n:30,label:"\u041D\u043E\u043C\u0435\u0440 \u0447\u0438\u0441\u043B\u0430",text:"\u0420\u0435\u043A\u0443\u0440\u0441\u0438\u044F \u0431\u0435\u0437 \u043A\u0435\u0448\u0430. \u041A\u0430\u0436\u0434\u043E\u0435 \u0441\u043B\u0430\u0433\u0430\u0435\u043C\u043E\u0435 \u0432\u044B\u0447\u0438\u0441\u043B\u044F\u0435\u0442\u0441\u044F \u0437\u0430\u043D\u043E\u0432\u043E, \u043D\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u0431\u044B\u0441\u0442\u0440\u043E \u0440\u0430\u0441\u0442\u0451\u0442."},{id:"primes",url:"/primes/",limit:1e6,n:1e5,label:"\u0412\u0435\u0440\u0445\u043D\u044F\u044F \u0433\u0440\u0430\u043D\u0438\u0446\u0430",text:"\u0420\u0435\u0448\u0435\u0442\u043E \u042D\u0440\u0430\u0442\u043E\u0441\u0444\u0435\u043D\u0430 \u0441\u0447\u0438\u0442\u0430\u0435\u0442 \u043F\u0440\u043E\u0441\u0442\u044B\u0435 \u0447\u0438\u0441\u043B\u0430 \u0434\u043E \u0437\u0430\u0434\u0430\u043D\u043D\u043E\u0439 \u0433\u0440\u0430\u043D\u0438\u0446\u044B \u0432\u043A\u043B\u044E\u0447\u0438\u0442\u0435\u043B\u044C\u043D\u043E."}],m=e=>Math.round(e).toLocaleString("ru-RU"),_=e=>e<1e3?m(e)+" \u043C\u043A\u0441":(e/1e3).toLocaleString("ru-RU",{maximumFractionDigits:2})+" \u043C\u0441",V=0,b,q,L=0,R=()=>F[V],G=g?j:(e,n)=>fetch(e,n);t("host").textContent=g?"Blood \xB7 WebAssembly":location.host+"   /   HTTP 1.1";g&&(document.querySelector("#console h2").textContent="\u041E\u0431\u0440\u0430\u0431\u043E\u0442\u0447\u0438\u043A \u0432 WebAssembly",document.querySelector("#report h2").textContent="\u0417\u0430\u043C\u0435\u0440\u044B \u0441\u0435\u0440\u0432\u0435\u0440\u0430",document.querySelector("#load h2").textContent="\u041D\u0430\u0433\u0440\u0443\u0437\u043A\u0430 \u043D\u0430 WebAssembly",document.querySelector("#load p").textContent="\u0422\u0435 \u0436\u0435 \u043E\u0431\u0440\u0430\u0431\u043E\u0442\u0447\u0438\u043A\u0438 Blood \u0440\u0430\u0431\u043E\u0442\u0430\u044E\u0442 \u0432 \u043F\u0430\u043C\u044F\u0442\u0438 \u0431\u0440\u0430\u0443\u0437\u0435\u0440\u0430 \u0431\u0435\u0437 \u0441\u0435\u0442\u0438. \u041A\u0430\u0436\u0434\u044B\u0439 \u043F\u0430\u0440\u0430\u043B\u043B\u0435\u043B\u044C\u043D\u044B\u0439 \u0437\u0430\u043F\u0440\u043E\u0441 \u0432\u044B\u043F\u043E\u043B\u043D\u044F\u0435\u0442\u0441\u044F \u0432 \u043E\u0442\u0434\u0435\u043B\u044C\u043D\u043E\u043C \u0432\u043E\u0440\u043A\u0435\u0440\u0435. \u0417\u0430\u043C\u0435\u0440\u044B wrk \u043F\u043E\u043B\u0443\u0447\u0435\u043D\u044B \u043D\u0430 \u043D\u0430\u0442\u0438\u0432\u043D\u043E\u043C \u0441\u0435\u0440\u0432\u0435\u0440\u0435.",t("send").firstChild.textContent="\u0412\u044B\u043F\u043E\u043B\u043D\u0438\u0442\u044C",document.querySelector(".lab-hero h2").textContent="HTTP-\u0441\u0435\u0440\u0432\u0435\u0440 \u043D\u0430 Blood",t("copy").title="\u0421\u043A\u043E\u043F\u0438\u0440\u043E\u0432\u0430\u0442\u044C cURL \u0434\u043B\u044F \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u043E\u0433\u043E \u0441\u0435\u0440\u0432\u0435\u0440\u0430",document.querySelector(".lab-hero a").href=S("/bench.json"),document.querySelector(".lab footer span:last-child").textContent="GITHUB PAGES \xB7 LOCAL WASM");function ee(){let e=b?.results.find(o=>o.id===R().id);if(!e)return;t("rate").textContent=m(e.median.rps),t("median").textContent=_(e.median.p50),t("tail").textContent=_(e.median.p95);let n=e.samples.reduce((o,r)=>o+r.errors,0),s=e.samples.reduce((o,r)=>o+(r.timeouts??0),0);t("method").textContent="\u041C\u0435\u0434\u0438\u0430\u043D\u0430 wrk \xB7 "+b.runs+" \xD7 "+b.seconds+" \u0441 \xB7 "+b.connections+" \u0441\u043E\u0435\u0434\u0438\u043D\u0435\u043D\u0438\u044F",t("errorCounts").textContent=m(e.samples.reduce((o,r)=>o+r.requests,0))+" \u043E\u0442\u0432\u0435\u0442\u043E\u0432 \u0437\u0430 \u0441\u0435\u0440\u0438\u044E. \u041E\u0448\u0438\u0431\u043E\u043A wrk \u2014 "+m(n)+(s?", \u0438\u0437 \u043D\u0438\u0445 \u0442\u0430\u0439\u043C-\u0430\u0443\u0442\u043E\u0432 \u2014 "+m(s):"")+".",t("trials").replaceChildren(),e.samples.forEach((o,r)=>{let i=document.createElement("tr");for(let a of[r+1,m(o.rps),_(o.p50),_(o.p95),_(o.p99),o.errors]){let u=document.createElement("td");u.textContent=a,i.append(u)}t("trials").append(i)})}function A(){let e=R(),n=e.url;e.limit&&(n+=t("arg").value);let s=t("verb").value,o=t("body").value;t("body").setCustomValidity(e.id==="echo"&&s==="GET"&&encodeURIComponent(o).length>7e3?"\u0421\u043E\u043A\u0440\u0430\u0442\u0438\u0442\u0435 \u0441\u043E\u043E\u0431\u0449\u0435\u043D\u0438\u0435 \u0438\u043B\u0438 \u0432\u044B\u0431\u0435\u0440\u0438\u0442\u0435 POST.":""),e.id==="echo"&&s==="GET"&&(n+="?message="+encodeURIComponent(o));let r={method:s,cache:"no-store"};return s==="POST"&&(r.body=o),t("address").textContent=n,t("live-target").textContent=s+" "+n,{path:n,init:r}}function W(){L++,A();for(let e of["code","latency","bytes","result"])t(e).textContent="";t("live").hidden=!0}function D(e){V=e;let n=R();[...t("routes").children].forEach((s,o)=>s.setAttribute("aria-pressed",String(o===e))),t("verb").value=n.id==="echo"?"POST":"GET",t("verb").disabled=n.id!=="echo",t("param").hidden=!n.limit,t("payload").hidden=n.id!=="echo",t("arg").disabled=!n.limit,t("arg").max=n.limit??93,t("arg").value=n.n??0,t("argTitle").textContent=n.label,t("range").textContent=n.limit?"0 \u2013 "+m(n.limit):"",t("explain").textContent=n.text,W(),ee(),z()}function te(){let e=Math.max(1,...b?.results.map(n=>n.median.rps)??[]);t("routes").replaceChildren(),F.forEach((n,s)=>{let o=b?.results.find(u=>u.id===n.id)?.median.rps,r=document.createElement("button"),i=n.url+(n.n??""),a=n.id==="echo"?"POST":"GET";r.innerHTML='<em class="'+a.toLowerCase()+'">'+a+"</em><code>"+i+"</code><i><span></span></i><b></b>",o?r.querySelector("i span").style.width=Math.max(1,100*o/e)+"%":r.querySelector("i").hidden=!0,r.querySelector("b").textContent=o?m(o):"\u2014",r.onclick=()=>D(s),t("routes").append(r)})}async function z(){if(q||!t("request").reportValidity())return;let e=++L,{path:n,init:s}=A(),o=performance.now();t("result").textContent="\u041E\u0436\u0438\u0434\u0430\u043D\u0438\u0435\u2026";try{let r=await G(n,{...s,signal:AbortSignal.timeout(6e3)}),i=await r.arrayBuffer(),a=performance.now()-o;if(e!==L)return;let u=new TextDecoder().decode(i),p=r.headers.get("content-type")?.includes("application/json");t("result").textContent=p?JSON.stringify(JSON.parse(u),null,2):u,t("code").textContent=r.status+" "+r.statusText,t("code").style.color=r.ok?"var(--green)":"#ff9569",t("latency").textContent=_(a*1e3),t("bytes").textContent=i.byteLength+" \u0411"}catch(r){if(e!==L)return;t("result").textContent=r.message,t("code").textContent="\u041E\u0448\u0438\u0431\u043A\u0430",t("code").style.color="#ff9569",t("latency").textContent=t("bytes").textContent=""}}t("request").onsubmit=e=>{e.preventDefault(),z()};t("arg").oninput=t("body").oninput=t("verb").onchange=W;t("copy").onclick=async()=>{if(!t("request").reportValidity())return;let{path:e,init:n}=A(),s=r=>"'"+r.replaceAll("'","''")+"'",o="curl.exe "+s((g?"http://127.0.0.1:8787":location.origin)+e)+(n.method==="POST"?" --data-raw "+s(n.body):"");try{await navigator.clipboard.writeText(o),t("copy").innerHTML=w("check")+"\u0413\u043E\u0442\u043E\u0432\u043E",setTimeout(()=>t("copy").innerHTML=w("copy")+"cURL",1700)}catch{t("result").textContent=o}};async function ne(){try{let e=await(await G("/health",{cache:"no-store"})).json();if(!e.ok)throw new Error;t("health").textContent="Blood "+e.version,t("health").classList.add("online")}catch{t("health").textContent="\u041D\u0435\u0442 \u0441\u0432\u044F\u0437\u0438"}try{b=await(await fetch(S("/bench.json"),{cache:"no-store"})).json(),t("machine").textContent=b.cpu+" \xB7 "+b.transport+". "+b.threads+" \u043F\u043E\u0442\u043E\u043A\u0430 \u043A\u043B\u0438\u0435\u043D\u0442\u0430, \u043F\u0440\u043E\u0433\u0440\u0435\u0432 "+b.warmup+" \u0441. \u0417\u0430\u043C\u0435\u0440 "+new Date(b.date).toLocaleDateString("ru-RU")+"."}catch{t("method").textContent="\u0420\u0435\u0437\u0443\u043B\u044C\u0442\u0430\u0442\u044B wrk \u043F\u043E\u043A\u0430 \u043D\u0435 \u0437\u0430\u0433\u0440\u0443\u0436\u0435\u043D\u044B. \u0414\u043E\u0441\u0442\u0443\u043F\u0435\u043D \u0442\u0435\u0441\u0442 \u0438\u0437 \u0431\u0440\u0430\u0443\u0437\u0435\u0440\u0430.",t("protocol").hidden=!0,document.querySelector(".lab-hero a").hidden=!0}te(),D(0)}ne();function oe(e,n){let s=t("chart"),o=s.clientWidth,r=s.clientHeight,i=Math.min(2,devicePixelRatio);s.width=o*i,s.height=r*i;let a=s.getContext("2d");a.scale(i,i);let u=Math.max(10,Math.ceil(Math.max(0,...e.map(l=>l.rps))/10)*10),p=l=>47+l/n*(o-64),h=l=>r-24-l/u*(r-42);a.strokeStyle="#2a3c4e",a.fillStyle="#a8bdce",a.font="12px Consolas, monospace";for(let l=0;l<5;l++){let f=u*l/4;a.beginPath(),a.moveTo(p(0),h(f)),a.lineTo(o-16,h(f)),a.stroke(),a.fillText(m(f),1,h(f)+4)}a.textAlign="center";for(let l=0;l<=n;l+=Math.ceil(n/6))a.fillText(l+" \u0441",p(l),r-3);if(!e.length)return;a.beginPath(),a.moveTo(p(0),h(0));for(let l of e)a.lineTo(p(l.t),h(l.rps));a.strokeStyle="#ff6732",a.lineWidth=2.3,a.stroke(),a.lineTo(p(e.at(-1).t),h(0)),a.closePath();let c=a.createLinearGradient(0,0,0,r);c.addColorStop(0,"#ff642955"),c.addColorStop(1,"#ff642901"),a.fillStyle=c,a.fill()}function N(e){for(let n of document.querySelectorAll("#request button,#request input,#request select,#request textarea,#routes button,#load select"))n.disabled=e;e||(t("verb").disabled=R().id!=="echo",t("arg").disabled=!R().limit),t("run").classList.toggle("running",e),t("run").innerHTML=e?w("stop")+"\u041E\u0441\u0442\u0430\u043D\u043E\u0432\u0438\u0442\u044C":w("play")+"\u0417\u0430\u043F\u0443\u0441\u0442\u0438\u0442\u044C \u0442\u0435\u0441\u0442"}t("run").onclick=async()=>{if(q){q.abort();return}if(!t("request").reportValidity())return;let{path:e,init:n}=A(),s=Number(t("seconds").value),o=Number(t("parallel").value),i=(q=new AbortController).signal,a=[],u=[],p=0,h=0,c=0;N(!0),t("live").hidden=!1,t("live").scrollIntoView({block:"nearest",behavior:"smooth"});let l=performance.now(),f=l+s*1e3;async function E(M,d){for(;!i.aborted&&performance.now()<f;){let x=performance.now();try{let v=await G(e,{...n,signal:AbortSignal.any([i,AbortSignal.timeout(6e3)])},d);await v.arrayBuffer(),v.ok?a.push((performance.now()-x)*1e3):p++}catch{i.aborted||p++}}}function y(M=!1){let d=Math.max(.001,(performance.now()-l)/1e3),x=a.slice().sort((k,Y)=>k-Y),v=k=>x.length?_(x[Math.ceil(x.length*k)-1]):"\u2014";if(t("ok").textContent=m(a.length),t("errors").textContent=m(p),t("liveRPS").textContent=m(a.length/d),t("live50").textContent=v(.5),t("live95").textContent=v(.95),d-c>.065){let k=(a.length-h)/(d-c);u.push({t:Math.min(d,s),rps:k}),h=a.length,c=d}oe(u,s),t("summary").textContent=(M?i.aborted?"\u041E\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u043E":"\u0417\u0430\u0432\u0435\u0440\u0448\u0435\u043D\u043E":"\u0418\u0434\u0451\u0442 \u0442\u0435\u0441\u0442")+" \xB7 "+d.toFixed(2)+" \u0441 \xB7 "+o+" \u043F\u0430\u0440\u0430\u043B\u043B\u0435\u043B\u044C\u043D\u044B\u0445 \xB7 \u0432\u0441\u0435\u0433\u043E "+m(a.length+p)}y();let T=setInterval(y,240);try{await Promise.all(Array.from({length:o},E))}finally{clearInterval(T),y(!0),q=null,N(!1)}};})();
