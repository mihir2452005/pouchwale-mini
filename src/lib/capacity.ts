/**
 * The quantities that are full for today: bigger than what is left of the pouches the machines make in a day. What counts
 * is the quantity of one variant: a quantity that still fits can be ordered in as many variants as the customer wants.
 * The smallest quantity never closes, also when the day is overbooked. No capacity set = nothing is ever full.
 */
export const fullQuantities = (quantities: number[], capacity: number | null, ordered: number) =>
  capacity ? quantities.filter(q => q > capacity - ordered && q > Math.min(...quantities)) : [];
