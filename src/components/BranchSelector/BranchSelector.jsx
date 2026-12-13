import { useAuth } from '../../context/AuthContext.jsx'
import { useBranch } from '../../context/BranchContext.jsx'
import { useLocale } from '../../context/LocaleContext.jsx'
import './BranchSelector.css'

export default function BranchSelector() {
  const { branches, isSuperAdmin } = useAuth()
  const { branchId, setBranchId } = useBranch()
  const { locale, t } = useLocale()
  // Only Super Admin may query every branch; multi-branch staff still pick among assigned locations.
  const showAll = isSuperAdmin && branches.length > 1
  return (
    <label className="branch-selector">
      <span className="sr-only">{t('common.branch')}</span>
      <select value={branchId} onChange={(event) => setBranchId(event.target.value)} disabled={branches.length < 2}>
        {showAll ? <option value="all">{t('common.all')}</option> : null}
        {branches.map((branch) => (
          <option key={branch.id} value={branch.id}>{locale === 'ar' ? branch.nameAr : branch.name}</option>
        ))}
      </select>
    </label>
  )
}
