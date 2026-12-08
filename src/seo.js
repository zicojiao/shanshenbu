const siteUrl = import.meta.env.VITE_SITE_URL;
const gameUrl = siteUrl ? new URL('/', siteUrl).href : '/';
const languageLinks = [
  { rel: 'alternate', hrefLang: 'en', href: gameUrl },
  { rel: 'alternate', hrefLang: 'zh-CN', href: gameUrl + '?lang=zh-CN' },
  { rel: 'alternate', hrefLang: 'x-default', href: gameUrl },
];
export const searchCopy = {
  en: {
    noScript: 'Enable JavaScript to play Shanshenbu. Dodge obstacles solo, challenge a friend to a duel, or compete on the leaderboard.',
    name: 'Shanshenbu', locale: 'en_US', image: '/shanshenbu-og-en.jpg',
    imageAlt: 'iShowSpeed in the blue Shanshenbu arena beside the game title', canonical: languageLinks[0].href,
    title: 'Shanshenbu – Online Dodge Game & 1v1 Duels',
    description: 'Play as iShowSpeed in Shanshenbu. Swipe or use the arrow keys to dodge obstacles, climb the solo leaderboard, or challenge a friend to a 1v1 duel.',
  },
  'zh-CN': {
    noScript: '请开启 JavaScript 体验闪身步。左右闪开障碍，单人冲榜或邀请好友对战。',
    name: '闪身步', locale: 'zh_CN', image: '/shanshenbu-og-zh.jpg',
    imageAlt: '蓝色游戏场景中的 iShowSpeed，旁边是闪身步标题', canonical: languageLinks[1].href,
    title: '闪身步 Shanshenbu｜在线闪避游戏，和好友 1v1',
    description: '在闪身步里扮演 iShowSpeed，手机左右滑动或用键盘方向键躲障碍。单人冲榜，或邀请好友来一场 1v1 对战。',
  },
};

export function gameMetadata(language) {
  const { title, description, canonical, name, locale, imageAlt, image } = searchCopy[language];
  const other = searchCopy[language === 'en' ? 'zh-CN' : 'en'];
  const imageUrl = siteUrl ? new URL(image, siteUrl).href : image;
  return {
    meta: [
      { title },
      { name: 'description', content: description },
      { property: 'og:type', content: 'website' },
      { property: 'og:site_name', content: name },
      { property: 'og:locale', content: locale },
      { property: 'og:locale:alternate', content: other.locale },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:url', content: canonical },
      { property: 'og:image', content: imageUrl },
      { property: 'og:image:type', content: 'image/jpeg' },
      { property: 'og:image:width', content: '1200' },
      { property: 'og:image:height', content: '630' },
      { property: 'og:image:alt', content: imageAlt },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:title', content: title },
      { name: 'twitter:description', content: description },
      { name: 'twitter:image', content: imageUrl },
      { name: 'twitter:image:alt', content: imageAlt },
    ],
    links: [
      { rel: 'canonical', href: canonical },
      ...languageLinks,
      { rel: 'icon', type: 'image/svg+xml', sizes: 'any', href: '/shanshenbu.svg' },
      { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' },
    ],
    scripts: [{
      type: 'application/ld+json',
      children: JSON.stringify({
        '@context': 'https://schema.org', '@type': 'VideoGame',
        name, alternateName: other.name, url: canonical, image: imageUrl, description,
        gamePlatform: 'Web browser', inLanguage: ['en', 'zh-CN'],
        playMode: ['https://schema.org/SinglePlayer', 'https://schema.org/MultiPlayer'],
      }),
    }],
  };
}

export function crawlResponse(url) {
  const origin = siteUrl || url.origin;
  if (url.pathname === '/robots.txt') {
    const sitemap = new URL('/sitemap.xml', origin).href;
    return new Response(`User-agent: *\nAllow: /\nSitemap: ${sitemap}\n`, {
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
  const alternates = languageLinks.map(({ hrefLang, href }) =>
    `    <xhtml:link rel="alternate" hreflang="${hrefLang}" href="${new URL(href, origin).href}" />`
  ).join('\n');
  const entries = Object.values(searchCopy).map(({ canonical }) =>
    `  <url>\n    <loc>${new URL(canonical, origin).href}</loc>\n${alternates}\n  </url>`
  ).join('\n');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries}\n</urlset>\n`, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
}
