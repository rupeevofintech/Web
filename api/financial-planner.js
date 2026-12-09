const languages = new Map([["en", "English"], ["hi", "Hindi in Devanagari"], ["hinglish", "Hinglish in Latin script"]]);
const fields = ["beforeLoan", "emi", "monthlyGoal", "remaining"];

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!req.headers["content-type"]?.startsWith("application/json")) {
    return res.status(415).json({ error: "Send JSON" });
  }
  const data = req.body;
  if (!data || typeof data !== "object" || !languages.has(data.language) ||
      fields.some((field) => !Number.isFinite(data[field]) || Math.abs(data[field]) > 400000000) ||
      data.emi < 0 || data.monthlyGoal < 0 ||
      Math.abs(data.beforeLoan - data.emi - data.monthlyGoal - data.remaining) > 0.02) {
    return res.status(400).json({ error: "Invalid budget summary" });
  }

  const key = process.env.OPENAI_API_KEY;
  if (!key) return res.status(503).json({ error: "AI explanations are unavailable" });
  const summary = Object.fromEntries(fields.map((field) => [field, data[field]]));
  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      signal: AbortSignal.timeout(12000),
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        max_completion_tokens: 240,
        store: false,
        messages: [
          { role: "system", content: "You explain an Indian monthly budget using four precomputed INR figures. State whether there is a surplus, shortfall or zero balance and suggest up to two practical adjustments or scenarios to compare. Write in " + languages.get(data.language) + ". Use plain text under 100 words. Do not quote or recalculate amounts, infer personal details, promote products, give investment advice, recommend taking a loan, or predict approval." },
          { role: "user", content: JSON.stringify(summary) }
        ]
      })
    });
    if (!response.ok) return res.status(502).json({ error: "AI provider unavailable" });
    const result = await response.json();
    const explanation = result.choices?.[0]?.message?.content?.trim();
    if (!explanation) return res.status(502).json({ error: "Empty explanation" });
    return res.status(200).json({ explanation });
  } catch {
    return res.status(502).json({ error: "Could not generate an explanation" });
  }
};
