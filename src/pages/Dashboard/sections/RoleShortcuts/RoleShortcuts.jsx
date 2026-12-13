import { Link } from 'react-router-dom'
import { useAuth } from '../../../../context/AuthContext.jsx'
import { useLocale } from '../../../../context/LocaleContext.jsx'
import { shortcutsForUser } from '../../../../data/shortcuts.js'
import { ROLE_MATRIX } from '../../../../data/roles.js'
import './RoleShortcuts.css'

export default function RoleShortcuts() {
  const { can, user, isSuperAdmin } = useAuth()
  const { locale } = useLocale()
  const items = shortcutsForUser(user, can)
  const meta = ROLE_MATRIX[user?.roleKey]
  if (!items.length) return null

  return (
    <section className="role-shortcuts">
      <header>
        <div>
          <h2>{locale === 'ar' ? 'إجراءات سريعة' : 'Quick actions'}</h2>
          <p>
            {meta ? meta.label : user?.roleName}
            {isSuperAdmin && !can('pos.checkout')
              ? (locale === 'ar' ? ' · نقطة البيع غير مفعّلة لهذا الدور' : ' · POS is not enabled for this role')
              : null}
          </p>
        </div>
      </header>
      <div className="shortcut-row">
        {items.map((item) => (
          <Link key={item.id} to={item.to} className="shortcut-chip">
            {locale === 'ar' ? item.labelAr : item.label}
          </Link>
        ))}
      </div>
    </section>
  )
}
