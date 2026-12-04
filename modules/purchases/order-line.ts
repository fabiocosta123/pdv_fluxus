import { classifyProduct, priceGroup, suggestProduct } from "@/modules/catalog/margin";

export function quoteLine(input: {
  name: string;
  quantity: number;
  unitCost: number;
  priceGroupId?: string | null;
}) {
  const group = priceGroup(input.priceGroupId || classifyProduct(input.name));
  const suggestion = suggestProduct(input.name, input.unitCost, group.id);
  return {
    groupId: group.id,
    groupLabel: group.label,
    margin: group.margin,
    suggestedPrice: suggestion?.price ?? 0,
    lineTotal: Math.round(input.unitCost * input.quantity),
  };
}
