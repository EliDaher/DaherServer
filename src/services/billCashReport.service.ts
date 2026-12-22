type Category = "internetTotal" | "elecTotal" | "waterTotal" | "phoneTotal" | "unitsTotal" | "otherTotal";
const categories: Category[] = ["internetTotal", "elecTotal", "waterTotal", "phoneTotal", "unitsTotal", "otherTotal"];
const number = (value: unknown) => { const n = Number(value); return Number.isFinite(n) ? n : 0; };
const emptyCategories = () => Object.fromEntries(categories.map(key => [key, 0])) as Record<Category, number>;

export type CashMovement = {
  id: string; date: string; employee: string; type: string; source: string;
  description: string; amount: number; categorizedAmount: number;
  categoryTotals: Record<Category, number>;
};

export function buildBillCashReport(
  dailyTotal: Record<string, any>, dailyBalance: Record<string, any>,
  from: string, to: string, employeeFilter = "all", categoryFilter = "all",
) {
  const movements: CashMovement[] = [];
  for (const [date, employees] of Object.entries(dailyTotal || {})) {
    if (date > to || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    for (const [employee, operations] of Object.entries(employees as Record<string, any>)) {
      for (const [id, raw] of Object.entries(operations as Record<string, any>)) {
        const op = raw as Record<string, any>;
        const amount = number(op?.amount);
        const categoryTotals = emptyCategories();
        for (const key of categories) categoryTotals[key] = number(op?.categoryTotals?.[key]);
        const categorizedAmount = categories.reduce((sum, key) => sum + categoryTotals[key], 0);
        const detail = Array.isArray(op?.details) ? op.details[0] : op?.details;
        const description = String(detail?.customerDetails || op?.description || op?.reason || "—");
        const isCategorized = Boolean(op?.categoryTotals) && categorizedAmount !== 0;
        const isManual = op?.source === "manualCash";
        const isCompanyPayment = op?.source === "companyBalance";
        movements.push({ id: `${date}/${employee}/${id}`, date, employee,
          type: isCategorized ? "فاتورة مصنفة" : isManual ? (op.cashMovementType === "payment" ? "دفع" : "قبض") : isCompanyPayment ? "دفع للمورّد" : "غير مصنفة",
          source: isCategorized ? "فاتورة خدمات" : isManual ? "حركة صندوق يدوية" : isCompanyPayment ? "زيادة رصيد شركة" : "dailyTotal (سجل قديم)",
          description, amount, categorizedAmount, categoryTotals });
      }
    }
  }
  movements.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const legacyOpening = Object.values(dailyBalance || {}).reduce((sum, raw: any) => sum + number(raw?.total), 0);
  const allInPeriod = movements.filter(m => m.date >= from);
  const sum = (rows: CashMovement[]) => rows.reduce((total, m) => total + m.amount, 0);
  const opening = legacyOpening + sum(movements.filter(m => m.date < from));
  const receipts = allInPeriod.reduce((total, m) => total + Math.max(m.amount, 0), 0);
  const payments = allInPeriod.reduce((total, m) => total + Math.max(-m.amount, 0), 0);
  const net = receipts - payments;
  const selected = allInPeriod.filter(m => employeeFilter === "all" || m.employee === employeeFilter);
  const totals = emptyCategories();
  for (const m of selected) for (const key of categories) totals[key] += m.categoryTotals[key];
  const byEmployee = Object.values(selected.reduce((acc, m) => {
    const row = acc[m.employee] ||= { employee: m.employee, ...emptyCategories(), total: 0, cashNet: 0, count: 0 };
    for (const key of categories) row[key] += m.categoryTotals[key];
    row.total += m.categorizedAmount; row.cashNet += m.amount; row.count++;
    return acc;
  }, {} as Record<string, {employee: string; total: number; cashNet: number; count: number} & Record<Category, number>>))
    .filter(row => categoryFilter === "all" || row[categoryFilter as Category] !== 0)
    .map(row => ({ ...row, total: categoryFilter === "all" ? row.total : row[categoryFilter as Category] }));
  const categorizedTotal = selected.reduce((total, m) => total + m.categorizedAmount, 0);
  const selectedNet = sum(selected);
  const unclassifiedNet = selectedNet - categorizedTotal;
  return {
    from, to, opening, legacyOpening, openingUnverified: Object.keys(dailyBalance || {}).length > 0,
    receipts, payments, net, closing: opening + net,
    selectedNet, categorizedTotal, unclassifiedNet,
    categoryTotals: totals, byEmployee,
    movements: selected.filter(m => categoryFilter === "all" || m.categoryTotals[categoryFilter as Category] !== 0),
    employeeOptions: [...new Set(allInPeriod.map(m => m.employee))].sort(),
  };
}
