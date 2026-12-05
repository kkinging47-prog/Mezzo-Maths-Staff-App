// Annual credit-union dividend worksheet.
// For dividend year Y, contributions carried forward from earlier years are
// eligible. Contributions for January-October Y are eligible. November and
// December Y contributions are NOT eligible for that year's dividend.
// A contribution dated November/December Y still carries into year Y+1.
export const CREDIT_UNION_SHARE_VALUE = 20;
export const DIVIDEND_RATE_2026 = 6.024;

export type ContributionForDividend = {
  contribution_month: string;
  amount: number | string | null;
};

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const amount = (row: ContributionForDividend) => Number(row.amount || 0);
const yearOf = (row: ContributionForDividend) => String(row.contribution_month || '').slice(0, 4);
const monthOf = (row: ContributionForDividend) => String(row.contribution_month || '').slice(5, 7);

export function annualCreditUnionSummary(
  records: ContributionForDividend[],
  dividendYear: string,
  ratePerShare: number | null,
  shareValue = CREDIT_UNION_SHARE_VALUE,
) {
  const broughtForward = records.filter(row => yearOf(row) < dividendYear).reduce((sum, row) => sum + amount(row), 0);
  const thisYearRecords = records.filter(row => yearOf(row) === dividendYear);
  const thisYear = thisYearRecords.reduce((sum, row) => sum + amount(row), 0);
  const novemberExcluded = thisYearRecords.filter(row => monthOf(row) === '11').reduce((sum, row) => sum + amount(row), 0);
  const decemberExcluded = thisYearRecords.filter(row => monthOf(row) === '12').reduce((sum, row) => sum + amount(row), 0);
  const eligibleContributions = Math.max(0, round2(broughtForward + thisYear - novemberExcluded - decemberExcluded));
  const eligibleShares = eligibleContributions / shareValue;
  const rateConfigured = ratePerShare !== null && Number.isFinite(ratePerShare) && ratePerShare > 0;
  const dividend = rateConfigured ? round2(eligibleShares * (ratePerShare as number)) : null;
  return {
    broughtForward: round2(broughtForward),
    thisYear: round2(thisYear),
    novemberExcluded: round2(novemberExcluded),
    decemberExcluded: round2(decemberExcluded),
    eligibleContributions,
    eligibleShares,
    dividend,
    rateConfigured,
    ratePerShare,
    shareValue,
  };
}
