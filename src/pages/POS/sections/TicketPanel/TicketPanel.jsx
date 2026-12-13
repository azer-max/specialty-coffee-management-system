import './TicketPanel.css'

export default function TicketPanel({ children, className = '' }) {
  return <aside className={`ticket-panel ${className}`}>{children}</aside>
}
