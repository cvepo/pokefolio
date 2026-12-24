import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import { authenticateBotRequest, isAuthFailure, requireScope } from "@/lib/bot/auth"
import { createPokefolioMcpServer } from "@/lib/bot/mcp-server"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

async function handleMcp(request: Request) {
  const actor = await authenticateBotRequest(request.headers.get("authorization"))
  if (isAuthFailure(actor)) {
    return Response.json({ error: actor.error }, { status: actor.status })
  }
  const denied = requireScope(actor, "read")
  if (denied) {
    return Response.json({ error: denied.error }, { status: denied.status })
  }

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  const server = createPokefolioMcpServer(actor)
  await server.connect(transport)
  return transport.handleRequest(request)
}

export { handleMcp as GET, handleMcp as POST, handleMcp as DELETE }
