export function getMerchantSeoSnippetPilot(
  merchantId: string,
  name: string,
  activeBenefits: readonly { validUntil?: string | null }[],
  now?: Date,
): { title: string; description: string } | null;
