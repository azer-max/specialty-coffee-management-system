import './LoadingSkeleton.css'

export default function LoadingSkeleton({ rows = 4 }) {
  return (
    <div className="skeleton-wrap" aria-hidden="true">
      {Array.from({ length: rows }, (_, index) => <div key={index} className="skeleton-row" />)}
    </div>
  )
}
