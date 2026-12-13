import { useState } from 'react'
import { useForm } from 'react-hook-form'
import PageHeader from '../../components/PageHeader/PageHeader.jsx'
import Button from '../../components/Button/Button.jsx'
import Modal from '../../components/Modal/Modal.jsx'
import FormField from '../../components/FormField/FormField.jsx'
import StatusBadge from '../../components/StatusBadge/StatusBadge.jsx'
import ConfirmationDialog from '../../components/ConfirmationDialog/ConfirmationDialog.jsx'
import LoadingSkeleton from '../../components/LoadingSkeleton/LoadingSkeleton.jsx'
import { useApi } from '../../hooks/useApi.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { api } from '../../services/api.js'
import BranchCards from './sections/BranchCards/BranchCards.jsx'
import './Branches.css'

const hours = Object.fromEntries(['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'].map((day) => [day, { open: '08:00', close: '23:00' }]))

function readPhoto(file) {
  if (!file) return Promise.resolve(null)
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('Could not read the photo.'))
    reader.readAsDataURL(file)
  })
}

export default function Branches() {
  const { can } = useAuth()
  const toast = useToast()
  const { data, loading, error, reload } = useApi('/api/branches')
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(null)
  const [photoFile, setPhotoFile] = useState(null)
  const { register, handleSubmit, reset } = useForm({ defaultValues: { taxRate: 0.14, timezone: 'Africa/Cairo', currency: 'EGP' } })

  async function create(values) {
    try {
      const photoUrl = await readPhoto(photoFile)
      await api('/api/branches', {
        method: 'POST',
        body: { ...values, taxRate: Number(values.taxRate), openingHours: hours, photoUrl: photoUrl || undefined },
      })
      toast.success('Branch added.')
      setOpen(false)
      setPhotoFile(null)
      reset({ taxRate: 0.14, timezone: 'Africa/Cairo', currency: 'EGP' })
      reload()
    } catch (err) { toast.error(err.message) }
  }

  return (
    <div className="branches-page">
      <PageHeader title="Branches" subtitle="Each branch keeps its own stock, staff, and sales." actions={can('branches.manage') ? <Button onClick={() => setOpen(true)}>Add branch</Button> : null} />
      {loading ? <LoadingSkeleton /> : null}
      {error ? <p role="alert">{error}</p> : null}
      <BranchCards>
        {(data?.data || []).map((branch) => (
          <article key={branch.id}>
            <div className="branch-photo">
              {branch.photoUrl
                ? <img src={branch.photoUrl} alt="" loading="lazy" />
                : <span>{branch.name?.slice(0, 1)}</span>}
            </div>
            <h2>{branch.name}</h2>
            <p>{branch.address}</p>
            <p>{branch.phone}</p>
            <StatusBadge value={branch.active ? 'ACTIVE' : 'INACTIVE'} />
            <p>{branch._count?.employees || 0} employees · VAT {Math.round(Number(branch.taxRate) * 1000) / 10}%</p>
            {can('branches.manage') && branch.active ? <Button variant="secondary" onClick={() => setPending(branch)}>Deactivate</Button> : null}
          </article>
        ))}
      </BranchCards>
      <Modal open={open} title="New branch" onClose={() => setOpen(false)}>
        <form className="stack" onSubmit={handleSubmit(create)}>
          <FormField label="Code"><input {...register('code', { required: true })} /></FormField>
          <FormField label="Name"><input {...register('name', { required: true })} /></FormField>
          <FormField label="Arabic name"><input {...register('nameAr', { required: true })} /></FormField>
          <FormField label="Address"><input {...register('address', { required: true })} /></FormField>
          <FormField label="City"><input {...register('city', { required: true })} /></FormField>
          <FormField label="Phone"><input {...register('phone', { required: true })} /></FormField>
          <FormField label="Email"><input {...register('email', { required: true })} /></FormField>
          <FormField label="Photo"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => setPhotoFile(event.target.files?.[0] || null)} /></FormField>
          <FormField label="VAT rate"><input type="number" step="0.01" {...register('taxRate', { valueAsNumber: true })} /></FormField>
          <Button type="submit">Save branch</Button>
        </form>
      </Modal>
      <ConfirmationDialog open={Boolean(pending)} title="Deactivate this branch?" message="The branch will disappear from the point of sale. Past sales stay in the reports." confirmLabel="Deactivate" onClose={() => setPending(null)} onConfirm={async () => {
        await api(`/api/branches/${pending.id}`, { method: 'PATCH', body: { active: false } })
        setPending(null)
        reload()
      }} />
    </div>
  )
}
