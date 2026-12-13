import { useForm } from 'react-hook-form'
import PageHeader from '../../components/PageHeader/PageHeader.jsx'
import Button from '../../components/Button/Button.jsx'
import FormField from '../../components/FormField/FormField.jsx'
import LoadingSkeleton from '../../components/LoadingSkeleton/LoadingSkeleton.jsx'
import { useApi } from '../../hooks/useApi.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { api } from '../../services/api.js'
import SettingsForm from './sections/SettingsForm/SettingsForm.jsx'
import './Settings.css'

export default function Settings() {
  const { can, refresh } = useAuth()
  const toast = useToast()
  const { data, loading, reload } = useApi('/api/settings')
  const settings = data?.settings
  const { register, handleSubmit } = useForm({ values: settings ? {
    businessName: settings.businessName,
    businessNameAr: settings.businessNameAr,
    taxRate: Number(settings.taxRate),
    maxDiscountPercent: Number(settings.maxDiscountPercent),
    freshnessDegassingDays: settings.freshnessDegassingDays,
    freshnessPeakDays: settings.freshnessPeakDays,
    freshnessAgingDays: settings.freshnessAgingDays,
    targetRedistribution: settings.targetRedistribution,
  } : undefined })

  if (loading) return <LoadingSkeleton />
  return (
    <div className="settings-page">
      <PageHeader title="Settings" subtitle="Tax, freshness, payments, and who can do what." />
      <SettingsForm>
        <p className="notice">Egyptian Tax Authority e-receipt is {settings?.eReceiptStatus === 'NOT_CONNECTED' ? 'not connected' : settings?.eReceiptStatus}. This app does not claim official e-receipt compliance.</p>
        {can('settings.manage') ? (
          <form className="stack" onSubmit={handleSubmit(async (values) => {
            try {
              const methods = ['CASH', 'CARD', 'INSTAPAY', 'OTHER'].filter((method) => values[method])
              await api('/api/settings', { method: 'PATCH', body: {
                ...values,
                taxRate: Number(values.taxRate),
                maxDiscountPercent: Number(values.maxDiscountPercent),
                freshnessDegassingDays: Number(values.freshnessDegassingDays),
                freshnessPeakDays: Number(values.freshnessPeakDays),
                freshnessAgingDays: Number(values.freshnessAgingDays),
                blockExpiredSales: Boolean(values.blockExpiredSales),
                paymentMethods: methods,
              } })
              toast.success('Settings saved.')
              reload(); refresh()
            } catch (error) { toast.error(error.message) }
          })}>
            <FormField label="Business name"><input {...register('businessName')} /></FormField>
            <FormField label="Arabic name"><input {...register('businessNameAr')} /></FormField>
            <FormField label="VAT rate"><input type="number" step="0.01" {...register('taxRate')} /></FormField>
            <FormField label="Largest discount %"><input type="number" {...register('maxDiscountPercent')} /></FormField>
            <FormField label="Degassing days"><input type="number" {...register('freshnessDegassingDays')} /></FormField>
            <FormField label="Peak days"><input type="number" {...register('freshnessPeakDays')} /></FormField>
            <FormField label="Aging days"><input type="number" {...register('freshnessAgingDays')} /></FormField>
            <label className="check"><input type="checkbox" {...register('blockExpiredSales')} defaultChecked={settings?.blockExpiredSales} /> Block sales of expired coffee</label>
            <FormField label="Target redistribution">
              <select {...register('targetRedistribution')}>
                <option value="none">None</option>
                <option value="even_remaining_hours">Split remaining target across people on duty</option>
              </select>
            </FormField>
            {['CASH', 'CARD', 'INSTAPAY', 'OTHER'].map((method) => (
              <label key={method} className="check"><input type="checkbox" {...register(method)} defaultChecked={settings?.paymentMethods?.includes(method)} /> {method}</label>
            ))}
            <Button type="submit">Save settings</Button>
          </form>
        ) : <p>You can change the interface language from the profile menu. Business settings are limited to the super admin.</p>}
        {can('settings.manage') ? (
          <div className="stack" id="permissions">
            <h2>Permissions</h2>
            {(data?.roles || []).map((role) => (
              <form key={role.id} className="role-card" onSubmit={async (event) => {
                event.preventDefault()
                const permissionKeys = [...new FormData(event.target).keys()]
                try {
                  await api(`/api/roles/${role.key}/permissions`, { method: 'PUT', body: { permissionKeys } })
                  toast.success(`${role.name} updated.`)
                  reload()
                } catch (error) { toast.error(error.message) }
              }}>
                <strong>{role.name}</strong>
                <div className="perm-grid">
                  {(data?.permissions || []).map((permission) => (
                    <label key={permission.id}><input type="checkbox" name={permission.key} defaultChecked={role.permissions.some((row) => row.permission.key === permission.key)} /> {permission.label}</label>
                  ))}
                </div>
                <Button type="submit" variant="secondary">Save {role.name}</Button>
              </form>
            ))}
          </div>
        ) : null}
      </SettingsForm>
    </div>
  )
}
