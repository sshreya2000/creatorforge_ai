import { formatUsd } from '../lib/cost';
import type { UsageRecord } from '../types/studio';

interface UsageBillingViewProps {
  records: UsageRecord[];
  budgetUsd: number;
  onUpdateBudget: (usd: number) => void;
}

export function UsageBillingView({
  records,
  budgetUsd,
  onUpdateBudget,
}: UsageBillingViewProps) {
  const totalEst = records.reduce((acc, r) => acc + r.estimatedCostUsd, 0);
  const byOp = {
    script: records.filter((r) => r.operation === 'script').reduce((a, r) => a + r.estimatedCostUsd, 0),
    storyboard: records.filter((r) => r.operation === 'storyboard').reduce((a, r) => a + r.estimatedCostUsd, 0),
    narration: records.filter((r) => r.operation === 'narration').reduce((a, r) => a + r.estimatedCostUsd, 0),
    render: records.filter((r) => r.operation === 'render').reduce((a, r) => a + r.estimatedCostUsd, 0),
  };

  const totalTokens = records.filter((r) => r.unitLabel === 'tokens').reduce((a, r) => a + r.units, 0);
  const totalChars = records.filter((r) => r.unitLabel === 'chars').reduce((a, r) => a + r.units, 0);
  const totalRenderSec = records.filter((r) => r.unitLabel === 'video-sec').reduce((a, r) => a + r.units, 0);
  const pctUsed = Math.min(100, (totalEst / Math.max(1, budgetUsd)) * 100);

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-100">Usage & Billing</h1>
        <p className="mt-1 text-sm text-slate-400">
          All figures below are <strong className="text-slate-200 font-medium">estimated local costs</strong> based on published Vertex AI, Text-to-Speech, and Cloud Run rates—not actual billed Google Cloud invoices.
        </p>
      </div>

      {/* Budget KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-slate-800/80 rounded-xl bg-[#0F1522] divide-y sm:divide-y-0 sm:divide-x divide-slate-800/80">
        <div className="p-5">
          <p className="text-[12px] text-slate-400">Est. Total Spend</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {formatUsd(totalEst)}
          </p>
          <p className="mt-1 text-[12px] text-slate-500">
            {pctUsed.toFixed(2)}% of ${budgetUsd} credit
          </p>
        </div>
        <div className="p-5">
          <p className="text-[12px] text-slate-400">AI Tokens</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {totalTokens.toLocaleString()}
          </p>
          <p className="mt-1 text-[12px] text-slate-500 font-mono tabular-nums">
            {formatUsd(byOp.script + byOp.storyboard)} est.
          </p>
        </div>
        <div className="p-5">
          <p className="text-[12px] text-slate-400">TTS Characters</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {totalChars.toLocaleString()}
          </p>
          <p className="mt-1 text-[12px] text-slate-500 font-mono tabular-nums">
            {formatUsd(byOp.narration)} est.
          </p>
        </div>
        <div className="p-5">
          <p className="text-[12px] text-slate-400">Rendered Video</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
            {totalRenderSec}s
          </p>
          <p className="mt-1 text-[12px] text-slate-500 font-mono tabular-nums">
            {formatUsd(byOp.render)} est. · $0 storage
          </p>
        </div>
      </div>

      {/* Credit cap control */}
      <div className="rounded-xl border border-slate-800/80 bg-[#0F1522] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-semibold text-slate-100">Monthly Credit Target (USD)</p>
          <p className="text-xs text-slate-400">
            Adjust to track spend against your Google Cloud free credits.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={5}
            max={5000}
            value={budgetUsd}
            onChange={(e) => onUpdateBudget(Math.max(5, Number(e.target.value) || 100))}
            className="w-28 rounded-lg border border-slate-700/80 bg-[#0B0F17] px-3 py-2 font-mono tabular-nums text-sm text-slate-100 focus:border-blue-500 focus:outline-none"
          />
          <span className="text-xs text-slate-400">USD / mo</span>
        </div>
      </div>

      {/* Ledger table */}
      <div className="overflow-x-auto rounded-xl border border-slate-800/80 bg-[#0F1522]">
        <table className="w-full text-left text-[13px]">
          <thead className="border-b border-slate-800/80 text-[12px] text-slate-400">
            <tr>
              <th className="py-3 px-4 font-medium">Project</th>
              <th className="py-3 px-4 font-medium">Operation</th>
              <th className="py-3 px-4 font-medium">Provider</th>
              <th className="py-3 px-4 font-medium text-right">Units</th>
              <th className="py-3 px-4 font-medium text-right">Est. Cost</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {records.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-slate-400">
                  No AI or render operations recorded yet.
                </td>
              </tr>
            ) : (
              records.map((rec) => (
                <tr key={rec.id} className="hover:bg-slate-800/25">
                  <td className="py-3 px-4 font-medium text-slate-100 max-w-xs truncate">
                    {rec.projectTitle}
                  </td>
                  <td className="py-3 px-4 text-slate-300 capitalize">{rec.operation}</td>
                  <td className="py-3 px-4 text-slate-400">{rec.provider}</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-300 text-right">
                    {rec.units.toLocaleString()} {rec.unitLabel}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-200 text-right">
                    {formatUsd(rec.estimatedCostUsd)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
