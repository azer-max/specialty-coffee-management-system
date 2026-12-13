import { useState } from 'react'
import PageHeader from '../../components/PageHeader/PageHeader.jsx'
import DataTable from '../../components/DataTable/DataTable.jsx'
import ProgressBar from '../../components/ProgressBar/ProgressBar.jsx'
import Button from '../../components/Button/Button.jsx'
import Modal from '../../components/Modal/Modal.jsx'
import FormField from '../../components/FormField/FormField.jsx'
import LoadingSkeleton from '../../components/LoadingSkeleton/LoadingSkeleton.jsx'
import { useApi } from '../../hooks/useApi.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useBranch } from '../../context/BranchContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { api } from '../../services/api.js'
import { money } from '../../utils/format.js'
import { useLocale } from '../../context/LocaleContext.jsx'
import TargetBoard from './sections/TargetBoard/TargetBoard.jsx'
import './Targets.css'

export default function Targets() {
  const { query, branchId } = useBranch()
  const { can, branches } = useAuth()
  const { locale } = useLocale()
  const toast = useToast()
  const targets = useApi(`/api/targets?${query}`)
  const paceBranch = branchId !== 'all' ? branchId : branches[0]?.id
  const pace = useApi(paceBranch ? `/api/targets/pace?branchId=${paceBranch}` : null)
  const [open, setOpen] = useState(false)

  return (
    <div className="targets-page">
      <PageHeader title="Targets & incentives" subtitle="Pace is a suggestion. Automatic splits only run when that rule is turned on in Settings." actions={can('targets.manage') ? <Button onClick={() => setOpen(true)}>New target</Button> : null} />
      {targets.loading ? <LoadingSkeleton /> : null}
      <TargetBoard>
        {pace.data ? (
          <article className="pace-card">
            <h2>{pace.data.behind ? 'Behind today’s target' : 'On pace'}</h2>
            <p>Sold {money(pace.data.sales, locale)} of {money(pace.data.target, locale)}. Remaining {money(pace.data.remaining, locale)}.</p>
            <p>Suggested pace: {money(pace.data.suggestedPacePerHour, locale)} per hour for the rest of the shift.</p>
            {pace.data.redistribution ? <p>{pace.data.redistribution.label}: {money(pace.data.redistribution.perPerson, locale)} each. Rule: {pace.data.redistribution.rule}.</p> : <p>No automatic redistribution is active.</p>}
          </article>
        ) : null}
        {(targets.data?.data || []).map((target) => (
          <ProgressBar key={target.id} value={target.progress} label={`${target.branch?.name} · ${target.scope} · ${money(target.actual, locale)} / ${money(target.amount, locale)}`} />
        ))}
        <DataTable rows={targets.data?.data || []} empty="No targets for this branch." columns={[
          { key: 'scope', label: 'Target' },
          { key: 'period', label: 'Period' },
          { key: 'branch', label: 'Branch', render: (row) => row.branch?.name },
          { key: 'amount', label: 'Goal', render: (row) => money(row.amount, locale) },
          { key: 'bonus', label: 'Bonus tiers', render: (row) => Array.isArray(row.bonusTiers) ? row.bonusTiers.map((tier) => `${tier.thresholdPercent}% → ${tier.bonusAmount}`).join(', ') : '—' },
        ]} />
      </TargetBoard>
      <Modal open={open} title="New target" onClose={() => setOpen(false)}>
        <form className="stack" onSubmit={async (event) => {
          event.preventDefault()
          const form = Object.fromEntries(new FormData(event.target).entries())
          try {
            await api('/api/targets', { method: 'POST', body: { ...form, amount: Number(form.amount), branchId: form.branchId || paceBranch, bonusTiers: form.bonus ? [{ thresholdPercent: 100, bonusAmount: Number(form.bonus) }] : [] } })
            toast.success('Target saved.')
            setOpen(false)
            targets.reload()
          } catch (error) { toast.error(error.message) }
        }}>
          <FormField label="Branch"><select name="branchId">{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></FormField>
          <FormField label="Type"><select name="scope"><option value="BRANCH">Branch sales</option><option value="RETAIL">Retail bags</option><option value="UPSELL">Upsell</option></select></FormField>
          <FormField label="Period"><select name="period"><option value="DAILY">Daily</option><option value="MONTHLY">Monthly</option></select></FormField>
          <FormField label="Amount"><input name="amount" type="number" required /></FormField>
          <FormField label="Starts"><input name="startDate" type="date" required /></FormField>
          <FormField label="Ends"><input name="endDate" type="date" required /></FormField>
          <FormField label="Bonus at 100%"><input name="bonus" type="number" /></FormField>
          <Button type="submit">Save target</Button>
        </form>
      </Modal>
    </div>
  )
}
