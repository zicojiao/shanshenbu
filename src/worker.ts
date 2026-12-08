import start from '@tanstack/react-start/server-entry'
import { crawlResponse } from './seo.js'
export { Arena } from './server/arena'

export default {
  fetch(request: Request) {
    const url = new URL(request.url)
    if (url.pathname === '/robots.txt' || url.pathname === '/sitemap.xml') {
      return crawlResponse(url)
    }
    if (['/game.html', '/index.html'].includes(url.pathname)) {
      url.pathname = '/'
      return Response.redirect(url, 308)
    }
    return start.fetch(request)
  },
}
