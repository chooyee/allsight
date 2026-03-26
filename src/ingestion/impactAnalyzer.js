import { v4 as uuidv4 } from "uuid";

const IMPACT_RULES = [
  {
    category: "credit_deterioration",
    basel_lens: "Credit Risk RWA / Expected Credit Loss",
    severity: "high",
    keywords: ["default", "restructuring", "downgrade", "liquidity", "payment delay", "refinancing", "distress"],
    rationale: "Borrower distress can increase expected credit losses and raise risk-weighted asset pressure.",
  },
  {
    category: "sector_stress",
    basel_lens: "Sectoral Concentration / Pillar 2 Supervisory Review",
    severity: "medium",
    keywords: ["sector", "downturn", "slowdown", "construction", "commodity", "supply chain"],
    rationale: "Sector stress may amplify concentration risk and drive cross-bank correlated losses.",
  },
  {
    category: "liquidity_pressure",
    basel_lens: "Liquidity Coverage Ratio / Net Stable Funding Ratio",
    severity: "medium",
    keywords: ["cash flow", "liquidity", "refinancing", "funding", "working capital"],
    rationale: "Funding or liquidity strain can spill into broader balance-sheet pressure and refinancing risk.",
  },
  {
    category: "capital_buffer_pressure",
    basel_lens: "Capital Buffers / CET1",
    severity: "medium",
    keywords: ["loss", "impairment", "write-down", "capital", "provision"],
    rationale: "Loss or provisioning pressure can weaken capital buffers for banks with concentrated exposures.",
  },
];

export function assessArticleImpacts(article, matchedBorrowers, exposedBanks, preComputedImpacts = null) {
  // Use pre-computed LLM impacts if available
  if (preComputedImpacts && preComputedImpacts.length > 0) {
    return preComputedImpacts.map((impact) => ({
      ...impact,
      severity: matchedBorrowers.length > 1 || exposedBanks.length > 1 ? "high" : impact.severity,
    }));
  }

  // Keyword-based fallback
  const text = `${article.title}\n${article.body}`.toLowerCase();
  const impacts = IMPACT_RULES
    .filter((rule) => rule.keywords.some((keyword) => text.includes(keyword)))
    .map((rule, index) => ({
      impact_id: `impact-${uuidv4().slice(0, 8)}-${index}`,
      title: `${rule.category.replace(/_/g, " ")} assessment`,
      category: rule.category,
      severity: matchedBorrowers.length > 1 || exposedBanks.length > 1 ? "high" : rule.severity,
      basel_lens: rule.basel_lens,
      rationale: rule.rationale,
    }));

  if (impacts.length === 0 && matchedBorrowers.length > 0) {
    impacts.push({
      impact_id: `impact-${uuidv4().slice(0, 8)}`,
      title: "credit deterioration assessment",
      category: "credit_deterioration",
      severity: exposedBanks.length > 1 ? "high" : "medium",
      basel_lens: "Credit Risk RWA / Pillar 2",
      rationale: "Negative borrower news may propagate through shared bank exposures and warrant supervisory review.",
    });
  }

  return impacts;
}