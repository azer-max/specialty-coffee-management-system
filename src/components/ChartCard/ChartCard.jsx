import './ChartCard.css'

export default function ChartCard({ title, children, empty }) {
  return (
    <section className="chart-card">
      <h2>{title}</h2>
      {empty ? <p className="chart-empty">{empty}</p> : <div className="chart-body" dir="ltr">{children}</div>}
    </section>
  )
}
