import './SearchInput.css'

export default function SearchInput({ value, onChange, placeholder }) {
  return (
    <label className="search-input">
      <span className="sr-only">{placeholder}</span>
      <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
    </label>
  )
}
