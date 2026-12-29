/* ===== استخراج بيانات مسلسل من elCinema (للاستخدام الشخصي غير التجاري مع ذكر المصدر) ===== */

async function handleElcinema(u) {
  const hdr = {
    "Access-Control-Allow-Origin": "*",
    "Content-Type": "application/json; charset=utf-8"
  };

  const out = (o, st = 200) =>
    new Response(JSON.stringify(o), { status: st, headers: hdr });

  let t;
  try {
    t = new URL(u.searchParams.get("url") || "");
  } catch (e) {
    return out({ error: "الرابط غير صالح" }, 400);
  }

  const m = t.pathname.match(/^\/(?:en\/)?work\/(\d+)/i);

  if (!/^(www\.)?elcinema\.com$/i.test(t.hostname) || !m) {
    return out({ error: "الرابط لازم يكون صفحة عمل على elcinema.com" }, 400);
  }

  const page = "https://elcinema.com/work/" + m[1] + "/";
  let r;

  try {
    r = await fetch(page, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "ar,en;q=0.8"
      }
    });
  } catch (e) {
    return out({ error: "تعذر الوصول لـ elCinema" }, 502);
  }

  if (!r.ok) {
    return out({ error: "elCinema رد بحالة " + r.status }, 502);
  }

  const html = await r.text();

  const strip = s => s
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();

  const res = { source: "elCinema", url: page };

  const h1 = (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1];

  if (h1) {
    const tx = strip(h1);
    const mm = tx.match(/^(.*?)\s*\((\d{4})\)\s*(.*)$/);

    if (mm) {
      res.title = mm[1].trim();
      res.year = mm[2];
      if (mm[3]) res.altTitle = mm[3].trim();
    } else {
      res.title = tx;
    }
  }

  if (!res.year) {
    const y = html.match(/\/index\/work\/release_year\/(\d{4})/);
    if (y) res.year = y[1];
  }

  const genres = [];
  const re = /<a[^>]+href="[^"]*\/index\/work\/genre\/\d+[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;

  let g;
  while ((g = re.exec(html))) {
    const x = strip(g[1]);
    if (x && !/المزيد/.test(x) && !genres.includes(x)) genres.push(x);
  }

  res.genres = genres;

  const c = html.match(/\/index\/work\/category\/\d+[^>]*>([\s\S]*?)<\/a>/i);
  if (c) res.category = strip(c[1]);

  const i = html.indexOf("ملخص القصة");

  if (i > -1) {
    const rest = html.slice(i);
    const j = rest.search(/href="[^"]*\/work\/\d+\/content"/);
    const end = j > 0 ? rest.lastIndexOf("<a", j) : -1;

    const tx = strip(rest.slice(0, end > 0 ? end : 2500))
      .replace(/^ملخص القصة\s*:?\s*/, "")
      .replace(/\(?\s*المزيد\s*\)?\s*$/, "")
      .trim();

    if (tx) res.overview = tx.slice(0, 900);
  }

  const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);

  if (og) res.poster = og[1].replace(/_\d+x_/, "_315x420_");

  const e = html.match(/حلقات المسلسل[\s\S]{0,400}?\(?\s*(\d+)\s*حلقة/);
  if (e) res.episodes = +e[1];

  const rt = html.match(/title="التقييم\s*:\s*([\d.]+)\s*-\s*عدد\s*(\d+)\s*صوت"/);
  if (rt) {
    res.ratingRaw = rt[1];
    res.votes = +rt[2];
  }

  if (u.searchParams.get("debug")) {
    res.debug = {
      htmlLength: html.length,
      hasH1: !!h1,
      hasSynopsis: i > -1,
      genreCount: genres.length
    };
  }

  if (!res.title) {
    return out({ error: "ما قدرتش أستخرج بيانات من الصفحة (ممكن شكل الصفحة اتغيّر)" }, 502);
  }

  return out(res);
}


/* ===== MPD + ClearKey ===== */

const b64u = (b) =>
  btoa(String.fromCharCode(...b))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const hex2b = (h) => {
  const c = String(h || "").replace(/[^0-9a-f]/gi, "");
  return c && !(c.length % 2)
    ? Uint8Array.from(c.match(/../g).map(x => parseInt(x, 16)))
    : null;
};

const encTok = (o) =>
  btoa(unescape(encodeURIComponent(JSON.stringify(o))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const decTok = (s) =>
  JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/")))));


/* ===== License ===== */

function handleLicense(u, cors) {
  const keys = (u.searchParams.get("key") || "").split(",").map(p => {
    const [kid, k] = p.split(":");
    const a = hex2b(kid), b = hex2b(k);

    return a && b ? { kty: "oct", kid: b64u(a), k: b64u(b) } : null;
  }).filter(Boolean);

  if (!keys.length) {
    return new Response("bad key", { status: 400, headers: cors });
  }

  return new Response(JSON.stringify({ keys, type: "temporary" }), {
    headers: {
      ...cors,
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    }
  });
}


const DEF_UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
// مفتاح Partner بيتحط هنا في الـ Worker فقط، ومبيظهرش في أي رابط ولا في التطبيق.
// الأفضل تسيبه فاضي وتستخدم Secret باسم PARTNER_KEY في Cloudflare (له الأولوية). لو كتبته هنا مباشرة، متنسخش الملف ده ولا ترفعه على GitHub.
const PARTNER_KEY_FIXED = "";
function partnerSecret(env) { return String((env && env.PARTNER_KEY) || PARTNER_KEY_FIXED || "").trim(); }
const LIC_BASE = "https://clkey.vercel.app/api/results.php";
const PARTNER_UA_SUFFIX = " SuperLiveTV-Partner/1";
const PARTNER_SETTINGS_URL = "https://raw.githubusercontent.com/SUPERTV18/series-stv/main/partner-settings.json";
let partnerSettingsCache = null;
let partnerSettingsCacheAt = 0;

async function loadPartnerSettings() {
  if (partnerSettingsCache && Date.now() - partnerSettingsCacheAt < 30000) {
    return partnerSettingsCache;
  }
  const fallback = { enabled: false, hosts: [], userAgentSuffix: "SuperLiveTV-Partner/1" };
  try {
    const response = await fetch(PARTNER_SETTINGS_URL, { cache: "no-store" });
    if (!response.ok) throw new Error("settings fetch failed");
    const data = await response.json();
    partnerSettingsCache = {
      enabled: data.enabled === true,
      hosts: Array.isArray(data.hosts) ? data.hosts : [],
      userAgentSuffix: String(data.userAgentSuffix || "SuperLiveTV-Partner/1")
    };
    partnerSettingsCacheAt = Date.now();
    return partnerSettingsCache;
  } catch {
    return partnerSettingsCache || fallback;
  }
}

// Partner mode is opt-in with &partner=1.
// Configure PARTNER_KEY as a Cloudflare Secret and PARTNER_HOSTS as a comma-separated
// list of the provider/API/CDN hostnames authorized to receive that key.
function partnerUA(ua, enabled, suffix = PARTNER_UA_SUFFIX) {
  const value = String(ua || DEF_UA).trim();
  if (!enabled) return value;
  return value.includes(String(suffix).trim())
    ? value
    : value + (String(suffix).startsWith(" ") ? suffix : " " + suffix);
}

function partnerHostAllowed(value) {
  try {
    const target = new URL(value);
    return /^https?:$/.test(target.protocol) && !!target.hostname;
  } catch {
    return false;
  }
}

// لو PARTNER_HOSTS (متغير في الـ Worker) أو hosts (في partner-settings.json) فيها نطاقات،
// المفتاح بيتبعت للنطاقات دي (وسبدومينز بتاعتها) بس. لو فاضية: زي ما كان (أي هوست).
function partnerHostListed(value, env) {
  const list = String((env && env.PARTNER_HOSTS) || "").split(/[\s,;]+/).map(x => x.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "")).filter(Boolean);
  if (!list.length) return true;
  try {
    const host = new URL(value).hostname.toLowerCase();
    return list.some(h => host === h || host.endsWith("." + h));
  } catch { return false; }
}

function applyPartnerKey(headers, target, enabled, env, episodeKey = "") {
  if (!enabled) return true;
  const value = partnerSecret(env);
  if (!value || !partnerHostAllowed(target)) return false;
  if (!partnerHostListed(target, env)) return true; // هوست مش في القائمة: ما نبعتش المفتاح
  headers.set("x-partner-key", value);
  return true;
}

function partnerError(cors, message, status = 403) {
  return new Response(message, { status, headers: cors });
}


async function handleMpd(u, cors, env) {
  const key = u.searchParams.get("key") || "";
  const episodeKey = ""; // المفتاح مبيتقراش من الرابط أبدًا
  const partner = env.PARTNER_ENABLED === true && u.searchParams.get("partner") === "1";
  const ua = partnerUA(u.searchParams.get("ua") || DEF_UA, partner, env.PARTNER_UA_SUFFIX);
  const ref = u.searchParams.get("ref") || "";
  const cookie = u.searchParams.get("cookie") || "";
  const origin = u.searchParams.get("origin") || "";

  let t;

  try {
    t = new URL(u.searchParams.get("url") || "");
    if (!/^https?:$/.test(t.protocol)) throw 0;
  } catch {
    return new Response("invalid url", { status: 400, headers: cors });
  }

  if (partner && !partnerSecret(env)) {
    return partnerError(cors, "Partner key is missing", 500);
  }

  const h = new Headers({ "User-Agent": ua });
  if (!applyPartnerKey(h, t.href, partner, env, episodeKey)) {
    return partnerError(cors, "Partner host is not allowed; configure PARTNER_HOSTS");
  }

  if (cookie) h.set("Cookie", cookie);

  if (ref) {
    h.set("Referer", ref);
    try {
      h.set("Origin", new URL(ref).origin);
    } catch {}
  }

  if (origin) h.set("Origin", origin);

  const r = await fetch(t.href, { headers: h, redirect: "follow" });

  if (!r.ok) {
    return new Response("upstream " + r.status, { status: 502, headers: cors });
  }

  let xml = await r.text();
  const base = new URL(".", r.url || t.href).href;

  const needProxy = partner || !!(u.searchParams.get("ua") || ref || cookie || origin);
  const toAbs = (v) => {
    try { return new URL(v, base).href; }
    catch { return v; }
  };

  const mk = (abs) => needProxy
    ? u.origin + "/p/" + encTok({ b: abs, ua, ref, cookie, origin, partner }) + "/"
    : abs;

  const pi = xml.search(/<Period\b/i);
  const head = pi > 0 ? xml.slice(0, pi) : "";
  const bm = head.match(/<BaseURL[^>]*>([^<]*)<\/BaseURL>/i);

  if (bm) {
    xml = head.replace(
      bm[0],
      "<BaseURL>" + mk(toAbs(bm[1].trim())) + "</BaseURL>"
    ) + xml.slice(pi);
  } else {
    xml = xml.replace(
      /(<MPD\b[^>]*>)/i,
      "$1<BaseURL>" + mk(base) + "</BaseURL>"
    );
  }

  if (key) {
    let lic;

    if (/^https?:\/\//i.test(key)) {
      lic = key;
    } else {
      const [kid, k] = key.split(",")[0].split(":");

      lic = u.searchParams.get("lic") === "own"
        ? u.origin + "/license?key=" + encodeURIComponent(key)
        : LIC_BASE + "?keyid=" + encodeURIComponent(kid || "") + "&key=" + encodeURIComponent(k || "");
    }

    const licXml = lic.replace(/&/g, "&amp;");

    const cp =
      '<ContentProtection schemeIdUri="urn:uuid:e2719d58-a985-b3c9-781a-b030af78d30e" value="ClearKey1.0" xmlns:clearkey="http://dashif.org/guidelines/clearKey"><clearkey:Laurl Lic_type="EME-1.0">' +
      licXml +
      "</clearkey:Laurl></ContentProtection>";

    xml = xml.replace(/(<AdaptationSet\b(?:[^>]*[^\/>])?>)/gi, "$1" + cp);
  }

  return new Response(xml, {
    headers: {
      ...cors,
      "Content-Type": "application/dash+xml",
      "Cache-Control": "no-store"
    }
  });
}


async function handleSeg(u, req, cors, env) {
  const m = u.pathname.match(/^\/p\/([^/]+)\/(.*)$/);

  let cfg, t;

  try {
    cfg = decTok(m[1]);
    t = new URL(m[2] + u.search, cfg.b);
    if (!/^https?:$/.test(t.protocol)) throw 0;
  } catch {
    return new Response("bad request", { status: 400, headers: cors });
  }

  const episodeKey = "";
  const partner = env.PARTNER_ENABLED === true && cfg.partner === true;
  if (partner && !partnerSecret(env)) {
    return partnerError(cors, "Partner key is missing", 500);
  }

  const h = new Headers({ "User-Agent": partnerUA(cfg.ua || DEF_UA, partner, env.PARTNER_UA_SUFFIX) });
  if (!applyPartnerKey(h, t.href, partner, env, episodeKey)) {
    return partnerError(cors, "Partner host is not allowed; configure PARTNER_HOSTS");
  }

  if (cfg.cookie) h.set("Cookie", cfg.cookie);

  if (cfg.ref) {
    h.set("Referer", cfg.ref);
    try { h.set("Origin", new URL(cfg.ref).origin); }
    catch {}
  }

  if (cfg.origin) h.set("Origin", cfg.origin);

  const range = req.headers.get("Range");
  if (range) h.set("Range", range);

  const r = await fetch(t.href, { headers: h, redirect: "follow" });

  const out = new Headers(cors);

  for (const k of ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges"]) {
    const v = r.headers.get(k);
    if (v) out.set(k, v);
  }

  return new Response(r.body, { status: r.status, headers: out });
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    const partnerSettings = await loadPartnerSettings();
    env = Object.assign({}, env, {
      PARTNER_ENABLED: partnerSettings.enabled === true,
      PARTNER_HOSTS: [String(env.PARTNER_HOSTS || ""), partnerSettings.hosts.join(",")].filter(Boolean).join(","),
      PARTNER_UA_SUFFIX: partnerSettings.userAgentSuffix || PARTNER_UA_SUFFIX
    });

    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Range, Content-Type",
      "Access-Control-Expose-Headers":
        "Content-Length, Content-Range, Accept-Ranges"
    };

    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    // مسار استيراد بيانات المسلسل من elCinema
    if (u.pathname.replace(/\/+$/, "") === "/elcinema") {
      return handleElcinema(u);
    }

    // مسارات MPD والمفتاح
    const pth = u.pathname.replace(/\/+$/, "");

    if (pth === "/proxy.mpd") return handleMpd(u, cors, env);
    if (pth === "/license") return handleLicense(u, cors);
    if (pth.startsWith("/p/")) return handleSeg(u, req, cors, env);

    const target = u.searchParams.get("url");

    const episodeKey = ""; // المفتاح مبيتقراش من الرابط أبدًا
    const partner = env.PARTNER_ENABLED === true && u.searchParams.get("partner") === "1";
    let ua = partnerUA(u.searchParams.get("ua") || DEF_UA, partner, env.PARTNER_UA_SUFFIX);
    const ref = u.searchParams.get("ref");
    const cookie = u.searchParams.get("cookie") || "";
    const origin = u.searchParams.get("origin") || "";

    if (!target) {
      return new Response("missing url", {
        status: 400,
        headers: cors
      });
    }

    let targetUrl;

    try {
      targetUrl = new URL(target);

      if (!["http:", "https:"].includes(targetUrl.protocol)) {
        throw new Error("Invalid protocol");
      }
    } catch {
      return new Response("invalid url", {
        status: 400,
        headers: cors
      });
    }

    if (partner && !partnerSecret(env)) {
      return partnerError(cors, "Partner key is missing", 500);
    }

    const makeHeaders = (currentRef = ref, requestUrl = currentUrl) => {
      const h = new Headers({
        "User-Agent": partnerUA(ua, partner, env.PARTNER_UA_SUFFIX),
        "Accept": "video/webm,video/ogg,video/*;q=0.9,application/ogg;q=0.7,audio/*;q=0.6,*/*;q=0.5",
        "Accept-Language": "ar,en-US;q=0.9,en;q=0.8",
        "Sec-Fetch-Dest": "video",
        "Sec-Fetch-Mode": "no-cors",
        "Sec-Fetch-Site": "cross-site"
      });

      if (cookie) h.set("Cookie", cookie);
      applyPartnerKey(h, requestUrl, partner, env, episodeKey);

      if (currentRef) {
        h.set("Referer", currentRef);

        try {
          h.set("Origin", new URL(currentRef).origin);
        } catch {}
      }

      if (origin) h.set("Origin", origin);

      const range = req.headers.get("Range");
      if (range) h.set("Range", range);

      return h;
    };

    // تتبع التحويلات يدوياً
    let currentUrl = targetUrl.href;
    let r;
    for (let i = 0; i < 5; i++) {
      if (partner && !partnerHostAllowed(currentUrl)) {
        return partnerError(cors, "Partner host is not allowed; configure PARTNER_HOSTS");
      }
      r = await fetch(currentUrl, {
        headers: makeHeaders(ref, currentUrl),
        redirect: "manual"
      });

      if (u.searchParams.has("debug")) break;

      if ([301, 302, 303, 307, 308].includes(r.status)) {
        const loc = r.headers.get("location");
        if (!loc) break;
        currentUrl = new URL(loc, currentUrl).href;
      } else {
        break;
      }
    }

    // وضع الفحص: يعرض أول تحويل من المصدر
    if (u.searchParams.get("debug")) {
      let sample = "";

      try {
        sample = (await r.clone().text()).slice(0, 400);
      } catch {}

      return new Response(JSON.stringify({
        status: r.status,
        finalUrl: r.url || currentUrl,
        redirectLocation: r.headers.get("location"),
        contentType: r.headers.get("content-type"),
        sentUA: ua,
        sentRef: ref || null,
        sentOrigin: origin || null,
        sentCookie: !!cookie,
        sample
      }, null, 2), {
        headers: {
          ...cors,
          "Content-Type": "application/json; charset=utf-8"
        }
      });
    }

    // استخراج رابط الفيديو من JSON
    const ct = r.headers.get("content-type") || "";

    if (
      ct.includes("json") ||
      /[?&]action=stream(?:&|$)/i.test(targetUrl.href) ||
      /[?&]realid=/i.test(targetUrl.href)
    ) {
      let data = null;

      try {
        data = await r.clone().json();
      } catch {}

      if (data && typeof data.url === "string") {
        try {
          const streamUrl = new URL(data.url);

          if (!["http:", "https:"].includes(streamUrl.protocol)) {
            throw new Error("Invalid stream URL");
          }

          if (data.user_agent) ua = partnerUA(String(data.user_agent), partner);

          if (partner && !partnerHostAllowed(streamUrl.href, env)) {
            return partnerError(cors, "Partner stream host is not allowed; add it to PARTNER_HOSTS");
          }

          r = await fetch(streamUrl.href, {
            headers: makeHeaders(ref, streamUrl.href),
            redirect: "follow"
          });
        } catch {
          return new Response("invalid stream response", {
            status: 502,
            headers: cors
          });
        }
      }
    }

    // استخراج رابط HLS من صفحات HTML
    const preType = r.headers.get("content-type") || "";

    if (/html|text\/plain/i.test(preType) || /\/m3u8\//i.test(targetUrl.pathname)) {
      let pageText = "";

      try {
        pageText = await r.clone().text();
      } catch {}

      if (pageText && pageText.length < 5000000) {
        const normalized = pageText
          .replace(/\\u0026/gi, "&")
          .replace(/\\x26/gi, "&")
          .replace(/\\u003d/gi, "=")
          .replace(/\\u002f/gi, "/")
          .replace(/\\\//g, "/")
          .replace(/&amp;/gi, "&")
          .replace(/&#x26;/gi, "&");

        const candidates = [];

        const absRe = /https?:\/\/[^\s"'<>\\]+?\.m3u8(?:\?[^\s"'<>\\]*)?/gi;

        let hit;

        while ((hit = absRe.exec(normalized))) {
          candidates.push(hit[0].replace(/[),;\]}]+$/, ""));
        }

        if (!candidates.length) {
          const relRe = /["']([^"']*\.m3u8(?:\?[^"']*)?)["']/gi;

          while ((hit = relRe.exec(normalized))) {
            candidates.push(hit[1]);
          }
        }

        for (const candidate of candidates) {
          try {
            const streamUrl = new URL(candidate, r.url || currentUrl);

            if (!/^https?:$/.test(streamUrl.protocol)) continue;
            if (partner && !partnerHostAllowed(streamUrl.href, env)) continue;

            const streamResponse = await fetch(streamUrl.href, {
              headers: makeHeaders(ref, streamUrl.href),
              redirect: "follow"
            });

            const streamType = streamResponse.headers.get("content-type") || "";

            if (
              streamResponse.ok &&
              (/\.m3u8(?:$|\?)/i.test(streamResponse.url || streamUrl.href) ||
                /mpegurl/i.test(streamType))
            ) {
              r = streamResponse;
              break;
            }
          } catch {}
        }
      }
    }

    const contentType = r.headers.get("content-type") || "";
    const finalUrl = r.url || currentUrl;

    // إعادة كتابة روابط قائمة التشغيل وأجزاء الفيديو
    if (
      /\.m3u8(?:$|\?)/i.test(finalUrl) ||
      /mpegurl/i.test(contentType)
    ) {
      const base = new URL(finalUrl);
      const self = u.origin + u.pathname;

      const wrap = (value) =>
        self + "?url=" + encodeURIComponent(
          new URL(value, base).href
        ) +
        ("&ua=" + encodeURIComponent(ua) +
          (partner ? "&partner=1" : "") +
          (ref ? "&ref=" + encodeURIComponent(ref) : "") +
          (origin ? "&origin=" + encodeURIComponent(origin) : "") +
          (cookie ? "&cookie=" + encodeURIComponent(cookie) : ""));

      const body = (await r.text())
        .split("\n")
        .map((line) => {
          const t = line.trim();

          if (!t) return line;

          if (t.startsWith("#")) {
            return line.replace(
              /URI="([^"]+)"/g,
              (_, value) => 'URI="' + wrap(value) + '"'
            );
          }

          return wrap(t);
        })
        .join("\n");

      return new Response(body, {
        status: r.status,
        headers: {
          ...cors,
          "Content-Type": "application/vnd.apple.mpegurl",
          "Cache-Control": "no-store"
        }
      });
    }

    // تمرير الفيديو مع الحفاظ على Range
    const headers = new Headers(cors);

    for (const key of [
      "Content-Type",
      "Content-Length",
      "Content-Range",
      "Accept-Ranges"
    ]) {
      const value = r.headers.get(key);
      if (value) headers.set(key, value);
    }

    return new Response(r.body, {
      status: r.status,
      headers
    });
  }
};
