export default function HomePage() {
  return (
    <main className="p-8 font-sans">
      <h1 className="text-2xl font-semibold">Twiggy Genie</h1>
      <p className="mt-2 text-sm text-neutral-600">
        API and MCP server are running. Connect an MCP client to <code>/mcp</code> with a Bearer
        token from <code>POST /api/eval/token</code>.
      </p>
    </main>
  );
}
