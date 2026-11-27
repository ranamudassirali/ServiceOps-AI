import type { ServiceRow } from "@/types/database";

export type QuoteLine = {
  label: string;
  amountCents: number;
};

export type QuoteResult = {
  subtotalCents: number;
  surchargeCents: number;
  totalCents: number;
  lines: QuoteLine[];
  requiresEstimate: boolean;
};

const URGENCY_SURCHARGE: Record<string, number> = {
  low: 0,
  normal: 0,
  high: 1500,
  emergency: 3500,
};

export function calculateServiceQuotePure(
  service: Pick<ServiceRow, "base_price_cents" | "requires_estimate" | "name" | "code">,
  urgency: "low" | "normal" | "high" | "emergency",
): QuoteResult {
  if (service.requires_estimate) {
    return {
      subtotalCents: 0,
      surchargeCents: 0,
      totalCents: 0,
      lines: [
        {
          label: `${service.name} — inspection required before quote`,
          amountCents: 0,
        },
      ],
      requiresEstimate: true,
    };
  }

  const surcharge = URGENCY_SURCHARGE[urgency] ?? 0;
  const lines: QuoteLine[] = [
    { label: service.name, amountCents: service.base_price_cents },
  ];
  if (surcharge > 0) {
    lines.push({ label: `${urgency} urgency surcharge`, amountCents: surcharge });
  }

  return {
    subtotalCents: service.base_price_cents,
    surchargeCents: surcharge,
    totalCents: service.base_price_cents + surcharge,
    lines,
    requiresEstimate: false,
  };
}

export function quotesMatchApproved(
  quotedPriceCents: number,
  approvedTotalCents: number,
): boolean {
  return quotedPriceCents === approvedTotalCents;
}