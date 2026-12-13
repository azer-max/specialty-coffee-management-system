import EmptyState from '../EmptyState/EmptyState.jsx'
import './DataTable.css'

export default function DataTable({ columns, rows, empty }) {
  if (!rows?.length) return <EmptyState title={empty || 'Nothing here yet'} />
  return (
    <>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>{columns.map((column) => <th key={column.key}>{column.label}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id || row.key}>
                {columns.map((column) => <td key={column.key}>{column.render ? column.render(row) : row[column.key]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card-list">
        {rows.map((row) => (
          <article key={row.id || row.key} className="data-card">
            {columns.filter((column) => !column.hideOnMobile).map((column) => (
              <p key={column.key}><span>{column.label}</span>{column.render ? column.render(row) : row[column.key]}</p>
            ))}
          </article>
        ))}
      </div>
    </>
  )
}
