// ili backend: web search (Tavily) + cited answer (Claude).
// Env vars to set in Netlify: TAVILY_API_KEY, ANTHROPIC_API_KEY

const json = (code, body) => ({
  statusCode: code,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  body: JSON.stringify(body),
});

exports.handler = async (event) => {
  const q = ((event.queryStringParameters || {}).q || "").trim().slice(0, 300);
  if (!q) return json(400, { error: "Missing query" });

  try {
    // 1) Search the live web
    const sres = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + process.env.TAVILY_API_KEY,
      },
      body: JSON.stringify({ query: q, max_results: 5 }),
    });
    if (!sres.ok) throw new Error("search failed " + sres.status);
    const sdata = await sres.json();
    const results = (sdata.results || []).slice(0, 5);
    if (!results.length) return json(200, { answer: "I could not find good sources for that.", sources: [] });

    // 2) Ask Claude to answer only from those sources
    const context = results
      .map((r, i) => `[${i + 1}] ${r.title}\n${(r.content || "").slice(0, 900)}`)
      .join("\n\n");

    const ares = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: "claude-sonnet-5-5",
        max_tokens: 500,
        system:
          "You are ili, a search assistant. Answer the question in 3-5 short sentences using ONLY the numbered sources. Say so if the sources do not cover it. Do not invent facts. Plain text only.",
        messages: [{ role: "user", content: `Question: ${q}\n\nSources:\n${context}` }],
      }),
    });
    if (!ares.ok) throw new Error("answer failed " + ares.status);
    const adata = await ares.json();
    const answer = (adata.content || []).map((c) => c.text || "").join("").trim();

    return json(200, {
      answer,
      sources: results.map((r) => ({ title: r.title, url: r.url })),
    });
  } catch (e) {
    return json(502, { error: "ili backend error" });
  }
};
