export const CENTRAL_BANK_COMMON_INTEREST_SECTORS = [
  {
    name: "Real Estate and Property Development",
    exposure: 145_000_000_000,
    risk_weight: 1.1,
    pillar3_reference: "Central bank supervisory baseline - common interest sectors",
  },
  {
    name: "Construction and Infrastructure",
    exposure: 118_000_000_000,
    risk_weight: 1.05,
    pillar3_reference: "Central bank supervisory baseline - common interest sectors",
  },
  {
    name: "Manufacturing",
    exposure: 112_000_000_000,
    risk_weight: 0.9,
    pillar3_reference: "Central bank supervisory baseline - common interest sectors",
  },
  {
    name: "Wholesale and Retail Trade",
    exposure: 98_000_000_000,
    risk_weight: 0.95,
    pillar3_reference: "Central bank supervisory baseline - common interest sectors",
  },
  {
    name: "Transport and Logistics",
    exposure: 84_000_000_000,
    risk_weight: 1,
    pillar3_reference: "Central bank supervisory baseline - common interest sectors",
  },
  {
    name: "Energy and Utilities",
    exposure: 77_000_000_000,
    risk_weight: 1.08,
    pillar3_reference: "Central bank supervisory baseline - common interest sectors",
  },
  {
    name: "Agriculture and Food Supply",
    exposure: 64_000_000_000,
    risk_weight: 1.02,
    pillar3_reference: "Central bank supervisory baseline - common interest sectors",
  },
  {
    name: "Supply Chain and Global Trade Intermediaries",
    exposure: 62_000_000_000, // Added based on regional trade volumes
    risk_weight: 0.98,
    pillar3_reference: "Central bank supervisory baseline - common interest sectors",
  },
  {
    name: "Tourism and Hospitality",
    exposure: 58_000_000_000,
    risk_weight: 1.12,
    pillar3_reference: "Central bank supervisory baseline - common interest sectors",
  },
  {
    name: "Information and Communications Technology",
    exposure: 52_000_000_000,
    risk_weight: 0.86,
    pillar3_reference: "Central bank supervisory baseline - common interest sectors",
  },
  {
    name: "Healthcare and Pharmaceuticals",
    exposure: 49_000_000_000,
    risk_weight: 0.83,
    pillar3_reference: "Central bank supervisory baseline - common interest sectors",
  },
];

export function buildCentralBankBootstrapPayload(bankName = "Central Bank Supervisory Portfolio") {
  return {
    bank_name: bankName,
    sectors: CENTRAL_BANK_COMMON_INTEREST_SECTORS,
    borrowers: [],
  };
}