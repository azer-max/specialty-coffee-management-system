import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import Button from '../../../../components/Button/Button.jsx'
import FormField from '../../../../components/FormField/FormField.jsx'
import Modal from '../../../../components/Modal/Modal.jsx'
import { api } from '../../../../services/api.js'
import { useToast } from '../../../../context/ToastContext.jsx'
import './ProductEditor.css'

const tabs = ['General', 'Pricing', 'Recipe', 'Variants', 'Availability']

export default function ProductEditor({ product, categories, groups, ingredients, branches, onClose, onSaved }) {
  const toast = useToast()
  const [tab, setTab] = useState('General')
  const [sizes, setSizes] = useState(product?.sizes || [])
  const [groupIds, setGroupIds] = useState(product?.modifierGroups?.map((link) => link.groupId) || [])
  const [imageUrl, setImageUrl] = useState(product?.imageUrl || null)
  const [availability, setAvailability] = useState(branches.map((branch) => {
    const row = product?.branches?.find((item) => item.branchId === branch.id)
    return { branchId: branch.id, available: row ? row.available : true, price: row?.price ?? '' }
  }))
  const current = product?.recipe?.revisions?.find((row) => row.isCurrent) || product?.recipe?.revisions?.[0]
  const [items, setItems] = useState(current?.items?.map((item) => ({
    ingredientId: item.ingredientId, quantity: Number(item.quantity), unit: item.unit, scales: item.scales, appliesTo: item.appliesTo,
  })) || [])
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({
    defaultValues: {
      name: product?.name || '',
      nameAr: product?.nameAr || '',
      sku: product?.sku || '',
      barcode: product?.barcode || '',
      description: product?.description || '',
      descriptionAr: product?.descriptionAr || '',
      categoryId: product?.categoryId || categories[0]?.id || '',
      price: product ? Number(product.price) : 0,
      taxExempt: product?.taxExempt || false,
      active: product?.active !== false,
    },
  })

  useEffect(() => { setTab('General'); setImageUrl(product?.imageUrl || null) }, [product])

  function onPhoto(file) {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => setImageUrl(reader.result)
    reader.readAsDataURL(file)
  }

  async function onSubmit(values) {
    const body = {
      ...values,
      price: Number(values.price),
      barcode: values.barcode || null,
      imageUrl: imageUrl || null,
      sizes: sizes.map((size) => ({ ...size, priceDelta: Number(size.priceDelta), factor: Number(size.factor), nameAr: size.nameAr || size.name })),
      modifierGroupIds: groupIds,
      branchAvailability: availability.map((row) => ({ ...row, price: row.price === '' || row.price == null ? null : Number(row.price) })),
      recipe: { notes: 'Updated from the menu editor', items },
    }
    try {
      const saved = product
        ? await api(`/api/products/${product.id}`, { method: 'PATCH', body })
        : await api('/api/products', { method: 'POST', body })
      onSaved(saved)
    } catch (error) {
      toast.error(error.message)
    }
  }

  return (
    <Modal open title={product ? 'Edit product' : 'New product'} onClose={onClose} wide>
      <div className="editor-tabs">
        {tabs.map((item) => <button type="button" key={item} className={tab === item ? 'is-active' : ''} onClick={() => setTab(item)}>{item}</button>)}
      </div>
      <form className="editor-form" onSubmit={handleSubmit(onSubmit)}>
        {tab === 'General' ? (
          <div className="form-grid">
            <FormField label="Name" error={errors.name && 'Enter the product name.'}><input {...register('name', { required: true, minLength: 2 })} /></FormField>
            <FormField label="Arabic name" error={errors.nameAr && 'Enter the Arabic name.'}><input {...register('nameAr', { required: true, minLength: 2 })} /></FormField>
            <FormField label="SKU"><input {...register('sku', { required: true })} /></FormField>
            <FormField label="Barcode"><input {...register('barcode')} /></FormField>
            <FormField label="Category"><select {...register('categoryId')}>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></FormField>
            <FormField label="Photo">
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => onPhoto(event.target.files?.[0])} />
            </FormField>
            {imageUrl ? (
              <div className="product-photo-preview">
                <img src={imageUrl} alt="" />
                <Button type="button" variant="secondary" onClick={() => setImageUrl(null)}>Remove photo</Button>
              </div>
            ) : null}
            <FormField label="Description"><textarea {...register('description')} /></FormField>
          </div>
        ) : null}
        {tab === 'Pricing' ? (
          <div className="form-grid">
            <FormField label="Selling price (EGP)"><input type="number" step="0.01" {...register('price', { valueAsNumber: true, required: true })} /></FormField>
            <FormField label="Recipe cost"><input value={product?.recipeCost ?? 'Calculated on save'} readOnly /></FormField>
            <label className="check"><input type="checkbox" {...register('taxExempt')} /> Tax exempt</label>
            <label className="check"><input type="checkbox" {...register('active')} /> Available to sell</label>
            <p>Gross margin uses the current recipe and ingredient costs. It is not the same as cash profit.</p>
          </div>
        ) : null}
        {tab === 'Recipe' ? (
          <div className="stack">
            {items.map((item, index) => (
              <div className="form-grid" key={index}>
                <select value={item.ingredientId} onChange={(event) => setItems(items.map((row, i) => i === index ? { ...row, ingredientId: event.target.value } : row))}>
                  {ingredients.map((ingredient) => <option key={ingredient.id} value={ingredient.id}>{ingredient.name}</option>)}
                </select>
                <input type="number" step="0.001" value={item.quantity} onChange={(event) => setItems(items.map((row, i) => i === index ? { ...row, quantity: Number(event.target.value) } : row))} />
                <select value={item.unit} onChange={(event) => setItems(items.map((row, i) => i === index ? { ...row, unit: event.target.value } : row))}>
                  {['g', 'kg', 'ml', 'l', 'unit'].map((unit) => <option key={unit}>{unit}</option>)}
                </select>
                <select value={item.appliesTo} onChange={(event) => setItems(items.map((row, i) => i === index ? { ...row, appliesTo: event.target.value } : row))}>
                  <option value="ALWAYS">Always</option>
                  <option value="DINE_IN">Dine in</option>
                  <option value="TAKEAWAY">Takeaway</option>
                </select>
                <button type="button" onClick={() => setItems(items.filter((_, i) => i !== index))}>Remove</button>
              </div>
            ))}
            <Button type="button" variant="secondary" onClick={() => setItems([...items, { ingredientId: ingredients[0]?.id, quantity: 1, unit: 'unit', scales: true, appliesTo: 'ALWAYS' }])}>Add ingredient</Button>
          </div>
        ) : null}
        {tab === 'Variants' ? (
          <div className="stack">
            {sizes.map((size, index) => (
              <div className="form-grid" key={index}>
                <input value={size.name} onChange={(event) => setSizes(sizes.map((row, i) => i === index ? { ...row, name: event.target.value, key: event.target.value.toLowerCase() } : row))} placeholder="Size name" />
                <input value={size.nameAr || ''} onChange={(event) => setSizes(sizes.map((row, i) => i === index ? { ...row, nameAr: event.target.value } : row))} placeholder="Arabic" />
                <input type="number" value={size.priceDelta} onChange={(event) => setSizes(sizes.map((row, i) => i === index ? { ...row, priceDelta: event.target.value } : row))} />
                <input type="number" step="0.01" value={size.factor} onChange={(event) => setSizes(sizes.map((row, i) => i === index ? { ...row, factor: event.target.value } : row))} />
              </div>
            ))}
            <Button type="button" variant="secondary" onClick={() => setSizes([...sizes, { key: `size-${sizes.length + 1}`, name: 'New size', nameAr: 'مقاس', priceDelta: 0, factor: 1, isDefault: sizes.length === 0 }])}>Add size</Button>
            <div className="choice-row">
              {groups.map((group) => (
                <label key={group.id} className="check"><input type="checkbox" checked={groupIds.includes(group.id)} onChange={(event) => setGroupIds(event.target.checked ? [...groupIds, group.id] : groupIds.filter((id) => id !== group.id))} />{group.name}</label>
              ))}
            </div>
          </div>
        ) : null}
        {tab === 'Availability' ? (
          <div className="stack">
            {availability.map((row) => (
              <label key={row.branchId} className="check">
                <input type="checkbox" checked={row.available} onChange={(event) => setAvailability(availability.map((item) => item.branchId === row.branchId ? { ...item, available: event.target.checked } : item))} />
                {branches.find((branch) => branch.id === row.branchId)?.name}
                <input type="number" placeholder="Branch price" value={row.price} onChange={(event) => setAvailability(availability.map((item) => item.branchId === row.branchId ? { ...item, price: event.target.value } : item))} />
              </label>
            ))}
          </div>
        ) : null}
        <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : 'Save product'}</Button>
      </form>
    </Modal>
  )
}
