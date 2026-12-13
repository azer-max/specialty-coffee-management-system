import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { useAuth } from './AuthContext.jsx'

const BranchContext = createContext(null)

export function BranchProvider({ children }) {
  const { branches, user } = useAuth()
  const [branchId, setBranchId] = useState(() => localStorage.getItem('amara.branch') || 'all')

  useEffect(() => {
    if (!branches.length) return
    // After a transfer / delegated access, login accounts keep only assigned branch(es).
    if (branches.length === 1) {
      if (branchId !== branches[0].id) setBranchId(branches[0].id)
      return
    }
    const isAdmin = user?.roleKey === 'SUPER_ADMIN'
    if (branchId === 'all' && !isAdmin) {
      setBranchId(branches[0].id)
      return
    }
    if (branchId !== 'all' && !branches.some((branch) => branch.id === branchId)) {
      setBranchId(isAdmin ? 'all' : branches[0].id)
    }
  }, [branches, branchId, user?.roleKey])

  useEffect(() => {
    localStorage.setItem('amara.branch', branchId)
  }, [branchId])

  const value = useMemo(() => ({
    branchId,
    setBranchId,
    branches,
    branch: branches.find((item) => item.id === branchId) || null,
    query: branchId && branchId !== 'all' ? `branchId=${branchId}` : 'branchId=all',
  }), [branchId, branches])

  return <BranchContext.Provider value={value}>{children}</BranchContext.Provider>
}

export function useBranch() {
  return useContext(BranchContext)
}
