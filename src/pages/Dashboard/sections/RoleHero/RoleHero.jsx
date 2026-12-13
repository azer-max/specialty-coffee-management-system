import { useAuth } from '../../../../context/AuthContext.jsx'
import { useBranch } from '../../../../context/BranchContext.jsx'
import { useLocale } from '../../../../context/LocaleContext.jsx'
import { ROLE_MATRIX } from '../../../../data/roles.js'
import './RoleHero.css'

const COPY = {
  SUPER_ADMIN: {
    en: { title: 'Network control', blurb: 'Branches, accounts, permissions, and reports — without floor POS until you grant it.' },
    ar: { title: 'إدارة الشبكة', blurb: 'الفروع والحسابات والصلاحيات والتقارير — بدون نقطة بيع حتى تُفعّل.' },
  },
  BRANCH_MANAGER: {
    en: { title: 'Today at your branch', blurb: 'Stock, staff, variances, and end-of-day close — one place for the floor.' },
    ar: { title: 'يومك في الفرع', blurb: 'المخزون والفريق والفروقات وإقفال اليوم من مكان واحد.' },
  },
  HEAD_BARISTA: {
    en: { title: 'Bar focus', blurb: 'Recipes, waste, equipment care, and service quality.' },
    ar: { title: 'تركيز البار', blurb: 'الوصفات والهدر وصيانة المعدات وجودة الخدمة.' },
  },
  CASHIER: {
    en: { title: 'Ready for the next guest', blurb: 'New orders, holds, and checkout — keep the queue moving.' },
    ar: { title: 'جاهز للضيف التالي', blurb: 'طلبات جديدة وتعليق ودفع — حافظ على سرعة الطابور.' },
  },
  WAREHOUSE_MANAGER: {
    en: { title: 'Store & roast desk', blurb: 'Deliveries, purchase orders, and stock moves across branches.' },
    ar: { title: 'المستودع والتحميص', blurb: 'التوريد وأوامر الشراء ونقل المخزون بين الفروع.' },
  },
}

export default function RoleHero() {
  const { user, isActing, actingContext } = useAuth()
  const { branch } = useBranch()
  const { locale } = useLocale()
  const roleKey = user?.roleKey
  const meta = ROLE_MATRIX[roleKey]
  const copy = COPY[roleKey]?.[locale === 'ar' ? 'ar' : 'en']
  if (!user || !copy) return null

  const photo = user.photoUrl
  const branchLabel = isActing
    ? actingContext?.branchName
    : (branch?.name || (locale === 'ar' ? 'كل الفروع' : 'All branches'))

  return (
    <section className="role-hero">
      <div className="role-hero__text">
        <p className="role-hero__eyebrow">{meta?.label || user.roleName}</p>
        <h1>{copy.title}</h1>
        <p>{copy.blurb}</p>
        <p className="role-hero__meta">
          <span>{user.name}</span>
          <span aria-hidden="true">·</span>
          <span>{branchLabel}</span>
        </p>
      </div>
      <div className="role-hero__visual" aria-hidden="true">
        {photo
          ? <img src={photo} alt="" />
          : <span className="role-hero__fallback">{user.name?.slice(0, 1)}</span>}
      </div>
    </section>
  )
}
