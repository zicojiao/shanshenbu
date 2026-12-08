import { createRootRoute, HeadContent, Outlet, Scripts } from '@tanstack/react-router'

export const Route = createRootRoute({
  validateSearch: (search): { lang?: 'en' | 'zh-CN' } =>
    search.lang === 'en' || search.lang === 'zh-CN' ? { lang: search.lang } : {},
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { title: 'Shanshenbu' },
    ],
  }),
  component: Root,
})

function Root() {
  const { lang = 'en' } = Route.useSearch()
  return (
    <html lang={lang}><head><HeadContent /></head><body><Outlet /><Scripts /></body></html>
  )
}
