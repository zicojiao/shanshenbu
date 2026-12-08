const siteUrl = import.meta.env.VITE_SITE_URL;
const gameUrl = siteUrl ? new URL('/', siteUrl).href : '/';
export const searchCopy = {
  en: {
    noScript: 'Enable JavaScript to play Shanshenbu. Dodge obstacles solo, challenge a friend to a duel, or compete on the leaderboard.',
    name: 'Shanshenbu', locale: 'en_US', image: '/ishowspeed-avatar.webp',
    imageAlt: 'iShowSpeed in Shanshenbu', canonical: gameUrl,
    title: 'Shanshenbu (闪身步) – Play the Online Dodge Game',
    description: 'Play Shanshenbu, the dodge game inspired by the Chinese sidestep meme. Swipe or use the arrow keys to dodge obstacles, climb the leaderboard, or duel a friend.',
  },
  'zh-CN': {
    noScript: '请开启 JavaScript 体验闪身步。左右闪开障碍，单人冲榜或邀请好友对战。',
    name: '闪身步', locale: 'zh_CN', image: '/ishowspeed-avatar.webp',
    imageAlt: '闪身步里的 iShowSpeed', canonical: gameUrl + '?lang=zh-CN',
    title: '闪身步 Shanshenbu – 在线闪避游戏与好友对战',
    description: '跟着闪身步左右躲开迎面的障碍。手机滑动或键盘方向键都能玩，挑战更快的节奏，登上排行榜，或邀请好友来一场双人对战。',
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
      { property: 'og:image:alt', content: imageAlt },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:title', content: title },
      { name: 'twitter:description', content: description },
      { name: 'twitter:image', content: imageUrl },
      { name: 'twitter:image:alt', content: imageAlt },
    ],
    links: [
      { rel: 'canonical', href: canonical },
      { rel: 'alternate', hrefLang: 'en', href: searchCopy.en.canonical },
      { rel: 'alternate', hrefLang: 'zh-CN', href: searchCopy['zh-CN'].canonical },
      { rel: 'alternate', hrefLang: 'x-default', href: gameUrl },
      { rel: 'icon', type: 'image/svg+xml', sizes: 'any', href: '/shanshenbu.svg' },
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
