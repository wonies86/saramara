// 사라마라 링크 정보 프록시 — Cloudflare Workers 무료 플랜에 그대로 붙여넣어 쓰세요.
// 1) dash.cloudflare.com → Workers & Pages → Create → Worker → 이 코드 붙여넣기 → Deploy
// 2) 배포된 주소(https://이름.계정.workers.dev)를 사라마라 ⚙️ 설정 → "링크 정보 프록시"에 입력
// 쓰는 법: GET https://...workers.dev/?url=<상품 페이지 주소(인코딩)>
// 응답:   {"title":"...","description":"...","image":"https://...","price":"12300"}

export default {
  async fetch(req) {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json; charset=utf-8' };
    if (req.method === 'OPTIONS') return new Response('', { headers: cors });
    const target = new URL(req.url).searchParams.get('url');
    if (!target || !/^https?:\/\//i.test(target)) return json({ error: 'url 파라미터가 필요해요' }, 400, cors);
    let html = '';
    try {
      const res = await fetch(target, { redirect: 'follow', headers: {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        'Accept': 'text/html,application/xhtml+xml', 'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.8' } });
      if (!res.ok) return json({ error: '원본 응답 ' + res.status }, 502, cors);
      html = await res.text();
    } catch (e) { return json({ error: '원본을 불러오지 못했어요' }, 502, cors); }
    const clean = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
    const meta = (names) => {
      for (const n of names) {
        const r = new RegExp('<meta[^>]+(?:property|name)=["\']' + n + '["\'][^>]*content=["\']([^"\']*)', 'i');
        const r2 = new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]*(?:property|name)=["\']' + n + '["\']', 'i');
        const m = html.match(r) || html.match(r2);
        if (m && m[1]) return clean(m[1]);
      }
      return '';
    };
    const title = meta(['og:title', 'twitter:title']) || clean(((html.match(/<title[^>]*>([^<]*)/i) || [])[1] || '').trim());
    return json({ title, description: meta(['og:description', 'twitter:description', 'description']),
      image: meta(['og:image', 'twitter:image', 'image']), price: meta(['product:price:amount', 'og:price:amount']) }, 200, cors);
  }
};
function json(body, status, headers) { return new Response(JSON.stringify(body), { status, headers }); }
