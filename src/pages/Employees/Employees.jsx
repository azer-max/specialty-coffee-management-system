import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import PageHeader from '../../components/PageHeader/PageHeader.jsx'
import DataTable from '../../components/DataTable/DataTable.jsx'
import Button from '../../components/Button/Button.jsx'
import Modal from '../../components/Modal/Modal.jsx'
import FormField from '../../components/FormField/FormField.jsx'
import StatusBadge from '../../components/StatusBadge/StatusBadge.jsx'
import LoadingSkeleton from '../../components/LoadingSkeleton/LoadingSkeleton.jsx'
import { useApi } from '../../hooks/useApi.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useBranch } from '../../context/BranchContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { api } from '../../services/api.js'
import { dateTime } from '../../utils/format.js'
import { useLocale } from '../../context/LocaleContext.jsx'
import TeamBoard from './sections/TeamBoard/TeamBoard.jsx'
import './Employees.css'

function readPhoto(file) {
  if (!file) return Promise.resolve(null)
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('Could not read the photo.'))
    reader.readAsDataURL(file)
  })
}

function PersonCell({ row }) {
  return (
    <span className="person-cell">
      {row.photoUrl || row.user?.photoUrl
        ? <img src={row.photoUrl || row.user.photoUrl} alt="" className="person-photo" />
        : <span className="person-fallback">{row.name?.slice(0, 1)}</span>}
      <span>
        <strong>{row.name}</strong>
        {row.user?.email ? <small>{row.user.email}</small> : null}
      </span>
    </span>
  )
}

export default function Employees() {
  const { can, isSuperAdmin, branches: authBranches, accessAccount, refresh } = useAuth()
  const { query, branchId, branches } = useBranch()
  const { locale } = useLocale()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [transfer, setTransfer] = useState(null)
  const [access, setAccess] = useState(null)
  const [blockers, setBlockers] = useState(null)
  const [pin, setPin] = useState('')
  const [photoFile, setPhotoFile] = useState(null)
  const people = useApi(`/api/employees?${query}`)
  const shifts = useApi(`/api/shifts?${query}`)
  const accounts = useApi(can('employees.manage') ? `/api/accounts?${query}` : null)
  const branchList = useApi('/api/branches')
  const { register, handleSubmit, reset } = useForm()
  const transferForm = useForm()
  const accessForm = useForm()
  const activeBranch = branchId !== 'all' ? branchId : people.data?.data?.[0]?.branchId
  const moveTargets = useMemo(
    () => (branchList.data?.data || authBranches || branches || []).filter((branch) => branch.active !== false),
    [branchList.data, authBranches, branches],
  )

  useEffect(() => {
    if (window.location.hash === '#accounts' || window.location.hash === '#transfer') {
      document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [accounts.data, people.data])

  async function create(values) {
    try {
      const photoUrl = await readPhoto(photoFile)
      await api('/api/employees', {
        method: 'POST',
        body: {
          ...values,
          pin: values.pin || undefined,
          photoUrl: photoUrl || undefined,
          hourlyCost: values.hourlyCost ? Number(values.hourlyCost) : null,
          branchId: values.branchId || activeBranch,
        },
      })
      toast.success('Employee saved.')
      setOpen(false)
      setPhotoFile(null)
      reset()
      people.reload()
      accounts.reload?.()
    } catch (error) { toast.error(error.message) }
  }

  async function moveStaff(values, { force = false } = {}) {
    try {
      await api(`/api/employees/${transfer.id}/transfer`, {
        method: 'POST',
        body: { branchId: values.branchId, confirm: true, force },
      })
      toast.success(`${transfer.name} now only has access to the new branch. Past sales stay on their original branch.`)
      setTransfer(null)
      setBlockers(null)
      people.reload()
      accounts.reload?.()
      await refresh()
    } catch (error) {
      if (error.status === 409 && error.details?.blockers) {
        setBlockers(error.details)
        return
      }
      toast.error(error.message)
    }
  }

  async function startAccess(values) {
    try {
      await accessAccount(access.id, values.branchId)
      toast.success(`Now working as ${access.name}.`)
      setAccess(null)
      window.location.assign('/')
    } catch (error) { toast.error(error.message) }
  }

  async function clock(event) {
    event.preventDefault()
    try {
      const result = await api('/api/attendance/clock', { method: 'POST', body: { pin, branchId: activeBranch } })
      toast.success(`${result.employee} clocked ${result.action === 'IN' ? 'in' : 'out'}.`)
      setPin('')
      shifts.reload()
    } catch (error) { toast.error(error.message) }
  }

  const destinationName = moveTargets.find((branch) => branch.id === transferForm.watch('branchId'))?.name

  return (
    <div className="employees-page">
      <PageHeader
        title="Employees & shifts"
        subtitle={isSuperAdmin
          ? 'Pick a branch in the top bar to focus accounts. Access Account uses delegated context — your Super Admin identity stays for audit.'
          : 'Wages stay hidden unless your role allows them. You only see your assigned branch.'}
        actions={can('employees.manage') ? <Button onClick={() => setOpen(true)}>Add employee</Button> : null}
      />
      <TeamBoard>
        <form className="pin-pad" onSubmit={clock}>
          <FormField label="Clock in or out" hint="Enter the 4 digit PIN.">
            <input inputMode="numeric" maxLength={4} value={pin} onChange={(event) => setPin(event.target.value)} />
          </FormField>
          <Button type="submit">Clock</Button>
        </form>
        {people.loading ? <LoadingSkeleton /> : null}
        <div id="transfer">
          <DataTable rows={people.data?.data || []} empty="No employees at this branch." columns={[
            { key: 'name', label: 'Name', render: (row) => <PersonCell row={row} /> },
            { key: 'title', label: 'Role' },
            { key: 'branch', label: 'Branch', render: (row) => row.branch?.name },
            { key: 'login', label: 'Login', render: (row) => row.user?.role?.name || row.user?.email || '—' },
            { key: 'status', label: 'Status', render: (row) => <StatusBadge value={row.status} /> },
            { key: 'wage', label: 'Hourly cost', render: (row) => row.hourlyCost == null ? 'Hidden' : row.hourlyCost },
            ...(can('employees.manage') ? [{
              key: 'actions',
              label: 'Transfer',
              render: (row) => (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setTransfer(row)
                    setBlockers(null)
                    transferForm.reset({ branchId: row.branchId })
                  }}
                >
                  Transfer Branch
                </Button>
              ),
            }] : []),
          ]} />
        </div>
        {can('employees.manage') && accounts.data?.data?.length ? (
          <div id="accounts">
            <h2>{locale === 'ar' ? 'حسابات الدخول' : 'Login accounts'}</h2>
            <p className="muted">
              {branchId === 'all'
                ? 'All accounts you can manage. Select a branch above to narrow the list.'
                : 'Accounts that can sign in for the selected branch only.'}
            </p>
            <DataTable rows={accounts.data.data} empty="No login accounts." columns={[
              {
                key: 'name',
                label: 'Account',
                render: (row) => (
                  <span className="person-cell">
                    {row.photoUrl ? <img src={row.photoUrl} alt="" className="person-photo" /> : <span className="person-fallback">{row.name?.slice(0, 1)}</span>}
                    <span><strong>{row.name}</strong><small>{row.email}</small></span>
                  </span>
                ),
              },
              { key: 'role', label: 'Role', render: (row) => row.roleName },
              { key: 'branches', label: 'Branches', render: (row) => row.branches.map((branch) => branch.name).join(', ') || '—' },
              ...(isSuperAdmin ? [{
                key: 'access',
                label: 'Access',
                render: (row) => (
                  row.roleKey === 'SUPER_ADMIN' ? '—' : (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setAccess(row)
                        accessForm.reset({ branchId: row.branches[0]?.id || '' })
                      }}
                    >
                      Access Account
                    </Button>
                  )
                ),
              }] : []),
            ]} />
          </div>
        ) : null}
        <h2 id="shifts">Shifts</h2>
        <DataTable rows={shifts.data?.data || []} empty="No shifts in view." columns={[
          { key: 'employee', label: 'Employee', render: (row) => row.employee?.name },
          { key: 'start', label: 'Starts', render: (row) => dateTime(row.startsAt, locale) },
          { key: 'end', label: 'Ends', render: (row) => dateTime(row.endsAt, locale) },
          { key: 'status', label: 'Status', render: (row) => <StatusBadge value={row.status} /> },
        ]} />
      </TeamBoard>
      <Modal open={open} title="New employee" onClose={() => setOpen(false)}>
        <form className="stack" onSubmit={handleSubmit(create)}>
          <FormField label="Name"><input {...register('name', { required: true })} /></FormField>
          <FormField label="Title"><input {...register('title', { required: true })} /></FormField>
          <FormField label="Phone"><input {...register('phone', { required: true })} /></FormField>
          <FormField label="Email"><input {...register('email')} /></FormField>
          <FormField label="Photo"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => setPhotoFile(event.target.files?.[0] || null)} /></FormField>
          <FormField label="PIN"><input {...register('pin')} maxLength={4} /></FormField>
          {can('employees.sensitive') ? <FormField label="Hourly cost (EGP)"><input type="number" {...register('hourlyCost')} /></FormField> : null}
          <Button type="submit">Save</Button>
        </form>
      </Modal>
      <Modal open={Boolean(transfer)} title={transfer ? `Transfer ${transfer.name}` : 'Transfer'} onClose={() => { setTransfer(null); setBlockers(null) }}>
        <form className="stack" onSubmit={transferForm.handleSubmit((values) => moveStaff(values))}>
          <p className="transfer-summary">
            <strong>{transfer?.name}</strong>
            <span>Current branch: {transfer?.branch?.name || '—'}</span>
            <span>Destination: {destinationName || '—'}</span>
          </p>
          <p className="muted">Login access is removed from the old branch and granted only to the destination. Sales and order history stay where they were created.</p>
          <FormField label="New branch">
            <select {...transferForm.register('branchId', { required: true })}>
              {moveTargets.map((branch) => (
                <option key={branch.id} value={branch.id}>{branch.name}</option>
              ))}
            </select>
          </FormField>
          {blockers?.blockers?.length ? (
            <div className="transfer-blockers" role="alert">
              <strong>Resolve before transfer</strong>
              <ul>
                {blockers.blockers.map((item) => (
                  <li key={item.type}>{item.message}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="transfer-actions">
            <Button type="submit">Confirm transfer</Button>
          </div>
        </form>
      </Modal>
      <Modal open={Boolean(access)} title={access ? `Access ${access.name}` : 'Access account'} onClose={() => setAccess(null)}>
        <form className="stack" onSubmit={accessForm.handleSubmit(startAccess)}>
          <p className="muted">
            You keep your Super Admin identity for audit. The app and API run with this account&apos;s role and branch until you return.
          </p>
          <FormField label="Branch context">
            <select {...accessForm.register('branchId', { required: true })}>
              {(access?.branches || []).map((branch) => (
                <option key={branch.id} value={branch.id}>{branch.name}</option>
              ))}
            </select>
          </FormField>
          <p className="muted">Role: {access?.roleName}</p>
          <Button type="submit">Access Account</Button>
        </form>
      </Modal>
    </div>
  )
}
