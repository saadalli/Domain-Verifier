import { Router } from "express";
import multer from "multer";
import * as XLSX from "xlsx";
import { randomUUID } from "crypto";
import { logger } from "../lib/logger.js";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });
const anthropicApiKey =
  process.env.ANTHROPIC_API_KEY?.trim() ??
  process.env.ANTROPHIC_API_KEY?.trim() ??
  "";
const hasAnthropicApiKey = Boolean(anthropicApiKey);
const groqApiKey = process.env.GROQ_API_KEY?.trim() ?? "";
const hasGroqApiKey = Boolean(groqApiKey);
const groqModel = process.env.GROQ_MODEL?.trim() || "llama-3.3-70b-versatile";
const anthropicModel = process.env.ANTHROPIC_MODEL?.trim() || "claude-3-5-sonnet-20241022";
const anthropicModelCandidates = Array.from(
  new Set(
    [
      anthropicModel,
      "claude-sonnet-4-20250514",
      "claude-3-7-sonnet-20250219",
      "claude-3-5-sonnet-20240620",
      "claude-3-5-haiku-20241022",
      "claude-3-haiku-20240307",
    ].filter(Boolean),
  ),
);

type JobStatus = "pending" | "processing" | "completed" | "failed";
type ResultStatus = "pending" | "processing" | "verified" | "unverified" | "error";

type InMemoryJob = {
  id: string;
  category: string;
  status: JobStatus;
  totalDomains: number;
  processedDomains: number;
  verifiedCount: number;
  unverifiedCount: number;
  errorCount: number;
  createdAt: Date;
  completedAt: Date | null;
};

type InMemoryDomainResult = {
  id: string;
  jobId: string;
  domain: string;
  companyName: string | null;
  verified: boolean | null;
  reason: string | null;
  status: ResultStatus;
  errorMessage: string | null;
  processedAt: Date | null;
};

const jobsStore = new Map<string, InMemoryJob>();
const resultsStore = new Map<string, InMemoryDomainResult[]>();

function normalizeDomain(raw: string): string {
  let d = raw.trim().toLowerCase();
  d = d.replace(/^https?:\/\//i, "").replace(/^www\./i, "").split("/")[0].split("?")[0];
  return d;
}

async function fetchWebsiteContent(domain: string): Promise<string> {
  const urls = [`https://${domain}`, `http://${domain}`];
  for (const url of urls) {
    try {
      const res: any = await fetch(url, {
        signal: AbortSignal.timeout(12000),
        headers: { "User-Agent": "Mozilla/5.0 (compatible; DomainVerifier/1.0)" },
      });
      const html = await res.text();
      const text = html
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 4000);
      return text;
    } catch {
      continue;
    }
  }
  return "";
}

async function verifyDomainWithGroq(
  domain: string,
  content: string,
  category: string,
): Promise<{ companyName: string | null; verified: boolean; reason: string }> {
  if (!content) {
    return { companyName: null, verified: false, reason: "Could not fetch website content." };
  }

  const prompt = `You are a business domain classifier. Analyze the following website content and determine if the company belongs to the category: "${category}".

Domain: ${domain}
Website content (truncated):
${content}

Respond ONLY with a JSON object (no markdown, no explanation outside JSON):
{
  "companyName": "name of the company or null if unclear",
  "verified": true or false,
  "reason": "one sentence explaining your decision"
}`;

  const response: any = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    signal: AbortSignal.timeout(30000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${groqApiKey}`,
    },
    body: JSON.stringify({
      model: groqModel,
      temperature: 0.2,
      max_tokens: 512,
      messages: [{ role: "user", content: prompt }],
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Groq API error (${response.status}): ${errorText.slice(0, 400)}`);
  }

  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const raw = payload.choices?.[0]?.message?.content ?? "";
  try {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("No JSON found");
    const parsed = JSON.parse(jsonMatch[0]);
    return {
      companyName: parsed.companyName ?? null,
      verified: Boolean(parsed.verified),
      reason: parsed.reason ?? "",
    };
  } catch {
    return { companyName: null, verified: false, reason: "Failed to parse AI response." };
  }
}

async function verifyDomainWithAnthropic(
  domain: string,
  content: string,
  category: string,
): Promise<{ companyName: string | null; verified: boolean; reason: string }> {
  if (!content) {
    return { companyName: null, verified: false, reason: "Could not fetch website content." };
  }
  if (!hasAnthropicApiKey) {
    throw new Error("ANTHROPIC_API_KEY is not configured");
  }

  const prompt = `You are a business domain classifier. Analyze the following website content and determine if the company belongs to the category: "${category}".

Domain: ${domain}
Website content (truncated):
${content}

Respond ONLY with a JSON object (no markdown, no explanation outside JSON):
{
  "companyName": "name of the company or null if unclear",
  "verified": true or false,
  "reason": "one sentence explaining your decision"
}`;

  let lastError = "";
  for (const model of anthropicModelCandidates) {
    const response: any = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: AbortSignal.timeout(30000),
      headers: {
        "Content-Type": "application/json",
        "x-api-key": anthropicApiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 512,
        messages: [{ role: "user", content: prompt }],
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      lastError = `Anthropic API error (${response.status}) model ${model}: ${errorText.slice(0, 250)}`;
      // Try next model if this one doesn't exist for current account.
      if (response.status === 404 || response.status === 400) {
        continue;
      }
      throw new Error(lastError);
    }

    const payload = (await response.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const raw = payload.content?.find((part) => part.type === "text")?.text ?? "";
    try {
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (!jsonMatch) throw new Error("No JSON found");
      const parsed = JSON.parse(jsonMatch[0]);
      return {
        companyName: parsed.companyName ?? null,
        verified: Boolean(parsed.verified),
        reason: parsed.reason ?? "",
      };
    } catch {
      return { companyName: null, verified: false, reason: "Failed to parse AI response." };
    }
  }

  throw new Error(lastError || "No compatible Anthropic model found for this API key.");
}

async function verifyDomainWithAi(
  domain: string,
  content: string,
  category: string,
): Promise<{ companyName: string | null; verified: boolean; reason: string }> {
  if (!content) {
    return {
      companyName: null,
      verified: false,
      reason: "Could not fetch website content; marked as unverified.",
    };
  }

  if (hasAnthropicApiKey) {
    try {
      return await verifyDomainWithAnthropic(domain, content, category);
    } catch (anthropicErr) {
      if (hasGroqApiKey) {
        try {
          return await verifyDomainWithGroq(domain, content, category);
        } catch (groqErr) {
          const anthropicMsg =
            anthropicErr instanceof Error ? anthropicErr.message : String(anthropicErr);
          const groqMsg = groqErr instanceof Error ? groqErr.message : String(groqErr);
          return {
            companyName: null,
            verified: false,
            reason: `AI providers failed (Anthropic + Groq). Anthropic: ${anthropicMsg.slice(0, 120)} | Groq: ${groqMsg.slice(0, 120)}`,
          };
        }
      }

      const msg = anthropicErr instanceof Error ? anthropicErr.message : String(anthropicErr);
      return {
        companyName: null,
        verified: false,
        reason: `Anthropic failed: ${msg.slice(0, 160)}`,
      };
    }
  }

  if (hasGroqApiKey) {
    try {
      return await verifyDomainWithGroq(domain, content, category);
    } catch (groqErr) {
      const msg = groqErr instanceof Error ? groqErr.message : String(groqErr);
      return {
        companyName: null,
        verified: false,
        reason: `Groq failed: ${msg.slice(0, 160)}`,
      };
    }
  }

  return {
    companyName: null,
    verified: false,
    reason: "No AI provider key configured.",
  };
}

function extractUniqueDomainsFromBuffer(buffer: Buffer): string[] {
  const workbook = XLSX.read(buffer, { type: "buffer" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 }) as unknown[][];

  const domains: string[] = [];
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    for (const cell of row) {
      const val = String(cell ?? "").trim();
      if (!val) continue;
      const normalized = normalizeDomain(val);
      if (normalized && normalized.includes(".") && !normalized.startsWith("#")) {
        domains.push(normalized);
      }
    }
  }

  return [...new Set(domains)];
}

function buildResultsWorkbook(results: InMemoryDomainResult[]) {
  const verifiedRows = results
    .filter((r) => r.verified === true)
    .map((r) => ({
      Domain: r.domain,
      "Company Name": r.companyName ?? "",
      Reason: r.reason ?? "",
      "Processed At": r.processedAt ? r.processedAt.toISOString() : "",
    }));

  const unverifiedRows = results
    .filter((r) => r.verified === false || r.status === "error")
    .map((r) => ({
      Domain: r.domain,
      "Company Name": r.companyName ?? "",
      Status: r.status,
      Reason: r.reason ?? r.errorMessage ?? "",
      "Processed At": r.processedAt ? r.processedAt.toISOString() : "",
    }));

  const wb = XLSX.utils.book_new();
  const wsVerified = XLSX.utils.json_to_sheet(
    verifiedRows.length ? verifiedRows : [{ Domain: "No verified domains" }],
  );
  const wsUnverified = XLSX.utils.json_to_sheet(
    unverifiedRows.length ? unverifiedRows : [{ Domain: "No unverified domains" }],
  );
  XLSX.utils.book_append_sheet(wb, wsVerified, "Verified");
  XLSX.utils.book_append_sheet(wb, wsUnverified, "Unverified");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
}

async function processJobInBackground(jobId: string, domains: string[], category: string) {
  const job = jobsStore.get(jobId);
  if (!job) return;
  job.status = "processing";

  for (const domain of domains) {
    const resultRow = resultsStore.get(jobId)?.find((r) => r.domain === domain);
    if (!resultRow) continue;
    resultRow.status = "processing";

    try {
      const content = await fetchWebsiteContent(domain);
      const { companyName, verified, reason } = await verifyDomainWithAi(domain, content, category);
      resultRow.status = verified ? "verified" : "unverified";
      resultRow.companyName = companyName;
      resultRow.verified = verified;
      resultRow.reason = reason;
      resultRow.errorMessage = null;
      resultRow.processedAt = new Date();

      job.processedDomains += 1;
      if (verified) job.verifiedCount += 1;
      else job.unverifiedCount += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      resultRow.status = "error";
      resultRow.errorMessage = msg;
      resultRow.processedAt = new Date();

      job.processedDomains += 1;
      job.errorCount += 1;
    }
  }

  job.status = "completed";
  job.completedAt = new Date();
}

router.post("/jobs/upload", upload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: "No file uploaded" });
      return;
    }

    const category = (req.body.category as string)?.trim();
    if (!category) {
      res.status(400).json({ error: "category is required" });
      return;
    }

    if (!hasAnthropicApiKey && !hasGroqApiKey) {
      res.status(503).json({
        error:
          "No AI provider key configured. Set ANTHROPIC_API_KEY or GROQ_API_KEY and restart the API.",
      });
      return;
    }

    const uniqueDomains = extractUniqueDomainsFromBuffer(req.file.buffer);

    if (uniqueDomains.length === 0) {
      res.status(400).json({ error: "No valid domains found in the Excel file. Ensure domains are in a column." });
      return;
    }

    const results: InMemoryDomainResult[] = [];
    for (const domain of uniqueDomains) {
      const row: InMemoryDomainResult = {
        id: randomUUID(),
        jobId: "direct-download",
        domain,
        companyName: null,
        verified: null,
        reason: null,
        status: "processing",
        errorMessage: null,
        processedAt: null,
      };

      try {
        const content = await fetchWebsiteContent(domain);
        const { companyName, verified, reason } = await verifyDomainWithAi(
          domain,
          content,
          category,
        );
        row.status = verified ? "verified" : "unverified";
        row.companyName = companyName;
        row.verified = verified;
        row.reason = reason;
        row.processedAt = new Date();
      } catch (err) {
        row.status = "error";
        row.errorMessage = err instanceof Error ? err.message : String(err);
        row.processedAt = new Date();
      }

      results.push(row);
    }

    const buf = buildResultsWorkbook(results);
    const filename = `verification_${category.replace(/\s+/g, "_")}_${Date.now()}.xlsx`;
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader("Content-Disposition", `attachment; filename=\"${filename}\"`);
    res.send(buf);
  } catch (err) {
    logger.error({ err }, "Error creating job");
    res.status(500).json({ error: "Failed to process file" });
  }
});

router.post("/jobs/parse", upload.single("file"), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: "No file uploaded" });
      return;
    }
    const uniqueDomains = extractUniqueDomainsFromBuffer(req.file.buffer);
    if (uniqueDomains.length === 0) {
      res.status(400).json({ error: "No valid domains found in the Excel file. Ensure domains are in a column." });
      return;
    }
    res.json({ domains: uniqueDomains });
  } catch (err) {
    logger.error({ err }, "Error parsing uploaded file");
    res.status(500).json({ error: "Failed to parse file" });
  }
});

router.post("/jobs/verify-domain", async (req, res) => {
  try {
    const domain = String(req.body?.domain ?? "").trim();
    const category = String(req.body?.category ?? "").trim();
    if (!domain || !category) {
      res.status(400).json({ error: "domain and category are required" });
      return;
    }
    if (!hasAnthropicApiKey && !hasGroqApiKey) {
      res.status(503).json({
        error: "No AI provider key configured. Set ANTHROPIC_API_KEY or GROQ_API_KEY and restart the API.",
      });
      return;
    }

    const normalizedDomain = normalizeDomain(domain);
    const row: InMemoryDomainResult = {
      id: randomUUID(),
      jobId: "direct-progress",
      domain: normalizedDomain,
      companyName: null,
      verified: null,
      reason: null,
      status: "processing",
      errorMessage: null,
      processedAt: null,
    };

    try {
      const content = await fetchWebsiteContent(normalizedDomain);
      const result = await verifyDomainWithAi(normalizedDomain, content, category);
      row.status = result.verified ? "verified" : "unverified";
      row.companyName = result.companyName;
      row.verified = result.verified;
      row.reason = result.reason;
      row.processedAt = new Date();
    } catch (err) {
      // Keep hard failures rare; treat most runtime failures as unverified.
      row.status = "unverified";
      row.verified = false;
      row.reason = `Verification failed: ${err instanceof Error ? err.message : String(err)}`;
      row.errorMessage = null;
      row.processedAt = new Date();
    }

    res.json({
      ...row,
      processedAt: row.processedAt?.toISOString() ?? null,
    });
  } catch (err) {
    logger.error({ err }, "Error verifying domain");
    res.status(500).json({ error: "Failed to verify domain" });
  }
});

router.post("/jobs/download-json", async (req, res) => {
  try {
    const category = String(req.body?.category ?? "domains").trim() || "domains";
    const rawResults = Array.isArray(req.body?.results) ? req.body.results : [];
    const results: InMemoryDomainResult[] = rawResults.map((item: any) => ({
      id: String(item.id ?? randomUUID()),
      jobId: "direct-progress",
      domain: String(item.domain ?? ""),
      companyName: item.companyName ? String(item.companyName) : null,
      verified: typeof item.verified === "boolean" ? item.verified : null,
      reason: item.reason ? String(item.reason) : null,
      status: (item.status as ResultStatus) ?? "error",
      errorMessage: item.errorMessage ? String(item.errorMessage) : null,
      processedAt: item.processedAt ? new Date(item.processedAt) : null,
    }));

    const buf = buildResultsWorkbook(results);
    const filename = `verification_${category.replace(/\s+/g, "_")}_${Date.now()}.xlsx`;
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(buf);
  } catch (err) {
    logger.error({ err }, "Error generating JSON-based download");
    res.status(500).json({ error: "Failed to generate download" });
  }
});

router.get("/jobs", async (req, res) => {
  try {
    const jobs = [...jobsStore.values()].sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    );
    const formatted = jobs.map((j) => ({
      ...j,
      createdAt: j.createdAt.toISOString(),
      completedAt: j.completedAt ? j.completedAt.toISOString() : null,
    }));
    res.json(formatted);
  } catch (err) {
    logger.error({ err }, "Error listing jobs");
    res.status(500).json({ error: "Failed to list jobs" });
  }
});

router.get("/jobs/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const job = jobsStore.get(id);
    if (!job) {
      res.status(404).json({ error: "Job not found" });
      return;
    }
    res.json({
      ...job,
      createdAt: job.createdAt.toISOString(),
      completedAt: job.completedAt ? job.completedAt.toISOString() : null,
    });
  } catch (err) {
    logger.error({ err }, "Error fetching job");
    res.status(500).json({ error: "Failed to fetch job" });
  }
});

router.get("/jobs/:id/results", async (req, res) => {
  try {
    const { id } = req.params;
    const job = jobsStore.get(id);
    if (!job) {
      res.status(404).json({ error: "Job not found" });
      return;
    }
    const results = resultsStore.get(id) ?? [];
    const formatted = results.map((r) => ({
      ...r,
      processedAt: r.processedAt ? r.processedAt.toISOString() : null,
    }));
    res.json(formatted);
  } catch (err) {
    logger.error({ err }, "Error fetching results");
    res.status(500).json({ error: "Failed to fetch results" });
  }
});

router.get("/jobs/:id/download", async (req, res) => {
  try {
    const { id } = req.params;
    const job = jobsStore.get(id);
    if (!job) {
      res.status(404).json({ error: "Job not found" });
      return;
    }
    const results = resultsStore.get(id) ?? [];

    const verifiedRows = results
      .filter((r) => r.verified === true)
      .map((r) => ({
        Domain: r.domain,
        "Company Name": r.companyName ?? "",
        Reason: r.reason ?? "",
        "Processed At": r.processedAt ? r.processedAt.toISOString() : "",
      }));

    const unverifiedRows = results
      .filter((r) => r.verified === false || r.status === "error")
      .map((r) => ({
        Domain: r.domain,
        "Company Name": r.companyName ?? "",
        Status: r.status,
        Reason: r.reason ?? r.errorMessage ?? "",
        "Processed At": r.processedAt ? r.processedAt.toISOString() : "",
      }));

    const wb = XLSX.utils.book_new();
    const wsVerified = XLSX.utils.json_to_sheet(verifiedRows.length ? verifiedRows : [{ Domain: "No verified domains" }]);
    const wsUnverified = XLSX.utils.json_to_sheet(unverifiedRows.length ? unverifiedRows : [{ Domain: "No unverified domains" }]);
    XLSX.utils.book_append_sheet(wb, wsVerified, "Verified");
    XLSX.utils.book_append_sheet(wb, wsUnverified, "Unverified");

    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    const filename = `verification_${job.category.replace(/\s+/g, "_")}_${id.slice(0, 8)}.xlsx`;
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(buf);
  } catch (err) {
    logger.error({ err }, "Error generating download");
    res.status(500).json({ error: "Failed to generate download" });
  }
});

router.get("/stats", async (req, res) => {
  try {
    const jobs = [...jobsStore.values()];
    const totalJobs = jobs.length;
    const completedJobs = jobs.filter((j) => j.status === "completed").length;
    const totalDomainsProcessed = jobs.reduce((s, j) => s + j.processedDomains, 0);
    const totalVerified = jobs.reduce((s, j) => s + j.verifiedCount, 0);
    const totalUnverified = jobs.reduce((s, j) => s + j.unverifiedCount, 0);
    const verificationRate = totalDomainsProcessed > 0 ? totalVerified / totalDomainsProcessed : 0;
    res.json({ totalJobs, completedJobs, totalDomainsProcessed, totalVerified, totalUnverified, verificationRate });
  } catch (err) {
    logger.error({ err }, "Error fetching stats");
    res.status(500).json({ error: "Failed to fetch stats" });
  }
});

export default router;
