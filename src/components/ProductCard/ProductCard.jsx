import './ProductCard.css'

export default function ProductCard({ product, price, onClick }) {
  const image = product.imageUrl || product.photoUrl
  return (
    <button type="button" className="product-card" onClick={onClick}>
      <span className="product-card__media" aria-hidden="true">
        {image
          ? <img src={image} alt="" loading="lazy" decoding="async" />
          : <span className="product-card__placeholder">{product.name?.slice(0, 1)}</span>}
      </span>
      <span className="product-card__body">
        <strong>{product.name}</strong>
        <span>{product.nameAr}</span>
        <em>{price}</em>
      </span>
    </button>
  )
}
