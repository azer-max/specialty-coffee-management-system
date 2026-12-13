import { useAuth } from '../../context/AuthContext.jsx'
import { useLocale } from '../../context/LocaleContext.jsx'
import Button from '../Button/Button.jsx'
import './ActingBanner.css'

export default function ActingBanner() {
  const { actingContext, actor, returnAdmin, isActing } = useAuth()
  const { locale } = useLocale()
  if (!isActing || !actingContext) return null

  async function onReturn() {
    await returnAdmin()
    window.location.assign('/')
  }

  return (
    <div className="acting-banner" role="status">
      <div className="acting-banner__copy">
        <strong>{locale === 'ar' ? 'وصول مفوّض' : 'Delegated access'}</strong>
        <span>
          {locale === 'ar'
            ? `تعمل كـ ${actingContext.userName} (${actingContext.roleName}) · الفرع: ${actingContext.branchName || '—'}`
            : `Working as ${actingContext.userName} (${actingContext.roleName}) · Branch: ${actingContext.branchName || '—'}`}
        </span>
        {actor ? (
          <small>
            {locale === 'ar' ? `المشرف: ${actor.name}` : `Admin: ${actor.name}`}
          </small>
        ) : null}
      </div>
      <Button variant="secondary" onClick={onReturn}>
        {locale === 'ar' ? 'العودة إلى المشرف' : 'Return to Super Admin'}
      </Button>
    </div>
  )
}
