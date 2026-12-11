/* 사라마라 Worker — 링크 정보 수집 + AI 상품 분석 (Gemini 키는 Worker Secret에 숨김)
 *
 * 배포 (5분, 무료)
 *  1) dash.cloudflare.com → Workers & Pages → Create → Worker → 이 코드 붙여넣기 → Deploy
 *  2) Worker → Settings → Variables and Secrets → Secret 추가
 *       이름: GEMINI_API_KEY   값: aistudio.google.com 에서 발급한 키
 *  3) 배포 주소(https://이름.계정.workers.dev)를 사라마라 ⚙️ 설정 → "Worker 주소"에 입력
 *     → 이 주소는 비밀 키가 아니라 공개 주소예요. 공유 코드·공유 링크에 함께 담겨
 *       단톡방 친구들도 각자 Gemini 키를 넣지 않고 AI 분석을 함께 씁니다.
 *
 * API
 *  GET  /?url=<페이지주소>   → { title, description, image, price }
 *  GET  /models             → { ok, models:[...실제로 쓸 수 있는 모델], configured:[...], working:[...] }
 *                             (Google 모델 목록이 바뀌었을 때 이 주소로 바로 확인)
 *  POST /analyze            ← { url, name, price, listPrice, imageBase64, mimeType, image, engine? }
 *                           → { name, price, image, pros:[2], cons:[2], verdict, engine }
 *                           (분석할 상품명·사진이 하나도 없으면 422와 안내 메시지)
 *                           engine 은 실제로 분석한 곳: "gemini" 또는 "workers-ai:<모델>"
 *                           (진단용으로 body.engine = "ai" 를 보내면 Workers AI 로만 분석해요)
 *
 * GEMINI_API_KEY 가 없으면 POST 는 500 과 "GEMINI_API_KEY 환경변수가 설정되지 않았습니다" 를 돌려줍니다.
 *
 * 위치 제한 대비
 *  - Smart Placement(설정 → 배치 → 스마트)로 Gemini 호출이 가까운(미국) 데이터센터에서 나가게 했어요.
 *  - 그래도 홍콩(HKG) 같은 엣지에서 "User location is not supported for the API use." 400 이 나면
 *    Workers AI 바인딩(AI)의 비전 모델로 한 번 더 분석해 사용자에게는 그대로 결과가 보이게 해요.
 *    (바인딩은 설정 → 바인딩 → Workers AI, 변수 이름 AI)
 */

/* Gemini 모델 fallback — 앞에서부터 시도하고 실패하면 다음 모델로 넘어가요.
 * 뒤 두 개는 Google이 "최신 flash/flash-lite"로 계속 갱신해 주는 별칭이라 모델 이름이 바뀌어도 버텀니다.
 * 그래도 문제가 있으면 GET /models 로 실제 목록을 확인해 이 줄만 고치면 됩니다. */
const MODELS = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-flash-latest'];
/* Workers AI 대체 모델 — Gemini가 위치 제한으로 막힐 때만 써요. 앞에서부터 시도합니다.
 * 셋 다 사진을 읽는 비전 모델이고, 응답 형식이 달라도 aiText()가 문자열만 뽑아 씁니다. */
const AI_MODELS = [
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/google/gemma-4-26b-a4b-it',
  '@cf/qwen/qwen3.8-27b'
];
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400'
};
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const MAX_HTML = 700 * 1024;      // HTML은 앞부분만 읽어요 (CPU·메모리 절약)
const MAX_IMAGE = 1.5 * 1024 * 1024; // Gemini에 바로 넣는 이미지 상한

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    const url = new URL(req.url);

    if (req.method === 'GET' && /^\/models\/?$/.test(url.pathname)) return handleModels(env);

    if (req.method === 'GET' || req.method === 'HEAD') {
      const target = url.searchParams.get('url');
      if (!target) return send({ ok: true, service: 'saramara-worker', note: 'GET ?url= 또는 POST /analyze' });
      return handleMeta(target);
    }

    if (req.method === 'POST') return handleAnalyze(req, env);

    return send({ error: 'GET 또는 POST만 받아요' }, 405);
  }
};

/* ---------- 응답 도우미 ---------- */
function send(body, status) {
  return new Response(JSON.stringify(body), {
    status: status || 200,
    headers: Object.assign({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }, CORS)
  });
}
function fail(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}
function sendError(e) {
  return send({ error: (e && e.message) || '요청을 처리하지 못했어요' }, (e && e.status) || 500);
}
function sleep(ms) {
  return new Promise(function (r) { setTimeout(r, ms); });
}

/* ---------- 0. 쓸 수 있는 Gemini 모델 확인 ---------- */
async function handleModels(env) {
  if (!env || !env.GEMINI_API_KEY) {
    return send({ error: 'GEMINI_API_KEY 환경변수가 설정되지 않았습니다' }, 500);
  }
  try {
    const list = await listModels(env.GEMINI_API_KEY);
    return send({
      ok: true,
      models: list,
      configured: MODELS,
      working: MODELS.filter(function (m) { return list.indexOf(m) >= 0; }),
      workersAi: !!(env && env.AI),
      workersAiModels: AI_MODELS
    });
  } catch (e) {
    return sendError(e);
  }
}

async function listModels(key) {
  let res;
  try {
    res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=' + encodeURIComponent(key));
  } catch (e) {
    throw fail(502, 'Gemini 모델 목록에 연결하지 못했어요');
  }
  if (!res.ok) {
    let msg = '';
    try {
      const j = await res.json();
      msg = (j && j.error && (j.error.message || j.error.status)) || '';
    } catch (e) {}
    throw fail(502, 'Gemini 모델 목록을 읽지 못했어요 (' + res.status + ')' + (msg ? ' · ' + cleanMsg(msg) : ''));
  }
  let data;
  try { data = await res.json(); } catch (e) { throw fail(502, 'Gemini 모델 목록을 읽지 못했어요'); }
  const out = [];
  for (const m of ((data && data.models) || [])) {
    const methods = m.supportedGenerationMethods || m.supportedMethods || [];
    if (!methods.some(function (x) { return /generateContent/i.test(String(x)); })) continue;
    const name = String(m.name || '').replace(/^models\//, '');
    if (name && out.indexOf(name) < 0) out.push(name);
  }
  return out;
}

/* ---------- 1. 링크 메타데이터 ---------- */
async function handleMeta(target) {
  if (!safeUrl(target)) return send({ error: 'url 파라미터가 올바르지 않아요' }, 400);
  try {
    const html = await fetchHtml(target);
    return send(extractMeta(html, target));
  } catch (e) {
    return sendError(e);
  }
}

function safeUrl(u) {
  try {
    const p = new URL(u);
    if (!/^https?:$/.test(p.protocol)) return false;
    const h = p.hostname.toLowerCase();
    if (!h || h === 'localhost' || /\.(local|internal|localhost)$/.test(h)) return false;
    if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.)/.test(h)) return false;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return false;
    if (h === '[::1]' || h === '::1') return false;
    return true;
  } catch (e) {
    return false;
  }
}

async function fetchHtml(target) {
  let res;
  try {
    res = await fetch(target, {
      redirect: 'follow',
      headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml', 'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.8' }
    });
  } catch (e) {
    throw fail(502, '링크 사이트에 접속하지 못했어요');
  }
  if (!res.ok) throw fail(502, '링크 사이트가 응답하지 않아요 (' + res.status + ')');
  const text = await res.text();
  return text.length > MAX_HTML ? text.slice(0, MAX_HTML) : text;
}

function decode(s) {
  return String(s || '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(Number(n)); })
    .replace(/\s+/g, ' ').trim();
}
function metaTag(html, names) {
  for (const n of names) {
    const r1 = new RegExp('<meta[^>]+(?:property|name|itemprop)=["\']' + n + '["\'][^>]*content=["\']([^"\']*)', 'i');
    const r2 = new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]*(?:property|name|itemprop)=["\']' + n + '["\']', 'i');
    const m = html.match(r1) || html.match(r2);
    if (m && m[1]) return decode(m[1]);
  }
  return '';
}
function num(v) {
  if (typeof v === 'number') return isFinite(v) ? Math.round(v) : 0;
  const s = String(v == null ? '' : v).replace(/[^\d.]/g, '');
  const n = parseFloat(s);
  return isFinite(n) ? Math.round(n) : 0;
}
function absImg(src, base) {
  if (!src) return '';
  try { return new URL(decode(src), base).href; } catch (e) { return ''; }
}

function extractMeta(html, baseUrl) {
  const ld = jsonLdInfo(html, baseUrl);
  const title = metaTag(html, ['og:title', 'twitter:title']) || ld.name ||
    decode(((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || ''));
  const image = absImg(metaTag(html, ['og:image:secure_url', 'og:image', 'twitter:image', 'twitter:image:src', 'image']) || ld.image, baseUrl);
  const price = num(metaTag(html, ['product:price:amount', 'og:price:amount', 'product:sale_price:amount', 'price']) || ld.price);
  return {
    title: title.slice(0, 120),
    description: metaTag(html, ['og:description', 'twitter:description', 'description']).slice(0, 400),
    image,
    price
  };
}

/* JSON-LD(상품 스키마)에서 이름·이미지·가격을 보조로 읽어요. */
function jsonLdInfo(html, baseUrl) {
  const out = { name: '', image: '', price: '' };
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m, guard = 0;
  while ((m = re.exec(html)) && guard++ < 8) {
    let obj;
    try { obj = JSON.parse(m[1].replace(/^\s*<!--/, '').replace(/-->\s*$/, '').trim()); } catch (e) { continue; }
    walk(obj, 0);
    if (out.price && out.name) break;
  }
  return out;

  function walk(o, d) {
    if (!o || typeof o !== 'object' || d > 5) return;
    if (Array.isArray(o)) { o.forEach(function (x) { walk(x, d + 1); }); return; }
    const type = String(o['@type'] || '');
    if (/product/i.test(type)) {
      if (!out.name && o.name) out.name = decode(o.name);
      if (!out.image && o.image) out.image = absImg(Array.isArray(o.image) ? o.image[0] : (typeof o.image === 'object' ? o.image.url : o.image), baseUrl);
      const offers = Array.isArray(o.offers) ? o.offers : (o.offers ? [o.offers] : []);
      for (const offer of offers) {
        if (!offer) continue;
        const p = offer.price != null ? offer.price : (offer.lowPrice != null ? offer.lowPrice : null);
        if (p != null && String(p).trim() !== '') { out.price = String(p); break; }
      }
    }
    for (const k in o) {
      if (k === 'offers' || k === '@context') continue;
      if (o[k] && typeof o[k] === 'object') walk(o[k], d + 1);
    }
  }
}

/* ---------- 2. AI 분석 ---------- */
async function handleAnalyze(req, env) {
  if (!env || !env.GEMINI_API_KEY) {
    return send({ error: 'GEMINI_API_KEY 환경변수가 설정되지 않았습니다 · Cloudflare Worker → Settings → Variables and Secrets 에 Secret으로 추가해 주세요' }, 500);
  }

  let body;
  try {
    body = await req.json();
  } catch (e) {
    return send({ error: '요청 본문이 JSON이 아니에요' }, 400);
  }
  if (!body || typeof body !== 'object') return send({ error: '요청 본문이 비어 있어요' }, 400);

  const link = typeof body.url === 'string' ? body.url.trim() : '';
  let name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
  let price = num(body.price);
  const listPrice = num(body.listPrice);

  // 이미지: dataURL/순수 base64 → 그대로, https 주소 → 받아서 넣기
  let imgData = '', imgMime = '';
  let imgUrl = typeof body.image === 'string' && /^https?:\/\//i.test(body.image) ? body.image : '';

  const raw = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  if (raw) {
    const m = raw.match(/^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i);
    if (m) { imgMime = m[1].toLowerCase(); imgData = m[2].replace(/\s+/g, ''); }
    else { imgMime = (typeof body.mimeType === 'string' ? body.mimeType : 'image/jpeg').toLowerCase(); imgData = raw; }
    if (!/^image\/(jpeg|jpg|png|webp|gif|heic|heif)$/.test(imgMime)) { imgData = ''; imgMime = ''; }
  }

  // 링크가 있고 이름·사진이 비어 있으면 서버에서 먼저 읽어요.
  let meta = null;
  if (link && (!name || (!imgData && !imgUrl))) {
    if (!safeUrl(link)) return send({ error: 'url 파라미터가 올바르지 않아요' }, 400);
    try { meta = extractMeta(await fetchHtml(link), link); } catch (e) { meta = null; }
  }

  if (!name && meta && meta.title) name = meta.title.slice(0, 60);
  if (!price && meta && meta.price) price = meta.price;
  if (!imgUrl && meta && meta.image) imgUrl = meta.image;

  if (!imgData && imgUrl) {
    const got = await imageAsBase64(imgUrl);
    if (got) { imgData = got.data; imgMime = got.mime; }
  }

  // 분석할 재료가 하나도 없으면 Gemini를 부르지 않아요.
  // (스마트스토어·쿠팡처럼 서버 크롤링을 막는 링크만 들어온 경우)
  if (!name && !imgData && !imgUrl) {
    if (link) {
      return send({ error: '스마트스토어·쿠팡처럼 자동 읽기가 막힌 링크예요 · 상품 캡처 사진이나 상품명을 같이 넣어 주세요' }, 422);
    }
    return send({ error: '상품명과 사진을 모두 넣어 주세요' }, 422);
  }

  const prompt = buildPrompt(name, price, listPrice, link, meta, !!imgData);
  const parts = [{ text: prompt }];
  if (imgData) parts.push({ inline_data: { mime_type: imgMime || 'image/jpeg', data: imgData } });

  let ai, engine = 'gemini';
  const forceAI = body.engine === 'ai' || body.engine === 'workers-ai';
  if (forceAI) {
    /* 진단용: Workers AI 만으로 분석 (바인딩·모델 동작 확인) */
    let out;
    try {
      out = await callWorkersAI(env, prompt, imgData, imgMime);
    } catch (e) {
      return sendError(e);
    }
    ai = out.value; engine = 'workers-ai:' + out.model;
  } else {
    try {
      ai = await callGemini(env.GEMINI_API_KEY, parts);
    } catch (e) {
      /* 위치 제한(HKG 등)으로 Gemini가 막히면 Workers AI 로 한 번 더 */
      if (e && e.locationBlocked && env && env.AI) {
        console.log('gemini location blocked → workers-ai fallback');
        let out;
        try {
          out = await callWorkersAI(env, prompt, imgData, imgMime);
        } catch (e2) {
          return sendError(fail(502, 'AI 분석에 실패했어요 · Gemini 위치 제한(' + cleanMsg(e.message) + ') 후 Workers AI 대체도 실패 · ' + cleanMsg(e2.message)));
        }
        ai = out.value; engine = 'workers-ai:' + out.model;
      } else {
        return sendError(e);
      }
    }
  }

  return send({
    name: (ai.name || name || '').slice(0, 60),
    price: ai.price > 0 ? ai.price : price,
    image: imgUrl || '',
    pros: ai.pros,
    cons: ai.cons,
    verdict: ai.verdict,
    engine: engine
  });
}

async function imageAsBase64(url) {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': 'image/*' } });
    if (!res.ok) return null;
    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!/^image\//.test(type)) return null;
    const len = Number(res.headers.get('content-length') || 0);
    if (len && len > MAX_IMAGE) return null;
    const buf = await res.arrayBuffer();
    if (!buf || buf.byteLength > MAX_IMAGE) return null;
    const mime = type === 'image/jpg' ? 'image/jpeg' : type;
    if (!/^image\/(jpeg|png|webp|gif|heic|heif)$/.test(mime)) return null;
    return { data: toBase64(buf), mime };
  } catch (e) {
    return null;
  }
}

function toBase64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  }
  return btoa(s);
}

function buildPrompt(name, price, listPrice, link, meta, hasPhoto) {
  const won = function (n) { return n ? n.toLocaleString('ko-KR') + '원' : '모름'; };
  const info = meta
    ? '링크에서 읽은 정보:\n- 제목: ' + (meta.title || '(없음)') + '\n- 설명: ' + (meta.description || '(없음)') + '\n- 이미지: ' + (meta.image || '(없음)') + '\n'
    : '';
  return '너는 친구들이 "살까 말까" 투표를 할 때 쓰는 냉정한 쇼핑 판정 도우미다.\n' +
    '아래 ' + (hasPhoto ? '사진·' : '') + '링크 정보·상품명을 보고 상품을 알아본 뒤 JSON을 채워라.\n' +
    '- name: 상품명. 사진이나 링크에서 확인되는 이름을 60자 이내 한국어로. 확실하지 않으면 빈 문자열\n' +
    '- price: 지금 판매가(원, 숫자만). 확실하지 않으면 0\n' +
    '- pros/cons: 각각 2개, 18자 이내 한국어 한 구절. 광고 문구·과장 금지, 실제로 문제가 될 점을 솔직하게\n' +
    '- verdict: 35자 이내 한 줄 판정, 말투는 친구가 옆에서 말해주듯\n' +
    '- 확인되지 않은 정보를 지어내지 마라. 모르는 값은 비우거나 0으로 두어라\n\n' +
    '상품명: ' + (name || '(없음)') + '\n가격: ' + won(price) + (listPrice ? ' (정가 ' + won(listPrice) + ')' : '') + '\n' +
    '링크: ' + (link || '(없음)') + '\n' + info + '\n' +
    'JSON만 출력: {"name":"","price":0,"pros":["",""],"cons":["",""],"verdict":""}';
}

function keyProblem(msg) {
  return /API key not valid|API_KEY_INVALID|API key expired|invalid api key/i.test(String(msg || ''));
}
function cleanMsg(msg) {
  return String(msg || '').replace(/\s+/g, ' ').trim().slice(0, 120);
}

/* Gemini 한 모델에 한 번 요청. 실패하면 상태 코드와 실제 error.message를 그대로 돌려줘요. */
async function geminiOnce(key, model, parts) {
  let res;
  try {
    res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + encodeURIComponent(key), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: parts }],
        generationConfig: { temperature: 0.5, responseMimeType: 'application/json' }
      })
    });
  } catch (e) {
    return { ok: false, status: 0, msg: 'AI 서버에 연결하지 못했어요' };
  }
  if (res.ok) {
    let data;
    try { data = await res.json(); } catch (e) { return { ok: false, status: 200, msg: 'AI 응답을 읽지 못했어요' }; }
    const out = (((data.candidates || [])[0] || {}).content || {}).parts || [];
    const text = out.map(function (p) { return p.text || ''; }).join('');
    const parsed = parseAI(text);
    if (!parsed) return { ok: false, status: 200, msg: 'AI 응답을 읽지 못했어요' };
    return { ok: true, value: parsed };
  }
  let msg = '';
  try {
    const t = await res.text();
    try {
      const j = JSON.parse(t);
      msg = (j && j.error && (j.error.message || j.error.status)) || '';
    } catch (e) { msg = t; }
  } catch (e) {}
  return { ok: false, status: res.status, msg: msg };
}

/* 실제 원인을 숨기지 않아요 — 실패한 모델 이름과 Google이 준 error.message를 그대로 넘깁니다.
 * 404·5xx·연결 실패는 잠깐 뒤 한 번 더 시도해요(같은 모델이 간헐적으로 404를 내는 경우가 있어요). */
async function callGemini(key, parts) {
  let lastErr = fail(502, 'AI 분석에 실패했어요');
  const hasImage = parts.some(function (p) { return !!(p && p.inline_data); });
  const tried = [];
  let notFound = 0;
  for (const model of MODELS) {
    let out = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      out = await geminiOnce(key, model, parts);
      // 400이 키 문제가 아니라 이미지 형식·크기 때문일 때가 있어요.
      // 이미지를 빼고 같은 모델에 한 번 더 물어보고, 그래도 안 되면 실제 원인을 알려 줘요.
      // 단 위치 제한(홍콩 엣지 등)은 이미지를 빼도 그대로라 바로 Workers AI 대체로 넘겨요.
      if (!out.ok && out.status === 400 && hasImage && !locationBlocked(out.msg)) {
        const textOnly = parts.filter(function (p) { return !(p && p.inline_data); });
        out = await geminiOnce(key, model, textOnly);
      }
      if (out.ok) return out.value;
      if (keyProblem(out.msg)) throw fail(502, 'Gemini 키가 올바르지 않아요 · Worker Secret GEMINI_API_KEY를 확인해 주세요');
      if (locationBlocked(out.msg)) {
        const loc = fail(502, cleanMsg(out.msg));
        loc.locationBlocked = true;
        throw loc;
      }
      const retryable = out.status === 0 || out.status === 404 || out.status >= 500;
      if (!retryable || attempt === 2) break;
      await sleep(300);
    }

    const detail = cleanMsg(out.msg);
    console.log('gemini ' + model + ' → HTTP ' + (out.status || 0) + (detail ? ' · ' + detail : ''));

    if (out.status === 404) {
      notFound++;
      tried.push(model + ' → ' + (detail || '404'));
      lastErr = fail(502, '이 Worker에서 쓸 수 있는 Gemini 모델이 없어요 · ' + tried.join(' | ').slice(0, 260));
      continue;
    }
    if (out.status === 403) throw fail(502, 'Gemini 키 권한이 막혀 있어요 · Worker Secret GEMINI_API_KEY를 확인해 주세요');
    if (out.status === 429) {
      tried.push(model + ' → 429');
      lastErr = fail(429, 'AI 사용량이 잠깐 막혔어요 · 조금 뒤 다시 시도해 주세요');
      continue;
    }
    tried.push(model + ' → ' + (out.status || '연결 실패'));
    lastErr = fail(502, 'AI 분석에 실패했어요 (' + (out.status || 0) + ') · ' + model + (detail ? ' · ' + detail : ''));
  }
  if (lastErr.status !== 429 && tried.length) {
    lastErr = fail(502, (notFound === MODELS.length
      ? '이 Worker에서 쓸 수 있는 Gemini 모델이 없어요 · '
      : 'AI 모델이 모두 실패했어요 · ') + tried.join(' | ').slice(0, 260));
  }
  throw lastErr;
}

/* ---------- 2-b. Workers AI 대체 분석 (Gemini 위치 제한 대비) ---------- */
function locationBlocked(msg) {
  return /User location is not supported|not supported for the API use/i.test(String(msg || ''));
}

async function callWorkersAI(env, prompt, imgData, imgMime) {
  if (!env || !env.AI) throw fail(502, 'Workers AI 바인딩(AI)이 없어요 · 설정 → 바인딩에서 추가해 주세요');
  const tried = [];
  for (const model of AI_MODELS) {
    const out = await aiOnce(env, model, prompt, imgData, imgMime);
    if (out.ok) return { value: out.value, model: model };
    const detail = cleanMsg(out.msg) || String(out.status || '연결 실패');
    tried.push(model.split('/').pop() + ' → ' + detail);
    console.log('workers-ai ' + model + ' → ' + (out.status || 0) + (out.msg ? ' · ' + cleanMsg(out.msg) : ''));
  }
  throw fail(502, 'Workers AI 대체 분석에 실패했어요 · ' + tried.join(' | ').slice(0, 240));
}

/* 모델마다 입력 형식이 달라서 두 가지를 차례로 시도해요.
 *  A) 최신 비전 모델: messages + image_url(dataURL)  B) 구형: image(dataURL) + messages */
async function aiOnce(env, model, prompt, imgData, imgMime) {
  const dataUrl = imgData ? 'data:' + (imgMime || 'image/jpeg') + ';base64,' + imgData : '';
  if (!dataUrl) {
    return aiRun(env, model, { messages: [{ role: 'user', content: prompt }], max_tokens: 700 });
  }
  const a = await aiRun(env, model, {
    messages: [{ role: 'user', content: [
      { type: 'image_url', image_url: { url: dataUrl } },
      { type: 'text', text: prompt }
    ] }],
    max_tokens: 700,
    temperature: 0.4
  });
  if (a.ok) return a;
  const b = await aiRun(env, model, {
    messages: [{ role: 'user', content: prompt }],
    image: dataUrl,
    max_tokens: 700,
    temperature: 0.4
  });
  if (b.ok) return b;
  return { ok: false, status: b.status || a.status, msg: a.msg || b.msg };
}

async function aiRun(env, model, input) {
  let res;
  try {
    res = await env.AI.run(model, input);
  } catch (e) {
    return { ok: false, status: 0, msg: (e && e.message) || 'Workers AI 실행에 실패했어요' };
  }
  const text = aiText(res);
  if (!text) return { ok: false, status: 200, msg: '빈 응답' };
  const parsed = parseAI(text);
  if (!parsed) return { ok: false, status: 200, msg: 'JSON을 읽지 못했어요 · ' + text };
  return { ok: true, value: parsed };
}

function aiText(res) {
  if (!res) return '';
  if (typeof res === 'string') return res;
  if (typeof res.response === 'string' && res.response) return res.response;
  const ch = res.choices && res.choices[0];
  if (ch && ch.message) {
    if (typeof ch.message.content === 'string') return ch.message.content;
    if (Array.isArray(ch.message.content)) {
      return ch.message.content.map(function (p) { return (p && p.text) || ''; }).join('');
    }
  }
  if (typeof res.result === 'string') return res.result;
  return '';
}

function parseAI(s) {
  if (!s) return null;
  let t = String(s).replace(/```(?:json)?/gi, '').trim();
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    const o = JSON.parse(t.slice(a, b + 1));
    const p = num(o.price);
    const arr = function (v) {
      return (Array.isArray(v) ? v : (v ? [v] : []))
        .map(function (x) { return String(x || '').replace(/\s+/g, ' ').trim().slice(0, 40); })
        .filter(Boolean).slice(0, 2);
    };
    return {
      name: String(o.name || '').replace(/\s+/g, ' ').trim().slice(0, 60),
      price: p > 0 ? p : 0,
      pros: arr(o.pros),
      cons: arr(o.cons),
      verdict: String(o.verdict || '').replace(/\s+/g, ' ').trim().slice(0, 80)
    };
  } catch (e) {
    return null;
  }
}
