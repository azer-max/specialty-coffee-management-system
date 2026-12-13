import PageHeader from '../../components/PageHeader/PageHeader.jsx'
import DataTable from '../../components/DataTable/DataTable.jsx'
import LoadingSkeleton from '../../components/LoadingSkeleton/LoadingSkeleton.jsx'
import { useApi } from '../../hooks/useApi.js'
import { money } from '../../utils/format.js'
import { useLocale } from '../../context/LocaleContext.jsx'
import RecipeList from './sections/RecipeList/RecipeList.jsx'
import './Recipes.css'

export default function Recipes() {
  const { locale } = useLocale()
  const { data, loading, error } = useApi('/api/recipes')
  const rows = (data?.data || []).map((recipe) => {
    const current = recipe.revisions.find((revision) => revision.isCurrent) || recipe.revisions[0]
    return { id: recipe.id, name: recipe.product?.name || recipe.name, version: current?.version, items: current?.items?.map((item) => `${item.ingredient.name} ${item.quantity} ${item.unit}`).join(', '), price: recipe.product?.price }
  })
  return (
    <div className="recipes-page">
      <PageHeader title="Recipes & ingredients" subtitle="A completed sale deducts the recipe that was current at that moment." crumbs={[{ label: 'Overview', to: '/' }, { label: 'Recipes' }]} />
      {loading ? <LoadingSkeleton /> : null}
      {error ? <p role="alert">{error}</p> : null}
      <RecipeList>
        <DataTable rows={rows} empty="No recipes yet." columns={[
          { key: 'name', label: 'Menu item' },
          { key: 'version', label: 'Revision' },
          { key: 'items', label: 'Ingredients' },
          { key: 'price', label: 'Menu price', render: (row) => money(row.price, locale) },
        ]} />
      </RecipeList>
    </div>
  )
}
