import { useState } from 'react'
import PageHeader from '../../components/PageHeader/PageHeader.jsx'
import DataTable from '../../components/DataTable/DataTable.jsx'
import SearchInput from '../../components/SearchInput/SearchInput.jsx'
import FilterBar from '../../components/FilterBar/FilterBar.jsx'
import Button from '../../components/Button/Button.jsx'
import StatusBadge from '../../components/StatusBadge/StatusBadge.jsx'
import LoadingSkeleton from '../../components/LoadingSkeleton/LoadingSkeleton.jsx'
import { useApi } from '../../hooks/useApi.js'
import { useBranch } from '../../context/BranchContext.jsx'
import { useToast } from '../../context/ToastContext.jsx'
import { api } from '../../services/api.js'
import { money } from '../../utils/format.js'
import { useLocale } from '../../context/LocaleContext.jsx'
import ProductEditor from './sections/ProductEditor/ProductEditor.jsx'
import './Products.css'

export default function Products() {
  const { locale } = useLocale()
  const { query } = useBranch()
  const toast = useToast()
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState(null)
  const [creating, setCreating] = useState(false)
  const [selected, setSelected] = useState([])
  const [percent, setPercent] = useState(0)
  const { data, loading, error, reload } = useApi(`/api/products?includeInactive=true&pageSize=100&search=${encodeURIComponent(search)}&${query}`)
  const { data: categories, reload: reloadCategories } = useApi('/api/categories')
  const { data: groups } = useApi('/api/modifier-groups')
  const { data: ingredients } = useApi('/api/ingredients')
  const { data: branchData } = useApi('/api/branches')

  async function duplicate(id) {
    try {
      await api(`/api/products/${id}/duplicate`, { method: 'POST' })
      toast.success('Product copied. It is hidden until you turn it on.')
      reload()
    } catch (err) { toast.error(err.message) }
  }

  async function reorder(ids) {
    await api('/api/categories/reorder', { method: 'PATCH', body: { ids } })
    reloadCategories()
  }

  return (
    <div className="products-page">
      <PageHeader title="Products & menu" subtitle="Prices, recipes, and where each item is sold." actions={<Button onClick={() => setCreating(true)}>New product</Button>} crumbs={[{ label: 'Overview', to: '/' }, { label: 'Products' }]} />
      <FilterBar>
        <SearchInput value={search} onChange={setSearch} placeholder="Search name or SKU" />
        <input type="number" value={percent} onChange={(event) => setPercent(event.target.value)} aria-label="Percent price change" />
        <Button variant="secondary" onClick={async () => {
          try {
            await api('/api/products/bulk-price', { method: 'POST', body: { productIds: selected, mode: 'percent', value: Number(percent) } })
            toast.success('Prices updated.')
            reload()
          } catch (err) { toast.error(err.message) }
        }}>Update selected prices</Button>
      </FilterBar>
      <div className="category-row" >
        {(categories?.data || []).map((category, index, list) => (
          <button key={category.id} type="button" draggable onDragStart={(event) => event.dataTransfer.setData('text/plain', String(index))} onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
            const from = Number(event.dataTransfer.getData('text/plain'))
            const next = [...list]
            const [moved] = next.splice(from, 1)
            next.splice(index, 0, moved)
            reorder(next.map((item) => item.id))
          }} className="chip">{category.name}</button>
        ))}
      </div>
      {loading ? <LoadingSkeleton /> : null}
      {error ? <p role="alert">{error}</p> : null}
      {data ? <DataTable empty="No products yet. Add the first drink or food item." rows={data.data} columns={[
        { key: 'pick', label: '', render: (row) => <input type="checkbox" checked={selected.includes(row.id)} onChange={(event) => setSelected(event.target.checked ? [...selected, row.id] : selected.filter((id) => id !== row.id))} /> },
        {
          key: 'name',
          label: 'Product',
          render: (row) => (
            <button type="button" className="linkish product-row" onClick={() => setEditing(row)}>
              {row.imageUrl
                ? <img src={row.imageUrl} alt="" className="product-thumb" loading="lazy" />
                : <span className="product-thumb product-thumb--empty">{row.name?.slice(0, 1)}</span>}
              <span>{row.name}</span>
            </button>
          ),
        },
        { key: 'sku', label: 'SKU' },
        { key: 'price', label: 'Price', render: (row) => money(row.price, locale) },
        { key: 'cost', label: 'Recipe cost', render: (row) => money(row.recipeCost, locale) },
        { key: 'margin', label: 'Margin', render: (row) => <StatusBadge value={row.margin < 50 ? 'LOW' : 'OK'} /> },
        { key: 'sold', label: 'Sold 30d', render: (row) => row.soldQuantity },
        { key: 'status', label: 'Status', render: (row) => <StatusBadge value={row.active ? 'ACTIVE' : 'INACTIVE'} /> },
        { key: 'actions', label: '', render: (row) => <Button variant="secondary" onClick={() => duplicate(row.id)}>Duplicate</Button> },
      ]} /> : null}
      {creating || editing ? (
        <ProductEditor
          product={editing}
          categories={categories?.data || []}
          groups={groups?.data || []}
          ingredients={ingredients?.data || []}
          branches={branchData?.data || []}
          onClose={() => { setCreating(false); setEditing(null) }}
          onSaved={() => { toast.success('Product saved.'); setCreating(false); setEditing(null); reload() }}
        />
      ) : null}
    </div>
  )
}
