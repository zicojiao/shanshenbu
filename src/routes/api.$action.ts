import { createFileRoute } from '@tanstack/react-router'
import { env } from 'cloudflare:workers'

function handle({ request }: { request: Request }) {
  return env.ARENA.getByName('leaderboard').fetch(request)
}

export const Route = createFileRoute('/api/$action')({
  server: { handlers: { GET: handle, POST: handle } },
})
